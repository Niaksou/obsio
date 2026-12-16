import { defaultLicence, licenceAccess, type ConsoleClient, type Licence } from '@obsio/shared';
import { describe, expect, it } from 'vitest';
import { watchItems } from './watch.js';

const now = Date.parse('2026-11-13T10:00:00Z');

function client(
  name: string,
  changes: Partial<ConsoleClient> = {},
  licence: Partial<Licence> = {},
) {
  const full = { ...defaultLicence('2026-01-01'), ...licence };
  return {
    id: name,
    name,
    slug: name,
    createdAt: '2026-01-01T00:00:00Z',
    licence: full,
    access: licenceAccess(full, '2026-11-13'),
    members: 2,
    pendingInvitations: 0,
    sites: 1,
    analysesThisMonth: 2,
    failedAnalysesThisMonth: 0,
    ocrPagesThisMonth: 10,
    lastLoginAt: '2026-11-12T08:00:00Z',
    contract: null,
    openInvoices: [],
    ...changes,
  } satisfies ConsoleClient;
}

describe('à surveiller', () => {
  it('ne signale rien pour un client actif sans échéance proche', () => {
    expect(watchItems([client('Calme')], now)).toEqual([]);
  });

  it('signale échéances, silences, plafonds et échecs, le plus urgent d’abord dans chaque groupe', () => {
    const items = watchItems(
      [
        client('Bientôt', {}, { endsOn: '2026-11-20' }),
        client('Coupé', {}, { status: 'revoquee' }),
        client('Muet', { lastLoginAt: '2026-09-01T00:00:00Z' }),
        client('Jamais', { lastLoginAt: null, createdAt: '2026-10-01T00:00:00Z' }),
        client('Nouveau', { lastLoginAt: null, createdAt: '2026-11-10T00:00:00Z' }),
        client('Plein', { sites: 4 }, { maxSites: 5 }),
        client('Raté', { failedAnalysesThisMonth: 2 }),
      ],
      now,
    );
    const byGroup = (group: string) =>
      items.filter((i) => i.group === group).map((i) => [i.client.name, i.reason]);
    expect(byGroup('licence')).toEqual([
      ['Coupé', 'Licence révoquée : lecture seule'],
      ['Bientôt', 'Licence finie dans 7 jours'],
    ]);
    expect(byGroup('silence')).toEqual([
      ['Muet', 'Dernière connexion il y a 73 jours'],
      ['Jamais', "Ouvert il y a 43 jours, personne ne s'est encore connecté"],
    ]);
    expect(byGroup('plafond')).toEqual([['Plein', '4 / 5 sites']]);
    expect(byGroup('echecs')).toEqual([['Raté', '2 analyses en échec sur 2']]);
  });

  it('signale un contrat sans reconduction tacite qui finit sous 60 jours', () => {
    const contract = (endsOn: string, tacitRenewal = false) => ({ endsOn, tacitRenewal });
    const reasons = watchItems(
      [
        client('Loin', { contract: contract('2027-03-01') }),
        client('Proche', { contract: contract('2026-12-13') }),
        client('Fini', { contract: contract('2026-11-03') }),
        client('Tacite', { contract: contract('2026-11-20', true) }),
      ],
      now,
    )
      .filter((item) => item.group === 'contrat')
      .map((item) => `${item.client.name} : ${item.reason}`);
    expect(reasons).toEqual([
      'Fini : Contrat fini depuis 10 jours, sans nouveau contrat',
      'Proche : Contrat fini dans 30 jours',
    ]);
  });

  it('signale une facture à envoyer à sa date et une facture impayée après son échéance', () => {
    const invoice = (
      label: string,
      status: 'a_envoyer' | 'envoyee',
      plannedOn: string,
      dueOn: string | null = null,
    ) => ({ id: crypto.randomUUID(), label, amountCents: 100_000, status, plannedOn, dueOn });
    const reasons = watchItems(
      [
        client('Plus tard', {
          openInvoices: [invoice('Abonnement 2027', 'a_envoyer', '2026-12-01')],
        }),
        client('Ce jour', {
          openInvoices: [invoice('Abonnement 2027', 'a_envoyer', '2026-11-13')],
        }),
        client('Dans les temps', {
          openInvoices: [invoice('Abonnement 2026', 'envoyee', '2026-10-01', '2026-11-13')],
        }),
        client('Impayé', {
          openInvoices: [
            invoice('Abonnement 2026', 'envoyee', '2026-10-01', '2026-10-31'),
            invoice('Formation', 'a_envoyer', '2026-11-10'),
          ],
        }),
      ],
      now,
    )
      .filter((item) => item.group === 'facture')
      .map((item) => `${item.client.name} : ${item.reason}`);
    expect(reasons).toEqual([
      'Impayé : Abonnement 2026 impayée depuis 13 jours · Formation à envoyer depuis 3 jours',
      'Ce jour : Abonnement 2027 à envoyer aujourd’hui',
    ]);
  });
});
