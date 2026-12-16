import {
  consoleSupportTicketSchema,
  consoleSupportUpdateSchema,
  supportTicketCreateSchema,
  supportTicketSchema,
} from '@obsio/shared';
import { and, eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Guards } from '../auth/guards.js';
import type { ApiConfig } from '../config.js';
import { audit } from '../console/staff.js';
import { withOrganisation, type Database } from '../db/client.js';
import { member, supportTicket, user } from '../db/schema/index.js';
import type { EmailSender } from '../email/sender.js';
import { supportReplyEmail } from '../email/templates.js';
import { QUOTAS, type Quotas } from '../quotas.js';
import {
  clientTicket,
  cleanUserAgent,
  consoleTicket,
  consoleTickets,
  createTicket,
  listTickets,
  notifyStaff,
} from './tickets.js';

const messageSchema = z.object({ message: z.string() });

// Support : les membres écrivent (collaborateurs compris, et même avec une licence en lecture
// seule : c'est alors qu'ils en ont le plus besoin) ; l'équipe Obsio lit et répond dans la
// console.

export const supportRoutes: FastifyPluginAsyncZod<{
  db: Database;
  guards: Guards;
  config: ApiConfig;
  emailSender: EmailSender;
  quotas: Quotas;
}> = async (app, { db, guards, config, emailSender, quotas }) => {
  const { requireOrganisation, requireStaff } = guards;
  const open = { collaborator: true, readOnlyLicence: true };

  app.get(
    '/api/support/tickets',
    {
      preHandler: requireOrganisation,
      config: open,
      schema: { response: { 200: z.array(supportTicketSchema) } },
    },
    async (request) => {
      const { id, role } = request.organisation!;
      return withOrganisation(db, id, (tx) =>
        listTickets(tx, { userId: request.user!.id, seesAll: role === 'admin' }),
      );
    },
  );

  app.post(
    '/api/support/tickets',
    {
      preHandler: requireOrganisation,
      config: open,
      schema: { body: supportTicketCreateSchema, response: { 201: supportTicketSchema } },
    },
    async (request, reply) => {
      const org = request.organisation!;
      const author = request.user!;
      await quotas.consume(QUOTAS.support, org.id);
      const created = await withOrganisation(db, org.id, (tx) =>
        createTicket(tx, {
          ...request.body,
          organisationId: org.id,
          authorId: author.id,
          userAgent: cleanUserAgent(request.headers['user-agent']),
        }),
      );
      // La demande est enregistrée : un e-mail qui échoue ne doit pas la faire renvoyer.
      try {
        await notifyStaff({ db, config, emailSender }, created, {
          organisationName: org.name,
          authorName: author.name,
        });
      } catch (error) {
        request.log.error({ err: error }, 'Alerte de support non envoyée');
      }
      return reply.code(201).send(clientTicket(created, author.name, author.id));
    },
  );

  // --- Console Obsio

  const ticketParams = z.object({ organisationId: z.uuid(), id: z.uuid() });

  app.get(
    '/api/console/support',
    {
      preHandler: requireStaff,
      schema: { response: { 200: z.array(consoleSupportTicketSchema) } },
    },
    async () => consoleTickets(db),
  );

  app.get(
    '/api/console/support/:organisationId/:id',
    {
      preHandler: requireStaff,
      schema: {
        params: ticketParams,
        response: { 200: consoleSupportTicketSchema, 404: messageSchema },
      },
    },
    async (request, reply) => {
      const { organisationId, id } = request.params;
      const ticket = await consoleTicket(db, organisationId, id);
      return ticket ?? reply.code(404).send({ message: 'Demande introuvable' });
    },
  );

  app.patch(
    '/api/console/support/:organisationId/:id',
    {
      preHandler: requireStaff,
      schema: {
        params: ticketParams,
        body: consoleSupportUpdateSchema,
        response: { 200: consoleSupportTicketSchema, 404: messageSchema },
      },
    },
    async (request, reply) => {
      const { organisationId, id } = request.params;
      const { status, reply: answer } = request.body;
      const before = await consoleTicket(db, organisationId, id);
      if (!before) return reply.code(404).send({ message: 'Demande introuvable' });

      await withOrganisation(db, organisationId, (tx) =>
        tx
          .update(supportTicket)
          .set({
            ...(status && { status }),
            ...(answer && { reply: answer, repliedAt: new Date(), repliedBy: request.user!.id }),
          })
          .where(eq(supportTicket.id, id)),
      );

      // Journal : ce qui a changé, jamais le texte de la demande ni de la réponse.
      const details: Record<string, unknown> = { demande: id };
      if (status && status !== before.status)
        details.etat = { avant: before.status, apres: status };
      if (answer) details.reponse = before.reply ? 'modifiee' : 'ajoutee';
      await audit(db, {
        actorId: request.user!.id,
        action: answer ? 'support.repondu' : 'support.etat',
        organisationId,
        details,
      });

      if (answer && answer !== before.reply) {
        // L'auteur n'est prévenu que s'il fait encore partie de l'organisation.
        const [author] = await withOrganisation(db, organisationId, (tx) =>
          tx
            .select({ email: user.email })
            .from(supportTicket)
            .innerJoin(user, eq(user.id, supportTicket.authorId))
            .innerJoin(
              member,
              and(eq(member.userId, user.id), eq(member.organisationId, organisationId)),
            )
            .where(eq(supportTicket.id, id)),
        );
        if (author) {
          try {
            await emailSender.send(
              supportReplyEmail(author.email, {
                subject: before.subject,
                reply: answer,
                url: `${config.WEB_URL}/support`,
              }),
            );
          } catch (error) {
            request.log.error({ err: error }, 'Réponse du support non envoyée par e-mail');
          }
        }
      }
      return (await consoleTicket(db, organisationId, id))!;
    },
  );
};
