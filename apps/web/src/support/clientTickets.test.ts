import type { SupportTicket } from '@obsio/shared';
import { describe, expect, it } from 'vitest';
import { splitTickets } from './clientTickets.js';

function ticket(id: string, changes: Partial<SupportTicket> = {}): SupportTicket {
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
    mine: true,
    unread: false,
    ...changes,
  };
}

describe('demandes du client', () => {
  it('range une demande résolue une fois sa réponse lue', () => {
    const { current, resolved } = splitTickets([
      ticket('nouvelle'),
      ticket('en-cours', { status: 'en_cours', unread: true }),
      ticket('resolue-non-lue', { status: 'resolue', unread: true }),
      ticket('resolue-lue', { status: 'resolue' }),
    ]);
    expect(current.map((t) => t.id)).toEqual(['nouvelle', 'en-cours', 'resolue-non-lue']);
    expect(resolved.map((t) => t.id)).toEqual(['resolue-lue']);
  });
});
