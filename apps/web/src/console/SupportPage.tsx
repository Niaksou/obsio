import {
  ROLE_LABELS,
  SUPPORT_KIND_LABELS,
  SUPPORT_PRIORITIES,
  SUPPORT_PRIORITY_LABELS,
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
import { useMe } from '../queries.js';
import {
  consoleApi,
  useReplySupportTicket,
  useStaff,
  useSupport,
  useSupportTicket,
  useUpdateSupportTicket,
} from './api.js';
import { formatTime, SupportReplyBox, SupportThread } from '../support/SupportThread.js';

const iconProps = { size: 18, strokeWidth: 1.5, 'aria-hidden': true } as const;

const FILTERS = {
  a_traiter: { label: 'À traiter', keep: (t: ConsoleSupportTicket) => t.status !== 'resolue' },
  resolues: { label: 'Résolues', keep: (t: ConsoleSupportTicket) => t.status === 'resolue' },
  toutes: { label: 'Toutes', keep: () => true },
} as const;
type Filter = keyof typeof FILTERS;

/** Le client attend une réponse : il a écrit en dernier, demande non résolue. */
export const awaitsTeam = (ticket: ConsoleSupportTicket) =>
  ticket.lastMessageSide === 'client' && ticket.status !== 'resolue';

/** Demandes qui attendent une réponse de l'équipe, pour le compteur de la barre. */
export const openTickets = (tickets: ConsoleSupportTicket[]) => tickets.filter(awaitsTeam).length;

const ticketPath = (t: ConsoleSupportTicket) => `/console/support/${t.organisationId}/${t.id}`;

function StatusBadge({ status }: { status: ConsoleSupportTicket['status'] }) {
  return <span className={`badge support-status-${status}`}>{SUPPORT_STATUS_LABELS[status]}</span>;
}

function PriorityBadge({ priority }: { priority: ConsoleSupportTicket['priority'] }) {
  return (
    <span className={`badge support-priority-${priority}`}>
      {SUPPORT_PRIORITY_LABELS[priority]}
    </span>
  );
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
                <th scope="col">Suivie par</th>
                <th scope="col">Dernier message</th>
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
                  <td className="muted-cell" data-label="Suivie par">
                    {ticket.assignee?.name ?? '—'}
                  </td>
                  <td className="muted-cell" data-label="Dernier message">
                    {formatTime(ticket.lastMessageAt)}
                    {awaitsTeam(ticket) && (
                      <span className="support-waiting">Attend une réponse</span>
                    )}
                  </td>
                  <td data-label="État">
                    <StatusBadge status={ticket.status} />
                    {ticket.priority !== 'normale' && <PriorityBadge priority={ticket.priority} />}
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

/** Une demande : son fil, la réponse, le contexte et l'état. */
export function SupportTicketPage() {
  const { organisationId = '', ticketId = '' } = useParams();
  const { data, error, isPending } = useSupportTicket(organisationId, ticketId);
  const reply = useReplySupportTicket(organisationId, ticketId);

  if (isPending) return <Loading />;
  if (error) return <p className="error">{error.message}</p>;
  const { ticket, messages } = data;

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
              {SUPPORT_KIND_LABELS[ticket.kind]} · {ticket.organisationName} · reçue le{' '}
              {formatTime(ticket.createdAt)}
            </p>
            <h1>{ticket.subject}</h1>
          </div>
          <SupportThread messages={messages} self="equipe" />
          <SupportReplyBox
            label="Votre réponse"
            pending={reply.isPending}
            error={reply.error}
            submitLabel="Envoyer au client"
            uploader={(input) => consoleApi.supportUpload(organisationId, input)}
            onSend={(body, attachments, form) =>
              reply.mutateAsync({
                body,
                attachments,
                status: supportStatusSchema.parse(form.get('status')),
              })
            }
          >
            <label className="support-after">
              Après l’envoi, la demande est
              <select name="status" defaultValue="en_cours">
                {SUPPORT_STATUSES.filter((status) => status !== 'nouvelle').map((status) => (
                  <option key={status} value={status}>
                    {SUPPORT_STATUS_LABELS[status].toLowerCase()}
                  </option>
                ))}
              </select>
            </label>
          </SupportReplyBox>
          <p className="hint">Le client reçoit votre réponse par e-mail, avec son texte.</p>
        </div>
        <TicketPanel ticket={ticket} />
      </div>
    </div>
  );
}

function TicketPanel({ ticket }: { ticket: ConsoleSupportTicket }) {
  const update = useUpdateSupportTicket(ticket.organisationId, ticket.id);
  const { context } = ticket;
  return (
    <aside className="console-panel">
      <div className="console-panel-head">
        <h2>Demande</h2>
        <StatusBadge status={ticket.status} />
      </div>
      <div className="segmented segmented-small" role="group" aria-label="État">
        {SUPPORT_STATUSES.map((status) => (
          <button
            key={status}
            type="button"
            aria-pressed={ticket.status === status}
            disabled={update.isPending}
            onClick={() => update.mutate({ status })}
          >
            {SUPPORT_STATUS_LABELS[status]}
          </button>
        ))}
      </div>
      <div className="support-field">
        <span>Priorité</span>
        <div className="segmented segmented-small" role="group" aria-label="Priorité">
          {SUPPORT_PRIORITIES.map((priority) => (
            <button
              key={priority}
              type="button"
              aria-pressed={ticket.priority === priority}
              disabled={update.isPending}
              onClick={() => update.mutate({ priority })}
            >
              {SUPPORT_PRIORITY_LABELS[priority]}
            </button>
          ))}
        </div>
      </div>
      <AssigneeField ticket={ticket} onChange={(assigneeId) => update.mutate({ assigneeId })} />
      <MutationError error={update.error} />
      <dl className="details">
        <dt>Client</dt>
        <dd>
          <Link to={`/console/clients/${ticket.organisationId}`}>{ticket.organisationName}</Link>
        </dd>
        <dt>Auteur</dt>
        <dd>
          {ticket.authorName} ({roleLabel(ticket.authorRole)})
          <br />
          <a href={`mailto:${ticket.authorEmail}`}>{ticket.authorEmail}</a>
        </dd>
        <dt>Page</dt>
        <dd>{context.page ? <code>{context.page}</code> : '—'}</dd>
        <dt>Navigateur</dt>
        <dd className="support-agent">{context.userAgent ?? '—'}</dd>
        <dt>Écran</dt>
        <dd>{context.viewport ?? '—'}</dd>
      </dl>
    </aside>
  );
}

/** Membre de l'équipe qui suit la demande ; « Me la confier » en un clic. */
function AssigneeField({
  ticket,
  onChange,
}: {
  ticket: ConsoleSupportTicket;
  onChange: (assigneeId: string | null) => void;
}) {
  const { data: team } = useStaff();
  const me = useMe().data?.user.id;
  return (
    <div className="support-assignee">
      <label>
        Suivie par
        <select
          value={ticket.assignee?.id ?? ''}
          disabled={!team}
          onChange={(event) => onChange(event.target.value || null)}
        >
          <option value="">Personne</option>
          {team?.map((member) => (
            <option key={member.id} value={member.id}>
              {member.name}
            </option>
          ))}
        </select>
      </label>
      {me && ticket.assignee?.id !== me && (
        <button type="button" className="quiet" onClick={() => onChange(me)}>
          Me la confier
        </button>
      )}
    </div>
  );
}
