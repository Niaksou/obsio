import {
  ROLE_LABELS,
  SUPPORT_KIND_LABELS,
  SUPPORT_KINDS,
  SUPPORT_PRIORITIES,
  SUPPORT_PRIORITY_LABELS,
  SUPPORT_STATUS_LABELS,
  SUPPORT_STATUSES,
  memberRoleSchema,
  supportKindSchema,
  supportPrioritySchema,
  supportStatusSchema,
  type ConsoleSupportTicket,
} from '@obsio/shared';
import { ArrowLeft, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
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
import {
  applyFilters,
  awaitsTeam,
  dueAt,
  isLate,
  supportStats,
  PERIODS,
  readFilters,
  sortTickets,
  VIEWS,
  writeFilters,
  type SupportFilters,
  type View,
} from './supportFilters.js';

const iconProps = { size: 18, strokeWidth: 1.5, 'aria-hidden': true } as const;

/** Demandes qui attendent une réponse de l'équipe, pour le compteur de la barre. */
export const openTickets = (tickets: ConsoleSupportTicket[]) => tickets.filter(awaitsTeam).length;

const dayFormat = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});
const percent = new Intl.NumberFormat('fr-FR', { style: 'percent' });

/** Durée lisible : en heures sous deux jours, sinon en jours. */
function formatHours(hours: number | null) {
  if (hours === null) return '—';
  if (hours < 1) return 'moins d’1 h';
  if (hours < 48) return `${Math.round(hours)} h`;
  return `${Math.round(hours / 24)} j`;
}

/** Où en est la réponse attendue : échéance, ou retard. */
function Deadline({ ticket }: { ticket: ConsoleSupportTicket }) {
  const due = dueAt(ticket);
  if (!due) return null;
  return isLate(ticket) ? (
    <span className="support-late">En retard, due le {dayFormat.format(due)}</span>
  ) : (
    <span className="support-waiting">Réponse avant {dayFormat.format(due)} soir</span>
  );
}

/** Délais de réponse sur 30 ou 90 jours, d'après les demandes reçues. */
function SupportFigures({ tickets }: { tickets: ConsoleSupportTicket[] }) {
  const [days, setDays] = useState(30);
  const stats = supportStats(tickets, days);
  return (
    <section className="support-figures" aria-label="Délais de réponse">
      <div className="support-figures-head">
        <h2>Délais de réponse</h2>
        <div className="segmented segmented-small" role="group" aria-label="Période">
          {[30, 90].map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={days === value}
              onClick={() => setDays(value)}
            >
              {value} jours
            </button>
          ))}
        </div>
      </div>
      <dl className="console-figures">
        <div className="lead">
          <dt>Dans les 2 jours ouvrés</dt>
          <dd>{stats.onTimeShare === null ? '—' : percent.format(stats.onTimeShare)}</dd>
          <span className="lead-note">
            des premières réponses ({stats.answered} sur {stats.received} demandes reçues)
          </span>
        </div>
        <div>
          <dt>Première réponse, médiane</dt>
          <dd>{formatHours(stats.medianFirstResponseHours)}</dd>
        </div>
        <div>
          <dt>Résolution, médiane</dt>
          <dd>{formatHours(stats.medianResolutionHours)}</dd>
        </div>
        <div>
          <dt>En retard aujourd’hui</dt>
          <dd className={stats.late > 0 ? 'support-late-figure' : undefined}>{stats.late}</dd>
        </div>
      </dl>
    </section>
  );
}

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

/** Recherche tapée, envoyée à l'API une fois la frappe arrêtée. */
function useDebounced(value: string, delay = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/** Demandes de tous les clients, filtrées d'après l'adresse de la page. */
export function SupportPage() {
  const [params, setParams] = useSearchParams();
  const filters = readFilters(params);
  const [typed, setTyped] = useState(filters.q);
  const q = useDebounced(typed.trim());
  const { data: tickets, error, isPending, isFetching } = useSupport(q);
  const { data: team } = useStaff();
  const me = useMe().data?.user.id ?? null;
  const navigate = useNavigate();

  const update = (changes: Partial<SupportFilters>) =>
    setParams(writeFilters({ ...filters, q, ...changes }), { replace: true });
  // La recherche rejoint l'adresse une fois envoyée.
  useEffect(() => {
    if (q !== filters.q) setParams(writeFilters({ ...filters, q }), { replace: true });
  }, [q, filters, setParams]);

  const clients = [
    ...new Map((tickets ?? []).map((t) => [t.organisationId, t.organisationName])),
  ].sort((a, b) => a[1].localeCompare(b[1], 'fr'));
  const shown = tickets ? sortTickets(applyFilters(tickets, filters, me)) : [];
  const filtered =
    !!q || filters.client || filters.kind || filters.priority || filters.assignee || filters.days;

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
          {(Object.keys(VIEWS) as View[]).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={filters.view === key}
              onClick={() => update({ view: key })}
            >
              {VIEWS[key].label}
            </button>
          ))}
        </div>
      </div>

      {tickets && !q && <SupportFigures tickets={tickets} />}

      <div className="support-filters">
        <label className="support-search">
          <span className="visually-hidden">Rechercher</span>
          <Search {...iconProps} />
          <input
            type="search"
            placeholder="Rechercher dans les sujets et les messages"
            value={typed}
            maxLength={200}
            onChange={(event) => setTyped(event.target.value)}
          />
        </label>
        <div className="support-presets" role="group" aria-label="Raccourcis">
          <button
            type="button"
            className="quiet"
            aria-pressed={filters.assignee === 'moi'}
            onClick={() => update({ assignee: filters.assignee === 'moi' ? null : 'moi' })}
          >
            À moi
          </button>
          <button
            type="button"
            className="quiet"
            aria-pressed={filters.assignee === 'personne'}
            onClick={() =>
              update({ assignee: filters.assignee === 'personne' ? null : 'personne' })
            }
          >
            Non assignées
          </button>
          <button
            type="button"
            className="quiet"
            aria-pressed={filters.priority === 'urgente'}
            onClick={() => update({ priority: filters.priority === 'urgente' ? null : 'urgente' })}
          >
            Urgentes
          </button>
        </div>
        <div className="support-selects">
          <select
            aria-label="Client"
            value={filters.client ?? ''}
            onChange={(event) => update({ client: event.target.value || null })}
          >
            <option value="">Tous les clients</option>
            {clients.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <select
            aria-label="Type"
            value={filters.kind ?? ''}
            onChange={(event) =>
              update({ kind: supportKindSchema.safeParse(event.target.value).data ?? null })
            }
          >
            <option value="">Tous les types</option>
            {SUPPORT_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {SUPPORT_KIND_LABELS[kind]}
              </option>
            ))}
          </select>
          <select
            aria-label="Priorité"
            value={filters.priority ?? ''}
            onChange={(event) =>
              update({
                priority: supportPrioritySchema.safeParse(event.target.value).data ?? null,
              })
            }
          >
            <option value="">Toutes priorités</option>
            {SUPPORT_PRIORITIES.map((priority) => (
              <option key={priority} value={priority}>
                {SUPPORT_PRIORITY_LABELS[priority]}
              </option>
            ))}
          </select>
          <select
            aria-label="Suivie par"
            value={filters.assignee ?? ''}
            onChange={(event) => update({ assignee: event.target.value || null })}
          >
            <option value="">Suivies par tous</option>
            <option value="moi">Moi</option>
            <option value="personne">Personne</option>
            {team
              ?.filter((member) => member.id !== me)
              .map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name}
                </option>
              ))}
          </select>
          <select
            aria-label="Période"
            value={filters.days ?? ''}
            onChange={(event) => update({ days: Number(event.target.value) || null })}
          >
            <option value="">Depuis le début</option>
            {PERIODS.map((days) => (
              <option key={days} value={days}>
                Reçues ces {days} jours
              </option>
            ))}
          </select>
          {filtered && (
            <button
              type="button"
              className="quiet"
              onClick={() => {
                setTyped('');
                setParams(
                  writeFilters({ ...readFilters(new URLSearchParams()), view: filters.view }),
                  {
                    replace: true,
                  },
                );
              }}
            >
              Effacer les filtres
            </button>
          )}
        </div>
      </div>

      {isPending && <Loading inline />}
      {error && <p className="error">{error.message}</p>}
      {tickets && (
        <p className="hint" aria-live="polite">
          {shown.length} demande{shown.length > 1 ? 's' : ''}
          {isFetching && ' · recherche…'}
        </p>
      )}
      {tickets && shown.length === 0 && (
        <p className="empty">
          {filtered ? 'Aucune demande ne correspond' : 'Aucune demande dans cette vue'}
        </p>
      )}
      {shown.length > 0 && (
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
                    {awaitsTeam(ticket) && <Deadline ticket={ticket} />}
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
      <Deadline ticket={ticket} />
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
