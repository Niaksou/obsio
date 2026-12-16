import {
  SUPPORT_ATTACHMENT_TYPES,
  SUPPORT_KINDS,
  SUPPORT_PRIORITIES,
  SUPPORT_SIDES,
  SUPPORT_STATUSES,
  type SupportContext,
} from '@obsio/shared';
import {
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { id, organisationId, organisationIsolation, timestamps } from './columns.js';

export const supportKind = pgEnum('support_kind', SUPPORT_KINDS);
export const supportStatus = pgEnum('support_status', SUPPORT_STATUSES);
export const supportSide = pgEnum('support_side', SUPPORT_SIDES);
export const supportPriority = pgEnum('support_priority', SUPPORT_PRIORITIES);

/**
 * Demande de support (bug, question, suggestion) écrite par un membre de l'organisation et
 * adressée à l'équipe Obsio, qui y répond depuis la console. Le fil est dans support_message.
 * Jamais supprimée par l'application (DELETE retiré à app_user dans la migration).
 */
export const supportTicket = pgTable(
  'support_ticket',
  {
    id: id(),
    organisationId: organisationId(),
    authorId: uuid('author_id')
      .notNull()
      .references(() => user.id),
    kind: supportKind('kind').notNull(),
    subject: text('subject').notNull(),
    context: jsonb('context').$type<SupportContext>().notNull(),
    status: supportStatus('status').notNull().default('nouvelle'),
    /** Priorité et responsable : fixés par l'équipe Obsio, jamais montrés au client. */
    priority: supportPriority('priority').notNull().default('normale'),
    assigneeId: uuid('assignee_id').references(() => user.id),
    /** Dernier message du fil, recopié pour trier et repérer les demandes en attente. */
    lastMessageAt: timestamp('last_message_at', { withTimezone: true }).notNull().defaultNow(),
    lastMessageSide: supportSide('last_message_side').notNull().default('client'),
    /** Dernière lecture du fil par l'auteur : une réponse plus récente est « nouvelle ». */
    authorReadAt: timestamp('author_read_at', { withTimezone: true }),
    /**
     * Délais de réponse : premier message du client resté sans réponse (null si l'équipe a
     * répondu en dernier, ou demande résolue), première réponse de l'équipe, résolution.
     */
    awaitingSince: timestamp('awaiting_since', { withTimezone: true }).defaultNow(),
    firstResponseAt: timestamp('first_response_at', { withTimezone: true }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    unique().on(table.id, table.organisationId),
    index().on(table.organisationId, table.createdAt),
    index().on(table.authorId),
    organisationIsolation('support_ticket'),
  ],
);

/** Message d'un fil de support, côté client ou équipe. Ni modifié ni supprimé. */
export const supportMessage = pgTable(
  'support_message',
  {
    id: id(),
    organisationId: organisationId(),
    ticketId: uuid('ticket_id').notNull(),
    authorId: uuid('author_id')
      .notNull()
      .references(() => user.id),
    side: supportSide('side').notNull(),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index().on(table.ticketId, table.createdAt),
    unique().on(table.id, table.organisationId),
    foreignKey({
      columns: [table.ticketId, table.organisationId],
      foreignColumns: [supportTicket.id, supportTicket.organisationId],
    }),
    organisationIsolation('support_message'),
  ],
);

/**
 * Pièce jointe d'un message (capture, PDF), vérifiée (signature et antivirus) avant d'être
 * rattachée. Le fichier est sous organisations/<id>/support/. Ni modifiée ni supprimée.
 */
export const supportAttachment = pgTable(
  'support_attachment',
  {
    id: id(),
    organisationId: organisationId(),
    messageId: uuid('message_id').notNull(),
    storageKey: text('storage_key').notNull().unique(),
    name: text('name').notNull(),
    contentType: text('content_type', { enum: SUPPORT_ATTACHMENT_TYPES }).notNull(),
    byteSize: integer('byte_size').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index().on(table.messageId),
    foreignKey({
      columns: [table.messageId, table.organisationId],
      foreignColumns: [supportMessage.id, supportMessage.organisationId],
    }),
    organisationIsolation('support_attachment'),
  ],
);
