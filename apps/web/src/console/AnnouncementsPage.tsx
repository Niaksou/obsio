import {
  MAILING_CATEGORIES,
  MAILING_CATEGORY_LABELS,
  mailingCategorySchema,
  type Mailing,
  type MailingCategory,
  type MailingInput,
} from '@obsio/shared';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Loading } from '../components/Loading.js';
import { MutationError } from '../components/MutationError.js';
import { formatTime } from '../support/SupportThread.js';
import { consoleApi, useAccountMutation, useClients, useMailing, useMailings } from './api.js';

const iconProps = { size: 16, strokeWidth: 1.5, 'aria-hidden': true } as const;

const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? 's' : ''}`;

const CATEGORY_HINTS: Record<MailingCategory, string> = {
  information: 'Nouveauté, changement de conditions, information générale',
  maintenance: 'Interruption prévue du service : dites quand et combien de temps',
  sous_traitant:
    'À envoyer 30 jours avant l’arrivée d’un nouveau sous-traitant (accord de sous-traitance, article 6) : la liste des destinataires en garde la preuve',
};

/** Annonces aux clients : e-mail aux admins, et la liste des e-mails déjà envoyés. */
export function AnnouncementsPage() {
  return (
    <div className="console-page">
      <div className="console-title">
        <h1>Annonces</h1>
        <p className="hint">
          Écrivez aux admins de tous les clients, ou de certains. Chaque envoi garde la liste de ses
          destinataires.
        </p>
      </div>
      <MailingForm />
      <MailingHistory />
    </div>
  );
}

function MailingForm() {
  const navigate = useNavigate();
  const { data: clients } = useClients();
  const [category, setCategory] = useState<MailingCategory>('information');
  const [everyone, setEveryone] = useState(true);
  const [chosen, setChosen] = useState<string[]>([]);
  const [filter, setFilter] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [armed, setArmed] = useState(false);
  const [trialSent, setTrialSent] = useState(false);

  const organisationIds = everyone ? null : chosen;
  const audience = useQuery({
    queryKey: ['console', 'emails', 'destinataires', everyone ? 'tous' : [...chosen].sort().join()],
    queryFn: () => consoleApi.mailingAudience(organisationIds),
    enabled: everyone || chosen.length > 0,
  });
  const input: MailingInput = { category, subject, body, organisationIds };
  const ready = subject.trim() !== '' && body.trim() !== '' && (everyone || chosen.length > 0);
  const recipients = audience.data?.recipients ?? 0;

  const trial = useAccountMutation((value: MailingInput) => consoleApi.trialMailing(value));
  const send = useAccountMutation((value: MailingInput) => consoleApi.sendMailing(value));

  const shown = (clients ?? []).filter((client) =>
    client.name.toLowerCase().includes(filter.trim().toLowerCase()),
  );

  return (
    <section className="usage-card announce-card" aria-label="Nouvel e-mail aux clients">
      <h2>Nouvel e-mail aux clients</h2>
      <form
        className="announce-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!ready) return;
          if (!armed) {
            setArmed(true);
            return;
          }
          send.mutate(input, {
            onSuccess: (mailing) => void navigate(`/console/annonces/emails/${mailing.id}`),
            onSettled: () => setArmed(false),
          });
        }}
      >
        <div className="console-fields">
          <label className="wide">
            Type
            <select
              value={category}
              onChange={(event) => setCategory(mailingCategorySchema.parse(event.target.value))}
            >
              {MAILING_CATEGORIES.map((value) => (
                <option key={value} value={value}>
                  {MAILING_CATEGORY_LABELS[value]}
                </option>
              ))}
            </select>
            <span className="hint">{CATEGORY_HINTS[category]}</span>
          </label>

          <fieldset className="wide announce-audience">
            <legend>Destinataires : les admins de</legend>
            <label className="announce-radio">
              <input
                type="radio"
                name="audience"
                checked={everyone}
                onChange={() => setEveryone(true)}
              />
              Tous les clients
            </label>
            <label className="announce-radio">
              <input
                type="radio"
                name="audience"
                checked={!everyone}
                onChange={() => setEveryone(false)}
              />
              Clients choisis
              {!everyone && chosen.length > 0 && (
                <span className="hint"> · {plural(chosen.length, 'client')}</span>
              )}
            </label>
            {!everyone && (
              <div className="announce-picker">
                <input
                  type="search"
                  placeholder="Filtrer les clients"
                  aria-label="Filtrer les clients"
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                />
                <ul>
                  {shown.map((client) => (
                    <li key={client.id}>
                      <label>
                        <input
                          type="checkbox"
                          checked={chosen.includes(client.id)}
                          onChange={(event) =>
                            setChosen((list) =>
                              event.target.checked
                                ? [...list, client.id]
                                : list.filter((id) => id !== client.id),
                            )
                          }
                        />
                        {client.name}
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </fieldset>

          <label className="wide">
            Objet
            <input
              value={subject}
              maxLength={150}
              required
              onChange={(event) => {
                setSubject(event.target.value);
                setArmed(false);
              }}
            />
          </label>
          <label className="wide">
            Message
            <span className="hint">
              L’e-mail commence par « Bonjour, » et finit par « L’équipe Obsio » et un lien vers
              Obsio : écrivez seulement le message.
            </span>
            <textarea
              rows={8}
              maxLength={10_000}
              required
              value={body}
              onChange={(event) => {
                setBody(event.target.value);
                setArmed(false);
              }}
            />
          </label>
        </div>

        <p className="announce-reach" aria-live="polite">
          {audience.isFetching
            ? 'Calcul des destinataires…'
            : audience.data
              ? `Partira à ${plural(recipients, 'admin')} de ${plural(audience.data.organisations, 'client')}`
              : 'Choisissez au moins un client'}
          {audience.data && audience.data.withoutAdmin.length > 0 && (
            <span className="announce-missing">
              Sans admin, ne recevront rien : {audience.data.withoutAdmin.join(', ')}
            </span>
          )}
        </p>

        <MutationError error={send.error ?? trial.error} />
        <div className="console-actions">
          <button
            type="submit"
            className={armed ? 'danger' : undefined}
            disabled={!ready || recipients === 0 || send.isPending}
          >
            {send.isPending
              ? 'Envoi…'
              : armed
                ? `Confirmer l’envoi à ${plural(recipients, 'admin')}`
                : `Envoyer à ${plural(recipients, 'admin')}`}
          </button>
          {armed && (
            <button type="button" className="quiet" onClick={() => setArmed(false)}>
              Annuler
            </button>
          )}
          <button
            type="button"
            className="secondary"
            disabled={!subject.trim() || !body.trim() || trial.isPending}
            onClick={() => {
              setTrialSent(false);
              trial.mutate(
                { ...input, organisationIds: null },
                { onSuccess: () => setTrialSent(true) },
              );
            }}
          >
            {trial.isPending ? 'Envoi de l’essai…' : 'M’envoyer un essai'}
          </button>
          {trialSent && <span className="hint">Essai envoyé à votre adresse</span>}
        </div>
      </form>
    </section>
  );
}

function SentFigure({ mailing }: { mailing: Mailing }) {
  const pending = mailing.recipients - mailing.sent - mailing.failed;
  return (
    <>
      {mailing.sent} / {mailing.recipients}
      {mailing.failed > 0 && <span className="announce-failed"> · {mailing.failed} en échec</span>}
      {pending > 0 && <span className="hint"> · envoi en cours</span>}
    </>
  );
}

function MailingHistory() {
  const { data, error, isPending } = useMailings();
  const navigate = useNavigate();
  return (
    <section className="announce-history">
      <h2>E-mails envoyés</h2>
      {isPending && <Loading inline />}
      {error && <p className="error">{error.message}</p>}
      {data && data.length === 0 && <p className="empty">Aucun e-mail envoyé pour l’instant</p>}
      {data && data.length > 0 && (
        <div className="console-table-wrap">
          <table className="console-table">
            <thead>
              <tr>
                <th scope="col">Objet</th>
                <th scope="col">Type</th>
                <th scope="col">Clients</th>
                <th scope="col">Envoyés</th>
                <th scope="col">Date</th>
              </tr>
            </thead>
            <tbody>
              {data.map((mailing) => {
                const path = `/console/annonces/emails/${mailing.id}`;
                return (
                  <tr key={mailing.id} onClick={() => void navigate(path)}>
                    <th scope="row">
                      <Link
                        to={path}
                        className="support-subject"
                        onClick={(event) => event.stopPropagation()}
                      >
                        {mailing.subject}
                      </Link>
                      <small className="support-author">{mailing.senderName}</small>
                    </th>
                    <td data-label="Type">{MAILING_CATEGORY_LABELS[mailing.category]}</td>
                    <td data-label="Clients">
                      {mailing.allClients ? 'Tous' : mailing.organisations}
                    </td>
                    <td className="numeric" data-label="Envoyés">
                      <SentFigure mailing={mailing} />
                    </td>
                    <td className="muted-cell" data-label="Date">
                      {formatTime(mailing.createdAt)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const STATUS_LABELS = { en_attente: 'En attente', envoye: 'Envoyé', echec: 'En échec' } as const;

/** Un e-mail envoyé : son texte et chaque destinataire, preuve de l'envoi. */
export function MailingPage() {
  const { mailingId = '' } = useParams();
  const { data, error, isPending } = useMailing(mailingId);
  if (isPending) return <Loading />;
  if (error) return <p className="error">{error.message}</p>;
  const { mailing, recipients } = data;

  return (
    <div className="console-page">
      <Link to="/console/annonces" className="console-back">
        <ArrowLeft {...iconProps} />
        Annonces
      </Link>
      <div className="console-title">
        <p className="hint">
          {MAILING_CATEGORY_LABELS[mailing.category]} · envoyé par {mailing.senderName} le{' '}
          {formatTime(mailing.createdAt)}
        </p>
        <h1>{mailing.subject}</h1>
      </div>
      <section className="usage-card announce-message">
        <p className="support-text">{mailing.body}</p>
      </section>
      <section className="announce-history">
        <div className="usage-card-head">
          <h2>Destinataires</h2>
          <p className="hint">
            <SentFigure mailing={mailing} />
          </p>
        </div>
        <div className="console-table-wrap">
          <table className="console-table">
            <thead>
              <tr>
                <th scope="col">Client</th>
                <th scope="col">Adresse</th>
                <th scope="col">État</th>
                <th scope="col">Envoyé le</th>
              </tr>
            </thead>
            <tbody>
              {recipients.map((recipient) => (
                <tr key={`${recipient.organisationId}-${recipient.email}`}>
                  <th scope="row">
                    <Link to={`/console/clients/${recipient.organisationId}`}>
                      {recipient.organisationName}
                    </Link>
                  </th>
                  <td data-label="Adresse">{recipient.email}</td>
                  <td data-label="État">
                    <span className={`announce-status announce-${recipient.status}`}>
                      {STATUS_LABELS[recipient.status]}
                    </span>
                  </td>
                  <td className="muted-cell" data-label="Envoyé le">
                    {recipient.sentAt ? formatTime(recipient.sentAt) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
