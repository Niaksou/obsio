import {
  BANNER_LEVEL_LABELS,
  BANNER_LEVELS,
  bannerLevelSchema,
  type BannerInput,
  type BannerLevel,
  type ConsoleBanner,
  MAILING_CATEGORIES,
  MAILING_CATEGORY_LABELS,
  mailingCategorySchema,
  type Mailing,
  type MailingCategory,
  type MailingInput,
} from '@obsio/shared';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ConfirmButton } from '../components/ConfirmButton.js';
import { Loading } from '../components/Loading.js';
import { MutationError } from '../components/MutationError.js';
import { formatTime } from '../support/SupportThread.js';
import {
  consoleApi,
  useAccountMutation,
  useBanners,
  useClients,
  useMailing,
  useMailings,
} from './api.js';
import { fromParisInput, parisInput } from './parisTime.js';

const iconProps = { size: 16, strokeWidth: 1.5, 'aria-hidden': true } as const;

const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? 's' : ''}`;

const CATEGORY_HINTS: Record<MailingCategory, string> = {
  information: 'Nouveauté, changement de conditions, information générale',
  maintenance: 'Interruption prévue du service : dites quand et combien de temps',
  sous_traitant:
    'À envoyer 30 jours avant l’arrivée d’un nouveau sous-traitant (accord de sous-traitance, article 6) : la liste des destinataires en garde la preuve',
};

/** Annonces aux clients : e-mail aux admins (et ceux déjà envoyés), bandeau dans l'application. */
export function AnnouncementsPage() {
  return (
    <div className="console-page">
      <div className="console-title">
        <h1>Annonces</h1>
        <p className="hint">
          Écrivez aux admins de tous les clients ou de certains, par e-mail, ou par un bandeau en
          haut de l’application pendant une période.
        </p>
      </div>
      <MailingForm />
      <MailingHistory />
      <BannerSection />
    </div>
  );
}

/** Tous les clients, ou ceux cochés dans la liste (filtrable par nom). */
function AudienceFieldset(props: {
  legend: string;
  name: string;
  everyone: boolean;
  onEveryone: (value: boolean) => void;
  chosen: string[];
  onChosen: (update: (list: string[]) => string[]) => void;
}) {
  const { everyone, chosen, onChosen } = props;
  const { data: clients } = useClients();
  const [filter, setFilter] = useState('');
  const shown = (clients ?? []).filter((client) =>
    client.name.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  return (
    <fieldset className="wide announce-audience">
      <legend>{props.legend}</legend>
      <label className="announce-radio">
        <input
          type="radio"
          name={props.name}
          checked={everyone}
          onChange={() => props.onEveryone(true)}
        />
        Tous les clients
      </label>
      <label className="announce-radio">
        <input
          type="radio"
          name={props.name}
          checked={!everyone}
          onChange={() => props.onEveryone(false)}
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
                      onChosen((list) =>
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
  );
}

function MailingForm() {
  const navigate = useNavigate();
  const [category, setCategory] = useState<MailingCategory>('information');
  const [everyone, setEveryone] = useState(true);
  const [chosen, setChosen] = useState<string[]>([]);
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

          <AudienceFieldset
            legend="Destinataires : les admins de"
            name="audience-email"
            everyone={everyone}
            onEveryone={setEveryone}
            chosen={chosen}
            onChosen={setChosen}
          />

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

// --- Bandeau dans l'application

const BANNER_LEVEL_HINTS: Record<BannerLevel, string> = {
  information: 'Nouveauté, rappel : bordure bleue',
  maintenance: 'Interruption prévue : bordure ambre',
};

type BannerState = 'programme' | 'en_cours' | 'termine' | 'retire';

function bannerState(banner: ConsoleBanner, now = Date.now()): BannerState {
  if (banner.withdrawnAt) return 'retire';
  if (Date.parse(banner.startsAt) > now) return 'programme';
  if (Date.parse(banner.endsAt) <= now) return 'termine';
  return 'en_cours';
}

const BANNER_STATE_LABELS: Record<BannerState, string> = {
  programme: 'Programmé',
  en_cours: 'En ligne',
  termine: 'Terminé',
  retire: 'Retiré',
};

function BannerSection() {
  const { data, error, isPending } = useBanners();
  const [formOpen, setFormOpen] = useState(false);
  const withdraw = useAccountMutation((id: string) => consoleApi.withdrawBanner(id));
  const live = (data ?? []).filter((banner) => {
    const state = bannerState(banner);
    return state === 'en_cours' || state === 'programme';
  });
  const past = (data ?? []).filter((banner) => !live.includes(banner));

  return (
    <section className="announce-history">
      <div className="usage-card-head">
        <h2>Bandeau dans l’application</h2>
        {!formOpen && (
          <button type="button" className="secondary" onClick={() => setFormOpen(true)}>
            Publier un bandeau
          </button>
        )}
      </div>
      {formOpen && <BannerForm onDone={() => setFormOpen(false)} />}
      {isPending && <Loading inline />}
      {error && <p className="error">{error.message}</p>}
      {data && live.length === 0 && !formOpen && (
        <p className="empty">Aucun bandeau en ligne ou programmé</p>
      )}
      {live.length > 0 && (
        <ul className="announce-banner-list">
          {live.map((banner) => (
            <BannerRow key={banner.id} banner={banner}>
              <ConfirmButton
                label="Retirer"
                confirmLabel="Retirer ce bandeau"
                disabled={withdraw.isPending}
                onConfirm={() => withdraw.mutate(banner.id)}
              />
            </BannerRow>
          ))}
        </ul>
      )}
      <MutationError error={withdraw.error} />
      {past.length > 0 && (
        <details className="due-more">
          <summary>Bandeaux passés · {past.length}</summary>
          <ul className="announce-banner-list">
            {past.map((banner) => (
              <BannerRow key={banner.id} banner={banner} />
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function BannerRow({ banner, children }: { banner: ConsoleBanner; children?: ReactNode }) {
  const state = bannerState(banner);
  return (
    <li className={`usage-card announce-banner-row ${banner.level}`}>
      <div>
        <p className="announce-banner-text">{banner.message}</p>
        <small className="hint">
          <span className={`announce-state announce-${state}`}>{BANNER_STATE_LABELS[state]}</span> ·{' '}
          {BANNER_LEVEL_LABELS[banner.level]} · du {formatTime(banner.startsAt)} au{' '}
          {formatTime(banner.endsAt)} ·{' '}
          {banner.allClients ? 'tous les clients' : plural(banner.organisations, 'client')} ·{' '}
          {banner.authorName}
        </small>
      </div>
      {children}
    </li>
  );
}

function BannerForm({ onDone }: { onDone: () => void }) {
  const [message, setMessage] = useState('');
  const [level, setLevel] = useState<BannerLevel>('information');
  const [startsAt, setStartsAt] = useState(() => parisInput(new Date()));
  const [endsAt, setEndsAt] = useState(() => parisInput(new Date(Date.now() + 7 * 86_400_000)));
  const [everyone, setEveryone] = useState(true);
  const [chosen, setChosen] = useState<string[]>([]);
  const publish = useAccountMutation((value: BannerInput) => consoleApi.addBanner(value));
  const ready =
    message.trim() !== '' &&
    startsAt !== '' &&
    endsAt > startsAt &&
    (everyone || chosen.length > 0);

  return (
    <form
      className="usage-card announce-card announce-form"
      aria-label="Nouveau bandeau"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready) return;
        publish.mutate(
          {
            message,
            level,
            startsAt: fromParisInput(startsAt),
            endsAt: fromParisInput(endsAt),
            organisationIds: everyone ? null : chosen,
          },
          { onSuccess: onDone },
        );
      }}
    >
      <div className="console-fields">
        <label className="wide">
          Message
          <span className="hint">
            Une ou deux phrases, montrées en haut de chaque page ; chacun peut le fermer
          </span>
          <textarea
            rows={3}
            maxLength={300}
            required
            value={message}
            onChange={(event) => setMessage(event.target.value)}
          />
        </label>
        <label className="wide">
          Type
          <select
            value={level}
            onChange={(event) => setLevel(bannerLevelSchema.parse(event.target.value))}
          >
            {BANNER_LEVELS.map((value) => (
              <option key={value} value={value}>
                {BANNER_LEVEL_LABELS[value]}
              </option>
            ))}
          </select>
          <span className="hint">{BANNER_LEVEL_HINTS[level]}</span>
        </label>
        <label>
          Début (heure de Paris)
          <input
            type="datetime-local"
            required
            value={startsAt}
            onChange={(event) => setStartsAt(event.target.value)}
          />
        </label>
        <label>
          Fin
          <input
            type="datetime-local"
            required
            min={startsAt}
            value={endsAt}
            onChange={(event) => setEndsAt(event.target.value)}
          />
        </label>
        <AudienceFieldset
          legend="Visible par les membres de"
          name="audience-bandeau"
          everyone={everyone}
          onEveryone={setEveryone}
          chosen={chosen}
          onChosen={setChosen}
        />
      </div>
      {endsAt !== '' && endsAt <= startsAt && (
        <p className="error">La fin doit venir après le début</p>
      )}
      <MutationError error={publish.error} />
      <div className="console-actions">
        <button type="submit" disabled={!ready || publish.isPending}>
          {publish.isPending ? 'Publication…' : 'Publier'}
        </button>
        <button type="button" className="quiet" onClick={onDone}>
          Annuler
        </button>
      </div>
    </form>
  );
}
