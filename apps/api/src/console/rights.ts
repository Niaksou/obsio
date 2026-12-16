import { twoFactorResetSchema } from '@obsio/shared';
import { and, eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { PassThrough } from 'node:stream';
import { z } from 'zod';
import type { Guards } from '../auth/guards.js';
import { resetTwoFactor } from '../auth/reset-two-factor.js';
import type { ApiConfig } from '../config.js';
import type { Database } from '../db/client.js';
import { member, organisation, user } from '../db/schema/index.js';
import type { EmailSender } from '../email/sender.js';
import { twoFactorResetEmail } from '../email/templates.js';
import { exportOrganisation } from '../organisations/export.js';
import type { Storage } from '../storage.js';
import { audit } from './staff.js';

// Demandes d'un client traitées depuis la console, comme pnpm org:export et
// pnpm user:reset-2fa : clé d'accès utilisée il y a moins de 5 minutes, inscrites au journal.
// La suppression d'une organisation reste en ligne de commande.

const messageSchema = z.object({ message: z.string() });

export const rightsRoutes: FastifyPluginAsyncZod<{
  db: Database;
  guards: Guards;
  config: ApiConfig;
  storage: Storage;
  emailSender: EmailSender;
}> = async (app, { db, guards, config, storage, emailSender }) => {
  const { requireRecentKey } = guards;

  // Archive ZIP du client (droit d'accès et de portabilité), envoyée au fil de sa création.
  app.get(
    '/api/console/clients/:id/export',
    {
      preHandler: requireRecentKey,
      schema: { params: z.object({ id: z.uuid() }) },
    },
    async (request, reply) => {
      const [found] = await db
        .select()
        .from(organisation)
        .where(eq(organisation.id, request.params.id));
      if (!found) return reply.code(404).send({ message: 'Client introuvable' });
      await audit(db, {
        actorId: request.user!.id,
        action: 'client.export',
        organisationId: found.id,
        details: {},
      });
      const day = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
      const stream = new PassThrough();
      exportOrganisation({ db, storage }, found, stream)
        .then(() => stream.end())
        .catch((error: unknown) => {
          request.log.error({ err: error, organisation: found.id }, 'Export interrompu');
          // Archive incomplète : la coupure se voit au téléchargement, jamais un ZIP tronqué valide.
          stream.destroy(error instanceof Error ? error : new Error('Export interrompu'));
        });
      return reply
        .type('application/zip')
        .header('Cache-Control', 'no-store')
        .header(
          'Content-Disposition',
          `attachment; filename="obsio-export-${found.slug}-${day}.zip"`,
        )
        .send(stream);
    },
  );

  // Double authentification perdue (téléphone et codes de secours) : l'éditeur a vérifié
  // l'identité auprès de l'admin du client, par un autre canal que l'e-mail.
  app.post(
    '/api/console/clients/:id/double-authentification',
    {
      preHandler: requireRecentKey,
      schema: {
        params: z.object({ id: z.uuid() }),
        body: twoFactorResetSchema,
        response: { 200: z.object({ name: z.string() }), 404: messageSchema },
      },
    },
    async (request, reply) => {
      const [target] = await db
        .select({ id: user.id })
        .from(member)
        .innerJoin(user, eq(user.id, member.userId))
        .where(
          and(eq(member.organisationId, request.params.id), eq(user.email, request.body.email)),
        );
      if (!target) {
        return reply.code(404).send({ message: 'Aucun membre de ce client avec cette adresse' });
      }
      const reset = await resetTwoFactor(db, request.body.email);
      if (!reset) return reply.code(404).send({ message: 'Compte introuvable' });
      await audit(db, {
        actorId: request.user!.id,
        action: 'client.double_authentification',
        organisationId: request.params.id,
        details: { utilisateur: reset.id },
      });
      await emailSender
        .send(twoFactorResetEmail(request.body.email, { name: reset.name, url: config.WEB_URL }))
        .catch((error: unknown) =>
          request.log.error({ err: error }, 'Avis de réinitialisation non envoyé'),
        );
      return { name: reset.name };
    },
  );
};
