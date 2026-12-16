import type { SupportMessage } from '@obsio/shared';
import { useState, type ReactNode } from 'react';
import { MutationError } from '../components/MutationError.js';

const timeFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
export const formatTime = (iso: string) => timeFormat.format(new Date(iso));

/**
 * Fil d'une demande de support, du plus ancien au plus récent. `self` : le côté de la personne
 * qui lit, dont les messages sont alignés à droite.
 */
export function SupportThread({
  messages,
  self,
}: {
  messages: SupportMessage[];
  self: SupportMessage['side'];
}) {
  return (
    <ol className="support-thread">
      {messages.map((message) => (
        <li
          key={message.id}
          className={`support-message support-message-${message.side}${message.side === self ? ' own' : ''}`}
        >
          <p className="support-message-head">
            <strong>{message.authorName}</strong>
            {message.side === 'equipe' && <span className="badge">Équipe Obsio</span>}
            <time dateTime={message.createdAt}>{formatTime(message.createdAt)}</time>
          </p>
          <p className="support-text">{message.body}</p>
        </li>
      ))}
    </ol>
  );
}

/** Zone de réponse sous le fil ; vidée une fois le message envoyé. */
export function SupportReplyBox({
  label,
  pending,
  error,
  onSend,
  children,
  submitLabel = 'Envoyer',
}: {
  label: string;
  pending: boolean;
  error: Error | null;
  onSend: (body: string, form: FormData) => Promise<unknown>;
  children?: ReactNode;
  submitLabel?: string;
}) {
  const [body, setBody] = useState('');
  return (
    <form
      className="support-reply-box"
      onSubmit={(event) => {
        event.preventDefault();
        const text = body.trim();
        if (!text) return;
        void onSend(text, new FormData(event.currentTarget)).then(
          () => setBody(''),
          () => undefined, // erreur affichée par MutationError
        );
      }}
    >
      <label>
        {label}
        <textarea
          name="body"
          rows={5}
          required
          maxLength={5000}
          value={body}
          onChange={(event) => setBody(event.target.value)}
        />
      </label>
      {children}
      <MutationError error={error} />
      <div className="panel-actions">
        <button type="submit" disabled={pending || !body.trim()}>
          {pending ? 'Envoi…' : submitLabel}
        </button>
      </div>
    </form>
  );
}
