import type { ConsoleClient } from '@obsio/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Download, KeyRound } from 'lucide-react';
import { useState } from 'react';
import { BASE_URL } from '../api.js';
import { authClient, errorMessage, passkeyCancelled } from '../auth-client.js';
import { consoleApi, consoleKeys } from './api.js';

const iconProps = { size: 16, strokeWidth: 1.5, 'aria-hidden': true } as const;

/**
 * Les actions sensibles demandent une clé d'accès utilisée depuis moins de 5 minutes : sinon on
 * la redemande ici, avant l'action. Faux si la personne annule.
 */
async function confirmWithKey(): Promise<boolean> {
  const session = await consoleApi.session();
  // Marge de 15 secondes : la confirmation ne doit pas expirer pendant la requête.
  if (session.confirmedUntil && Date.parse(session.confirmedUntil) > Date.now() + 15_000) {
    return true;
  }
  const result = await authClient.signIn.passkey();
  if (result.error) {
    if (passkeyCancelled(result.error)) return false;
    throw new Error(errorMessage(result.error) ?? 'La clé d’accès n’a pas été reconnue.');
  }
  return true;
}

/** Demandes d'un client : export de ses données, accès perdu, suppression (en ligne de commande). */
export function ClientRequests({ client }: { client: ConsoleClient }) {
  return (
    <section className="usage-card client-requests">
      <div className="usage-card-head">
        <h2>Demandes du client</h2>
        <p className="hint">Clé d’accès redemandée au-delà de 5 minutes, inscrit au journal</p>
      </div>
      <ExportRequest client={client} />
      <TwoFactorRequest client={client} />
      <DeletionRequest client={client} />
    </section>
  );
}

function ExportRequest({ client }: { client: ConsoleClient }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [started, setStarted] = useState(false);

  async function download() {
    setError(null);
    setStarted(false);
    try {
      if (!(await confirmWithKey())) return;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      return;
    }
    // Téléchargement par le navigateur : l'archive peut être lourde (photos, plans), elle ne
    // passe pas par la mémoire de la page.
    const link = document.createElement('a');
    link.href = `${BASE_URL}/api/console/clients/${client.id}/export`;
    link.rel = 'noopener';
    document.body.append(link);
    link.click();
    link.remove();
    setStarted(true);
    void queryClient.invalidateQueries({ queryKey: consoleKeys.client(client.id) });
  }

  return (
    <div className="client-request">
      <div>
        <h3>Export des données</h3>
        <p className="hint">
          Droit d’accès et de portabilité : archive ZIP avec les tables en CSV et JSON, les fichiers
          et un dossier de preuves par site. À transmettre par un canal sûr
        </p>
      </div>
      <div className="client-request-action">
        <button type="button" className="secondary" onClick={() => void download()}>
          <Download {...iconProps} />
          Télécharger l’archive
        </button>
        {started && <span className="hint">Téléchargement lancé</span>}
        {error && <p className="error">{error}</p>}
      </div>
    </div>
  );
}

function TwoFactorRequest({ client }: { client: ConsoleClient }) {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('');
  const [armed, setArmed] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function reset() {
    setPending(true);
    setError(null);
    try {
      if (!(await confirmWithKey())) return;
      const { name } = await consoleApi.resetTwoFactor(client.id, email);
      setDone(`Double authentification de ${name} réinitialisée, sessions fermées, avis envoyé`);
      setEmail('');
      void queryClient.invalidateQueries({ queryKey: consoleKeys.client(client.id) });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setPending(false);
      setArmed(false);
    }
  }

  return (
    <div className="client-request">
      <div>
        <h3>Double authentification perdue</h3>
        <p className="hint">
          Téléphone et codes de secours perdus. Vérifiez d’abord l’identité auprès de l’admin du
          client, par téléphone et non par e-mail. Les clés d’accès de la personne sont retirées
          aussi
        </p>
      </div>
      <form
        className="client-request-action"
        onSubmit={(event) => {
          event.preventDefault();
          if (!armed) setArmed(true);
          else void reset();
        }}
      >
        <label className="visually-hidden" htmlFor="reset-2fa-email">
          Adresse e-mail du membre
        </label>
        <input
          id="reset-2fa-email"
          type="email"
          required
          placeholder="Adresse e-mail du membre"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            setArmed(false);
            setDone(null);
          }}
        />
        <span className="confirm">
          <button type="submit" className={armed ? 'danger' : 'secondary'} disabled={pending}>
            <KeyRound {...iconProps} />
            {pending
              ? 'Réinitialisation…'
              : armed
                ? 'Confirmer la réinitialisation'
                : 'Réinitialiser'}
          </button>
          {armed && !pending && (
            <button type="button" className="quiet" onClick={() => setArmed(false)}>
              Annuler
            </button>
          )}
        </span>
        {done && <p className="hint client-request-done">{done}</p>}
        {error && <p className="error">{error}</p>}
      </form>
    </div>
  );
}

function DeletionRequest({ client }: { client: ConsoleClient }) {
  return (
    <div className="client-request">
      <div>
        <h3>Suppression du compte</h3>
        <p className="hint">
          Définitive, en ligne de commande sur le serveur seulement (en local : pnpm org:delete).
          Lancez d’abord la simulation, faites l’export, puis confirmez avec le nom exact
        </p>
      </div>
      <pre className="client-request-command">
        <code>
          {`obsio exec api node dist/cli/delete-organisation.js ${client.id}\nobsio exec api node dist/cli/delete-organisation.js ${client.id} --confirm "${client.name}"`}
        </code>
      </pre>
    </div>
  );
}
