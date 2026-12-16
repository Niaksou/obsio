import { SUPPORT_KIND_LABELS } from '@obsio/shared';
import { and, eq } from 'drizzle-orm';
import type { PushQueue } from '../push/push.js';
import type { FastifyBaseLogger } from 'fastify';
import type { ApiConfig } from '../config.js';
import { withOrganisation, type Database } from '../db/client.js';
import type { supportTicket } from '../db/schema/index.js';
import { member, staffMember, user } from '../db/schema/index.js';
import type { EmailSender } from '../email/sender.js';
import { supportAssignedEmail, supportReplyEmail, supportTicketEmail } from '../email/templates.js';

// E-mails du support. Envoyés après l'enregistrement : un échec est journalisé sans annuler le
// message, qui reste visible dans le fil.

export interface NotifyDeps {
  db: Database;
  config: ApiConfig;
  emailSender: EmailSender;
  push: PushQueue;
  log: FastifyBaseLogger;
}

type Ticket = Pick<
  typeof supportTicket.$inferSelect,
  'id' | 'organisationId' | 'kind' | 'subject' | 'authorId'
> & { assigneeId?: string | null };

const consoleUrl = (deps: NotifyDeps, ticket: Pick<Ticket, 'id' | 'organisationId'>) =>
  `${deps.config.WEB_URL}/console/support/${ticket.organisationId}/${ticket.id}`;

/**
 * Prévient l'équipe Obsio, sans le contenu du message : la personne qui suit la demande si elle
 * en a une, sinon toute l'équipe.
 */
export async function notifyStaff(
  deps: NotifyDeps,
  ticket: Ticket,
  data: { organisationName: string; authorName: string; followUp: boolean },
) {
  try {
    const staff = await deps.db
      .select({ email: user.email })
      .from(staffMember)
      .innerJoin(user, eq(user.id, staffMember.userId))
      .where(ticket.assigneeId ? eq(staffMember.userId, ticket.assigneeId) : undefined);
    const url = consoleUrl(deps, ticket);
    for (const { email } of staff) {
      await deps.emailSender.send(
        supportTicketEmail(email, {
          ...data,
          kindLabel: SUPPORT_KIND_LABELS[ticket.kind],
          subject: ticket.subject,
          url,
        }),
      );
    }
  } catch (error) {
    deps.log.error({ err: error }, 'Alerte de support non envoyée');
  }
}

/** Envoie le message de l'équipe à l'auteur, s'il fait encore partie de l'organisation. */
export async function notifyAuthor(
  deps: NotifyDeps,
  ticket: Ticket,
  message: { authorName: string; body: string },
) {
  try {
    const [author] = await withOrganisation(deps.db, ticket.organisationId, (tx) =>
      tx
        .select({ email: user.email })
        .from(user)
        .innerJoin(
          member,
          and(eq(member.userId, user.id), eq(member.organisationId, ticket.organisationId)),
        )
        .where(eq(user.id, ticket.authorId)),
    );
    if (!author) return;
    // Sur le téléphone : un texte neutre, jamais la réponse (écran verrouillé). Une seule
    // notification par demande sur l'appareil.
    await deps.push
      .enqueue({
        userId: ticket.authorId,
        title: 'Obsio',
        body: 'Obsio a répondu à votre demande',
        url: `/support/${ticket.id}`,
        tag: `support-${ticket.id}`,
      })
      .catch((error: unknown) =>
        deps.log.error({ err: error }, 'Réponse du support non notifiée sur le téléphone'),
      );
    await deps.emailSender.send(
      supportReplyEmail(author.email, {
        subject: ticket.subject,
        authorName: message.authorName,
        body: message.body,
        url: `${deps.config.WEB_URL}/support/${ticket.id}`,
      }),
    );
  } catch (error) {
    deps.log.error({ err: error }, 'Réponse du support non envoyée par e-mail');
  }
}

/** Prévient le membre de l'équipe à qui la demande vient d'être confiée. */
export async function notifyAssignee(
  deps: NotifyDeps,
  ticket: Pick<Ticket, 'id' | 'organisationId' | 'subject'>,
  data: { assigneeId: string; actorName: string; organisationName: string },
) {
  try {
    const [assignee] = await deps.db
      .select({ email: user.email })
      .from(staffMember)
      .innerJoin(user, eq(user.id, staffMember.userId))
      .where(eq(staffMember.userId, data.assigneeId));
    if (!assignee) return;
    await deps.emailSender.send(
      supportAssignedEmail(assignee.email, {
        actorName: data.actorName,
        organisationName: data.organisationName,
        subject: ticket.subject,
        url: consoleUrl(deps, ticket),
      }),
    );
  } catch (error) {
    deps.log.error({ err: error }, 'Assignation de support non envoyée par e-mail');
  }
}
