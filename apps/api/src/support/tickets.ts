import {
  type ConsoleSupportTicket,
  type SupportContext,
  type SupportMessage,
  type SupportSide,
  type SupportStatus,
  type SupportTicket,
  type SupportTicketCreate,
} from '@obsio/shared';
import { and, asc, count, desc, eq, exists, ilike, or, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Storage } from '../storage.js';
import { attachmentsOf, saveAttachments, type VerifiedAttachment } from './attachments.js';
import { withOrganisation, type Database, type Transaction } from '../db/client.js';
import {
  member,
  organisation,
  staffMember,
  supportMessage,
  supportTicket,
  user,
} from '../db/schema/index.js';

// Demandes de support : écrites par les membres d'une organisation (sous sa RLS), lues et
// traitées par l'équipe Obsio depuis la console, organisation par organisation. Chaque demande
// porte un fil de messages ; le premier est sa description.

type Row = typeof supportTicket.$inferSelect;

function ticketFields(row: Row, authorName: string, messageCount: number) {
  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    kind: row.kind,
    subject: row.subject,
    status: row.status,
    authorName,
    lastMessageAt: row.lastMessageAt.toISOString(),
    lastMessageSide: row.lastMessageSide,
    messageCount,
  };
}

/** Garde le navigateur lisible et borné (l'en-tête est fourni par le client). */
export function cleanUserAgent(header: string | undefined): string | null {
  const value = header?.replace(/[^\x20-\x7e]/g, '').trim();
  return value ? value.slice(0, 400) : null;
}

/** Nombre de messages par demande, dans le contexte RLS courant. */
async function messageCounts(tx: Transaction) {
  const rows = await tx
    .select({ ticketId: supportMessage.ticketId, value: count() })
    .from(supportMessage)
    .groupBy(supportMessage.ticketId);
  return new Map(rows.map((row) => [row.ticketId, row.value]));
}

/** Demande telle que la voit un membre de l'organisation. */
function clientTicket(row: Row, authorName: string, messages: number, viewerId: string) {
  const mine = row.authorId === viewerId;
  return {
    ...ticketFields(row, authorName, messages),
    mine,
    unread:
      mine &&
      row.lastMessageSide === 'equipe' &&
      (!row.authorReadAt || row.authorReadAt < row.lastMessageAt),
  } satisfies SupportTicket;
}

export interface Viewer {
  userId: string;
  /** Admin de l'organisation : voit toutes ses demandes. */
  seesAll: boolean;
}

const visibleTo = (viewer: Viewer) =>
  viewer.seesAll ? undefined : eq(supportTicket.authorId, viewer.userId);

/** Demandes visibles par un membre : les siennes, ou toutes celles de l'organisation (admin). */
export async function listTickets(tx: Transaction, viewer: Viewer): Promise<SupportTicket[]> {
  const rows = await tx
    .select({ ticket: supportTicket, authorName: user.name })
    .from(supportTicket)
    .innerJoin(user, eq(user.id, supportTicket.authorId))
    .where(visibleTo(viewer))
    .orderBy(desc(supportTicket.lastMessageAt))
    .limit(200);
  const counts = await messageCounts(tx);
  return rows.map(({ ticket, authorName }) =>
    clientTicket(ticket, authorName, counts.get(ticket.id) ?? 0, viewer.userId),
  );
}

async function threadOf(
  tx: Transaction,
  storage: Storage,
  ticketId: string,
): Promise<SupportMessage[]> {
  const rows = await tx
    .select({ message: supportMessage, authorName: user.name })
    .from(supportMessage)
    .innerJoin(user, eq(user.id, supportMessage.authorId))
    .where(eq(supportMessage.ticketId, ticketId))
    .orderBy(asc(supportMessage.createdAt));
  const attachments = await attachmentsOf(
    tx,
    storage,
    rows.map(({ message }) => message.id),
  );
  return rows.map(({ message, authorName }) => ({
    id: message.id,
    createdAt: message.createdAt.toISOString(),
    side: message.side,
    authorName,
    body: message.body,
    attachments: attachments.get(message.id) ?? [],
  }));
}

/**
 * Une demande et son fil, si le membre peut la voir. Lue par son auteur, ses réponses ne sont
 * plus « nouvelles ».
 */
export async function ticketDetail(
  tx: Transaction,
  storage: Storage,
  viewer: Viewer,
  ticketId: string,
) {
  const [found] = await tx
    .select({ ticket: supportTicket, authorName: user.name })
    .from(supportTicket)
    .innerJoin(user, eq(user.id, supportTicket.authorId))
    .where(and(eq(supportTicket.id, ticketId), visibleTo(viewer)));
  if (!found) return null;
  const messages = await threadOf(tx, storage, ticketId);
  const ticket = clientTicket(found.ticket, found.authorName, messages.length, viewer.userId);
  if (ticket.unread) {
    await tx
      .update(supportTicket)
      .set({ authorReadAt: new Date() })
      .where(eq(supportTicket.id, ticketId));
  }
  return { ticket: { ...ticket, unread: false }, messages };
}

export async function createTicket(
  tx: Transaction,
  input: Omit<SupportTicketCreate, 'attachments'> & {
    organisationId: string;
    authorId: string;
    userAgent: string | null;
    attachments: VerifiedAttachment[];
  },
) {
  const context: SupportContext = { ...input.context, userAgent: input.userAgent };
  const [created] = await tx
    .insert(supportTicket)
    .values({
      organisationId: input.organisationId,
      authorId: input.authorId,
      kind: input.kind,
      subject: input.subject,
      context,
    })
    .returning();
  const [first] = await tx
    .insert(supportMessage)
    .values({
      organisationId: input.organisationId,
      ticketId: created!.id,
      authorId: input.authorId,
      side: 'client',
      body: input.description,
      createdAt: created!.createdAt,
    })
    .returning();
  await saveAttachments(tx, first!, input.attachments);
  return created!;
}

/**
 * Ajoute un message au fil et met la demande à jour. Côté client, une demande résolue repasse
 * en cours ; côté équipe, l'état choisi, « en cours » par défaut.
 */
export async function addMessage(
  tx: Transaction,
  ticket: Pick<Row, 'id' | 'organisationId' | 'status' | 'awaitingSince' | 'firstResponseAt'>,
  message: {
    authorId: string;
    side: SupportSide;
    body: string;
    attachments: VerifiedAttachment[];
    status?: SupportStatus;
  },
) {
  const now = new Date();
  const [created] = await tx
    .insert(supportMessage)
    .values({
      organisationId: ticket.organisationId,
      ticketId: ticket.id,
      authorId: message.authorId,
      side: message.side,
      body: message.body,
      createdAt: now,
    })
    .returning();
  await saveAttachments(tx, created!, message.attachments);
  const status: SupportStatus =
    message.side === 'equipe'
      ? (message.status ?? 'en_cours')
      : ticket.status === 'nouvelle'
        ? 'nouvelle'
        : 'en_cours';
  // Délais : le client attend depuis son premier message resté sans réponse ; une réponse de
  // l'équipe arrête l'attente.
  const delays =
    message.side === 'client'
      ? { awaitingSince: ticket.awaitingSince ?? now }
      : { awaitingSince: null, firstResponseAt: ticket.firstResponseAt ?? now };
  const [updated] = await tx
    .update(supportTicket)
    .set({
      status,
      lastMessageAt: now,
      lastMessageSide: message.side,
      ...delays,
      ...statusDates(status, now),
    })
    .where(eq(supportTicket.id, ticket.id))
    .returning();
  return updated!;
}

/**
 * Dates qui suivent l'état : résolue, l'attente s'arrête et la résolution est datée ; rouverte,
 * la date de résolution s'efface.
 */
export function statusDates(status: SupportStatus, now = new Date()) {
  return status === 'resolue'
    ? { resolvedAt: now, awaitingSince: null }
    : { resolvedAt: null as Date | null };
}

/** Demande visible par un membre, sans son fil (pour y répondre). */
export async function findVisibleTicket(tx: Transaction, viewer: Viewer, ticketId: string) {
  const [row] = await tx
    .select()
    .from(supportTicket)
    .where(and(eq(supportTicket.id, ticketId), visibleTo(viewer)));
  return row ?? null;
}

// --- Console

const assignee = alias(user, 'assignee');

async function consoleRows(tx: Transaction, organisationId: string, where?: SQL) {
  return (
    tx
      .select({
        ticket: supportTicket,
        authorName: user.name,
        authorEmail: user.email,
        role: member.role,
        assigneeName: assignee.name,
      })
      .from(supportTicket)
      .innerJoin(user, eq(user.id, supportTicket.authorId))
      .leftJoin(assignee, eq(assignee.id, supportTicket.assigneeId))
      // Rôle actuel de l'auteur ; null s'il a quitté l'organisation depuis.
      .leftJoin(
        member,
        and(eq(member.userId, supportTicket.authorId), eq(member.organisationId, organisationId)),
      )
      .where(where)
      .orderBy(desc(supportTicket.lastMessageAt))
  );
}

function toConsoleTicket(
  row: Awaited<ReturnType<typeof consoleRows>>[number],
  org: { id: string; name: string },
  messages: number,
): ConsoleSupportTicket {
  return {
    ...ticketFields(row.ticket, row.authorName, messages),
    organisationId: org.id,
    organisationName: org.name,
    authorEmail: row.authorEmail,
    authorRole: row.role,
    context: row.ticket.context,
    updatedAt: row.ticket.updatedAt.toISOString(),
    priority: row.ticket.priority,
    awaitingSince: row.ticket.awaitingSince?.toISOString() ?? null,
    firstResponseAt: row.ticket.firstResponseAt?.toISOString() ?? null,
    resolvedAt: row.ticket.resolvedAt?.toISOString() ?? null,
    assignee:
      row.ticket.assigneeId && row.assigneeName
        ? { id: row.ticket.assigneeId, name: row.assigneeName }
        : null,
  };
}

/** Texte cherché tel quel : % et _ ne sont pas des jokers. */
const containing = (text: string) => `%${text.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;

/** Demandes dont le sujet ou un message contient le texte (sans tenir compte de la casse). */
function matching(tx: Transaction, text: string) {
  const pattern = containing(text);
  return or(
    ilike(supportTicket.subject, pattern),
    exists(
      tx
        .select({ id: supportMessage.id })
        .from(supportMessage)
        .where(
          and(eq(supportMessage.ticketId, supportTicket.id), ilike(supportMessage.body, pattern)),
        ),
    ),
  );
}

/**
 * Toutes les demandes, de tous les clients, la plus récemment active d'abord ; avec `search`,
 * seulement celles dont le sujet ou un message contient ce texte.
 */
export async function consoleTickets(
  db: Database,
  search?: string,
): Promise<ConsoleSupportTicket[]> {
  const organisations = await db
    .select({ id: organisation.id, name: organisation.name })
    .from(organisation)
    .orderBy(asc(organisation.name));
  const tickets: ConsoleSupportTicket[] = [];
  for (const org of organisations) {
    const found = await withOrganisation(db, org.id, async (tx) => ({
      rows: await consoleRows(tx, org.id, search ? matching(tx, search) : undefined),
      counts: await messageCounts(tx),
    }));
    tickets.push(
      ...found.rows.map((row) => toConsoleTicket(row, org, found.counts.get(row.ticket.id) ?? 0)),
    );
  }
  return tickets.sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
}

/** Une demande d'un client et son fil, ou null si elle n'existe pas chez lui. */
export async function consoleTicket(
  db: Database,
  storage: Storage,
  organisationId: string,
  ticketId: string,
) {
  const org = await db.query.organisation.findFirst({ where: eq(organisation.id, organisationId) });
  if (!org) return null;
  return withOrganisation(db, org.id, async (tx) => {
    const [row] = await consoleRows(tx, org.id, eq(supportTicket.id, ticketId));
    if (!row) return null;
    const messages = await threadOf(tx, storage, ticketId);
    return { ticket: toConsoleTicket(row, org, messages.length), messages };
  });
}

/** Membres de l'équipe Obsio, par nom. */
export function staffMembers(db: Database) {
  return db
    .select({ id: user.id, name: user.name })
    .from(staffMember)
    .innerJoin(user, eq(user.id, staffMember.userId))
    .orderBy(asc(user.name));
}
