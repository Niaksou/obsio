import {
  consoleSupportReplySchema,
  consoleSupportTicketDetailSchema,
  consoleSupportTicketSchema,
  consoleSupportUpdateSchema,
  supportMessageCreateSchema,
  supportTicketCreateSchema,
  supportTicketDetailSchema,
  supportTicketSchema,
} from '@obsio/shared';
import { eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Guards } from '../auth/guards.js';
import type { ApiConfig } from '../config.js';
import { audit } from '../console/staff.js';
import { withOrganisation, type Database } from '../db/client.js';
import { supportTicket } from '../db/schema/index.js';
import type { EmailSender } from '../email/sender.js';
import { QUOTAS, type Quotas } from '../quotas.js';
import { notifyAuthor, notifyStaff } from './notify.js';
import {
  addMessage,
  cleanUserAgent,
  consoleTicket,
  consoleTickets,
  createTicket,
  findVisibleTicket,
  listTickets,
  ticketDetail,
  type Viewer,
} from './tickets.js';

const messageSchema = z.object({ message: z.string() });
const notFound = { 404: messageSchema };

// Support : les membres écrivent (collaborateurs compris, et même avec une licence en lecture
// seule : c'est alors qu'ils en ont le plus besoin) ; l'équipe Obsio lit et répond dans la
// console. Un fil de messages par demande.

export const supportRoutes: FastifyPluginAsyncZod<{
  db: Database;
  guards: Guards;
  config: ApiConfig;
  emailSender: EmailSender;
  quotas: Quotas;
}> = async (app, { db, guards, config, emailSender, quotas }) => {
  const { requireOrganisation, requireStaff } = guards;
  const open = { collaborator: true, readOnlyLicence: true };

  const viewerOf = (request: FastifyRequest): Viewer => ({
    userId: request.user!.id,
    seesAll: request.organisation!.role === 'admin',
  });
  const notifyDeps = (request: FastifyRequest) => ({
    db,
    config,
    emailSender,
    log: request.log,
  });

  app.get(
    '/api/support/tickets',
    {
      preHandler: requireOrganisation,
      config: open,
      schema: { response: { 200: z.array(supportTicketSchema) } },
    },
    async (request) =>
      withOrganisation(db, request.organisation!.id, (tx) => listTickets(tx, viewerOf(request))),
  );

  app.post(
    '/api/support/tickets',
    {
      preHandler: requireOrganisation,
      config: open,
      schema: { body: supportTicketCreateSchema, response: { 201: supportTicketDetailSchema } },
    },
    async (request, reply) => {
      const org = request.organisation!;
      const author = request.user!;
      await quotas.consume(QUOTAS.support, org.id);
      const detail = await withOrganisation(db, org.id, async (tx) => {
        const created = await createTicket(tx, {
          ...request.body,
          organisationId: org.id,
          authorId: author.id,
          userAgent: cleanUserAgent(request.headers['user-agent']),
        });
        return (await ticketDetail(tx, viewerOf(request), created.id))!;
      });
      await notifyStaff(
        notifyDeps(request),
        { ...detail.ticket, organisationId: org.id, authorId: author.id },
        { organisationName: org.name, authorName: author.name, followUp: false },
      );
      return reply.code(201).send(detail);
    },
  );

  app.get(
    '/api/support/tickets/:id',
    {
      preHandler: requireOrganisation,
      config: open,
      schema: {
        params: z.object({ id: z.uuid() }),
        response: { 200: supportTicketDetailSchema, ...notFound },
      },
    },
    async (request, reply) => {
      const detail = await withOrganisation(db, request.organisation!.id, (tx) =>
        ticketDetail(tx, viewerOf(request), request.params.id),
      );
      return detail ?? reply.code(404).send({ message: 'Demande introuvable' });
    },
  );

  app.post(
    '/api/support/tickets/:id/messages',
    {
      preHandler: requireOrganisation,
      config: open,
      schema: {
        params: z.object({ id: z.uuid() }),
        body: supportMessageCreateSchema,
        response: { 201: supportTicketDetailSchema, ...notFound },
      },
    },
    async (request, reply) => {
      const org = request.organisation!;
      const viewer = viewerOf(request);
      const found = await withOrganisation(db, org.id, (tx) =>
        findVisibleTicket(tx, viewer, request.params.id),
      );
      if (!found) return reply.code(404).send({ message: 'Demande introuvable' });
      await quotas.consume(QUOTAS.support, org.id);
      const detail = await withOrganisation(db, org.id, async (tx) => {
        await addMessage(tx, found, {
          authorId: viewer.userId,
          side: 'client',
          body: request.body.body,
        });
        return (await ticketDetail(tx, viewer, found.id))!;
      });
      await notifyStaff(notifyDeps(request), found, {
        organisationName: org.name,
        authorName: request.user!.name,
        followUp: true,
      });
      return reply.code(201).send(detail);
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
        response: { 200: consoleSupportTicketDetailSchema, ...notFound },
      },
    },
    async (request, reply) => {
      const { organisationId, id } = request.params;
      const detail = await consoleTicket(db, organisationId, id);
      return detail ?? reply.code(404).send({ message: 'Demande introuvable' });
    },
  );

  /** Demande d'un client, lue sous sa RLS (aucune ligne pour un autre client). */
  async function staffTicket(organisationId: string, id: string) {
    const [row] = await withOrganisation(db, organisationId, (tx) =>
      tx.select().from(supportTicket).where(eq(supportTicket.id, id)),
    );
    return row ?? null;
  }

  app.post(
    '/api/console/support/:organisationId/:id/messages',
    {
      preHandler: requireStaff,
      schema: {
        params: ticketParams,
        body: consoleSupportReplySchema,
        response: { 201: consoleSupportTicketDetailSchema, ...notFound },
      },
    },
    async (request, reply) => {
      const { organisationId, id } = request.params;
      const found = await staffTicket(organisationId, id);
      if (!found) return reply.code(404).send({ message: 'Demande introuvable' });
      const { body, status } = request.body;
      const updated = await withOrganisation(db, organisationId, (tx) =>
        addMessage(tx, found, { authorId: request.user!.id, side: 'equipe', body, status }),
      );
      // Journal : le fait d'avoir répondu et l'état, jamais le texte.
      await audit(db, {
        actorId: request.user!.id,
        action: 'support.repondu',
        organisationId,
        details: {
          demande: id,
          ...(updated.status !== found.status && {
            etat: { avant: found.status, apres: updated.status },
          }),
        },
      });
      await notifyAuthor(notifyDeps(request), found, { authorName: request.user!.name, body });
      return reply.code(201).send((await consoleTicket(db, organisationId, id))!);
    },
  );

  app.patch(
    '/api/console/support/:organisationId/:id',
    {
      preHandler: requireStaff,
      schema: {
        params: ticketParams,
        body: consoleSupportUpdateSchema,
        response: { 200: consoleSupportTicketDetailSchema, ...notFound },
      },
    },
    async (request, reply) => {
      const { organisationId, id } = request.params;
      const found = await staffTicket(organisationId, id);
      if (!found) return reply.code(404).send({ message: 'Demande introuvable' });
      const { status } = request.body;
      if (status !== found.status) {
        await withOrganisation(db, organisationId, (tx) =>
          tx.update(supportTicket).set({ status }).where(eq(supportTicket.id, id)),
        );
        await audit(db, {
          actorId: request.user!.id,
          action: 'support.etat',
          organisationId,
          details: { demande: id, etat: { avant: found.status, apres: status } },
        });
      }
      return (await consoleTicket(db, organisationId, id))!;
    },
  );
};
