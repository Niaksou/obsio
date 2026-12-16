import {
  appBannerSchema,
  bannerInputSchema,
  consoleBannerSchema,
  mailingAudienceSchema,
  mailingDetailSchema,
  mailingInputSchema,
  mailingSchema,
} from '@obsio/shared';
import { eq, inArray } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Guards } from '../auth/guards.js';
import type { ApiConfig } from '../config.js';
import { audit } from '../console/staff.js';
import type { Database } from '../db/client.js';
import { announcementBanner, organisation } from '../db/schema/index.js';
import { activeBanners, listBanners, toConsoleBanner } from './banners.js';
import type { EmailSender } from '../email/sender.js';
import { announcementEmail } from '../email/templates.js';
import {
  createMailing,
  listMailings,
  mailingAudience,
  mailingDetail,
  mailingTargets,
  sendMailing,
} from './mailings.js';

// Annonces de la console : e-mails aux admins des clients et bandeau dans l'application.
// Écriture par l'équipe Obsio seulement ; le bandeau en cours est lu par tout membre.

const messageSchema = z.object({ message: z.string() });

export const announcementRoutes: FastifyPluginAsyncZod<{
  db: Database;
  guards: Guards;
  config: ApiConfig;
  emailSender: EmailSender;
}> = async (app, { db, guards, config, emailSender }) => {
  const { requireOrganisation, requireStaff } = guards;

  app.get(
    '/api/console/emails',
    { preHandler: requireStaff, schema: { response: { 200: z.array(mailingSchema) } } },
    async () => listMailings(db),
  );

  app.get(
    '/api/console/emails/:id',
    {
      preHandler: requireStaff,
      schema: {
        params: z.object({ id: z.uuid() }),
        response: { 200: mailingDetailSchema, 404: messageSchema },
      },
    },
    async (request, reply) => {
      const detail = await mailingDetail(db, request.params.id);
      return detail ?? reply.code(404).send({ message: 'E-mail introuvable' });
    },
  );

  app.post(
    '/api/console/emails/destinataires',
    {
      preHandler: requireStaff,
      schema: {
        body: mailingInputSchema.pick({ organisationIds: true }),
        response: { 200: mailingAudienceSchema },
      },
    },
    async (request) => mailingAudience(db, request.body.organisationIds),
  );

  // Essai : le message part au seul membre de l'équipe qui l'écrit, sans rien inscrire.
  app.post(
    '/api/console/emails/essai',
    { preHandler: requireStaff, schema: { body: mailingInputSchema, response: { 204: z.null() } } },
    async (request, reply) => {
      await emailSender.send(
        announcementEmail(request.user!.email, {
          subject: `[Essai] ${request.body.subject}`,
          body: request.body.body,
          url: config.WEB_URL,
        }),
      );
      return reply.code(204).send(null);
    },
  );

  app.post(
    '/api/console/emails',
    {
      preHandler: requireStaff,
      schema: {
        body: mailingInputSchema,
        response: { 201: mailingSchema, 400: messageSchema },
      },
    },
    async (request, reply) => {
      const { category, subject, body, organisationIds } = request.body;
      const { targets } = await mailingTargets(db, organisationIds);
      if (targets.length === 0) {
        return reply.code(400).send({ message: 'Aucun admin à prévenir chez ces clients' });
      }
      const created = await createMailing(
        db,
        {
          category,
          subject,
          body,
          allClients: organisationIds === null,
          sentBy: request.user!.id,
          senderName: request.user!.name,
        },
        targets,
      );
      await audit(db, {
        actorId: request.user!.id,
        action: 'clients.email.envoye',
        details: {
          email: created.id,
          categorie: category,
          clients: new Set(targets.map((t) => t.organisationId)).size,
          destinataires: targets.length,
        },
      });
      // L'envoi continue après la réponse ; son avancement se lit dans la liste.
      void sendMailing(
        { db, emailSender, webUrl: config.WEB_URL, log: request.log },
        created.id,
      ).catch((error: unknown) => request.log.error({ err: error }, 'Envoi des annonces arrêté'));
      const [mailing] = (await listMailings(db)).filter((m) => m.id === created.id);
      return reply.code(201).send(mailing!);
    },
  );

  // --- Bandeau dans l'application

  app.get(
    '/api/console/bandeaux',
    { preHandler: requireStaff, schema: { response: { 200: z.array(consoleBannerSchema) } } },
    async () => listBanners(db),
  );

  app.post(
    '/api/console/bandeaux',
    {
      preHandler: requireStaff,
      schema: {
        body: bannerInputSchema,
        response: { 201: consoleBannerSchema, 400: messageSchema },
      },
    },
    async (request, reply) => {
      const { message, level, startsAt, endsAt, organisationIds } = request.body;
      if (organisationIds) {
        const known = await db
          .select({ id: organisation.id })
          .from(organisation)
          .where(inArray(organisation.id, organisationIds));
        if (known.length !== new Set(organisationIds).size) {
          return reply.code(400).send({ message: 'Client inconnu' });
        }
      }
      const [created] = await db
        .insert(announcementBanner)
        .values({
          message,
          level,
          startsAt: new Date(startsAt),
          endsAt: new Date(endsAt),
          clientOrganisationIds: organisationIds ? [...new Set(organisationIds)] : null,
          authorId: request.user!.id,
          authorName: request.user!.name,
        })
        .returning();
      await audit(db, {
        actorId: request.user!.id,
        action: 'bandeau.cree',
        details: {
          bandeau: created!.id,
          debut: startsAt,
          fin: endsAt,
          clients: organisationIds ? organisationIds.length : 'tous',
        },
      });
      return reply.code(201).send(toConsoleBanner(created!));
    },
  );

  app.post(
    '/api/console/bandeaux/:id/retrait',
    {
      preHandler: requireStaff,
      schema: {
        params: z.object({ id: z.uuid() }),
        response: { 200: consoleBannerSchema, 404: messageSchema },
      },
    },
    async (request, reply) => {
      const [withdrawn] = await db
        .update(announcementBanner)
        .set({ withdrawnAt: new Date() })
        .where(eq(announcementBanner.id, request.params.id))
        .returning();
      if (!withdrawn) return reply.code(404).send({ message: 'Bandeau introuvable' });
      await audit(db, {
        actorId: request.user!.id,
        action: 'bandeau.retire',
        details: { bandeau: withdrawn.id },
      });
      return toConsoleBanner(withdrawn);
    },
  );

  // Bandeaux en cours pour le membre connecté : tout membre, même en lecture seule.
  app.get(
    '/api/bandeaux',
    {
      preHandler: requireOrganisation,
      config: { collaborator: true, readOnlyLicence: true },
      schema: { response: { 200: z.array(appBannerSchema) } },
    },
    async (request) => activeBanners(db, request.organisation!.id),
  );
};
