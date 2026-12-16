import {
  ROLE_LABELS,
  SUPPORT_KIND_LABELS,
  SUPPORT_STATUS_LABELS,
  SUPPORT_STATUSES,
  memberRoleSchema,
  supportStatusSchema,
  type ConsoleSupportTicket,
} from '@obsio/shared';
import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Loading } from '../components/Loading.js';
import { MutationError } from '../components/MutationError.js';
import { useSupport, useSupportTicket, useUpdateSupportTicket } from './api.js';

const iconProps = { size: 18, strokeWidth: 1.5, 'aria-hidden': true } as const;
const timeFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
const formatTime = (iso: string) => timeFormat.format(new Date(iso));

const FILTERS = {
  a_traiter: { label: 'À traiter', keep: (t: ConsoleSupportTicket) => t.status !== 'resolue' },
  resolues: { label: 'Résolues', keep: (t: ConsoleSupportTicket) => t.status === 'resolue' },
  toutes: { label: 'Toutes', keep: () => true },
} as const;
type Filter = keyof typeof FILTERS;

/** Demandes à traiter (nouvelles ou en cours), pour le compteur de la barre. */
export const openTickets = (tickets: ConsoleSupportTicket[]) =>
  tickets.filter((ticket) => ticket.status !== 'resolue').length;

const ticketPath = (t: ConsoleSupportTicket) => `/console/support/${t.organisationId}/${t.id}`;

function StatusBadge({ status }: { status: ConsoleSupportTicket['status'] }) {
  return <span className={`badge support-status-${status}`}>{SUPPORT_STATUS_LABELS[status]}</span>;
}

/** Demandes de tous les clients, la plus récente d'abord. */
export function SupportPage() {
  const { data: tickets, error, isPending } = useSupport();
  const [filter, setFilter] = useState<Filter>('a_traiter');
  const navigate = useNavigate();

  if (isPending) return <Loading />;
  if (error) return <p className="error">{error.message}</p>;
  const shown = tickets.filter(FILTERS[filter].keep);

  return (
    <div className="console-page">
      <div className="console-head">
        <div className="console-title">
          <h1>Support</h1>
          <p className="hint">
            Demandes envoyées par les clients depuis « Aide et support ». L’auteur reçoit votre
            réponse par e-mail.
          </p>
        </div>
        <div className="segmented segmented-small" role="group" aria-label="Demandes">
          {(Object.keys(FILTERS) as Filter[]).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => setFilter(key)}
            >
              {FILTERS[key].label}
            </button>
          ))}
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="empty">
          {filter === 'a_traiter' ? 'Aucune demande à traiter' : 'Aucune demande'}
        </p>
      ) : (
        <div className="console-table-wrap">
          <table className="console-table">
            <thead>
              <tr>
                <th scope="col">Sujet</th>
                <th scope="col">Client</th>
                <th scope="col">Type</th>
                <th scope="col">Reçue</th>
                <th scope="col">État</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((ticket) => (
                <tr key={ticket.id} onClick={() => void navigate(ticketPath(ticket))}>
                  <th scope="row">
                    <Link
                      to={ticketPath(ticket)}
                      className="support-subject"
                      onClick={(event) => event.stopPropagation()}
                    >
                      {ticket.subject}
                    </Link>
                    <small className="support-author">{ticket.authorName}</small>
                  </th>
                  <td data-label="Client">{ticket.organisationName}</td>
                  <td data-label="Type">{SUPPORT_KIND_LABELS[ticket.kind]}</td>
                  <td className="muted-cell" data-label="Reçue">
                    {formatTime(ticket.createdAt)}
                  </td>
                  <td data-label="État">
                    <StatusBadge status={ticket.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function roleLabel(role: string | null) {
  if (!role) return 'a quitté l’organisation';
  const parsed = memberRoleSchema.safeParse(role);
  return parsed.success ? ROLE_LABELS[parsed.data] : role;
}

/** Une demande : son contenu, son contexte, la réponse et l'état. */
export function SupportTicketPage() {
  const { organisationId = '', ticketId = '' } = useParams();
  const { data: ticket, error, isPending } = useSupportTicket(organisationId, ticketId);

  if (isPending) return <Loading />;
  if (error) return <p className="error">{error.message}</p>;
  const { context } = ticket;

  return (
    <div className="console-page">
      <Link to="/console/support" className="console-back">
        <ArrowLeft {...iconProps} />
        Toutes les demandes
      </Link>
      <div className="client-layout">
        <div className="client-main support-detail">
          <div className="console-title">
            <p className="hint">
              {SUPPORT_KIND_LABELS[ticket.kind]} · reçue le {formatTime(ticket.createdAt)}
            </p>
            <h1>{ticket.subject}</h1>
          </div>
          <p className="support-text">{ticket.description}</p>
          <dl className="details">
            <dt>Client</dt>
            <dd>
              <Link to={`/console/clients/${ticket.organisationId}`}>
                {ticket.organisationName}
              </Link>
            </dd>
            <dt>Auteur</dt>
            <dd>
              {ticket.authorName} ({roleLabel(ticket.authorRole)}),{' '}
              <a href={`mailto:${ticket.authorEmail}`}>{ticket.authorEmail}</a>
            </dd>
            <dt>Page</dt>
            <dd>{context.page ? <code>{context.page}</code> : '—'}</dd>
            <dt>Navigateur</dt>
            <dd className="support-agent">{context.userAgent ?? '—'}</dd>
            <dt>Écran</dt>
            <dd>{context.viewport ?? '—'}</dd>
          </dl>
        </div>
        {/* La clé remet le formulaire à jour quand la demande change (autre demande, réponse). */}
        <ReplyPanel key={`${ticket.id}-${ticket.updatedAt}`} ticket={ticket} />
      </div>
    </div>
  );
}

function ReplyPanel({ ticket }: { ticket: ConsoleSupportTicket }) {
  const update = useUpdateSupportTicket(ticket.organisationId, ticket.id);

  return (
    <form
      className="console-panel"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const reply = String(data.get('reply') ?? '').trim();
        const status = supportStatusSchema.parse(data.get('status'));
        update.mutate({ status, ...(reply && reply !== ticket.reply ? { reply } : {}) });
      }}
    >
      <div className="console-panel-head">
        <div>
          <h2>Réponse</h2>
          <p className="hint">
            {ticket.repliedAt
              ? `Envoyée le ${formatTime(ticket.repliedAt)}. La modifier renvoie un e-mail.`
              : 'Envoyée par e-mail à l’auteur et affichée dans sa page « Aide et support ».'}
          </p>
        </div>
        <StatusBadge status={ticket.status} />
      </div>
      <label>
        Message
        <textarea name="reply" rows={8} maxLength={5000} defaultValue={ticket.reply ?? ''} />
      </label>
      <label>
        État
        <select
          name="status"
          defaultValue={ticket.status === 'nouvelle' ? 'en_cours' : ticket.status}
        >
          {SUPPORT_STATUSES.map((status) => (
            <option key={status} value={status}>
              {SUPPORT_STATUS_LABELS[status]}
            </option>
          ))}
        </select>
      </label>
      <MutationError error={update.error} />
      <div className="console-actions">
        <button type="submit" disabled={update.isPending}>
          {update.isPending ? 'Envoi…' : 'Enregistrer'}
        </button>
      </div>
    </form>
  );
}
