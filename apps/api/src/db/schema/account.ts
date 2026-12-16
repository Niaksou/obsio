import {
  BILLING_PERIODS,
  INVOICE_STATUSES,
  CONTACT_ROLES,
  LICENCE_PLANS,
  BANNER_LEVELS,
  MAILING_CATEGORIES,
  RECIPIENT_STATUSES,
} from '@obsio/shared';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { user } from './auth.js';
import { id, timestamps } from './columns.js';

// Registre commercial de l'éditeur, écrit et lu par la console seulement. Comme console_audit,
// ces tables désignent le client par client_organisation_id, sans clé étrangère et sans RLS :
// ce ne sont pas des données du client (hors de son export), et elles survivent à la
// suppression de son organisation pour les durées légales (voir docs/securite.md).

export const contactRole = pgEnum('contact_role', CONTACT_ROLES);
export const billingPeriod = pgEnum('billing_period', BILLING_PERIODS);
export const contractPlan = pgEnum('contract_plan', LICENCE_PLANS);

/** Interlocuteurs chez le client : modifiables et supprimables (droit d'effacement). */
export const clientContact = pgTable(
  'client_contact',
  {
    id: id(),
    clientOrganisationId: uuid('client_organisation_id').notNull(),
    name: text('name').notNull(),
    role: contactRole('role').notNull(),
    jobTitle: text('job_title'),
    email: text('email'),
    phone: text('phone'),
    ...timestamps,
  },
  (table) => [index().on(table.clientOrganisationId)],
);

/** Contrats signés, gardés après la fin de la relation ; jamais supprimés par l'application. */
export const clientContract = pgTable(
  'client_contract',
  {
    id: id(),
    clientOrganisationId: uuid('client_organisation_id').notNull(),
    /** Nom du client à la signature : lisible après la suppression de son organisation. */
    clientName: text('client_name').notNull(),
    signedOn: date('signed_on', { mode: 'string' }).notNull(),
    startsOn: date('starts_on', { mode: 'string' }).notNull(),
    endsOn: date('ends_on', { mode: 'string' }),
    plan: contractPlan('plan').notNull(),
    priceCents: integer('price_cents'),
    billingPeriod: billingPeriod('billing_period').notNull(),
    tacitRenewal: boolean('tacit_renewal').notNull().default(false),
    note: text('note'),
    orderFormKey: text('order_form_key').unique(),
    orderFormName: text('order_form_name'),
    orderFormSize: bigint('order_form_size', { mode: 'number' }),
    createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [
    index().on(table.clientOrganisationId),
    check(
      'client_contract_dates',
      sql`${table.endsOn} is null or ${table.endsOn} >= ${table.startsOn}`,
    ),
    check('client_contract_price', sql`${table.priceCents} is null or ${table.priceCents} >= 0`),
  ],
);

/** Notes internes, en ajout seul (ni modifiées ni supprimées par l'application). */
export const clientNote = pgTable(
  'client_note',
  {
    id: id(),
    clientOrganisationId: uuid('client_organisation_id').notNull(),
    authorId: uuid('author_id').references(() => user.id, { onDelete: 'set null' }),
    /** Nom de l'auteur à l'écriture : lisible si son compte disparaît. */
    authorName: text('author_name').notNull(),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index().on(table.clientOrganisationId, table.createdAt)],
);

// Annonces de l'éditeur aux clients : e-mails aux admins, avec chaque destinataire gardé comme
// preuve de l'envoi (préavis de 30 jours avant un nouveau sous-traitant, par exemple).

export const mailingCategory = pgEnum('mailing_category', MAILING_CATEGORIES);
export const recipientStatus = pgEnum('recipient_status', RECIPIENT_STATUSES);

/** E-mail envoyé aux clients : ni modifié ni supprimé par l'application. */
export const clientMailing = pgTable(
  'client_mailing',
  {
    id: id(),
    category: mailingCategory('category').notNull(),
    subject: text('subject').notNull(),
    body: text('body').notNull(),
    allClients: boolean('all_clients').notNull(),
    sentBy: uuid('sent_by').references(() => user.id, { onDelete: 'set null' }),
    senderName: text('sender_name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index().on(table.createdAt)],
);

/** Un destinataire d'un e-mail : seul son état d'envoi change, jamais supprimé. */
export const clientMailingRecipient = pgTable(
  'client_mailing_recipient',
  {
    id: id(),
    mailingId: uuid('mailing_id')
      .notNull()
      .references(() => clientMailing.id),
    clientOrganisationId: uuid('client_organisation_id').notNull(),
    /** Nom du client à l'envoi : lisible après la suppression de son organisation. */
    clientName: text('client_name').notNull(),
    email: text('email').notNull(),
    status: recipientStatus('status').notNull().default('en_attente'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
  },
  (table) => [index().on(table.mailingId), index().on(table.clientOrganisationId)],
);

// Bandeau affiché dans l'application, à tous les clients ou à certains, pendant une période.

export const bannerLevel = pgEnum('banner_level', BANNER_LEVELS);

/** Bandeau de l'éditeur : retiré (withdrawn_at) plutôt que supprimé. */
export const announcementBanner = pgTable(
  'announcement_banner',
  {
    id: id(),
    message: text('message').notNull(),
    level: bannerLevel('level').notNull(),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    /** Clients qui le voient, null pour tous. */
    clientOrganisationIds: uuid('client_organisation_ids').array(),
    authorId: uuid('author_id').references(() => user.id, { onDelete: 'set null' }),
    authorName: text('author_name').notNull(),
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index().on(table.endsAt),
    check('announcement_banner_dates', sql`${table.endsAt} > ${table.startsAt}`),
  ],
);

// Suivi des factures, tenu à la main : les factures elles-mêmes sont faites dans l'outil de
// facturation. Gardées 10 ans (pièces comptables) : annulées, jamais supprimées.

export const invoiceStatus = pgEnum('invoice_status', INVOICE_STATUSES);

export const clientInvoice = pgTable(
  'client_invoice',
  {
    id: id(),
    clientOrganisationId: uuid('client_organisation_id').notNull(),
    /** Nom du client à la création : lisible après la suppression de son organisation. */
    clientName: text('client_name').notNull(),
    label: text('label').notNull(),
    amountCents: integer('amount_cents').notNull(),
    plannedOn: date('planned_on', { mode: 'string' }).notNull(),
    status: invoiceStatus('status').notNull().default('a_envoyer'),
    number: text('number'),
    sentOn: date('sent_on', { mode: 'string' }),
    dueOn: date('due_on', { mode: 'string' }),
    paidOn: date('paid_on', { mode: 'string' }),
    note: text('note'),
    createdBy: uuid('created_by').references(() => user.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [
    index().on(table.clientOrganisationId),
    index().on(table.status),
    check('client_invoice_amount', sql`${table.amountCents} >= 0`),
  ],
);
