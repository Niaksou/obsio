import {
  supportDueAt,
  supportKindSchema,
  supportPrioritySchema,
  type ConsoleSupportTicket,
  type SupportKind,
  type SupportPriority,
} from '@obsio/shared';

// Filtres de l'écran Support de la console, lus et écrits dans l'adresse de la page : une vue
// filtrée se partage par son lien. La recherche dans le texte se fait côté API (paramètre q).

/** Le client attend une réponse : il a écrit en dernier, demande non résolue. */
export const awaitsTeam = (ticket: ConsoleSupportTicket) =>
  ticket.lastMessageSide === 'client' && ticket.status !== 'resolue';

/** Échéance de la réponse attendue (2 jours ouvrés), ou null si rien n'attend l'équipe. */
export function dueAt(ticket: ConsoleSupportTicket): Date | null {
  if (ticket.status === 'resolue' || !ticket.awaitingSince) return null;
  return supportDueAt(ticket.awaitingSince);
}

const DAY = 86_400_000;
const parisDate = (date: Date) => date.toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' });
const weekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', timeZone: 'Europe/Paris' });
const shortDay = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'short',
  timeZone: 'Europe/Paris',
});

/** Jour lisible : « ce soir », « vendredi » dans la semaine, sinon « le 18 déc. ». */
function dayLabel(date: Date, now: number) {
  const days = Math.round(
    (Date.parse(parisDate(date)) - Date.parse(parisDate(new Date(now)))) / DAY,
  );
  if (days === 0) return null;
  return Math.abs(days) < 7 ? weekday.format(date) : `le ${shortDay.format(date)}`;
}

/**
 * Échéance en quelques mots, même forme partout : « Avant vendredi soir », « Avant ce soir »,
 * « En retard depuis mardi ». Null si rien n'attend l'équipe.
 */
export function deadlineLabel(ticket: ConsoleSupportTicket, now = Date.now()) {
  const due = dueAt(ticket);
  if (!due) return null;
  if (due.getTime() >= now) {
    const day = dayLabel(due, now);
    return { late: false, text: day ? `Avant ${day} soir` : 'Avant ce soir' };
  }
  // En retard depuis le lendemain de l'échéance.
  const since = new Date(due.getTime() + 1);
  const day = dayLabel(since, now);
  return { late: true, text: day ? `En retard depuis ${day}` : 'En retard depuis ce matin' };
}

/** Réponse attendue au-delà de l'engagement de deux jours ouvrés. */
export const isLate = (ticket: ConsoleSupportTicket, now = Date.now()) => {
  const due = dueAt(ticket);
  return due !== null && due.getTime() < now;
};

export const VIEWS = {
  a_traiter: { label: 'À traiter', keep: (t: ConsoleSupportTicket) => t.status !== 'resolue' },
  attente: { label: 'Attendent une réponse', keep: awaitsTeam },
  retard: { label: 'En retard', keep: (t: ConsoleSupportTicket) => isLate(t) },
  resolues: { label: 'Résolues', keep: (t: ConsoleSupportTicket) => t.status === 'resolue' },
  toutes: { label: 'Toutes', keep: () => true },
} as const;
export type View = keyof typeof VIEWS;

export const PERIODS = [7, 30, 90] as const;

export interface SupportFilters {
  view: View;
  q: string;
  client: string | null;
  kind: SupportKind | null;
  priority: SupportPriority | null;
  /** « moi », « personne » ou l'identifiant d'un membre de l'équipe. */
  assignee: string | null;
  /** Reçues depuis ce nombre de jours. */
  days: number | null;
}

export function readFilters(params: URLSearchParams): SupportFilters {
  const view = params.get('vue');
  const days = Number(params.get('periode'));
  return {
    view: view && view in VIEWS ? (view as View) : 'a_traiter',
    q: params.get('q') ?? '',
    client: params.get('client'),
    kind: supportKindSchema.safeParse(params.get('type')).data ?? null,
    priority: supportPrioritySchema.safeParse(params.get('priorite')).data ?? null,
    assignee: params.get('suivi'),
    days: (PERIODS as readonly number[]).includes(days) ? days : null,
  };
}

/** Paramètres d'adresse des filtres, sans ceux qui ont leur valeur par défaut. */
export function writeFilters(filters: SupportFilters): URLSearchParams {
  const entries: [string, string | null][] = [
    ['vue', filters.view === 'a_traiter' ? null : filters.view],
    ['q', filters.q.trim() || null],
    ['client', filters.client],
    ['type', filters.kind],
    ['priorite', filters.priority],
    ['suivi', filters.assignee],
    ['periode', filters.days ? String(filters.days) : null],
  ];
  return new URLSearchParams(entries.filter((entry): entry is [string, string] => !!entry[1]));
}

/** Demandes qui passent les filtres (hors recherche, faite par l'API). */
export function applyFilters(
  tickets: ConsoleSupportTicket[],
  filters: SupportFilters,
  me: string | null,
  now = Date.now(),
): ConsoleSupportTicket[] {
  const since = filters.days ? now - filters.days * 86_400_000 : null;
  return tickets.filter((ticket) => {
    if (!VIEWS[filters.view].keep(ticket)) return false;
    if (filters.client && ticket.organisationId !== filters.client) return false;
    if (filters.kind && ticket.kind !== filters.kind) return false;
    if (filters.priority && ticket.priority !== filters.priority) return false;
    if (filters.assignee === 'personne' && ticket.assignee) return false;
    if (filters.assignee === 'moi' && ticket.assignee?.id !== me) return false;
    if (
      filters.assignee &&
      filters.assignee !== 'moi' &&
      filters.assignee !== 'personne' &&
      ticket.assignee?.id !== filters.assignee
    ) {
      return false;
    }
    if (since !== null && Date.parse(ticket.createdAt) < since) return false;
    return true;
  });
}

/** Ordre de la liste : les urgentes d'abord, puis la plus récemment active. */
export function sortTickets(tickets: ConsoleSupportTicket[]) {
  const rank = (t: ConsoleSupportTicket) => (t.priority === 'urgente' ? 0 : 1);
  return [...tickets].sort(
    (a, b) => rank(a) - rank(b) || b.lastMessageAt.localeCompare(a.lastMessageAt),
  );
}

const median = (values: number[]) => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
};

const HOUR = 3_600_000;

/**
 * Délais des demandes reçues sur la période : première réponse et résolution (médianes, en
 * heures), part des premières réponses dans l'engagement, demandes en retard aujourd'hui.
 */
export function supportStats(tickets: ConsoleSupportTicket[], days: number, now = Date.now()) {
  const since = now - days * 86_400_000;
  const received = tickets.filter((t) => Date.parse(t.createdAt) >= since);
  const answered = received.filter((t) => t.firstResponseAt);
  const onTime = answered.filter(
    (t) => Date.parse(t.firstResponseAt!) <= supportDueAt(t.createdAt).getTime(),
  );
  const resolved = received.filter((t) => t.resolvedAt);
  return {
    received: received.length,
    answered: answered.length,
    onTimeShare: answered.length ? onTime.length / answered.length : null,
    medianFirstResponseHours: median(
      answered.map((t) => (Date.parse(t.firstResponseAt!) - Date.parse(t.createdAt)) / HOUR),
    ),
    medianResolutionHours: median(
      resolved.map((t) => (Date.parse(t.resolvedAt!) - Date.parse(t.createdAt)) / HOUR),
    ),
    late: tickets.filter((t) => isLate(t, now)).length,
  };
}
