import {
  INVOICE_STATUS_LABELS,
  type InvoiceStatus,
  LICENCE_PLAN_LABELS,
  SUPPORT_PRIORITY_LABELS,
  SUPPORT_STATUS_LABELS,
  supportPrioritySchema,
  supportStatusSchema,
  type ConsoleAuditEntry,
  type LicencePlan,
} from '@obsio/shared';
import { Link } from 'react-router';
import { useAudit } from './api.js';
import { Loading } from '../components/Loading.js';

const dayFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'UTC' });
const timeFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });

const ACTIONS: Record<string, string> = {
  'client.cree': 'Client ouvert',
  'licence.modifiee': 'Licence modifiée',
  'licence.suspendue': 'Licence suspendue',
  'licence.revoquee': 'Licence révoquée',
  'licence.reactivee': 'Licence réactivée',
  'support.repondu': 'Réponse au support',
  'support.modifiee': 'Demande de support mise à jour',
  'client.interlocuteur.ajoute': 'Interlocuteur ajouté',
  'client.interlocuteur.modifie': 'Interlocuteur modifié',
  'client.interlocuteur.supprime': 'Interlocuteur supprimé',
  'client.contrat.ajoute': 'Contrat ajouté',
  'client.contrat.modifie': 'Contrat modifié',
  'client.note.ajoutee': 'Note interne ajoutée',
  'client.export': 'Données exportées',
  'client.facture.ajoutee': 'Facture ajoutée au suivi',
  'client.facture.modifiee': 'Facture mise à jour',
  'client.double_authentification': 'Double authentification réinitialisée',
  'clients.email.envoye': 'E-mail envoyé aux clients',
  'bandeau.cree': 'Bandeau publié',
  'bandeau.retire': 'Bandeau retiré',
};

const FIELDS: Record<string, string> = {
  plan: 'formule',
  status: 'état',
  startsOn: 'début',
  endsOn: 'fin',
  maxSites: 'sites',
  maxMembers: 'utilisateurs',
  maxAnalysesPerMonth: 'analyses par mois',
  note: 'note',
};

function value(field: string, raw: unknown) {
  if (raw === null || raw === undefined || raw === '') return field.startsWith('max') ? '∞' : '—';
  if (field === 'plan') return LICENCE_PLAN_LABELS[raw as LicencePlan] ?? String(raw);
  if (field === 'startsOn' || field === 'endsOn') return dayFormat.format(new Date(String(raw)));
  return String(raw);
}

/** Détail lisible : les champs changés, « avant → après ». */
function Details({ entry }: { entry: ConsoleAuditEntry }) {
  if (
    entry.action === 'client.cree' ||
    entry.action === 'client.export' ||
    entry.action === 'client.double_authentification'
  )
    return null;
  if (entry.action.startsWith('support.')) return <SupportDetails entry={entry} />;
  if (entry.action.startsWith('client.')) return <AccountDetails entry={entry} />;
  if (entry.action === 'clients.email.envoye') return <MailingDetails entry={entry} />;
  if (entry.action === 'bandeau.cree') {
    const { clients } = entry.details as { clients?: number | 'tous' };
    return (
      <ul className="audit-changes">
        <li>
          {clients === 'tous' ? 'Tous les clients' : `${clients} client${clients === 1 ? '' : 's'}`}
        </li>
      </ul>
    );
  }
  const changes = Object.entries(entry.details) as [string, { avant: unknown; apres: unknown }][];
  return (
    <ul className="audit-changes">
      {changes.map(([field, change]) => (
        <li key={field}>
          <span className="audit-field">{FIELDS[field] ?? field}</span> {value(field, change.avant)}{' '}
          → {value(field, change.apres)}
        </li>
      ))}
    </ul>
  );
}

const statusLabel = (raw: unknown) => {
  const parsed = supportStatusSchema.safeParse(raw);
  return parsed.success ? SUPPORT_STATUS_LABELS[parsed.data] : '—';
};

const priorityLabel = (raw: unknown) => {
  const parsed = supportPrioritySchema.safeParse(raw);
  return parsed.success ? SUPPORT_PRIORITY_LABELS[parsed.data] : '—';
};

type Change = { avant: unknown; apres: unknown };

const endLabel = (raw: unknown) => (raw ? dayFormat.format(new Date(String(raw))) : 'sans fin');

/** E-mail aux clients : combien de clients et de destinataires, lien vers l'envoi. */
function MailingDetails({ entry }: { entry: ConsoleAuditEntry }) {
  const { email, clients, destinataires } = entry.details as {
    email?: string;
    clients?: number;
    destinataires?: number;
  };
  return (
    <ul className="audit-changes">
      <li>
        {clients} client{clients === 1 ? '' : 's'}, {destinataires} destinataire
        {destinataires === 1 ? '' : 's'}
        {email && (
          <>
            {' '}
            · <Link to={`/console/annonces/emails/${email}`}>voir l’envoi</Link>
          </>
        )}
      </li>
    </ul>
  );
}

/** Registre commercial : seulement ce qui change sur un contrat, jamais de donnée personnelle. */
function AccountDetails({ entry }: { entry: ConsoleAuditEntry }) {
  const { formule, fin, bonDeCommande, etat } = entry.details as {
    formule?: unknown;
    fin?: unknown;
    bonDeCommande?: boolean;
    etat?: unknown;
  };
  const items: string[] = [];
  const invoiceState = (raw: unknown) => INVOICE_STATUS_LABELS[raw as InvoiceStatus] ?? String(raw);
  if (entry.action === 'client.facture.ajoutee') items.push(invoiceState(etat));
  if (entry.action === 'client.facture.modifiee' && etat && typeof etat === 'object') {
    const change = etat as Change;
    if (change.avant !== change.apres) {
      items.push(`${invoiceState(change.avant)} → ${invoiceState(change.apres)}`);
    }
  }
  if (entry.action === 'client.contrat.ajoute') {
    items.push(`Formule ${value('plan', formule)}, fin : ${endLabel(fin)}`);
  } else if (entry.action === 'client.contrat.modifie' && fin && typeof fin === 'object') {
    const change = fin as Change;
    if (change.avant !== change.apres) {
      items.push(`Fin ${endLabel(change.avant)} → ${endLabel(change.apres)}`);
    }
  }
  if (bonDeCommande) items.push('Bon de commande joint');
  if (items.length === 0) return null;
  return (
    <ul className="audit-changes">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

/** Demande de support : changement d'état et réponse, sans leur texte. */
function SupportDetails({ entry }: { entry: ConsoleAuditEntry }) {
  const { demande, etat, priorite, responsable, reponse } = entry.details as {
    demande?: string;
    etat?: Change;
    priorite?: Change;
    responsable?: Change;
    reponse?: string;
  };
  const person = (raw: unknown) => (typeof raw === 'string' ? raw : 'personne');
  return (
    <ul className="audit-changes">
      {etat && (
        <li>
          <span className="audit-field">état</span> {statusLabel(etat.avant)} →{' '}
          {statusLabel(etat.apres)}
        </li>
      )}
      {priorite && (
        <li>
          <span className="audit-field">priorité</span> {priorityLabel(priorite.avant)} →{' '}
          {priorityLabel(priorite.apres)}
        </li>
      )}
      {responsable && (
        <li>
          <span className="audit-field">suivie par</span> {person(responsable.avant)} →{' '}
          {person(responsable.apres)}
        </li>
      )}
      {reponse && <li>{reponse === 'modifiee' ? 'Réponse modifiée' : 'Réponse envoyée'}</li>}
      {demande && entry.organisationId && (
        <li>
          <Link to={`/console/support/${entry.organisationId}/${demande}`}>Voir la demande</Link>
        </li>
      )}
    </ul>
  );
}

/** Actions de la console, la plus récente d'abord. `showClient` : nom du client visé. */
export function AuditList({
  entries,
  showClient = true,
}: {
  entries: ConsoleAuditEntry[];
  showClient?: boolean;
}) {
  return (
    <ol className="audit-list">
      {entries.map((entry) => (
        <li key={entry.id}>
          <time dateTime={entry.createdAt}>{timeFormat.format(new Date(entry.createdAt))}</time>
          <div>
            <p>
              <strong>{ACTIONS[entry.action] ?? entry.action}</strong>
              {showClient && entry.organisationName && <> · {entry.organisationName}</>}
              {showClient && entry.organisationId && !entry.organisationName && (
                <> · client supprimé</>
              )}
            </p>
            <Details entry={entry} />
          </div>
          <span className="audit-actor">{entry.actor}</span>
        </li>
      ))}
    </ol>
  );
}

export function AuditPage() {
  const { data: entries, error, isPending } = useAudit();
  if (isPending) return <Loading />;
  if (error) return <p className="error">{error.message}</p>;
  return (
    <div className="console-page">
      <div className="console-head">
        <h1>Journal</h1>
        <p className="hint">Les 200 dernières actions de l'équipe, non modifiables</p>
      </div>
      {entries.length === 0 ? (
        <p className="empty">Aucune action pour l'instant</p>
      ) : (
        <AuditList entries={entries} />
      )}
    </div>
  );
}
