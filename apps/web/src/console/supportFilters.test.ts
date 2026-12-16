import type { ConsoleSupportTicket } from '@obsio/shared';
import { describe, expect, it } from 'vitest';
import { applyFilters, readFilters, sortTickets, writeFilters } from './supportFilters.js';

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
