import { Link } from 'react-router';
import type { ConsoleSupportTicket } from '@obsio/shared';
import { useClients, useSupport } from './api.js';
import { dueAt, isLate } from './supportFilters.js';
import { WATCH_GROUPS, WATCH_RULES, watchItems, type WatchGroup } from './watch.js';
import { Loading } from '../components/Loading.js';

/** Clients qui demandent une action de l'équipe, groupés par raison. */
const dayFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' });

/** Demandes de support sans réponse au-delà de l'engagement de deux jours ouvrés. */
function LateSupport({ tickets }: { tickets: ConsoleSupportTicket[] }) {
  return (
    <section className="usage-card">
      <div className="watch-head">
        <h2>
          Support en retard <span className="count">{tickets.length}</span>
        </h2>
        <p className="hint">Client sans réponse au-delà de deux jours ouvrés</p>
      </div>
      {tickets.length === 0 ? (
        <p className="hint">Aucune demande</p>
      ) : (
        <ul className="watch-list">
          {tickets.map((ticket) => (
            <li key={ticket.id}>
              <Link to={`/console/support/${ticket.organisationId}/${ticket.id}`}>
                {ticket.subject}
              </Link>
              <span className="watch-reason">
                {ticket.organisationName}, due le {dayFormat.format(dueAt(ticket)!)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function WatchPage() {
  const { data: clients, error, isPending } = useClients();
  const { data: tickets } = useSupport();
  if (isPending) return <Loading />;
  if (error) return <p className="error">{error.message}</p>;
  const late = (tickets ?? []).filter((ticket) => isLate(ticket));

  const items = watchItems(clients);
  const groups = (Object.keys(WATCH_GROUPS) as WatchGroup[]).map((group) => ({
    group,
    items: items.filter((item) => item.group === group),
  }));

  return (
    <div className="console-page">
      <h1>À surveiller</h1>
      {late.length > 0 && (
        <div className="watch-groups">
          <LateSupport tickets={late} />
        </div>
      )}
      {items.length === 0 ? (
        <p className="empty">
          Rien à signaler : tous les clients sont actifs et dans leurs limites
        </p>
      ) : (
        <div className="watch-groups">
          {groups.map(({ group, items }) => (
            <section key={group} className="usage-card">
              <div className="watch-head">
                <h2>
                  {WATCH_GROUPS[group]} <span className="count">{items.length}</span>
                </h2>
                <p className="hint">{WATCH_RULES[group]}</p>
              </div>
              {items.length === 0 ? (
                <p className="hint">Aucun client</p>
              ) : (
                <ul className="watch-list">
                  {items.map((item) => (
                    <li key={item.client.id}>
                      <Link to={`/console/clients/${item.client.id}`}>{item.client.name}</Link>
                      <span className={`watch-reason watch-${group}`}>{item.reason}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
