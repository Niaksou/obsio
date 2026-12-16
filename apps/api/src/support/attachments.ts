import {
  SUPPORT_ATTACHMENT_MAX_BYTES,
  SUPPORT_ATTACHMENT_TYPES,
  supportAttachmentPrefix,
  type SupportAttachment,
  type SupportAttachmentInput,
  type SupportUploadRequest,
} from '@obsio/shared';
import { inArray } from 'drizzle-orm';
import { withOrganisation, type Database, type Transaction } from '../db/client.js';
import { supportAttachment } from '../db/schema/index.js';
import { verifiedContentType, type FileCheckDependencies } from '../file-signature.js';
import type { Storage } from '../storage.js';

// Pièces jointes du support : déposées directement dans le stockage par un lien signé, puis
// vérifiées (signature du contenu, antivirus) avant d'être rattachées à un message.

type AttachmentType = (typeof SUPPORT_ATTACHMENT_TYPES)[number];

const EXTENSIONS: Record<AttachmentType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

/** Clé tirée au hasard sous le préfixe du support de l'organisation. */
const KEY = /^[0-9a-f-]{36}\.(png|jpg|webp|pdf)$/;

export class AttachmentError extends Error {}

export interface VerifiedAttachment {
  key: string;
  name: string;
  contentType: AttachmentType;
  size: number;
}

/** Formulaire d'envoi signé pour une pièce jointe de l'organisation. */
export function attachmentUpload(
  storage: Storage,
  organisationId: string,
  request: SupportUploadRequest,
) {
  const key = `${supportAttachmentPrefix(organisationId)}${crypto.randomUUID()}.${EXTENSIONS[request.contentType]}`;
  return storage.presignedUpload(key, request.contentType, SUPPORT_ATTACHMENT_MAX_BYTES);
}

/**
 * Vérifie les fichiers déposés avant de les joindre : déposés pour cette organisation, encore
 * jamais joints, d'un type accepté que leur contenu confirme, et sains (un fichier infecté est
 * supprimé du stockage, `InfectedFile` levée).
 */
export async function verifyAttachments(
  files: FileCheckDependencies,
  db: Database,
  organisationId: string,
  inputs: SupportAttachmentInput[],
): Promise<VerifiedAttachment[]> {
  if (inputs.length === 0) return [];
  const prefix = supportAttachmentPrefix(organisationId);
  const keys = inputs.map((input) => input.key);
  if (new Set(keys).size !== keys.length) throw new AttachmentError('Fichier joint deux fois.');
  for (const key of keys) {
    if (!key.startsWith(prefix) || !KEY.test(key.slice(prefix.length))) {
      throw new AttachmentError('Pièce jointe inconnue : renvoyez-la.');
    }
  }
  const used = await withOrganisation(db, organisationId, (tx) =>
    tx
      .select({ key: supportAttachment.storageKey })
      .from(supportAttachment)
      .where(inArray(supportAttachment.storageKey, keys)),
  );
  if (used.length > 0) throw new AttachmentError('Pièce jointe déjà envoyée.');

  const verified: VerifiedAttachment[] = [];
  for (const input of inputs) {
    const type = await verifiedContentType(files, input.key);
    const accepted = SUPPORT_ATTACHMENT_TYPES.find((candidate) => candidate === type);
    if (!accepted) throw new AttachmentError(`« ${input.name} » est introuvable ou illisible.`);
    const [object] = await files.storage.list(input.key);
    verified.push({ key: input.key, name: input.name, contentType: accepted, size: object!.size });
  }
  return verified;
}

/** Inscrit les pièces jointes vérifiées d'un message. */
export async function saveAttachments(
  tx: Transaction,
  message: { id: string; organisationId: string },
  attachments: VerifiedAttachment[],
) {
  if (attachments.length === 0) return;
  await tx.insert(supportAttachment).values(
    attachments.map((attachment) => ({
      organisationId: message.organisationId,
      messageId: message.id,
      storageKey: attachment.key,
      name: attachment.name,
      contentType: attachment.contentType,
      byteSize: attachment.size,
    })),
  );
}

/** Pièces jointes des messages, avec un lien de lecture signé, par message. */
export async function attachmentsOf(
  tx: Transaction,
  storage: Storage,
  messageIds: string[],
): Promise<Map<string, SupportAttachment[]>> {
  const byMessage = new Map<string, SupportAttachment[]>();
  if (messageIds.length === 0) return byMessage;
  const rows = await tx
    .select()
    .from(supportAttachment)
    .where(inArray(supportAttachment.messageId, messageIds))
    .orderBy(supportAttachment.createdAt);
  for (const row of rows) {
    const list = byMessage.get(row.messageId) ?? [];
    list.push({
      id: row.id,
      name: row.name,
      contentType: row.contentType,
      size: row.byteSize,
      url: await storage.signedDownloadUrl(row.storageKey),
    });
    byMessage.set(row.messageId, list);
  }
  return byMessage;
}
