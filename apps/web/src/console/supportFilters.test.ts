import type { ConsoleSupportTicket } from '@obsio/shared';
import { describe, expect, it } from 'vitest';
import {
  applyFilters,
  deadlineLabel,
  isLate,
  readFilters,
  sortTickets,
  supportStats,
  writeFilters,
} from './supportFilters.js';

const now = Date.parse('2026-12-16T12:00:00Z');

function ticket(id: string, changes: Partial<ConsoleSupportTicket> = {}): ConsoleSupportTicket {
  return {
    id,
    createdAt: '2026-12-15T09:00:00Z',
    kind: 'bug',
    subject: id,
    status: 'nouvelle',
    authorName: 'Alice',
    lastMessageAt: '2026-12-15T09:00:00Z',
    lastMessageSide: 'client',
    messageCount: 1,
    organisationId: 'org-a',
    organisationName: 'Usine A',
    authorEmail: 'alice@example.org',
    authorRole: 'admin',
    context: { page: null, userAgent: null, viewport: null },
    updatedAt: '2026-12-15T09:00:00Z',
    priority: 'normale',
    assignee: null,
    awaitingSince: '2026-12-15T09:00:00Z',
    firstResponseAt: null,
    resolvedAt: null,
    ...changes,
  };
}

const tickets = [
  ticket('a'),
  ticket('b', {
    status: 'en_cours',
    lastMessageSide: 'equipe',
    assignee: { id: 'me', name: 'Moi' },
  }),
  ticket('c', { status: 'resolue', organisationId: 'org-b', priority: 'urgente' }),
  ticket('d', { createdAt: '2026-10-01T09:00:00Z', kind: 'question', priority: 'urgente' }),
];

const ids = (list: ConsoleSupportTicket[]) => list.map((t) => t.id);
const filter = (query: string) =>
  ids(applyFilters(tickets, readFilters(new URLSearchParams(query)), 'me', now));

describe('filtres du support', () => {
  it('montre par défaut les demandes à traiter', () => {
    expect(filter('')).toEqual(['a', 'b', 'd']);
    expect(filter('vue=toutes')).toEqual(['a', 'b', 'c', 'd']);
    expect(filter('vue=resolues')).toEqual(['c']);
    expect(filter('vue=attente')).toEqual(['a', 'd']);
  });

  it('combine client, type, priorité, responsable et période', () => {
    expect(filter('vue=toutes&client=org-b')).toEqual(['c']);
    expect(filter('type=question')).toEqual(['d']);
    expect(filter('vue=toutes&priorite=urgente')).toEqual(['c', 'd']);
    expect(filter('suivi=moi')).toEqual(['b']);
    expect(filter('suivi=personne')).toEqual(['a', 'd']);
    expect(filter('periode=30')).toEqual(['a', 'b']);
  });

  it('ignore une valeur inconnue et n’écrit que ce qui diffère du défaut', () => {
    expect(readFilters(new URLSearchParams('vue=nimporte&type=x&periode=12'))).toMatchObject({
      view: 'a_traiter',
      kind: null,
      days: null,
    });
    const filters = readFilters(new URLSearchParams('q=%20plan%20&priorite=urgente'));
    expect(writeFilters(filters).toString()).toBe('q=plan&priorite=urgente');
  });

  it('met les urgentes en tête', () => {
    expect(ids(sortTickets(tickets))).toEqual(['c', 'd', 'a', 'b']);
  });
});

describe('délais de réponse', () => {
  // Mardi 15 décembre 2026, 10 h à Paris : due le jeudi 17 au soir.
  const waiting = ticket('w', { awaitingSince: '2026-12-15T09:00:00Z' });

  it('dit l’échéance en quelques mots', () => {
    const at = (iso: string) => deadlineLabel(waiting, Date.parse(iso));
    expect(at('2026-12-15T10:00:00Z')).toEqual({ late: false, text: 'Avant jeudi soir' });
    expect(at('2026-12-17T08:00:00Z')).toEqual({ late: false, text: 'Avant ce soir' });
    expect(at('2026-12-18T08:00:00Z')).toEqual({ late: true, text: 'En retard depuis ce matin' });
    expect(at('2026-12-21T08:00:00Z')).toEqual({ late: true, text: 'En retard depuis vendredi' });
    expect(at('2027-01-04T08:00:00Z')).toEqual({ late: true, text: 'En retard depuis le 18 déc.' });
    expect(deadlineLabel({ ...waiting, status: 'resolue' })).toBeNull();
  });

  it('en retard après la fin du 2e jour ouvré', () => {
    expect(isLate(waiting, Date.parse('2026-12-17T22:00:00Z'))).toBe(false);
    expect(isLate(waiting, Date.parse('2026-12-17T23:00:00Z'))).toBe(true);
    expect(isLate({ ...waiting, status: 'resolue' }, Date.parse('2027-01-10T00:00:00Z'))).toBe(
      false,
    );
    expect(isLate({ ...waiting, awaitingSince: null }, Date.parse('2027-01-10T00:00:00Z'))).toBe(
      false,
    );
  });

  it('mesure la première réponse, la résolution et la part dans l’engagement', () => {
    const list = [
      ticket('1', {
        createdAt: '2026-12-01T09:00:00Z',
        firstResponseAt: '2026-12-01T13:00:00Z',
        resolvedAt: '2026-12-02T09:00:00Z',
        awaitingSince: null,
      }),
      ticket('2', {
        createdAt: '2026-12-07T09:00:00Z',
        // Lundi → réponse le vendredi suivant : hors engagement (due le mercredi soir).
        firstResponseAt: '2026-12-11T09:00:00Z',
        awaitingSince: null,
      }),
      ticket('3', { createdAt: '2026-12-10T09:00:00Z', awaitingSince: '2026-12-10T09:00:00Z' }),
      ticket('vieux', { createdAt: '2026-09-01T09:00:00Z', awaitingSince: null }),
    ];
    expect(supportStats(list, 30, now)).toEqual({
      received: 3,
      answered: 2,
      onTimeShare: 0.5,
      medianFirstResponseHours: (4 + 96) / 2,
      medianResolutionHours: 24,
      late: 1,
    });
  });
});
