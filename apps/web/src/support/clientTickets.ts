import type { SupportTicket } from '@obsio/shared';

/**
 * Liste du client : les demandes ouvertes, et celles dont la réponse finale n'est pas encore lue ;
 * une demande résolue et lue passe dans « Demandes résolues ». Elle se rouvre si le client y répond.
 */
export function splitTickets(tickets: SupportTicket[]) {
  const settled = (ticket: SupportTicket) => ticket.status === 'resolue' && !ticket.unread;
  return {
    current: tickets.filter((ticket) => !settled(ticket)),
    resolved: tickets.filter(settled),
  };
}
