import { z } from 'zod';

// Annonces de l'éditeur aux clients, depuis la console : e-mails aux admins (avec la liste des
// destinataires gardée comme preuve, par exemple du préavis de 30 jours avant un nouveau
// sous-traitant) et bandeau dans l'application.

export const MAILING_CATEGORIES = ['information', 'maintenance', 'sous_traitant'] as const;
export const mailingCategorySchema = z.enum(MAILING_CATEGORIES);
export type MailingCategory = z.infer<typeof mailingCategorySchema>;
export const MAILING_CATEGORY_LABELS: Record<MailingCategory, string> = {
  information: 'Information',
  maintenance: 'Maintenance prévue',
  sous_traitant: 'Préavis sous-traitant',
};

export const mailingInputSchema = z.object({
  category: mailingCategorySchema,
  subject: z.string().trim().min(1, 'Objet requis').max(150),
  body: z.string().trim().min(1, 'Message vide').max(10_000),
  /** Clients destinataires, null pour tous. */
  organisationIds: z.array(z.uuid()).min(1, 'Choisissez au moins un client').max(1000).nullable(),
});
export type MailingInput = z.input<typeof mailingInputSchema>;

/** Destinataires que l'envoi toucherait : les admins des clients choisis. */
export const mailingAudienceSchema = z.object({
  organisations: z.number().int(),
  recipients: z.number().int(),
  /** Clients choisis sans admin joignable (aucun e-mail ne leur partira). */
  withoutAdmin: z.array(z.string()),
});
export type MailingAudience = z.infer<typeof mailingAudienceSchema>;

export const RECIPIENT_STATUSES = ['en_attente', 'envoye', 'echec'] as const;
export const recipientStatusSchema = z.enum(RECIPIENT_STATUSES);

export const mailingSchema = z.object({
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  category: mailingCategorySchema,
  subject: z.string(),
  body: z.string(),
  senderName: z.string(),
  allClients: z.boolean(),
  organisations: z.number().int(),
  recipients: z.number().int(),
  sent: z.number().int(),
  failed: z.number().int(),
});
export type Mailing = z.infer<typeof mailingSchema>;

export const mailingRecipientSchema = z.object({
  organisationId: z.uuid(),
  organisationName: z.string(),
  email: z.string(),
  status: recipientStatusSchema,
  sentAt: z.iso.datetime().nullable(),
});
export type MailingRecipient = z.infer<typeof mailingRecipientSchema>;

export const mailingDetailSchema = z.object({
  mailing: mailingSchema,
  recipients: z.array(mailingRecipientSchema),
});
export type MailingDetail = z.infer<typeof mailingDetailSchema>;

/** E-mail reçu par un client, dans sa fiche commerciale. */
export const clientMailingSchema = z.object({
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  category: mailingCategorySchema,
  subject: z.string(),
  recipients: z.array(z.object({ email: z.string(), status: recipientStatusSchema })),
});
export type ClientMailing = z.infer<typeof clientMailingSchema>;

// --- Bandeau dans l'application

export const BANNER_LEVELS = ['information', 'maintenance'] as const;
export const bannerLevelSchema = z.enum(BANNER_LEVELS);
export type BannerLevel = z.infer<typeof bannerLevelSchema>;
export const BANNER_LEVEL_LABELS: Record<BannerLevel, string> = {
  information: 'Information',
  maintenance: 'Maintenance',
};

export const bannerInputSchema = z
  .object({
    message: z.string().trim().min(1, 'Message vide').max(300),
    level: bannerLevelSchema,
    startsAt: z.iso.datetime({ offset: true }),
    endsAt: z.iso.datetime({ offset: true }),
    /** Clients qui le voient, null pour tous. */
    organisationIds: z.array(z.uuid()).min(1, 'Choisissez au moins un client').max(1000).nullable(),
  })
  .refine((banner) => Date.parse(banner.endsAt) > Date.parse(banner.startsAt), {
    message: 'La fin précède le début',
    path: ['endsAt'],
  });
export type BannerInput = z.input<typeof bannerInputSchema>;

export const consoleBannerSchema = z.object({
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  authorName: z.string(),
  message: z.string(),
  level: bannerLevelSchema,
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  allClients: z.boolean(),
  organisations: z.number().int(),
  withdrawnAt: z.iso.datetime().nullable(),
});
export type ConsoleBanner = z.infer<typeof consoleBannerSchema>;

/** Bandeau tel que l'application le montre à un membre. */
export const appBannerSchema = z.object({
  id: z.uuid(),
  message: z.string(),
  level: bannerLevelSchema,
});
export type AppBanner = z.infer<typeof appBannerSchema>;
