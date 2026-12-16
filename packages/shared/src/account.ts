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

export const clientAccountSchema = z.object({
  contacts: z.array(clientContactSchema),
  /** Le plus récent d'abord. */
  contracts: z.array(clientContractSchema),
  /** La plus récente d'abord. */
  notes: z.array(clientNoteSchema),
  /** E-mails de l'éditeur reçus par ses admins, le plus récent d'abord. */
  mailings: z.array(clientMailingSchema),
});
export type ClientAccount = z.infer<typeof clientAccountSchema>;

/** Préfixe des bons de commande d'un client, hors du préfixe de son organisation. */
export const orderFormPrefix = (organisationId: string) => `editeur/contrats/${organisationId}/`;
