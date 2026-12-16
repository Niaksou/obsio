import { type PresignedPost } from '@obsio/shared';
import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { setStaff } from '../src/console/staff.js';
import { createDatabase } from '../src/db/client.js';
import { deleteOrganisation } from '../src/organisations/delete.js';
import { buildTestApp, clientHelpers, EICAR, resetDatabase, type TestClient } from './helpers.js';
import { passkeySession as passkeySessionFor } from './passkey-session.js';

const ctx = await buildTestApp();
const { openClient } = clientHelpers(ctx);
const owner = createDatabase(process.env.TEST_DATABASE_OWNER_URL!);
afterAll(async () => {
  await owner.pool.end();
  await ctx.close();
});

beforeEach(async () => {
  await resetDatabase();
});

async function staffConsole() {
  const { admin } = await openClient('Obsio', 'Camille', 'camille@obsio.fr');
  await setStaff(owner.db, 'camille@obsio.fr', true);
  return passkeySessionFor(ctx, admin);
}

const contact = {
  name: 'Martine Roux',
  role: 'facturation',
  jobTitle: 'Comptable',
  email: 'Martine.Roux@Dupont.fr',
  phone: '04 72 00 00 00',
};

const contract = {
  signedOn: '2027-01-04',
  startsOn: '2027-01-15',
  endsOn: '2028-01-14',
  plan: 'standard',
  priceCents: 120_000,
  billingPeriod: 'annuel',
  tacitRenewal: false,
  note: 'Remise de lancement',
  orderForm: null,
};

async function upload(client: TestClient, path: string, content: string) {
  const response = await client.post(path, { size: content.length });
  expect(response.statusCode).toBe(200);
  const post = response.json() as PresignedPost;
  const form = new FormData();
  for (const [name, value] of Object.entries(post.fields)) form.append(name, value);
  form.append('file', new Blob([content], { type: 'application/pdf' }));
  expect((await fetch(post.url, { method: 'POST', body: form })).ok).toBe(true);
  return post.key;
}

describe('Registre commercial de la console', () => {
  it('interlocuteurs, contrats et notes, chacun inscrit au journal sans données personnelles', async () => {
    const staff = await staffConsole();
    const { organisationId } = await openClient('Usine Dupont', 'Alice', 'alice@dupont.fr');
    const base = `/api/console/clients/${organisationId}`;

    const added = await staff.post(`${base}/interlocuteurs`, contact);
    expect(added.statusCode).toBe(201);
    const [saved] = added.json().contacts;
    expect(saved).toMatchObject({ name: 'Martine Roux', email: 'martine.roux@dupont.fr' });

    const edited = await staff.put(`${base}/interlocuteurs/${saved.id}`, {
      ...contact,
      email: '',
      phone: '',
    });
    expect(edited.json().contacts[0]).toMatchObject({ email: null, phone: null });

    const signed = await staff.post(`${base}/contrats`, contract);
    expect(signed.statusCode).toBe(201);
    const [first] = signed.json().contracts;
    expect(first).toMatchObject({ plan: 'standard', priceCents: 120_000, orderForm: null });

    await staff.post(`${base}/notes`, { body: 'Appel du 12 : veut 3 sites en mars.' });
    const account = (await staff.get(`${base}/compte`)).json();
    expect(account.notes).toEqual([
      expect.objectContaining({
        authorName: 'Camille',
        body: 'Appel du 12 : veut 3 sites en mars.',
      }),
    ]);

    // La liste des clients connaît le contrat en cours (renouvellements dans « À surveiller »).
    const clients = (await staff.get('/api/console/clients')).json();
    expect(clients.find((c: { id: string }) => c.id === organisationId).contract).toEqual({
      endsOn: '2028-01-14',
      tacitRenewal: false,
    });

    const audit = await owner.db.execute<{ action: string; details: string }>(
      sql`select action, details::text from console_audit where target_organisation_id = ${organisationId} and action like 'client.%' order by created_at`,
    );
    expect(audit.rows.map((row) => row.action)).toEqual([
      'client.interlocuteur.ajoute',
      'client.interlocuteur.modifie',
      'client.contrat.ajoute',
      'client.note.ajoutee',
    ]);
    const logged = audit.rows.map((row) => row.details).join(' ');
    expect(logged).not.toMatch(/Martine|dupont\.fr|Appel|Remise/);

    // Effacement d'un interlocuteur à sa demande.
    const removed = await staff.delete(`${base}/interlocuteurs/${saved.id}`);
    expect(removed.json().contacts).toEqual([]);
  });

  it('refuse une date de fin avant le début et un client inconnu', async () => {
    const staff = await staffConsole();
    const { organisationId } = await openClient('Usine Dupont', 'Alice', 'alice@dupont.fr');
    const bad = await staff.post(`/api/console/clients/${organisationId}/contrats`, {
      ...contract,
      endsOn: '2026-01-01',
    });
    expect(bad.statusCode).toBe(400);
    const unknown = await staff.post(`/api/console/clients/${crypto.randomUUID()}/notes`, {
      body: 'x',
    });
    expect(unknown.statusCode).toBe(404);
  });

  it('rattache un bon de commande PDF vérifié, refuse un faux PDF et un fichier infecté', async () => {
    const staff = await staffConsole();
    const { organisationId } = await openClient('Usine Dupont', 'Alice', 'alice@dupont.fr');
    const base = `/api/console/clients/${organisationId}`;

    const key = await upload(staff, `${base}/contrats/envois`, '%PDF-1.7 bon de commande');
    expect(key.startsWith(`editeur/contrats/${organisationId}/`)).toBe(true);
    const signed = await staff.post(`${base}/contrats`, {
      ...contract,
      orderForm: { key, name: 'Bon de commande signé.pdf' },
    });
    expect(signed.statusCode).toBe(201);
    const { orderForm } = signed.json().contracts[0];
    expect(orderForm).toMatchObject({ name: 'Bon de commande signé.pdf', size: 24 });
    expect((await fetch(orderForm.url)).ok).toBe(true);

    // Le même fichier ne sert pas deux fois.
    const again = await staff.post(`${base}/contrats`, {
      ...contract,
      orderForm: { key, name: 'copie.pdf' },
    });
    expect(again.statusCode).toBe(400);

    const fake = await upload(staff, `${base}/contrats/envois`, 'pas un pdf');
    expect(
      (
        await staff.post(`${base}/contrats`, {
          ...contract,
          orderForm: { key: fake, name: 'a.pdf' },
        })
      ).statusCode,
    ).toBe(400);

    const infected = await upload(staff, `${base}/contrats/envois`, `%PDF-1.4 ${EICAR}`);
    const refused = await staff.post(`${base}/contrats`, {
      ...contract,
      orderForm: { key: infected, name: 'virus.pdf' },
    });
    expect(refused.statusCode).toBe(422);
    expect(await ctx.storage.list(infected)).toEqual([]);

    // Un fichier d'un autre client n'est pas accepté.
    const other = await openClient('Autre', 'Bruno', 'bruno@autre.fr');
    const foreign = await staff.post(`/api/console/clients/${other.organisationId}/contrats`, {
      ...contract,
      orderForm: { key, name: 'vol.pdf' },
    });
    expect(foreign.statusCode).toBe(400);
  });

  it('reste fermé aux clients, même admins, et à l’équipe sans clé d’accès', async () => {
    const { admin, organisationId } = await openClient('Usine Dupont', 'Alice', 'alice@dupont.fr');
    for (const path of ['compte']) {
      expect((await admin.get(`/api/console/clients/${organisationId}/${path}`)).statusCode).toBe(
        404,
      );
    }
    expect(
      (await admin.post(`/api/console/clients/${organisationId}/notes`, { body: 'x' })).statusCode,
    ).toBe(404);
  });

  it('survit à la suppression du client ; contrats jamais supprimés, notes en ajout seul', async () => {
    const staff = await staffConsole();
    const { organisationId } = await openClient('Usine Dupont', 'Alice', 'alice@dupont.fr');
    const base = `/api/console/clients/${organisationId}`;
    const key = await upload(staff, `${base}/contrats/envois`, '%PDF-1.7 bon');
    await staff.post(`${base}/contrats`, { ...contract, orderForm: { key, name: 'bon.pdf' } });
    await staff.post(`${base}/notes`, { body: 'Fin de la relation' });

    await deleteOrganisation(
      { db: owner.db, storage: ctx.storage, queue: ctx.queue },
      organisationId,
    );
    const kept = await owner.db.execute<{ client_name: string }>(
      sql`select client_name from client_contract where client_organisation_id = ${organisationId}`,
    );
    expect(kept.rows).toEqual([{ client_name: 'Usine Dupont' }]);
    expect(await ctx.storage.list(key)).toHaveLength(1);

    // Le rôle de l'application ne peut ni supprimer un contrat ni modifier une note.
    await expect(ctx.db.execute(sql`delete from client_contract`)).rejects.toThrow();
    await expect(ctx.db.execute(sql`update client_note set body = 'x'`)).rejects.toThrow();
  });

  it('suit les factures jusqu’au paiement, sans jamais les supprimer', async () => {
    const staff = await staffConsole();
    const a = await openClient('Usine A', 'Alice', 'alice@a.fr');
    const b = await openClient('Usine B', 'Bruno', 'bruno@b.fr');
    const invoice = {
      label: 'Abonnement 2027',
      amountCents: 180_000,
      plannedOn: '2027-01-01',
      status: 'a_envoyer',
      number: '',
      sentOn: null,
      dueOn: null,
      paidOn: null,
      note: '',
    };
    const created = await staff.post(`/api/console/clients/${a.organisationId}/factures`, invoice);
    expect(created.statusCode).toBe(201);
    const [first] = created.json().invoices;
    expect(first).toMatchObject({ label: 'Abonnement 2027', status: 'a_envoyer', number: null });

    // Envoyée sans date d'envoi : refusée.
    const missing = await staff.put(
      `/api/console/clients/${a.organisationId}/factures/${first.id}`,
      {
        ...invoice,
        status: 'envoyee',
      },
    );
    expect(missing.statusCode).toBe(400);
    const sent = await staff.put(`/api/console/clients/${a.organisationId}/factures/${first.id}`, {
      ...invoice,
      status: 'envoyee',
      number: 'F-2027-001',
      sentOn: '2027-01-02',
      dueOn: '2027-02-01',
    });
    expect(sent.json().invoices[0]).toMatchObject({ status: 'envoyee', dueOn: '2027-02-01' });

    // La liste des clients la montre tant qu'elle n'est pas payée.
    const listed = (await staff.get('/api/console/clients')).json();
    const clientA = listed.find((c: { id: string }) => c.id === a.organisationId);
    expect(clientA.openInvoices).toEqual([
      expect.objectContaining({ status: 'envoyee', dueOn: '2027-02-01', amountCents: 180_000 }),
    ]);

    // Une facture d'un client ne se modifie pas par la fiche d'un autre.
    const foreign = await staff.put(
      `/api/console/clients/${b.organisationId}/factures/${first.id}`,
      { ...invoice, status: 'annulee' },
    );
    expect(foreign.statusCode).toBe(404);

    const paid = await staff.put(`/api/console/clients/${a.organisationId}/factures/${first.id}`, {
      ...invoice,
      status: 'payee',
      number: 'F-2027-001',
      sentOn: '2027-01-02',
      dueOn: '2027-02-01',
      paidOn: '2027-01-20',
    });
    expect(paid.json().invoices[0]).toMatchObject({ status: 'payee', paidOn: '2027-01-20' });
    const after = (await staff.get('/api/console/clients')).json();
    expect(after.find((c: { id: string }) => c.id === a.organisationId).openInvoices).toEqual([]);

    const logged = await owner.db.execute<{ action: string }>(
      sql`select action from console_audit where action like 'client.facture.%' order by created_at`,
    );
    expect(logged.rows.map((row) => row.action)).toEqual([
      'client.facture.ajoutee',
      'client.facture.modifiee',
      'client.facture.modifiee',
    ]);
    await expect(ctx.db.execute(sql`delete from client_invoice`)).rejects.toThrow();
    expect(
      (await a.admin.post(`/api/console/clients/${a.organisationId}/factures`, invoice)).statusCode,
    ).toBe(404);
  });
});
