import { z } from 'zod';
import { licenceAccessSchema, licenceSchema } from './licence.js';

// Console Obsio (équipe de l'éditeur, jamais les clients) : contrat de l'API. Que des
// métadonnées et des compteurs : aucun contenu d'un client (réserves, rapports, plans, photos).

export const consoleSessionSchema = z.object({
  /** Compte de l'équipe Obsio. Faux pour tout autre compte, qui ne voit pas la console. */
  staff: z.boolean(),
  /** Console déverrouillée par une clé d'accès, jusqu'à cette date (prolongée à l'usage). */
  unlockedUntil: z.iso.datetime().nullable(),
  /**
   * Actions sensibles (export des données d'un client, double authentification) permises
   * jusqu'à cette date : 5 minutes après la connexion par clé d'accès.
   */
  confirmedUntil: z.iso.datetime().nullable(),
});
export type ConsoleSession = z.infer<typeof consoleSessionSchema>;

/** Code d'erreur des actions sensibles quand la clé d'accès date de plus de 5 minutes. */
export const KEY_CONFIRMATION_REQUIRED = 'KEY_CONFIRMATION_REQUIRED';

export const twoFactorResetSchema = z.object({
  email: z.email('Adresse e-mail invalide').trim().toLowerCase(),
});
export type TwoFactorReset = z.infer<typeof twoFactorResetSchema>;

export const consoleAuditEntrySchema = z.object({
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  actor: z.string(),
  action: z.string(),
  organisationId: z.uuid().nullable(),
  organisationName: z.string().nullable(),
  details: z.record(z.string(), z.unknown()),
});
export type ConsoleAuditEntry = z.infer<typeof consoleAuditEntrySchema>;

/** Client vu depuis la console : sa licence et des compteurs, rien de son contenu. */
export const consoleClientSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  createdAt: z.iso.datetime(),
  licence: licenceSchema,
  access: licenceAccessSchema,
  members: z.number().int(),
  pendingInvitations: z.number().int(),
  sites: z.number().int(),
  analysesThisMonth: z.number().int(),
  failedAnalysesThisMonth: z.number().int(),
  ocrPagesThisMonth: z.number().int(),
  /** Dernière ouverture de session d'un membre, null si personne ne s'est encore connecté. */
  lastLoginAt: z.iso.datetime().nullable(),
  /** Contrat le plus récent (registre de l'éditeur), null s'il n'y en a pas encore. */
  contract: z.object({ endsOn: z.iso.date().nullable(), tacitRenewal: z.boolean() }).nullable(),
  /** Factures à envoyer ou envoyées (suivi à la main), pour « À surveiller ». */
  openInvoices: z.array(
    z.object({
      id: z.uuid(),
      label: z.string(),
      amountCents: z.number().int(),
      status: z.enum(['a_envoyer', 'envoyee']),
      plannedOn: z.iso.date(),
      dueOn: z.iso.date().nullable(),
    }),
  ),
});
export type ConsoleClient = z.infer<typeof consoleClientSchema>;

/** Ouverture d'un client depuis la console : comme pnpm org:create, avec sa licence. */
export const consoleClientCreateSchema = z.object({
  name: z.string().trim().min(1, 'Nom requis').max(200),
  adminEmail: z.email('Adresse e-mail invalide').trim().toLowerCase(),
  licence: licenceSchema,
});
export type ConsoleClientCreate = z.infer<typeof consoleClientCreateSchema>;

export const ONBOARDING_STEPS = [
  'site',
  'plan',
  'equipement_place',
  'rapport_importe',
  'rapport_valide',
  'equipe_invitee',
  'electricien_assigne',
  'reserve_levee',
] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

export const ONBOARDING_LABELS: Record<OnboardingStep, string> = {
  site: 'Premier site créé',
  plan: 'Plan d’étage déposé',
  equipement_place: 'Équipement placé sur un plan',
  rapport_importe: 'Rapport importé',
  rapport_valide: 'Réserves validées',
  equipe_invitee: 'Un collègue invité',
  electricien_assigne: 'Réserve confiée à un électricien',
  reserve_levee: 'Première réserve levée',
};

/** Fiche d'un client : sa licence, son démarrage et son activité, en chiffres seulement. */
export const consoleClientDetailSchema = z.object({
  client: consoleClientSchema,
  onboarding: z.array(z.object({ step: z.enum(ONBOARDING_STEPS), done: z.boolean() })),
  /** 90 derniers jours, un point par jour. */
  activity: z.array(
    z.object({
      day: z.iso.date(),
      analyses: z.number().int(),
      pageViews: z.number().int(),
    }),
  ),
  audit: z.array(consoleAuditEntrySchema),
});
export type ConsoleClientDetail = z.infer<typeof consoleClientDetailSchema>;
