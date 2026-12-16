import {
  clientAccountSchema,
  clientContactInputSchema,
  clientContractInputSchema,
  clientInvoiceInputSchema,
  clientNoteInputSchema,
  ORDER_FORM_MAX_BYTES,
  orderFormUploadSchema,
  presignedPostSchema,
} from '@obsio/shared';
import { eq } from 'drizzle-orm';
import type { FastifyReply } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { FileScanner } from '../antivirus.js';
import type { Guards } from '../auth/guards.js';
import { audit } from '../console/staff.js';
import type { Database } from '../db/client.js';
import {
  clientContact,
  clientContract,
  clientInvoice,
  clientNote,
  organisation,
} from '../db/schema/index.js';
import type { Storage } from '../storage.js';
import {
  clientAccount,
  contactOf,
  contractOf,
  contractValues,
  invoiceOf,
  invoiceValues,
  OrderFormError,
  orderFormUpload,
  verifyOrderForm,
} from './account.js';

// Registre commercial de l'éditeur dans la fiche d'un client de la console : interlocuteurs,
// contrats, factures, notes internes. Équipe Obsio seulement (requireStaff) ; chaque écriture est inscrite
// dans console_audit, sans données personnelles ni texte de note.

const messageSchema = z.object({ message: z.string() });

export const accountRoutes: FastifyPluginAsyncZod<{
  db: Database;
  guards: Guards;
  storage: Storage;
  scanner: FileScanner;
}> = async (app, { db, guards, storage, scanner }) => {
  const { requireStaff } = guards;
  const base = '/api/console/clients/:id';
  const params = z.object({ id: z.uuid() });
  const itemParams = z.object({ id: z.uuid(), itemId: z.uuid() });
  const notFound = { 404: messageSchema };

  async function clientName(id: string) {
    const [row] = await db
      .select({ name: organisation.name })
      .from(organisation)
      .where(eq(organisation.id, id));
    return row?.name ?? null;
  }

  /** Nom du client, ou null après avoir répondu 404. */
  async function existing(reply: FastifyReply, id: string) {
    const name = await clientName(id);
    if (!name) await reply.code(404).send({ message: 'Client introuvable' });
    return name;
  }

  app.get(
    `${base}/compte`,
    {
      preHandler: requireStaff,
      schema: { params, response: { 200: clientAccountSchema, ...notFound } },
    },
    async (request, reply) => {
      if (!(await existing(reply, request.params.id))) return reply;
      return clientAccount(db, storage, request.params.id);
    },
  );

  // --- Interlocuteurs

  app.post(
    `${base}/interlocuteurs`,
    {
      preHandler: requireStaff,
      schema: {
        params,
        body: clientContactInputSchema,
        response: { 201: clientAccountSchema, ...notFound },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      if (!(await existing(reply, id))) return reply;
      const [created] = await db
        .insert(clientContact)
        .values({ clientOrganisationId: id, ...request.body })
        .returning({ id: clientContact.id });
      await audit(db, {
        actorId: request.user!.id,
        action: 'client.interlocuteur.ajoute',
        organisationId: id,
        details: { interlocuteur: created!.id, role: request.body.role },
      });
      return reply.code(201).send(await clientAccount(db, storage, id));
    },
  );

  app.put(
    `${base}/interlocuteurs/:itemId`,
    {
      preHandler: requireStaff,
      schema: {
        params: itemParams,
        body: clientContactInputSchema,
        response: { 200: clientAccountSchema, ...notFound },
      },
    },
    async (request, reply) => {
      const { id, itemId } = request.params;
      if (!(await contactOf(db, id, itemId))) {
        return reply.code(404).send({ message: 'Interlocuteur introuvable' });
      }
      await db.update(clientContact).set(request.body).where(eq(clientContact.id, itemId));
      await audit(db, {
        actorId: request.user!.id,
        action: 'client.interlocuteur.modifie',
        organisationId: id,
        details: { interlocuteur: itemId },
      });
      return clientAccount(db, storage, id);
    },
  );

  // Un interlocuteur peut demander l'effacement de ses coordonnées : suppression réelle.
  app.delete(
    `${base}/interlocuteurs/:itemId`,
    {
      preHandler: requireStaff,
      schema: { params: itemParams, response: { 200: clientAccountSchema, ...notFound } },
    },
    async (request, reply) => {
      const { id, itemId } = request.params;
      if (!(await contactOf(db, id, itemId))) {
        return reply.code(404).send({ message: 'Interlocuteur introuvable' });
      }
      await db.delete(clientContact).where(eq(clientContact.id, itemId));
      await audit(db, {
        actorId: request.user!.id,
        action: 'client.interlocuteur.supprime',
        organisationId: id,
        details: { interlocuteur: itemId },
      });
      return clientAccount(db, storage, id);
    },
  );

  // --- Contrats

  app.post(
    `${base}/contrats/envois`,
    {
      preHandler: requireStaff,
      schema: {
        params,
        body: orderFormUploadSchema,
        response: { 200: presignedPostSchema, ...notFound },
      },
    },
    async (request, reply) => {
      if (!(await existing(reply, request.params.id))) return reply;
      return orderFormUpload(storage, request.params.id, ORDER_FORM_MAX_BYTES);
    },
  );

  /** Bon de commande vérifié, null s'il n'y en a pas, ou undefined après avoir répondu 400. */
  async function checkedOrderForm(
    reply: FastifyReply,
    id: string,
    input: z.output<typeof clientContractInputSchema>['orderForm'],
  ) {
    if (!input) return null;
    try {
      return await verifyOrderForm({ storage, scanner }, db, id, input);
    } catch (error) {
      if (!(error instanceof OrderFormError)) throw error;
      await reply.code(400).send({ message: error.message });
      return undefined;
    }
  }

  app.post(
    `${base}/contrats`,
    {
      preHandler: requireStaff,
      schema: {
        params,
        body: clientContractInputSchema,
        response: { 201: clientAccountSchema, 400: messageSchema, ...notFound },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const name = await existing(reply, id);
      if (!name) return reply;
      const orderForm = await checkedOrderForm(reply, id, request.body.orderForm);
      if (orderForm === undefined) return reply;
      const [created] = await db
        .insert(clientContract)
        .values({
          clientOrganisationId: id,
          clientName: name,
          createdBy: request.user!.id,
          ...contractValues(request.body, orderForm),
        })
        .returning({ id: clientContract.id });
      await audit(db, {
        actorId: request.user!.id,
        action: 'client.contrat.ajoute',
        organisationId: id,
        details: {
          contrat: created!.id,
          formule: request.body.plan,
          fin: request.body.endsOn,
          bonDeCommande: !!orderForm,
        },
      });
      return reply.code(201).send(await clientAccount(db, storage, id));
    },
  );

  app.put(
    `${base}/contrats/:itemId`,
    {
      preHandler: requireStaff,
      schema: {
        params: itemParams,
        body: clientContractInputSchema,
        response: { 200: clientAccountSchema, 400: messageSchema, ...notFound },
      },
    },
    async (request, reply) => {
      const { id, itemId } = request.params;
      const before = await contractOf(db, id, itemId);
      if (!before) return reply.code(404).send({ message: 'Contrat introuvable' });
      const orderForm = await checkedOrderForm(reply, id, request.body.orderForm);
      if (orderForm === undefined) return reply;
      await db
        .update(clientContract)
        .set(contractValues(request.body, orderForm))
        .where(eq(clientContract.id, itemId));
      await audit(db, {
        actorId: request.user!.id,
        action: 'client.contrat.modifie',
        organisationId: id,
        details: {
          contrat: itemId,
          fin: { avant: before.endsOn, apres: request.body.endsOn },
          bonDeCommande: !!orderForm,
        },
      });
      return clientAccount(db, storage, id);
    },
  );

  // --- Notes internes (ajout seul)

  app.post(
    `${base}/notes`,
    {
      preHandler: requireStaff,
      schema: {
        params,
        body: clientNoteInputSchema,
        response: { 201: clientAccountSchema, ...notFound },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      if (!(await existing(reply, id))) return reply;
      const [created] = await db
        .insert(clientNote)
        .values({
          clientOrganisationId: id,
          authorId: request.user!.id,
          authorName: request.user!.name,
          body: request.body.body,
        })
        .returning({ id: clientNote.id });
      await audit(db, {
        actorId: request.user!.id,
        action: 'client.note.ajoutee',
        organisationId: id,
        details: { note: created!.id },
      });
      return reply.code(201).send(await clientAccount(db, storage, id));
    },
  );

  // --- Factures : suivi à la main (annulées, jamais supprimées)

  app.post(
    `${base}/factures`,
    {
      preHandler: requireStaff,
      schema: {
        params,
        body: clientInvoiceInputSchema,
        response: { 201: clientAccountSchema, ...notFound },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const name = await existing(reply, id);
      if (!name) return reply;
      const [created] = await db
        .insert(clientInvoice)
        .values({
          ...invoiceValues(request.body),
          clientOrganisationId: id,
          clientName: name,
          createdBy: request.user!.id,
        })
        .returning({ id: clientInvoice.id });
      await audit(db, {
        actorId: request.user!.id,
        action: 'client.facture.ajoutee',
        organisationId: id,
        details: { facture: created!.id, etat: request.body.status },
      });
      return reply.code(201).send(await clientAccount(db, storage, id));
    },
  );

  app.put(
    `${base}/factures/:itemId`,
    {
      preHandler: requireStaff,
      schema: {
        params: itemParams,
        body: clientInvoiceInputSchema,
        response: { 200: clientAccountSchema, ...notFound },
      },
    },
    async (request, reply) => {
      const { id, itemId } = request.params;
      const before = await invoiceOf(db, id, itemId);
      if (!before) return reply.code(404).send({ message: 'Facture introuvable' });
      await db
        .update(clientInvoice)
        .set(invoiceValues(request.body))
        .where(eq(clientInvoice.id, itemId));
      await audit(db, {
        actorId: request.user!.id,
        action: 'client.facture.modifiee',
        organisationId: id,
        details: {
          facture: itemId,
          etat: { avant: before.status, apres: request.body.status },
          montant: { avant: before.amountCents, apres: request.body.amountCents },
        },
      });
      return clientAccount(db, storage, id);
    },
  );
};
