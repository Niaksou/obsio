import {
  SUPPORT_KIND_LABELS,
  SUPPORT_KINDS,
  SUPPORT_STATUS_LABELS,
  supportKindSchema,
  type SupportTicket,
} from '@obsio/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocation } from 'react-router';
import { api } from '../api.js';
import { Loading } from '../components/Loading.js';
import { MutationError } from '../components/MutationError.js';
import { keys, useRole } from '../queries.js';

/** Page d'où l'utilisateur est venu (lien du menu), jointe à la demande. */
function usePreviousPage(): string | null {
  const state: unknown = useLocation().state;
  const from = (state as { from?: unknown } | null)?.from;
  return typeof from === 'string' && from.startsWith('/') && from !== '/support'
    ? from.slice(0, 500)
    : null;
}

const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

/** Aide et support : demandes adressées à l'équipe Obsio, et ses réponses. */
export function SupportPage() {
  const admin = useRole() === 'admin';
  const tickets = useQuery({ queryKey: keys.supportTickets, queryFn: api.supportTickets });
  const [sent, setSent] = useState(false);

  return (
    <div className="page">
      <div className="title-row">
        <h1>Aide et support</h1>
      </div>
      <p className="hint support-intro">
        Un problème, une question ou une idée : écrivez à l’équipe Obsio. Elle répond ici et par
        e-mail, en général sous deux jours ouvrés.
      </p>
      {sent ? (
        <div className="card support-sent" role="status">
          <p>Demande envoyée. Vous recevrez la réponse par e-mail.</p>
          <button type="button" className="quiet" onClick={() => setSent(false)}>
            Envoyer une autre demande
          </button>
        </div>
      ) : (
        <SupportForm onSent={() => setSent(true)} />
      )}

      <h2>{admin ? 'Demandes de l’organisation' : 'Mes demandes'}</h2>
      {tickets.isPending && <Loading inline />}
      {tickets.error && <p className="error">{tickets.error.message}</p>}
      {tickets.data?.length === 0 && <p className="empty">Aucune demande pour l’instant.</p>}
      {tickets.data && tickets.data.length > 0 && (
        <ul className="rows support-tickets">
          {tickets.data.map((ticket) => (
            <TicketRow key={ticket.id} ticket={ticket} />
          ))}
        </ul>
      )}
    </div>
  );
}

function SupportForm({ onSent }: { onSent: () => void }) {
  const queryClient = useQueryClient();
  const page = usePreviousPage();
  const create = useMutation({
    mutationFn: api.createSupportTicket,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: keys.supportTickets });
      onSent();
    },
  });

  return (
    <form
      className="card support-form"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const text = (name: string) => String(data.get(name) ?? '').trim();
        create.mutate({
          kind: supportKindSchema.parse(text('kind')),
          subject: text('subject'),
          description: text('description'),
          context: {
            page,
            viewport: `${Math.round(window.innerWidth)}×${Math.round(window.innerHeight)}`,
          },
        });
      }}
    >
      <h3>Nouvelle demande</h3>
      <label>
        Vous signalez
        <select name="kind" defaultValue="bug">
          {SUPPORT_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {SUPPORT_KIND_LABELS[kind]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Sujet
        <input name="subject" required maxLength={200} autoComplete="off" />
      </label>
      <label>
        Description
        <span className="hint" id="support-description-hint">
          Ce que vous faisiez, ce qui s’est passé, ce que vous attendiez.
        </span>
        <textarea
          name="description"
          rows={6}
          required
          maxLength={5000}
          aria-describedby="support-description-hint"
        />
      </label>
      <p className="hint">
        Pour nous aider, la demande indique aussi
        {page ? ` la page que vous consultiez (${page}),` : ''} votre navigateur et la taille de
        votre écran.
      </p>
      <MutationError error={create.error} />
      <div className="panel-actions">
        <button type="submit" disabled={create.isPending}>
          {create.isPending ? 'Envoi…' : 'Envoyer'}
        </button>
      </div>
    </form>
  );
}

function TicketRow({ ticket }: { ticket: SupportTicket }) {
  return (
    <li className="support-ticket">
      <details>
        <summary>
          <span className="row-title">{ticket.subject}</span>
          <span className="row-meta">
            {SUPPORT_KIND_LABELS[ticket.kind]} · {dateTime(ticket.createdAt)}
            {!ticket.mine && ` · ${ticket.authorName}`}
          </span>
          <span className={`badge support-status-${ticket.status}`}>
            {SUPPORT_STATUS_LABELS[ticket.status]}
          </span>
        </summary>
        <p className="support-text">{ticket.description}</p>
        {ticket.reply && (
          <div className="support-reply">
            <p className="row-meta">
              Réponse de l’équipe Obsio, {dateTime(ticket.repliedAt ?? ticket.createdAt)}
            </p>
            <p className="support-text">{ticket.reply}</p>
          </div>
        )}
      </details>
    </li>
  );
}
