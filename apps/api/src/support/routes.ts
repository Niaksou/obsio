import {
  consoleSupportReplySchema,
  consoleSupportTicketDetailSchema,
  consoleSupportTicketSchema,
  consoleStaffMemberSchema,
  consoleSupportUpdateSchema,
  presignedPostSchema,
  supportMessageCreateSchema,
  supportTicketCreateSchema,
  supportTicketDetailSchema,
  supportTicketSchema,
  supportUploadRequestSchema,
  type SupportAttachmentInput,
} from '@obsio/shared';
import { eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FileScanner } from '../antivirus.js';
import { z } from 'zod';
import type { Guards } from '../auth/guards.js';
import type { ApiConfig } from '../config.js';
import { audit } from '../console/staff.js';
import { withOrganisation, type Database } from '../db/client.js';
import { supportTicket } from '../db/schema/index.js';
import type { EmailSender } from '../email/sender.js';
import { QUOTAS, type Quotas } from '../quotas.js';
import type { Storage } from '../storage.js';
import { AttachmentError, attachmentUpload, verifyAttachments } from './attachments.js';
import type { PushQueue } from '../push/push.js';
import { notifyAssignee, notifyAuthor, notifyStaff } from './notify.js';
import {
  addMessage,
  cleanUserAgent,
  consoleTicket,
  consoleTickets,
  createTicket,
  findVisibleTicket,
  listTickets,
  staffMembers,
  statusDates,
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
  storage: Storage;
  scanner: FileScanner;
  push: PushQueue;
}> = async (app, { db, guards, config, emailSender, quotas, storage, scanner, push }) => {
  const { requireOrganisation, requireStaff } = guards;
  const open = { collaborator: true, readOnlyLicence: true };

  const viewerOf = (request: FastifyRequest): Viewer => ({
    userId: request.user!.id,
    seesAll: request.organisation!.role === 'admin',
  });
  const badRequest = { 400: messageSchema };

  /**
   * Pièces jointes vérifiées, ou null après avoir répondu 400 (fichier inconnu, déjà joint,
   * illisible). Un fichier infecté lève InfectedFile, traité par le gestionnaire d'erreurs.
   */
  async function checked(
    reply: FastifyReply,
    organisationId: string,
    inputs: SupportAttachmentInput[],
  ) {
    try {
      return await verifyAttachments({ storage, scanner }, db, organisationId, inputs);
    } catch (error) {
      if (!(error instanceof AttachmentError)) throw error;
      await reply.code(400).send({ message: error.message });
      return null;
    }
  }

  const notifyDeps = (request: FastifyRequest) => ({
    db,
    config,
    emailSender,
    push,
    log: request.log,
  });

  app.post(
    '/api/support/uploads',
    {
      preHandler: requireOrganisation,
      config: open,
      schema: { body: supportUploadRequestSchema, response: { 200: presignedPostSchema } },
    },
    async (request) => {
      await quotas.consume(QUOTAS.supportUploads, request.organisation!.id);
      return attachmentUpload(storage, request.organisation!.id, request.body);
    },
  );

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
      schema: {
        body: supportTicketCreateSchema,
        response: { 201: supportTicketDetailSchema, ...badRequest },
      },
    },
    async (request, reply) => {
      const org = request.organisation!;
      const author = request.user!;
      const attachments = await checked(reply, org.id, request.body.attachments);
      if (!attachments) return reply;
      await quotas.consume(QUOTAS.support, org.id);
      const detail = await withOrganisation(db, org.id, async (tx) => {
        const created = await createTicket(tx, {
          ...request.body,
          attachments,
          organisationId: org.id,
          authorId: author.id,
          userAgent: cleanUserAgent(request.headers['user-agent']),
        });
        return (await ticketDetail(tx, storage, viewerOf(request), created.id))!;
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
        ticketDetail(tx, storage, viewerOf(request), request.params.id),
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
        response: { 201: supportTicketDetailSchema, ...notFound, ...badRequest },
      },
    },
    async (request, reply) => {
      const org = request.organisation!;
      const viewer = viewerOf(request);
      const found = await withOrganisation(db, org.id, (tx) =>
        findVisibleTicket(tx, viewer, request.params.id),
      );
      if (!found) return reply.code(404).send({ message: 'Demande introuvable' });
      const attachments = await checked(reply, org.id, request.body.attachments);
      if (!attachments) return reply;
      await quotas.consume(QUOTAS.support, org.id);
      const detail = await withOrganisation(db, org.id, async (tx) => {
        await addMessage(tx, found, {
          authorId: viewer.userId,
          side: 'client',
          body: request.body.body,
          attachments,
        });
        return (await ticketDetail(tx, storage, viewer, found.id))!;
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
      schema: {
        querystring: z.object({ q: z.string().trim().max(200).optional() }),
        response: { 200: z.array(consoleSupportTicketSchema) },
      },
    },
    async (request) => consoleTickets(db, request.query.q || undefined),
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
      const detail = await consoleTicket(db, storage, organisationId, id);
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
    '/api/console/support/:organisationId/uploads',
    {
      preHandler: requireStaff,
      schema: {
        params: z.object({ organisationId: z.uuid() }),
        body: supportUploadRequestSchema,
        response: { 200: presignedPostSchema, ...notFound },
      },
    },
    async (request, reply) => {
      const { organisationId } = request.params;
      const org = await db.query.organisation.findFirst({
        where: (o, { eq: is }) => is(o.id, organisationId),
      });
      if (!org) return reply.code(404).send({ message: 'Client introuvable' });
      return attachmentUpload(storage, organisationId, request.body);
    },
  );

  app.post(
    '/api/console/support/:organisationId/:id/messages',
    {
      preHandler: requireStaff,
      schema: {
        params: ticketParams,
        body: consoleSupportReplySchema,
        response: { 201: consoleSupportTicketDetailSchema, ...notFound, ...badRequest },
      },
    },
    async (request, reply) => {
      const { organisationId, id } = request.params;
      const found = await staffTicket(organisationId, id);
      if (!found) return reply.code(404).send({ message: 'Demande introuvable' });
      const { body, status } = request.body;
      const attachments = await checked(reply, organisationId, request.body.attachments);
      if (!attachments) return reply;
      const updated = await withOrganisation(db, organisationId, (tx) =>
        addMessage(tx, found, {
          authorId: request.user!.id,
          side: 'equipe',
          body,
          attachments,
          status,
        }),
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
      return reply.code(201).send((await consoleTicket(db, storage, organisationId, id))!);
    },
  );

  app.get(
    '/api/console/staff',
    { preHandler: requireStaff, schema: { response: { 200: z.array(consoleStaffMemberSchema) } } },
    async () => staffMembers(db),
  );

  app.patch(
    '/api/console/support/:organisationId/:id',
    {
      preHandler: requireStaff,
      schema: {
        params: ticketParams,
        body: consoleSupportUpdateSchema,
        response: { 200: consoleSupportTicketDetailSchema, 400: messageSchema, ...notFound },
      },
    },
    async (request, reply) => {
      const { organisationId, id } = request.params;
      const before = await consoleTicket(db, storage, organisationId, id);
      if (!before) return reply.code(404).send({ message: 'Demande introuvable' });
      const { status, priority, assigneeId } = request.body;
      const ticket = before.ticket;

      const team = await staffMembers(db);
      const newAssignee =
        assigneeId === undefined ? undefined : (team.find((m) => m.id === assigneeId) ?? null);
      if (assigneeId && !newAssignee) {
        return reply.code(400).send({ message: 'Ce compte ne fait pas partie de l’équipe Obsio' });
      }

      // Journal : ce qui change, avant → après.
      const changes: Record<string, unknown> = {};
      if (status && status !== ticket.status) {
        changes.etat = { avant: ticket.status, apres: status };
      }
      if (priority && priority !== ticket.priority) {
        changes.priorite = { avant: ticket.priority, apres: priority };
      }
      if (newAssignee !== undefined && newAssignee?.id !== ticket.assignee?.id) {
        changes.responsable = {
          avant: ticket.assignee?.name ?? null,
          apres: newAssignee?.name ?? null,
        };
      }
      if (Object.keys(changes).length === 0) return before;

      await withOrganisation(db, organisationId, (tx) =>
        tx
          .update(supportTicket)
          .set({
            ...(changes.etat && status ? { status, ...statusDates(status) } : {}),
            ...(changes.priorite ? { priority } : {}),
            ...(changes.responsable ? { assigneeId: newAssignee?.id ?? null } : {}),
          })
          .where(eq(supportTicket.id, id)),
      );
      await audit(db, {
        actorId: request.user!.id,
        action: 'support.modifiee',
        organisationId,
        details: { demande: id, ...changes },
      });
      if (changes.responsable && newAssignee && newAssignee.id !== request.user!.id) {
        await notifyAssignee(notifyDeps(request), ticket, {
          assigneeId: newAssignee.id,
          actorName: request.user!.name,
          organisationName: ticket.organisationName,
        });
      }
      return (await consoleTicket(db, storage, organisationId, id))!;
    },
  );
};
