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

// --- Pièces jointes : captures et documents, des deux côtés du fil.

export const SUPPORT_ATTACHMENT_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
] as const;
export const SUPPORT_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
export const SUPPORT_MAX_ATTACHMENTS = 5;

export const supportUploadRequestSchema = z.object({
  contentType: z.enum(SUPPORT_ATTACHMENT_TYPES),
  size: z.int().positive().max(SUPPORT_ATTACHMENT_MAX_BYTES, '10 Mo au plus par fichier'),
});
export type SupportUploadRequest = z.infer<typeof supportUploadRequestSchema>;

/** Fichier déposé, à joindre au message : sa clé dans le stockage et son nom d'origine. */
export const supportAttachmentInputSchema = z.object({
  key: z.string().min(1).max(300),
  name: z
    .string()
    .trim()
    .min(1)
    .max(200)
    // Nom affiché seulement : sans caractère de contrôle ni chemin.
    .transform((name) =>
      Array.from(name, (char) =>
        char.charCodeAt(0) < 0x20 || char === '\u007f' || char === '/' || char === '\\'
          ? '_'
          : char,
      ).join(''),
    ),
});
export type SupportAttachmentInput = z.input<typeof supportAttachmentInputSchema>;

const attachmentsInput = z
  .array(supportAttachmentInputSchema)
  .max(SUPPORT_MAX_ATTACHMENTS, `${SUPPORT_MAX_ATTACHMENTS} fichiers au plus par message`)
  .default([]);

export const supportAttachmentSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  contentType: z.enum(SUPPORT_ATTACHMENT_TYPES),
  size: z.number().int(),
  /** Lien de lecture signé, valable quelques minutes. */
  url: z.url(),
});
export type SupportAttachment = z.infer<typeof supportAttachmentSchema>;

export const supportTicketCreateSchema = z.object({
  kind: supportKindSchema,
  subject: z.string().trim().min(1, 'Sujet requis').max(200, '200 caractères au plus'),
  description: supportBodySchema,
  context: supportContextSchema.omit({ userAgent: true }),
  attachments: attachmentsInput,
});
export type SupportTicketCreate = z.infer<typeof supportTicketCreateSchema>;

export const supportMessageCreateSchema = z.object({
  body: supportBodySchema,
  attachments: attachmentsInput,
});
export type SupportMessageCreate = z.infer<typeof supportMessageCreateSchema>;

/** Message d'un fil : le premier est la description de la demande. */
export const supportMessageSchema = z.object({
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  side: supportSideSchema,
  authorName: z.string(),
  body: z.string(),
  attachments: z.array(supportAttachmentSchema),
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
  /** Premier message du client resté sans réponse ; null si rien n'attend l'équipe. */
  awaitingSince: z.iso.datetime().nullable(),
  firstResponseAt: z.iso.datetime().nullable(),
  resolvedAt: z.iso.datetime().nullable(),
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
  attachments: attachmentsInput,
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
