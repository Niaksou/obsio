// Jours ouvrés en France, à l'heure de Paris : ni samedi, ni dimanche, ni jour férié. Sert à
// l'engagement de réponse du support (CGV, article 7 : deux jours ouvrés).

/** Date du calendrier à Paris (AAAA-MM-JJ) d'un instant. */
function parisDay(instant: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

/** Dimanche de Pâques (algorithme de Meeus, calendrier grégorien), en UTC. */
function easter(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

const iso = (date: Date) => date.toISOString().slice(0, 10);
const plusDays = (date: Date, days: number) => new Date(date.getTime() + days * 86_400_000);

/** Jours fériés de l'année en métropole (AAAA-MM-JJ). */
export function frenchHolidays(year: number): Set<string> {
  const sunday = easter(year);
  return new Set([
    `${year}-01-01`,
    iso(plusDays(sunday, 1)), // lundi de Pâques
    `${year}-05-01`,
    `${year}-05-08`,
    iso(plusDays(sunday, 39)), // Ascension
    iso(plusDays(sunday, 50)), // lundi de Pentecôte
    `${year}-07-14`,
    `${year}-08-15`,
    `${year}-11-01`,
    `${year}-11-11`,
    `${year}-12-25`,
  ]);
}

/** Jour du calendrier (AAAA-MM-JJ) ouvré : ni week-end ni jour férié. */
export function isBusinessDay(day: string): boolean {
  const date = new Date(`${day}T12:00:00Z`);
  const weekday = date.getUTCDay();
  if (weekday === 0 || weekday === 6) return false;
  return !frenchHolidays(date.getUTCFullYear()).has(day);
}

/** Fin d'un jour du calendrier à Paris (23:59:59,999), en instant. */
function endOfParisDay(day: string): Date {
  // Minuit du lendemain à Paris : on part de midi UTC du lendemain et on recule de l'écart.
  const next = iso(plusDays(new Date(`${day}T12:00:00Z`), 1));
  const noonUtc = new Date(`${next}T12:00:00Z`);
  const parisNoon = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Paris',
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(noonUtc);
  const offsetHours = Number(parisNoon) - 12;
  return new Date(Date.parse(`${next}T00:00:00Z`) - offsetHours * 3_600_000 - 1);
}

/**
 * Échéance d'une réponse attendue depuis `since` : fin du `days`-ième jour ouvré qui suit le jour
 * de réception (à Paris). Reçue un vendredi, avec deux jours : due le mardi soir.
 */
export function businessDeadline(since: Date, days: number): Date {
  let day = parisDay(since);
  let counted = 0;
  while (counted < days) {
    day = iso(plusDays(new Date(`${day}T12:00:00Z`), 1));
    if (isBusinessDay(day)) counted += 1;
  }
  return endOfParisDay(day);
}

/** Engagement de réponse du support, en jours ouvrés (CGV, article 7). */
export const SUPPORT_RESPONSE_BUSINESS_DAYS = 2;

/** Échéance de la réponse du support à un message reçu à cet instant. */
export function supportDueAt(since: Date | string): Date {
  return businessDeadline(new Date(since), SUPPORT_RESPONSE_BUSINESS_DAYS);
}
