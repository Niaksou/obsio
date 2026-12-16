import {
  SUPPORT_KIND_LABELS,
  type ConsoleSupportTicket,
  type SupportContext,
  type SupportTicket,
  type SupportTicketCreate,
} from '@obsio/shared';
import { and, asc, desc, eq } from 'drizzle-orm';
import type { ApiConfig } from '../config.js';
import { withOrganisation, type Database, type Transaction } from '../db/client.js';
import { member, organisation, staffMember, supportTicket, user } from '../db/schema/index.js';
import type { EmailSender } from '../email/sender.js';
import { supportTicketEmail } from '../email/templates.js';

// Demandes de support : écrites par les membres d'une organisation (sous sa RLS), lues et
// traitées par l'équipe Obsio depuis la console, organisation par organisation.

type Row = typeof supportTicket.$inferSelect;

const iso = (date: Date | null) => (date ? date.toISOString() : null);

function ticketFields(row: Row, authorName: string) {
  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    kind: row.kind,
    subject: row.subject,
    description: row.description,
    status: row.status,
    authorName,
    reply: row.reply,
    repliedAt: iso(row.repliedAt),
  };
}

/** Garde le navigateur lisible et borné (l'en-tête est fourni par le client). */
export function cleanUserAgent(header: string | undefined): string | null {
  const value = header?.replace(/[^\x20-\x7e]/g, '').trim();
  return value ? value.slice(0, 400) : null;
}

/** Demandes visibles par un membre : les siennes, ou toutes celles de l'organisation (admin). */
export async function listTickets(
  tx: Transaction,
  viewer: { userId: string; seesAll: boolean },
): Promise<SupportTicket[]> {
  const rows = await tx
    .select({ ticket: supportTicket, authorName: user.name })
    .from(supportTicket)
    .innerJoin(user, eq(user.id, supportTicket.authorId))
    .where(viewer.seesAll ? undefined : eq(supportTicket.authorId, viewer.userId))
    .orderBy(desc(supportTicket.createdAt))
    .limit(200);
  return rows.map(({ ticket, authorName }) => clientTicket(ticket, authorName, viewer.userId));
}

/** Demande telle que la voit un membre de l'organisation. */
export function clientTicket(row: Row, authorName: string, viewerId: string): SupportTicket {
  return { ...ticketFields(row, authorName), mine: row.authorId === viewerId };
}

export async function createTicket(
  tx: Transaction,
  input: SupportTicketCreate & {
    organisationId: string;
    authorId: string;
    userAgent: string | null;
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
      description: input.description,
      context,
    })
    .returning();
  return created!;
}

/** Prévient chaque membre de l'équipe Obsio, sans le contenu de la demande. */
export async function notifyStaff(
  deps: { db: Database; config: ApiConfig; emailSender: EmailSender },
  ticket: Row,
  names: { organisationName: string; authorName: string },
) {
  const staff = await deps.db
    .select({ email: user.email })
    .from(staffMember)
    .innerJoin(user, eq(user.id, staffMember.userId));
  const url = `${deps.config.WEB_URL}/console/support/${ticket.organisationId}/${ticket.id}`;
  for (const { email } of staff) {
    await deps.emailSender.send(
      supportTicketEmail(email, { ...names, kindLabel: SUPPORT_KIND_LABELS[ticket.kind], url }),
    );
  }
}

async function consoleRows(tx: Transaction, organisationId: string, ticketId?: string) {
  return (
    tx
      .select({
        ticket: supportTicket,
        authorName: user.name,
        authorEmail: user.email,
        role: member.role,
      })
      .from(supportTicket)
      .innerJoin(user, eq(user.id, supportTicket.authorId))
      // Rôle actuel de l'auteur ; null s'il a quitté l'organisation depuis.
      .leftJoin(
        member,
        and(eq(member.userId, supportTicket.authorId), eq(member.organisationId, organisationId)),
      )
      .where(ticketId ? eq(supportTicket.id, ticketId) : undefined)
      .orderBy(desc(supportTicket.createdAt))
  );
}

function toConsoleTicket(
  row: Awaited<ReturnType<typeof consoleRows>>[number],
  org: { id: string; name: string },
): ConsoleSupportTicket {
  return {
    ...ticketFields(row.ticket, row.authorName),
    organisationId: org.id,
    organisationName: org.name,
    authorEmail: row.authorEmail,
    authorRole: row.role,
    context: row.ticket.context,
    updatedAt: row.ticket.updatedAt.toISOString(),
  };
}

/** Toutes les demandes, de tous les clients, la plus récente d'abord. */
export async function consoleTickets(db: Database): Promise<ConsoleSupportTicket[]> {
  const organisations = await db
    .select({ id: organisation.id, name: organisation.name })
    .from(organisation)
    .orderBy(asc(organisation.name));
  const tickets: ConsoleSupportTicket[] = [];
  for (const org of organisations) {
    const rows = await withOrganisation(db, org.id, (tx) => consoleRows(tx, org.id));
    tickets.push(...rows.map((row) => toConsoleTicket(row, org)));
  }
  return tickets.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Une demande d'un client, ou null si elle n'existe pas chez lui. */
export async function consoleTicket(db: Database, organisationId: string, ticketId: string) {
  const org = await db.query.organisation.findFirst({ where: eq(organisation.id, organisationId) });
  if (!org) return null;
  const [row] = await withOrganisation(db, org.id, (tx) => consoleRows(tx, org.id, ticketId));
  return row ? toConsoleTicket(row, org) : null;
}
