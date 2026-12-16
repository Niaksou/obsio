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

/** Priorité, fixée par l'équipe Obsio (le client choisit seulement le type). */
export const SUPPORT_PRIORITIES = ['basse', 'normale', 'urgente'] as const;
export const supportPrioritySchema = z.enum(SUPPORT_PRIORITIES);
export type SupportPriority = z.infer<typeof supportPrioritySchema>;

export const SUPPORT_PRIORITY_LABELS: Record<SupportPriority, string> = {
  basse: 'Basse',
  normale: 'Normale',
  urgente: 'Urgente',
};

export const SUPPORT_SIDES = ['client', 'equipe'] as const;
export const supportSideSchema = z.enum(SUPPORT_SIDES);
export type SupportSide = z.infer<typeof supportSideSchema>;

/** Texte d'un message : la description d'une demande, une réponse. */
export const supportBodySchema = z
  .string()
  .trim()
  .min(1, 'Message vide')
  .max(5000, '5 000 caractères au plus');

export const supportTicketCreateSchema = z.object({
  kind: supportKindSchema,
  subject: z.string().trim().min(1, 'Sujet requis').max(200, '200 caractères au plus'),
  description: supportBodySchema,
  context: supportContextSchema.omit({ userAgent: true }),
});
export type SupportTicketCreate = z.infer<typeof supportTicketCreateSchema>;

export const supportMessageCreateSchema = z.object({ body: supportBodySchema });
export type SupportMessageCreate = z.infer<typeof supportMessageCreateSchema>;

/** Message d'un fil : le premier est la description de la demande. */
export const supportMessageSchema = z.object({
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  side: supportSideSchema,
  authorName: z.string(),
  body: z.string(),
});
export type SupportMessage = z.infer<typeof supportMessageSchema>;

const ticketFields = {
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  kind: supportKindSchema,
  subject: z.string(),
  status: supportStatusSchema,
  authorName: z.string(),
  lastMessageAt: z.iso.datetime(),
  /** Qui a écrit en dernier : « client » attend une réponse de l'équipe. */
  lastMessageSide: supportSideSchema,
  messageCount: z.number().int(),
};

/** Demande vue par le client : la sienne, ou toutes celles de l'organisation pour un admin. */
export const supportTicketSchema = z.object({
  ...ticketFields,
  /** Écrite par l'utilisateur qui la consulte. */
  mine: z.boolean(),
  /** Réponse de l'équipe que l'auteur n'a pas encore lue. */
  unread: z.boolean(),
});
export type SupportTicket = z.infer<typeof supportTicketSchema>;

export const supportTicketDetailSchema = z.object({
  ticket: supportTicketSchema,
  messages: z.array(supportMessageSchema),
});
export type SupportTicketDetail = z.infer<typeof supportTicketDetailSchema>;

/** Demande vue depuis la console Obsio. */
export const consoleSupportTicketSchema = z.object({
  ...ticketFields,
  organisationId: z.uuid(),
  organisationName: z.string(),
  authorEmail: z.string(),
  authorRole: z.string().nullable(),
  context: supportContextSchema,
  updatedAt: z.iso.datetime(),
  priority: supportPrioritySchema,
  /** Membre de l'équipe Obsio qui suit la demande. */
  assignee: z.object({ id: z.uuid(), name: z.string() }).nullable(),
});
export type ConsoleSupportTicket = z.infer<typeof consoleSupportTicketSchema>;

export const consoleSupportTicketDetailSchema = z.object({
  ticket: consoleSupportTicketSchema,
  messages: z.array(supportMessageSchema),
});
export type ConsoleSupportTicketDetail = z.infer<typeof consoleSupportTicketDetailSchema>;

/** Réponse de l'équipe, avec l'état de la demande après elle (en cours par défaut). */
export const consoleSupportReplySchema = z.object({
  body: supportBodySchema,
  status: supportStatusSchema.optional(),
});
export type ConsoleSupportReply = z.infer<typeof consoleSupportReplySchema>;

/** Changement d'état, de priorité ou de responsable, sans message. */
export const consoleSupportUpdateSchema = z
  .object({
    status: supportStatusSchema,
    priority: supportPrioritySchema,
    assigneeId: z.uuid().nullable(),
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, { message: 'Rien à modifier' });
export type ConsoleSupportUpdate = z.infer<typeof consoleSupportUpdateSchema>;

/** Membre de l'équipe Obsio, à qui confier une demande. */
export const consoleStaffMemberSchema = z.object({ id: z.uuid(), name: z.string() });
export type ConsoleStaffMember = z.infer<typeof consoleStaffMemberSchema>;
