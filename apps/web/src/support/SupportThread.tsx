import {
  SUPPORT_ATTACHMENT_MAX_BYTES,
  SUPPORT_ATTACHMENT_TYPES,
  SUPPORT_MAX_ATTACHMENTS,
  type PresignedPost,
  type SupportAttachment,
  type SupportAttachmentInput,
  type SupportMessage,
  type SupportUploadRequest,
} from '@obsio/shared';
import { FileText, Paperclip, X } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { uploadToStorage } from '../api.js';
import { MutationError } from '../components/MutationError.js';

const iconProps = { size: 16, strokeWidth: 1.5, 'aria-hidden': true } as const;
const timeFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
export const formatTime = (iso: string) => timeFormat.format(new Date(iso));

const dayFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const yearDayFormat = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
/** Jour seul, pour une liste : « 16 déc. », avec l'année si ce n'est pas l'année en cours. */
export const formatDay = (iso: string) => {
  const date = new Date(iso);
  return (date.getFullYear() === new Date().getFullYear() ? dayFormat : yearDayFormat).format(date);
};

const number = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
export const formatSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${number.format(Math.max(1, bytes / 1024))} Ko`
    : `${number.format(bytes / 1024 / 1024)} Mo`;

/** Demande d'un formulaire d'envoi signé (côté client ou console). */
export type Uploader = (request: SupportUploadRequest) => Promise<PresignedPost>;

/** Dépose les fichiers dans le stockage, un par un, et rend ce qu'il faut joindre au message. */
export async function uploadAttachments(
  uploader: Uploader,
  files: File[],
): Promise<SupportAttachmentInput[]> {
  const attachments: SupportAttachmentInput[] = [];
  for (const file of files) {
    const post = await uploader({
      contentType: file.type as SupportUploadRequest['contentType'],
      size: file.size,
    });
    await uploadToStorage(post, file);
    attachments.push({ key: post.key, name: file.name });
  }
  return attachments;
}

function Attachments({ items }: { items: SupportAttachment[] }) {
  if (items.length === 0) return null;
  const images = items.filter((item) => item.contentType.startsWith('image/'));
  const documents = items.filter((item) => !item.contentType.startsWith('image/'));
  return (
    <div className="support-attachments">
      {images.length > 0 && (
        <ul className="support-images">
          {images.map((item) => (
            <li key={item.id}>
              <a href={item.url} target="_blank" rel="noopener noreferrer" title={item.name}>
                <img src={item.url} alt={item.name} loading="lazy" />
              </a>
            </li>
          ))}
        </ul>
      )}
      {documents.map((item) => (
        <a key={item.id} className="support-file" href={item.url} download={item.name}>
          <FileText {...iconProps} />
          <span>{item.name}</span>
          <small>{formatSize(item.size)}</small>
        </a>
      ))}
    </div>
  );
}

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
          <Attachments items={message.attachments} />
        </li>
      ))}
    </ol>
  );
}

/** Motif de refus d'un fichier avant tout envoi, ou null s'il est accepté. */
function refusal(file: File) {
  if (!(SUPPORT_ATTACHMENT_TYPES as readonly string[]).includes(file.type)) {
    return `« ${file.name} » : seuls les images (PNG, JPEG, WebP) et les PDF sont acceptés.`;
  }
  if (file.size > SUPPORT_ATTACHMENT_MAX_BYTES) return `« ${file.name} » dépasse 10 Mo.`;
  return null;
}

/** Choix des fichiers à joindre : liste, retrait, contrôle du type, de la taille et du nombre. */
export function AttachmentPicker({
  files,
  onChange,
  hint,
}: {
  files: File[];
  onChange: (files: File[]) => void;
  hint?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const full = files.length >= SUPPORT_MAX_ATTACHMENTS;

  function add(list: FileList | null) {
    const picked = Array.from(list ?? []);
    const refused = picked.map(refusal).find(Boolean) ?? null;
    const accepted = picked.filter((file) => !refusal(file));
    const next = [...files, ...accepted].slice(0, SUPPORT_MAX_ATTACHMENTS);
    setError(
      refused ??
        (files.length + accepted.length > SUPPORT_MAX_ATTACHMENTS
          ? `${SUPPORT_MAX_ATTACHMENTS} fichiers au plus par message.`
          : null),
    );
    onChange(next);
    if (input.current) input.current.value = '';
  }

  return (
    <div className="support-picker">
      {files.length > 0 && (
        <ul className="support-picked">
          {files.map((file, index) => (
            <li key={`${file.name}-${index}`}>
              <span>{file.name}</span>
              <small>{formatSize(file.size)}</small>
              <button
                type="button"
                className="quiet icon-only"
                aria-label={`Retirer ${file.name}`}
                onClick={() => onChange(files.filter((_, i) => i !== index))}
              >
                <X {...iconProps} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="support-picker-row">
        <button
          type="button"
          className="quiet"
          disabled={full}
          onClick={() => input.current?.click()}
        >
          <Paperclip {...iconProps} />
          Joindre une capture ou un PDF
        </button>
        <input
          ref={input}
          type="file"
          hidden
          multiple
          accept={SUPPORT_ATTACHMENT_TYPES.join(',')}
          onChange={(event) => add(event.target.files)}
        />
        <small className="hint">
          {hint ?? `${SUPPORT_MAX_ATTACHMENTS} fichiers de 10 Mo au plus`}
        </small>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** Avertissement affiché au client avant de joindre une capture. */
export const CLIENT_ATTACHMENT_HINT =
  'Une capture peut montrer des données de votre entreprise : seule l’équipe Obsio la verra.';

/**
 * Zone de réponse sous le fil, avec ses pièces jointes ; vidée une fois le message envoyé. Les
 * fichiers sont déposés au moment de l'envoi.
 */
export function SupportReplyBox({
  label,
  uploader,
  attachmentHint,
  pending,
  error,
  onSend,
  children,
  note,
  submitLabel = 'Envoyer',
}: {
  label: string;
  uploader: Uploader;
  attachmentHint?: string;
  pending: boolean;
  error: Error | null;
  onSend: (body: string, attachments: SupportAttachmentInput[], form: FormData) => Promise<unknown>;
  children?: ReactNode;
  /** Ce que reçoit l'autre partie, sous le bouton. */
  note?: string;
  submitLabel?: string;
}) {
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<Error | null>(null);
  const busy = pending || uploading;

  async function send(form: FormData) {
    const text = body.trim();
    if (!text) return;
    setUploadError(null);
    setUploading(true);
    let attachments: SupportAttachmentInput[];
    try {
      attachments = await uploadAttachments(uploader, files);
    } catch (caught) {
      setUploadError(caught instanceof Error ? caught : new Error('Envoi du fichier impossible.'));
      return;
    } finally {
      setUploading(false);
    }
    try {
      await onSend(text, attachments, form);
      setBody('');
      setFiles([]);
    } catch {
      // Erreur affichée par MutationError.
    }
  }

  return (
    <form
      className="support-reply-box"
      onSubmit={(event) => {
        event.preventDefault();
        void send(new FormData(event.currentTarget));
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
      <AttachmentPicker files={files} onChange={setFiles} hint={attachmentHint} />
      <MutationError error={uploadError ?? error} />
      <div className="support-send">
        <button type="submit" disabled={busy || !body.trim()}>
          {uploading ? 'Envoi des fichiers…' : pending ? 'Envoi…' : submitLabel}
        </button>
        {children}
      </div>
      {note && <p className="hint support-note">{note}</p>}
    </form>
  );
}
