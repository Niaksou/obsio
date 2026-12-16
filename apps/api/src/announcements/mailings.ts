import type { ClientMailing, Mailing, MailingAudience, MailingDetail } from '@obsio/shared';
import { and, count, desc, eq, inArray } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { Database } from '../db/client.js';
import {
  clientMailing,
  clientMailingRecipient,
  member,
  organisation,
  user,
} from '../db/schema/index.js';
import type { EmailSender } from '../email/sender.js';
import { announcementEmail } from '../email/templates.js';

// E-mails de l'éditeur aux admins des clients. Chaque destinataire est inscrit avant l'envoi,
// puis marqué envoyé ou en échec : la liste sert de preuve (préavis de 30 jours avant un nouveau
// sous-traitant, accord de sous-traitance, article 6).

interface Target {
  organisationId: string;
  organisationName: string;
  email: string;
}

/** Admins joignables des clients choisis (tous si null), et les clients sans admin. */
export async function mailingTargets(db: Database, organisationIds: string[] | null) {
  const organisations = await db
    .select({ id: organisation.id, name: organisation.name })
    .from(organisation)
    .where(organisationIds ? inArray(organisation.id, organisationIds) : undefined)
    .orderBy(organisation.name);
  const admins = organisations.length
    ? await db
        .select({ organisationId: member.organisationId, email: user.email })
        .from(member)
        .innerJoin(user, eq(user.id, member.userId))
        .where(
          and(
            eq(member.role, 'admin'),
            inArray(
              member.organisationId,
              organisations.map((org) => org.id),
            ),
          ),
        )
    : [];
  const targets: Target[] = [];
  const withoutAdmin: string[] = [];
  for (const org of organisations) {
    const emails = [
      ...new Set(admins.filter((a) => a.organisationId === org.id).map((a) => a.email)),
    ];
    if (emails.length === 0) withoutAdmin.push(org.name);
    for (const email of emails.sort()) {
      targets.push({ organisationId: org.id, organisationName: org.name, email });
    }
  }
  return { organisations, targets, withoutAdmin };
}

export async function mailingAudience(
  db: Database,
  organisationIds: string[] | null,
): Promise<MailingAudience> {
  const { organisations, targets, withoutAdmin } = await mailingTargets(db, organisationIds);
  return { organisations: organisations.length, recipients: targets.length, withoutAdmin };
}

/** Inscrit l'e-mail et ses destinataires, en attente d'envoi. */
export async function createMailing(
  db: Database,
  input: {
    category: Mailing['category'];
    subject: string;
    body: string;
    allClients: boolean;
    sentBy: string;
    senderName: string;
  },
  targets: Target[],
) {
  return db.transaction(async (tx) => {
    const [created] = await tx.insert(clientMailing).values(input).returning();
    await tx.insert(clientMailingRecipient).values(
      targets.map((target) => ({
        mailingId: created!.id,
        clientOrganisationId: target.organisationId,
        clientName: target.organisationName,
        email: target.email,
      })),
    );
    return created!;
  });
}

/**
 * Envoie un e-mail inscrit, un destinataire à la fois. Lancé sans être attendu par la requête :
 * un destinataire resté en attente (API arrêtée pendant l'envoi) se voit dans la console.
 */
export async function sendMailing(
  deps: { db: Database; emailSender: EmailSender; webUrl: string; log: FastifyBaseLogger },
  mailingId: string,
) {
  const { db, emailSender, log } = deps;
  const [mailing] = await db.select().from(clientMailing).where(eq(clientMailing.id, mailingId));
  if (!mailing) return;
  const pending = await db
    .select()
    .from(clientMailingRecipient)
    .where(
      and(
        eq(clientMailingRecipient.mailingId, mailingId),
        eq(clientMailingRecipient.status, 'en_attente'),
      ),
    );
  for (const recipient of pending) {
    let status: 'envoye' | 'echec' = 'envoye';
    try {
      await emailSender.send(
        announcementEmail(recipient.email, {
          subject: mailing.subject,
          body: mailing.body,
          url: deps.webUrl,
        }),
      );
    } catch (error) {
      status = 'echec';
      log.error({ err: error, mailing: mailingId }, 'Annonce non envoyée à un destinataire');
    }
    await db
      .update(clientMailingRecipient)
      .set({ status, sentAt: status === 'envoye' ? new Date() : null })
      .where(eq(clientMailingRecipient.id, recipient.id));
  }
}

async function counts(db: Database, mailingIds: string[]) {
  const rows = mailingIds.length
    ? await db
        .select({
          mailingId: clientMailingRecipient.mailingId,
          status: clientMailingRecipient.status,
          organisationId: clientMailingRecipient.clientOrganisationId,
          value: count(),
        })
        .from(clientMailingRecipient)
        .where(inArray(clientMailingRecipient.mailingId, mailingIds))
        .groupBy(
          clientMailingRecipient.mailingId,
          clientMailingRecipient.status,
          clientMailingRecipient.clientOrganisationId,
        )
    : [];
  const byMailing = new Map<
    string,
    { recipients: number; sent: number; failed: number; organisations: Set<string> }
  >();
  for (const row of rows) {
    const entry = byMailing.get(row.mailingId) ?? {
      recipients: 0,
      sent: 0,
      failed: 0,
      organisations: new Set<string>(),
    };
    entry.recipients += row.value;
    if (row.status === 'envoye') entry.sent += row.value;
    if (row.status === 'echec') entry.failed += row.value;
    entry.organisations.add(row.organisationId);
    byMailing.set(row.mailingId, entry);
  }
  return byMailing;
}

function toMailing(
  row: typeof clientMailing.$inferSelect,
  figures:
    { recipients: number; sent: number; failed: number; organisations: Set<string> } | undefined,
): Mailing {
  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    category: row.category,
    subject: row.subject,
    body: row.body,
    senderName: row.senderName,
    allClients: row.allClients,
    organisations: figures?.organisations.size ?? 0,
    recipients: figures?.recipients ?? 0,
    sent: figures?.sent ?? 0,
    failed: figures?.failed ?? 0,
  };
}

export async function listMailings(db: Database): Promise<Mailing[]> {
  const rows = await db.select().from(clientMailing).orderBy(desc(clientMailing.createdAt));
  const figures = await counts(
    db,
    rows.map((row) => row.id),
  );
  return rows.map((row) => toMailing(row, figures.get(row.id)));
}

export async function mailingDetail(db: Database, id: string): Promise<MailingDetail | null> {
  const [row] = await db.select().from(clientMailing).where(eq(clientMailing.id, id));
  if (!row) return null;
  const figures = await counts(db, [id]);
  const recipients = await db
    .select()
    .from(clientMailingRecipient)
    .where(eq(clientMailingRecipient.mailingId, id))
    .orderBy(clientMailingRecipient.clientName, clientMailingRecipient.email);
  return {
    mailing: toMailing(row, figures.get(id)),
    recipients: recipients.map((recipient) => ({
      organisationId: recipient.clientOrganisationId,
      organisationName: recipient.clientName,
      email: recipient.email,
      status: recipient.status,
      sentAt: recipient.sentAt?.toISOString() ?? null,
    })),
  };
}

/** E-mails reçus par les admins d'un client, pour sa fiche commerciale. */
export async function clientMailings(
  db: Database,
  organisationId: string,
): Promise<ClientMailing[]> {
  const rows = await db
    .select({
      id: clientMailing.id,
      createdAt: clientMailing.createdAt,
      category: clientMailing.category,
      subject: clientMailing.subject,
      email: clientMailingRecipient.email,
      status: clientMailingRecipient.status,
    })
    .from(clientMailingRecipient)
    .innerJoin(clientMailing, eq(clientMailing.id, clientMailingRecipient.mailingId))
    .where(eq(clientMailingRecipient.clientOrganisationId, organisationId))
    .orderBy(desc(clientMailing.createdAt), clientMailingRecipient.email);
  const mailings = new Map<string, ClientMailing>();
  for (const row of rows) {
    const entry = mailings.get(row.id) ?? {
      id: row.id,
      createdAt: row.createdAt.toISOString(),
      category: row.category,
      subject: row.subject,
      recipients: [],
    };
    entry.recipients.push({ email: row.email, status: row.status });
    mailings.set(row.id, entry);
  }
  return [...mailings.values()];
}
