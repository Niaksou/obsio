import {
  SUPPORT_KIND_LABELS,
  SUPPORT_KINDS,
  SUPPORT_STATUS_LABELS,
  supportKindSchema,
  type SupportTicket,
  type SupportAttachmentInput,
  type SupportTicketCreate,
} from '@obsio/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { api } from '../api.js';
import { Loading } from '../components/Loading.js';
import { MutationError } from '../components/MutationError.js';
import { keys, useRole } from '../queries.js';
import {
  AttachmentPicker,
  CLIENT_ATTACHMENT_HINT,
  formatDay,
  formatTime,
  SupportReplyBox,
  SupportThread,
  uploadAttachments,
} from '../support/SupportThread.js';
import { splitTickets } from '../support/clientTickets.js';

/** Page d'où l'utilisateur est venu (lien du menu), jointe à la demande. */
function usePreviousPage(): string | null {
  const state: unknown = useLocation().state;
  const from = (state as { from?: unknown } | null)?.from;
  return typeof from === 'string' && from.startsWith('/') && !from.startsWith('/support')
    ? from.slice(0, 500)
    : null;
}

export function StatusBadge({ status }: { status: SupportTicket['status'] }) {
  return <span className={`badge support-status-${status}`}>{SUPPORT_STATUS_LABELS[status]}</span>;
}

/** Aide et support : nouvelle demande, et les demandes déjà envoyées. */
export function SupportPage() {
  const admin = useRole() === 'admin';
  const tickets = useQuery({ queryKey: keys.supportTickets, queryFn: api.supportTickets });
  const [writing, setWriting] = useState(false);
  const empty = tickets.data?.length === 0;
  const lists = tickets.data ? splitTickets(tickets.data) : null;

  return (
    <div className="page">
      <div className="title-row">
        <h1>Aide et support</h1>
        {!writing && !empty && (
          <button type="button" className="title-action" onClick={() => setWriting(true)}>
            Nouvelle demande
          </button>
        )}
      </div>
      <p className="hint support-intro">
        Un problème, une question ou une idée : écrivez à l’équipe Obsio. Elle répond ici et par
        e-mail, en général sous deux jours ouvrés.
      </p>
      {(writing || empty) && <SupportForm onCancel={empty ? undefined : () => setWriting(false)} />}

      <h2>{admin ? 'Demandes de l’organisation' : 'Mes demandes'}</h2>
      {tickets.isPending && <Loading inline />}
      {tickets.error && <p className="error">{tickets.error.message}</p>}
      {empty && <p className="empty">Aucune demande pour l’instant.</p>}
      {lists && lists.current.length === 0 && !empty && (
        <p className="empty">Aucune demande en cours</p>
      )}
      {lists && lists.current.length > 0 && <TicketRows tickets={lists.current} />}
      {lists && lists.resolved.length > 0 && (
        <details className="due-more support-resolved">
          <summary>
            Demandes résolues <span className="count">{lists.resolved.length}</span>
          </summary>
          <p className="hint">
            Répondre à une demande résolue la rouvre, avec tout son historique.
          </p>
          <TicketRows tickets={lists.resolved} />
        </details>
      )}
    </div>
  );
}

function TicketRows({ tickets }: { tickets: SupportTicket[] }) {
  return (
    <ul className="rows">
      {tickets.map((ticket) => (
        <li key={ticket.id}>
          <Link to={`/support/${ticket.id}`} className="row-link support-row">
            <span className="row-title">{ticket.subject}</span>
            <span className="row-meta">
              {SUPPORT_KIND_LABELS[ticket.kind]} · {formatDay(ticket.lastMessageAt)}
              {!ticket.mine && ` · ${ticket.authorName}`}
            </span>
            <span className="support-row-end">
              {ticket.unread && <span className="support-unread">Nouvelle réponse</span>}
              <StatusBadge status={ticket.status} />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function SupportForm({ onCancel }: { onCancel?: () => void }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const page = usePreviousPage();
  const [files, setFiles] = useState<File[]>([]);
  const create = useMutation({
    // Les fichiers sont déposés d'abord : la demande n'est créée qu'avec ses pièces jointes.
    mutationFn: async (input: Omit<SupportTicketCreate, 'attachments'>) =>
      api.createSupportTicket({
        ...input,
        attachments: await uploadAttachments(api.supportUpload, files),
      }),
    onSuccess: async (detail) => {
      queryClient.setQueryData(keys.supportTicket(detail.ticket.id), detail);
      await queryClient.invalidateQueries({ queryKey: keys.supportTickets, exact: true });
      void navigate(`/support/${detail.ticket.id}`, { state: { sent: true } });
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
      <AttachmentPicker files={files} onChange={setFiles} hint={CLIENT_ATTACHMENT_HINT} />
      <p className="hint">
        Pour nous aider, la demande indique aussi
        {page ? ` la page que vous consultiez (${page}),` : ''} votre navigateur et la taille de
        votre écran.
      </p>
      <MutationError error={create.error} />
      <div className="panel-actions">
        <button type="submit" disabled={create.isPending}>
          {create.isPending ? (files.length > 0 ? 'Envoi des fichiers…' : 'Envoi…') : 'Envoyer'}
        </button>
        {onCancel && (
          <button type="button" className="quiet" onClick={onCancel}>
            Annuler
          </button>
        )}
      </div>
    </form>
  );
}

/** Une demande et son fil ; l'ouvrir marque la réponse de l'équipe comme lue. */
export function SupportTicketPage() {
  const { ticketId = '' } = useParams();
  const queryClient = useQueryClient();
  const sent = (useLocation().state as { sent?: boolean } | null)?.sent;
  const detail = useQuery({
    queryKey: keys.supportTicket(ticketId),
    queryFn: async () => {
      const result = await api.supportTicket(ticketId);
      // Lue : le repère « Nouvelle réponse » disparaît de la liste.
      void queryClient.invalidateQueries({ queryKey: keys.supportTickets, exact: true });
      return result;
    },
  });
  const reply = useMutation({
    mutationFn: ({ body, attachments }: { body: string; attachments: SupportAttachmentInput[] }) =>
      api.replySupportTicket(ticketId, body, attachments),
    onSuccess: (result) => {
      queryClient.setQueryData(keys.supportTicket(ticketId), result);
      void queryClient.invalidateQueries({ queryKey: keys.supportTickets, exact: true });
    },
  });

  if (detail.isPending) return <Loading />;
  if (detail.error) return <p className="error">{detail.error.message}</p>;
  const { ticket, messages } = detail.data;

  return (
    <div className="page support-ticket-page">
      <p className="crumbs">
        <Link to="/support">Aide et support</Link>
      </p>
      <div className="title-row">
        <div>
          <p className="row-meta">
            {SUPPORT_KIND_LABELS[ticket.kind]} · envoyée le {formatTime(ticket.createdAt)}
            {!ticket.mine && ` par ${ticket.authorName}`}
          </p>
          <h1>{ticket.subject}</h1>
        </div>
        <StatusBadge status={ticket.status} />
      </div>
      {sent && messages.length === 1 && (
        <p className="support-notice" role="status">
          Demande envoyée. Vous recevrez la réponse par e-mail, et elle s’affichera ici.
        </p>
      )}
      <SupportThread messages={messages} self="client" />
      <SupportReplyBox
        label={ticket.status === 'resolue' ? 'Le problème persiste ? Répondez ici' : 'Répondre'}
        pending={reply.isPending}
        error={reply.error}
        uploader={api.supportUpload}
        attachmentHint={CLIENT_ATTACHMENT_HINT}
        onSend={(body, attachments) => reply.mutateAsync({ body, attachments })}
      />
    </div>
  );
}
