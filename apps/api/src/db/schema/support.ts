import { SUPPORT_KINDS, SUPPORT_STATUSES, type SupportContext } from '@obsio/shared';
import { index, jsonb, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { id, organisationId, organisationIsolation, timestamps } from './columns.js';

export const supportKind = pgEnum('support_kind', SUPPORT_KINDS);
export const supportStatus = pgEnum('support_status', SUPPORT_STATUSES);

/**
 * Demande de support (bug, question, suggestion) écrite par un membre de l'organisation et
 * adressée à l'équipe Obsio, qui y répond depuis la console. Jamais supprimée par
 * l'application (DELETE retiré à app_user dans la migration).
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
    description: text('description').notNull(),
    context: jsonb('context').$type<SupportContext>().notNull(),
    status: supportStatus('status').notNull().default('nouvelle'),
    reply: text('reply'),
    repliedAt: timestamp('replied_at', { withTimezone: true }),
    repliedBy: uuid('replied_by').references(() => user.id),
    ...timestamps,
  },
  (table) => [
    index().on(table.organisationId, table.createdAt),
    index().on(table.authorId),
    organisationIsolation('support_ticket'),
  ],
);
