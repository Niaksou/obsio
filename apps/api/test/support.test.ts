import { defaultLicence } from '@obsio/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { setStaff } from '../src/console/staff.js';
import { createDatabase, withOrganisation } from '../src/db/client.js';
import { supportTicket } from '../src/db/schema/index.js';
import { buildTestApp, clientHelpers, resetDatabase, TestClient } from './helpers.js';
import { saveLicence } from '../src/licences/licence.js';
import { passkeySession as passkeySessionFor } from './passkey-session.js';

const ctx = await buildTestApp();
const { openClient, invite, join } = clientHelpers(ctx);
const owner = createDatabase(process.env.TEST_DATABASE_OWNER_URL!);
afterAll(async () => {
  await owner.pool.end();
  await ctx.close();
});

beforeEach(async () => {
  await resetDatabase();
  ctx.emailSender.sent.length = 0;
});

const ticket = (subject = 'Le plan ne s’affiche pas') => ({
  kind: 'bug',
  subject,
  description: 'Sur la page de l’étage 2, le plan reste blanc.',
  context: { page: '/etages/42', viewport: '390×844' },
});

/** Compte de l'équipe Obsio, console déverrouillée. */
async function staffConsole() {
  const { admin } = await openClient('Obsio', 'Camille', 'camille@obsio.fr');
  await setStaff(owner.db, 'camille@obsio.fr', true);
  return passkeySessionFor(ctx, admin);
}

async function member(
  admin: TestClient,
  name: string,
  email: string,
  role: 'responsable' | 'collaborateur',
) {
  const invitationId = await invite(admin, email, role);
  const client = new TestClient(ctx);
  await client.signUpAndVerify(name, email);
  await join(client, invitationId);
  return client;
}

describe('Demandes de support côté client', () => {
  it('chacun voit ses demandes, l’admin toutes celles de son organisation', async () => {
    const { admin } = await openClient('Usine', 'Alice', 'alice@example.org');
    const bob = await member(admin, 'Bob', 'bob@example.org', 'collaborateur');

    const created = await bob.post('/api/support/tickets', ticket());
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      status: 'nouvelle',
      authorName: 'Bob',
      mine: true,
      reply: null,
    });
    await admin.post('/api/support/tickets', { ...ticket('Question'), kind: 'question' });

    const bobs = (await bob.get('/api/support/tickets')).json();
    expect(bobs.map((t: { subject: string }) => t.subject)).toEqual(['Le plan ne s’affiche pas']);
    const all = (await admin.get('/api/support/tickets')).json();
    expect(all).toHaveLength(2);
    expect(all.find((t: { authorName: string }) => t.authorName === 'Bob').mine).toBe(false);
  });

  it('une organisation ne voit pas les demandes d’une autre', async () => {
    const a = await openClient('Usine A', 'Alice', 'alice@example.org');
    const b = await openClient('Usine B', 'Bruno', 'bruno@example.org');
    await a.admin.post('/api/support/tickets', ticket());
    expect((await b.admin.get('/api/support/tickets')).json()).toEqual([]);
    const rows = await withOrganisation(ctx.db, b.organisationId, (tx) =>
      tx.select().from(supportTicket),
    );
    expect(rows).toEqual([]);
  });

  it('reste possible avec une licence en lecture seule', async () => {
    const { admin, organisationId } = await openClient('Usine', 'Alice', 'alice@example.org');
    await withOrganisation(ctx.db, organisationId, (tx) =>
      saveLicence(tx, organisationId, { ...defaultLicence('2026-01-01'), status: 'suspendue' }),
    );
    expect((await admin.post('/api/sites', { name: 'Atelier' })).statusCode).toBe(403);
    expect((await admin.post('/api/support/tickets', ticket())).statusCode).toBe(201);
  });

  it('refuse une demande vide ou un contexte mal formé', async () => {
    const { admin } = await openClient('Usine', 'Alice', 'alice@example.org');
    expect(
      (await admin.post('/api/support/tickets', { ...ticket(), subject: ' ' })).statusCode,
    ).toBe(400);
    const badPage = { ...ticket(), context: { page: 'https://ailleurs.example', viewport: null } };
    expect((await admin.post('/api/support/tickets', badPage)).statusCode).toBe(400);
  });

  it('borne le nombre de demandes par heure', async () => {
    const { admin } = await openClient('Usine', 'Alice', 'alice@example.org');
    for (let i = 0; i < 20; i++) {
      expect((await admin.post('/api/support/tickets', ticket(`Demande ${i}`))).statusCode).toBe(
        201,
      );
    }
    expect((await admin.post('/api/support/tickets', ticket())).statusCode).toBe(429);
  });

  it('l’application ne peut pas supprimer une demande', async () => {
    const { admin, organisationId } = await openClient('Usine', 'Alice', 'alice@example.org');
    await admin.post('/api/support/tickets', ticket());
    await expect(
      withOrganisation(ctx.db, organisationId, (tx) => tx.delete(supportTicket)),
    ).rejects.toThrow();
  });
});

describe('Demandes de support dans la console', () => {
  it('prévient l’équipe, qui lit, répond et change l’état ; l’auteur reçoit la réponse', async () => {
    const staff = await staffConsole();
    ctx.emailSender.sent.length = 0;
    const { admin, organisationId } = await openClient('Usine', 'Alice', 'alice@example.org');
    const created = (await admin.post('/api/support/tickets', ticket())).json();

    // Alerte à l'équipe, sans le contenu de la demande.
    const alert = ctx.emailSender.sent.find((mail) => mail.to === 'camille@obsio.fr');
    expect(alert?.subject).toBe('Support : nouvelle demande de Usine');
    expect(alert?.text).toContain(`/console/support/${organisationId}/${created.id}`);
    expect(alert?.text).not.toContain('plan reste blanc');

    const list = (await staff.get('/api/console/support')).json();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      id: created.id,
      organisationName: 'Usine',
      authorEmail: 'alice@example.org',
      authorRole: 'admin',
      context: { page: '/etages/42', viewport: '390×844', userAgent: expect.any(String) },
    });

    const path = `/api/console/support/${organisationId}/${created.id}`;
    const answered = await staff.patch(path, {
      status: 'resolue',
      reply: 'Corrigé, rechargez la page.\nMerci du signalement.',
    });
    expect(answered.statusCode).toBe(200);
    expect(answered.json()).toMatchObject({ status: 'resolue', reply: expect.any(String) });

    const mail = ctx.emailSender.sent.filter((m) => m.to === 'alice@example.org').at(-1);
    expect(mail?.subject).toBe('Réponse du support : Le plan ne s’affiche pas');
    expect(mail?.text).toContain('Corrigé, rechargez la page.');

    const seen = (await admin.get('/api/support/tickets')).json();
    expect(seen[0]).toMatchObject({ status: 'resolue', reply: expect.stringContaining('Corrigé') });

    // Journal : ce qui a changé, pas le texte.
    const audit = (await staff.get('/api/console/audit')).json();
    const entry = audit.find((e: { action: string }) => e.action === 'support.repondu');
    expect(entry.details).toEqual({
      demande: created.id,
      etat: { avant: 'nouvelle', apres: 'resolue' },
      reponse: 'ajoutee',
    });
    expect(JSON.stringify(audit)).not.toContain('rechargez');
  });

  it('reste fermée aux comptes clients et répond 404 pour une demande d’un autre client', async () => {
    const staff = await staffConsole();
    const a = await openClient('Usine A', 'Alice', 'alice@example.org');
    const b = await openClient('Usine B', 'Bruno', 'bruno@example.org');
    const created = (await a.admin.post('/api/support/tickets', ticket())).json();

    expect((await a.admin.get('/api/console/support')).statusCode).toBe(404);
    expect(
      (await staff.get(`/api/console/support/${b.organisationId}/${created.id}`)).statusCode,
    ).toBe(404);
    expect(
      (
        await staff.patch(`/api/console/support/${b.organisationId}/${created.id}`, {
          status: 'en_cours',
        })
      ).statusCode,
    ).toBe(404);
  });
});
