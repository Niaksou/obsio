import { z } from 'zod';

// Support : un membre d'une organisation signale un bug, pose une question ou fait une
// suggestion depuis l'application ; l'équipe Obsio la lit et y répond dans sa console. C'est la
// seule donnée écrite par un client que la console affiche : le client l'adresse lui-même à
// l'éditeur.

export const SUPPORT_KINDS = ['bug', 'question', 'suggestion'] as const;
export const supportKindSchema = z.enum(SUPPORT_KINDS);
export type SupportKind = z.infer<typeof supportKindSchema>;

export const SUPPORT_KIND_LABELS: Record<SupportKind, string> = {
  bug: 'Un problème',
  question: 'Une question',
  suggestion: 'Une suggestion',
};

export const SUPPORT_STATUSES = ['nouvelle', 'en_cours', 'resolue'] as const;
export const supportStatusSchema = z.enum(SUPPORT_STATUSES);
export type SupportStatus = z.infer<typeof supportStatusSchema>;

export const SUPPORT_STATUS_LABELS: Record<SupportStatus, string> = {
  nouvelle: 'Nouvelle',
  en_cours: 'En cours',
  resolue: 'Résolue',
};

/** Contexte joint automatiquement, pour reproduire un problème. */
export const supportContextSchema = z.object({
  /** Adresse de la page où se trouvait l'utilisateur (chemin seulement, sans domaine). */
  page: z.string().trim().max(500).regex(/^\//, 'Chemin de page invalide').nullable(),
  /** Navigateur, lu par l'API dans l'en-tête User-Agent. */
  userAgent: z.string().max(400).nullable(),
  /** Taille de la fenêtre, en pixels CSS (« 390×844 »). */
  viewport: z
    .string()
    .regex(/^\d{2,5}×\d{2,5}$/)
    .nullable(),
});
export type SupportContext = z.infer<typeof supportContextSchema>;

export const supportTicketCreateSchema = z.object({
  kind: supportKindSchema,
  subject: z.string().trim().min(1, 'Sujet requis').max(200, '200 caractères au plus'),
  description: z
    .string()
    .trim()
    .min(1, 'Décrivez votre demande')
    .max(5000, '5 000 caractères au plus'),
  context: supportContextSchema.omit({ userAgent: true }),
});
export type SupportTicketCreate = z.infer<typeof supportTicketCreateSchema>;

const ticketFields = {
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  kind: supportKindSchema,
  subject: z.string(),
  description: z.string(),
  status: supportStatusSchema,
  authorName: z.string(),
  /** Réponse de l'équipe Obsio, visible du client ; null tant qu'elle n'a pas répondu. */
  reply: z.string().nullable(),
  repliedAt: z.iso.datetime().nullable(),
};

/** Demande vue par le client : la sienne, ou toutes celles de l'organisation pour un admin. */
export const supportTicketSchema = z.object({
  ...ticketFields,
  /** Écrite par l'utilisateur qui la consulte. */
  mine: z.boolean(),
});
export type SupportTicket = z.infer<typeof supportTicketSchema>;

/** Demande vue depuis la console Obsio. */
export const consoleSupportTicketSchema = z.object({
  ...ticketFields,
  organisationId: z.uuid(),
  organisationName: z.string(),
  authorEmail: z.string(),
  authorRole: z.string().nullable(),
  context: supportContextSchema,
  updatedAt: z.iso.datetime(),
});
export type ConsoleSupportTicket = z.infer<typeof consoleSupportTicketSchema>;

/** Réponse ou changement d'état depuis la console. */
export const consoleSupportUpdateSchema = z
  .object({
    status: supportStatusSchema.optional(),
    reply: z
      .string()
      .trim()
      .min(1, 'Réponse vide')
      .max(5000, '5 000 caractères au plus')
      .optional(),
  })
  .refine((body) => body.status !== undefined || body.reply !== undefined, {
    message: 'Rien à modifier',
  });
export type ConsoleSupportUpdate = z.infer<typeof consoleSupportUpdateSchema>;
