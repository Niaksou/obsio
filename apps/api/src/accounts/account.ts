import {
  orderFormPrefix,
  type ClientAccount,
  type ClientContract,
  type clientContactInputSchema,
  type clientContractInputSchema,
  type clientInvoiceInputSchema,
  type orderFormInputSchema,
} from '@obsio/shared';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { clientMailings } from '../announcements/mailings.js';
import type { Database } from '../db/client.js';
import { clientContact, clientContract, clientInvoice, clientNote } from '../db/schema/index.js';
import { verifiedContentType, type FileCheckDependencies } from '../file-signature.js';
import type { Storage } from '../storage.js';

// Registre commercial de l'éditeur : lu et écrit par la console seulement, sans organisation
// posée (tables hors RLS, comme console_audit).

/** Clé tirée au hasard sous le préfixe des contrats du client. */
const KEY = /^[0-9a-f-]{36}\.pdf$/;

export class OrderFormError extends Error {}

type Contract = typeof clientContract.$inferSelect;

async function toContract(storage: Storage, row: Contract): Promise<ClientContract> {
  return {
    id: row.id,
    signedOn: row.signedOn,
    startsOn: row.startsOn,
    endsOn: row.endsOn,
    plan: row.plan,
    priceCents: row.priceCents,
    billingPeriod: row.billingPeriod,
    tacitRenewal: row.tacitRenewal,
    note: row.note,
    orderForm:
      row.orderFormKey && row.orderFormName
        ? {
            name: row.orderFormName,
            size: row.orderFormSize ?? 0,
            url: await storage.signedDownloadUrl(row.orderFormKey),
          }
        : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function clientAccount(
  db: Database,
  storage: Storage,
  organisationId: string,
): Promise<ClientAccount> {
  const [contacts, contracts, notes, mailings, invoices] = await Promise.all([
    db
      .select()
      .from(clientContact)
      .where(eq(clientContact.clientOrganisationId, organisationId))
      .orderBy(clientContact.role, clientContact.name),
    db
      .select()
      .from(clientContract)
      .where(eq(clientContract.clientOrganisationId, organisationId))
      .orderBy(desc(clientContract.startsOn), desc(clientContract.createdAt)),
    db
      .select()
      .from(clientNote)
      .where(eq(clientNote.clientOrganisationId, organisationId))
      .orderBy(desc(clientNote.createdAt)),
    clientMailings(db, organisationId),
    db
      .select()
      .from(clientInvoice)
      .where(eq(clientInvoice.clientOrganisationId, organisationId))
      // À envoyer d'abord (la plus proche en tête), puis les autres, la plus récente en tête.
      .orderBy(
        sql`case when ${clientInvoice.status} = 'a_envoyer' then 0 else 1 end`,
        sql`case when ${clientInvoice.status} = 'a_envoyer' then ${clientInvoice.plannedOn} end`,
        desc(clientInvoice.plannedOn),
        desc(clientInvoice.createdAt),
      ),
  ]);
  return {
    contacts: contacts.map((row) => ({
      id: row.id,
      name: row.name,
      role: row.role,
      jobTitle: row.jobTitle,
      email: row.email,
      phone: row.phone,
      updatedAt: row.updatedAt.toISOString(),
    })),
    contracts: await Promise.all(contracts.map((row) => toContract(storage, row))),
    notes: notes.map((row) => ({
      id: row.id,
      createdAt: row.createdAt.toISOString(),
      authorName: row.authorName,
      body: row.body,
    })),
    mailings,
    invoices: invoices.map((row) => ({
      id: row.id,
      label: row.label,
      amountCents: row.amountCents,
      plannedOn: row.plannedOn,
      status: row.status,
      number: row.number,
      sentOn: row.sentOn,
      dueOn: row.dueOn,
      paidOn: row.paidOn,
      note: row.note,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    })),
  };
}

export const invoiceOf = (db: Database, organisationId: string, id: string) =>
  db
    .select()
    .from(clientInvoice)
    .where(and(eq(clientInvoice.id, id), eq(clientInvoice.clientOrganisationId, organisationId)))
    .then((rows) => rows[0]);

/** Colonnes d'une facture ; les dates sans objet pour son état sont effacées. */
export function invoiceValues(input: z.output<typeof clientInvoiceInputSchema>) {
  const sent = input.status === 'envoyee' || input.status === 'payee';
  return {
    label: input.label,
    amountCents: input.amountCents,
    plannedOn: input.plannedOn,
    status: input.status,
    number: input.number,
    sentOn: sent || input.status === 'annulee' ? input.sentOn : null,
    dueOn: sent || input.status === 'annulee' ? input.dueOn : null,
    paidOn: input.status === 'payee' ? input.paidOn : null,
    note: input.note,
    updatedAt: new Date(),
  };
}

export type ContactFields = z.output<typeof clientContactInputSchema>;

export const contactOf = (db: Database, organisationId: string, id: string) =>
  db
    .select()
    .from(clientContact)
    .where(and(eq(clientContact.id, id), eq(clientContact.clientOrganisationId, organisationId)))
    .then((rows) => rows[0]);

export const contractOf = (db: Database, organisationId: string, id: string) =>
  db
    .select()
    .from(clientContract)
    .where(and(eq(clientContract.id, id), eq(clientContract.clientOrganisationId, organisationId)))
    .then((rows) => rows[0]);

/** Formulaire d'envoi signé pour le bon de commande d'un client (PDF seulement). */
export function orderFormUpload(storage: Storage, organisationId: string, maxBytes: number) {
  const key = `${orderFormPrefix(organisationId)}${crypto.randomUUID()}.pdf`;
  return storage.presignedUpload(key, 'application/pdf', maxBytes);
}

export interface VerifiedOrderForm {
  key: string;
  name: string;
  size: number;
}

/**
 * Vérifie un bon de commande déposé : sous le préfixe du client, jamais rattaché, un PDF que son
 * contenu confirme, sain (un fichier infecté est supprimé, `InfectedFile` levée).
 */
export async function verifyOrderForm(
  files: FileCheckDependencies,
  db: Database,
  organisationId: string,
  input: z.output<typeof orderFormInputSchema>,
): Promise<VerifiedOrderForm> {
  const prefix = orderFormPrefix(organisationId);
  if (!input.key.startsWith(prefix) || !KEY.test(input.key.slice(prefix.length))) {
    throw new OrderFormError('Bon de commande inconnu : renvoyez-le.');
  }
  const [used] = await db
    .select({ id: clientContract.id })
    .from(clientContract)
    .where(eq(clientContract.orderFormKey, input.key));
  if (used) throw new OrderFormError('Ce fichier est déjà rattaché à un contrat.');
  if ((await verifiedContentType(files, input.key)) !== 'application/pdf') {
    throw new OrderFormError(`« ${input.name} » n’est pas un PDF lisible.`);
  }
  const [object] = await files.storage.list(input.key);
  return { key: input.key, name: input.name, size: object!.size };
}

/** Colonnes d'un contrat à écrire, avec le bon de commande s'il change. */
export function contractValues(
  input: z.output<typeof clientContractInputSchema>,
  orderForm: VerifiedOrderForm | null,
) {
  return {
    signedOn: input.signedOn,
    startsOn: input.startsOn,
    endsOn: input.endsOn,
    plan: input.plan,
    priceCents: input.priceCents,
    billingPeriod: input.billingPeriod,
    tacitRenewal: input.tacitRenewal,
    note: input.note,
    ...(orderForm
      ? {
          orderFormKey: orderForm.key,
          orderFormName: orderForm.name,
          orderFormSize: orderForm.size,
        }
      : {}),
  };
}
