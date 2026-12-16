import { z } from 'zod';
import { clientMailingSchema } from './announcements.js';
import { licencePlanSchema } from './licence.js';

// Registre commercial de l'éditeur (console Obsio) : interlocuteurs, contrats et notes internes
// sur chaque client. Données de l'éditeur, pas du client : jamais montrées au client, hors de
// son export, et gardées après la suppression de son organisation (durées légales).

export const CONTACT_ROLES = ['decideur', 'facturation', 'technique', 'autre'] as const;
export const contactRoleSchema = z.enum(CONTACT_ROLES);
export type ContactRole = z.infer<typeof contactRoleSchema>;
export const CONTACT_ROLE_LABELS: Record<ContactRole, string> = {
  decideur: 'Décideur',
  facturation: 'Facturation',
  technique: 'Référent technique',
  autre: 'Autre',
};

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => value || null)
    .nullable();

export const clientContactInputSchema = z.object({
  name: z.string().trim().min(1, 'Nom requis').max(200),
  role: contactRoleSchema,
  jobTitle: optionalText(200),
  email: z
    .union([z.email('Adresse e-mail invalide').trim().toLowerCase(), z.literal('')])
    .transform((value) => value || null)
    .nullable(),
  phone: z
    .string()
    .trim()
    .max(40)
    .regex(/^[0-9+().\s-]*$/, 'Numéro de téléphone invalide')
    .transform((value) => value || null)
    .nullable(),
});
export type ClientContactInput = z.input<typeof clientContactInputSchema>;

export const clientContactSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  role: contactRoleSchema,
  jobTitle: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  updatedAt: z.iso.datetime(),
});
export type ClientContact = z.infer<typeof clientContactSchema>;

export const BILLING_PERIODS = ['mensuel', 'annuel', 'unique'] as const;
export const billingPeriodSchema = z.enum(BILLING_PERIODS);
export type BillingPeriod = z.infer<typeof billingPeriodSchema>;
export const BILLING_PERIOD_LABELS: Record<BillingPeriod, string> = {
  mensuel: 'par mois',
  annuel: 'par an',
  unique: 'une fois',
};

/** Bon de commande signé : PDF déposé par lien signé, vérifié avant d'être rattaché. */
export const ORDER_FORM_MAX_BYTES = 10 * 1024 * 1024;
export const orderFormUploadSchema = z.object({
  size: z.number().int().positive().max(ORDER_FORM_MAX_BYTES, 'PDF de 10 Mo au plus'),
});
export const orderFormInputSchema = z.object({
  key: z.string().max(300),
  name: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .transform((name) =>
      Array.from(name, (char) => (char < ' ' || char === '/' || char === '\\' ? '_' : char)).join(
        '',
      ),
    ),
});

const day = z.iso.date('Date invalide');

export const clientContractInputSchema = z
  .object({
    signedOn: day,
    startsOn: day,
    endsOn: day.nullable(),
    plan: licencePlanSchema,
    /** Prix hors taxes en centimes, null si à préciser. */
    priceCents: z.number().int().min(0).max(100_000_000).nullable(),
    billingPeriod: billingPeriodSchema,
    tacitRenewal: z.boolean(),
    note: optionalText(2000),
    /** Bon de commande : un nouveau fichier, ou null pour garder celui en place. */
    orderForm: orderFormInputSchema.nullable(),
  })
  .refine((contract) => !contract.endsOn || contract.endsOn >= contract.startsOn, {
    message: 'La fin du contrat précède son début',
    path: ['endsOn'],
  });
export type ClientContractInput = z.input<typeof clientContractInputSchema>;

export const clientContractSchema = z.object({
  id: z.uuid(),
  signedOn: day,
  startsOn: day,
  endsOn: day.nullable(),
  plan: licencePlanSchema,
  priceCents: z.number().int().nullable(),
  billingPeriod: billingPeriodSchema,
  tacitRenewal: z.boolean(),
  note: z.string().nullable(),
  orderForm: z.object({ name: z.string(), size: z.number().int(), url: z.url() }).nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type ClientContract = z.infer<typeof clientContractSchema>;

export const clientNoteInputSchema = z.object({
  body: z.string().trim().min(1, 'Note vide').max(5000),
});

export const clientNoteSchema = z.object({
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  authorName: z.string(),
  body: z.string(),
});
export type ClientNote = z.infer<typeof clientNoteSchema>;

// --- Facturation : suivi à la main (les factures sont faites dans l'outil de facturation)

export const INVOICE_STATUSES = ['a_envoyer', 'envoyee', 'payee', 'annulee'] as const;
export const invoiceStatusSchema = z.enum(INVOICE_STATUSES);
export type InvoiceStatus = z.infer<typeof invoiceStatusSchema>;
export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  a_envoyer: 'À envoyer',
  envoyee: 'Envoyée',
  payee: 'Payée',
  annulee: 'Annulée',
};

/** Délai de paiement par défaut, proposé à l'envoi (jours). */
export const PAYMENT_TERM_DAYS = 30;

export const clientInvoiceInputSchema = z
  .object({
    /** Ce qui est facturé, par exemple « Abonnement 2027 ». */
    label: z.string().trim().min(1, 'Libellé requis').max(200),
    /** Montant hors taxes en centimes. */
    amountCents: z.number().int().min(0).max(100_000_000),
    /** Date à laquelle la facture doit partir. */
    plannedOn: day,
    status: invoiceStatusSchema,
    /** Numéro donné par l'outil de facturation, une fois la facture faite. */
    number: optionalText(50),
    sentOn: day.nullable(),
    /** Échéance de paiement. */
    dueOn: day.nullable(),
    paidOn: day.nullable(),
    note: optionalText(2000),
  })
  .refine(
    (invoice) => invoice.status === 'a_envoyer' || invoice.status === 'annulee' || invoice.sentOn,
    {
      message: 'Date d’envoi requise',
      path: ['sentOn'],
    },
  )
  .refine((invoice) => invoice.status !== 'payee' || invoice.paidOn, {
    message: 'Date de paiement requise',
    path: ['paidOn'],
  })
  .refine((invoice) => !invoice.dueOn || !invoice.sentOn || invoice.dueOn >= invoice.sentOn, {
    message: 'L’échéance précède l’envoi',
    path: ['dueOn'],
  });
export type ClientInvoiceInput = z.input<typeof clientInvoiceInputSchema>;

export const clientInvoiceSchema = z.object({
  id: z.uuid(),
  label: z.string(),
  amountCents: z.number().int(),
  plannedOn: day,
  status: invoiceStatusSchema,
  number: z.string().nullable(),
  sentOn: day.nullable(),
  dueOn: day.nullable(),
  paidOn: day.nullable(),
  note: z.string().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type ClientInvoice = z.infer<typeof clientInvoiceSchema>;

/**
 * Facture en retard au jour donné (AAAA-MM-JJ, heure de Paris) : à envoyer et sa date passée,
 * ou envoyée et son échéance passée.
 */
export function invoiceLateness(
  invoice: Pick<ClientInvoice, 'status' | 'plannedOn' | 'dueOn'>,
  today: string,
): 'envoi' | 'paiement' | null {
  if (invoice.status === 'a_envoyer' && invoice.plannedOn < today) return 'envoi';
  if (invoice.status === 'envoyee' && invoice.dueOn && invoice.dueOn < today) return 'paiement';
  return null;
}

export const clientAccountSchema = z.object({
  contacts: z.array(clientContactSchema),
  /** Le plus récent d'abord. */
  contracts: z.array(clientContractSchema),
  /** La plus récente d'abord. */
  notes: z.array(clientNoteSchema),
  /** E-mails de l'éditeur reçus par ses admins, le plus récent d'abord. */
  mailings: z.array(clientMailingSchema),
  /** Prochaine à envoyer d'abord, puis les autres de la plus récente à la plus ancienne. */
  invoices: z.array(clientInvoiceSchema),
});
export type ClientAccount = z.infer<typeof clientAccountSchema>;

/** Préfixe des bons de commande d'un client, hors du préfixe de son organisation. */
export const orderFormPrefix = (organisationId: string) => `editeur/contrats/${organisationId}/`;
