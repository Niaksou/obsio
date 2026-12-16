import { defaultLicence, type PresignedPost } from '@obsio/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { setStaff } from '../src/console/staff.js';
import { createDatabase, withOrganisation } from '../src/db/client.js';
import { supportAttachment, supportMessage, supportTicket } from '../src/db/schema/index.js';
import { buildTestApp, clientHelpers, EICAR, resetDatabase, TestClient } from './helpers.js';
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

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

/** Dépose un fichier comme le navigateur : formulaire signé, puis envoi direct au stockage. */
async function upload(client: TestClient, path: string, bytes: Uint8Array | string, type: string) {
  const size = typeof bytes === 'string' ? bytes.length : bytes.length;
  const response = await client.post(path, { contentType: type, size });
  expect(response.statusCode).toBe(200);
  const post = response.json() as PresignedPost;
  const form = new FormData();
  for (const [name, value] of Object.entries(post.fields)) form.append(name, value);
  form.append('file', new Blob([bytes], { type }));
  expect((await fetch(post.url, { method: 'POST', body: form })).ok).toBe(true);
  return post.key;
}

describe('Pièces jointes du support', () => {
  it('le client et l’équipe joignent des fichiers vérifiés, lisibles des deux côtés', async () => {
    const staff = await staffConsole();
    const { admin, organisationId } = await openClient('Usine', 'Alice', 'alice@example.org');

    const capture = await upload(admin, '/api/support/uploads', PNG, 'image/png');
    expect(capture.startsWith(`organisations/${organisationId}/support/`)).toBe(true);
    const created = await admin.post('/api/support/tickets', {
      ...ticket(),
      attachments: [{ key: capture, name: 'capture écran.png' }],
    });
    expect(created.statusCode).toBe(201);
    const [first] = created.json().messages;
    expect(first.attachments).toEqual([
      expect.objectContaining({ name: 'capture écran.png', contentType: 'image/png', size: 11 }),
    ]);
    expect((await fetch(first.attachments[0].url)).ok).toBe(true);
    const ticketId = created.json().ticket.id as string;

    // Le même fichier ne se joint qu'une fois.
    const again = await admin.post(`/api/support/tickets/${ticketId}/messages`, {
      body: 'Encore',
      attachments: [{ key: capture, name: 'capture.png' }],
    });
    expect(again.statusCode).toBe(400);

    // L'équipe joint un PDF déposé sous le préfixe de ce client.
    const pdf = await upload(
      staff,
      `/api/console/support/${organisationId}/uploads`,
      '%PDF-1.7 mode opératoire',
      'application/pdf',
    );
    const answered = await staff.post(
      `/api/console/support/${organisationId}/${ticketId}/messages`,
      { body: 'Voici la marche à suivre.', attachments: [{ key: pdf, name: 'procedure.pdf' }] },
    );
    expect(answered.statusCode).toBe(201);
    const seen = (await admin.get(`/api/support/tickets/${ticketId}`)).json();
    expect(seen.messages[1].attachments[0]).toMatchObject({
      name: 'procedure.pdf',
      contentType: 'application/pdf',
    });

    // Rien d'autre que les pièces jointes ne sort du cloisonnement.
    const rows = await withOrganisation(ctx.db, organisationId, (tx) =>
      tx.select().from(supportAttachment),
    );
    expect(rows).toHaveLength(2);
    await expect(
      withOrganisation(ctx.db, organisationId, (tx) => tx.delete(supportAttachment)),
    ).rejects.toThrow();
  });

  it('refuse un fichier d’une autre organisation, déguisé ou infecté', async () => {
    const a = await openClient('Usine A', 'Alice', 'alice@example.org');
    const b = await openClient('Usine B', 'Bruno', 'bruno@example.org');
    const foreign = await upload(b.admin, '/api/support/uploads', PNG, 'image/png');
    const withFile = (key: string) => ({ ...ticket(), attachments: [{ key, name: 'x.png' }] });

    expect((await a.admin.post('/api/support/tickets', withFile(foreign))).statusCode).toBe(400);

    // Type déclaré PNG, contenu texte : la signature ne correspond pas.
    const disguised = await upload(a.admin, '/api/support/uploads', 'pas une image', 'image/png');
    expect((await a.admin.post('/api/support/tickets', withFile(disguised))).statusCode).toBe(400);

    const infected = await upload(
      a.admin,
      '/api/support/uploads',
      `%PDF-1.4 ${EICAR}`,
      'application/pdf',
    );
    const refused = await a.admin.post('/api/support/tickets', withFile(infected));
    expect(refused.statusCode).toBe(422);
    expect(await ctx.storage.contentType(infected)).toBeNull();

    // Aucune demande n'a été créée.
    expect((await a.admin.get('/api/support/tickets')).json()).toEqual([]);
  });

  it('refuse un type ou une taille hors limites au moment du dépôt', async () => {
    const { admin } = await openClient('Usine', 'Alice', 'alice@example.org');
    expect(
      (await admin.post('/api/support/uploads', { contentType: 'text/html', size: 10 })).statusCode,
    ).toBe(400);
    expect(
      (
        await admin.post('/api/support/uploads', {
          contentType: 'image/png',
          size: 10 * 1024 * 1024 + 1,
        })
      ).statusCode,
    ).toBe(400);
  });
});

describe('Demandes de support côté client', () => {
  it('chacun voit ses demandes, l’admin toutes celles de son organisation', async () => {
    const { admin } = await openClient('Usine', 'Alice', 'alice@example.org');
    const bob = await member(admin, 'Bob', 'bob@example.org', 'collaborateur');

    const created = await bob.post('/api/support/tickets', ticket());
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      ticket: { status: 'nouvelle', authorName: 'Bob', mine: true, messageCount: 1 },
      messages: [{ side: 'client', authorName: 'Bob', body: ticket().description }],
    });
    const bobTicket = created.json().ticket.id as string;
    await admin.post('/api/support/tickets', { ...ticket('Question'), kind: 'question' });

    const bobs = (await bob.get('/api/support/tickets')).json();
    expect(bobs.map((t: { subject: string }) => t.subject)).toEqual(['Le plan ne s’affiche pas']);
    const all = (await admin.get('/api/support/tickets')).json();
    expect(all).toHaveLength(2);
    expect(all.find((t: { authorName: string }) => t.authorName === 'Bob').mine).toBe(false);

    // Le fil : l'admin le lit et y répond, Bob ne voit pas celui de l'admin.
    expect((await admin.get(`/api/support/tickets/${bobTicket}`)).statusCode).toBe(200);
    const adminTicket = all.find((t: { authorName: string }) => t.authorName === 'Alice').id;
    expect((await bob.get(`/api/support/tickets/${adminTicket}`)).statusCode).toBe(404);
    expect(
      (await bob.post(`/api/support/tickets/${adminTicket}/messages`, { body: 'Moi aussi' }))
        .statusCode,
    ).toBe(404);
  });

  it('une organisation ne voit pas les demandes d’une autre', async () => {
    const a = await openClient('Usine A', 'Alice', 'alice@example.org');
    const b = await openClient('Usine B', 'Bruno', 'bruno@example.org');
    await a.admin.post('/api/support/tickets', ticket());
    expect((await b.admin.get('/api/support/tickets')).json()).toEqual([]);
    const rows = await withOrganisation(ctx.db, b.organisationId, async (tx) => [
      ...(await tx.select().from(supportTicket)),
      ...(await tx.select().from(supportMessage)),
    ]);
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

  it('l’application ne peut ni supprimer une demande ni réécrire un message', async () => {
    const { admin, organisationId } = await openClient('Usine', 'Alice', 'alice@example.org');
    await admin.post('/api/support/tickets', ticket());
    const scoped = (fn: Parameters<typeof withOrganisation>[2]) =>
      withOrganisation(ctx.db, organisationId, fn);
    await expect(scoped((tx) => tx.delete(supportTicket))).rejects.toThrow();
    await expect(scoped((tx) => tx.delete(supportMessage))).rejects.toThrow();
    await expect(
      scoped((tx) => tx.update(supportMessage).set({ body: 'réécrit' })),
    ).rejects.toThrow();
  });
});

describe('Demandes de support dans la console', () => {
  it('fil complet : l’équipe répond, le client relance, chacun est prévenu', async () => {
    const staff = await staffConsole();
    ctx.emailSender.sent.length = 0;
    const { admin, organisationId } = await openClient('Usine', 'Alice', 'alice@example.org');
    const created = (await admin.post('/api/support/tickets', ticket())).json().ticket;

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
      lastMessageSide: 'client',
      context: { page: '/etages/42', viewport: '390×844', userAgent: expect.any(String) },
    });

    // Réponse de l'équipe : en cours par défaut, envoyée à l'auteur avec son texte.
    const path = `/api/console/support/${organisationId}/${created.id}`;
    const answered = await staff.post(`${path}/messages`, {
      body: 'Rechargez la page, est-ce mieux ?\nMerci du signalement.',
    });
    expect(answered.statusCode).toBe(201);
    expect(answered.json().ticket).toMatchObject({
      status: 'en_cours',
      lastMessageSide: 'equipe',
      messageCount: 2,
    });
    const mail = ctx.emailSender.sent.filter((m) => m.to === 'alice@example.org').at(-1);
    expect(mail?.subject).toBe('Réponse du support : Le plan ne s’affiche pas');
    expect(mail?.text).toContain('Rechargez la page');
    expect(mail?.text).toContain(`/support/${created.id}`);

    // Nouvelle réponse pour l'auteur, jusqu'à ce qu'il ouvre le fil.
    expect((await admin.get('/api/support/tickets')).json()[0].unread).toBe(true);
    const thread = (await admin.get(`/api/support/tickets/${created.id}`)).json();
    expect(thread.messages.map((m: { side: string }) => m.side)).toEqual(['client', 'equipe']);
    expect(thread.messages[1].authorName).toBe('Camille');
    expect((await admin.get('/api/support/tickets')).json()[0].unread).toBe(false);

    // Résolue, puis relancée par le client : repasse en cours, l'équipe est prévenue.
    await staff.patch(path, { status: 'resolue' });
    ctx.emailSender.sent.length = 0;
    const followUp = await admin.post(`/api/support/tickets/${created.id}/messages`, {
      body: 'Toujours blanc sur mon téléphone.',
    });
    expect(followUp.statusCode).toBe(201);
    expect(followUp.json().ticket).toMatchObject({ status: 'en_cours', messageCount: 3 });
    const relance = ctx.emailSender.sent.find((m) => m.to === 'camille@obsio.fr');
    expect(relance?.subject).toBe('Support : Usine a répondu');
    expect(relance?.text).not.toContain('téléphone');

    // Journal : la réponse et l'état, pas le texte.
    const audit = (await staff.get('/api/console/audit')).json();
    expect(audit.map((e: { action: string }) => e.action)).toEqual([
      'support.modifiee',
      'support.repondu',
    ]);
    expect(audit[0].details).toEqual({
      demande: created.id,
      etat: { avant: 'en_cours', apres: 'resolue' },
    });
    expect(JSON.stringify(audit)).not.toContain('Rechargez');
  });

  it('une réponse peut résoudre la demande d’un coup', async () => {
    const staff = await staffConsole();
    const { admin, organisationId } = await openClient('Usine', 'Alice', 'alice@example.org');
    const created = (await admin.post('/api/support/tickets', ticket())).json().ticket;
    const answered = await staff.post(
      `/api/console/support/${organisationId}/${created.id}/messages`,
      { body: 'Corrigé.', status: 'resolue' },
    );
    expect(answered.json().ticket.status).toBe('resolue');
  });

  it('priorité et responsable : fixés par l’équipe, invisibles du client', async () => {
    const staff = await staffConsole();
    // Second membre de l'équipe, dans sa propre organisation.
    const { admin: dominique } = await openClient('Obsio bis', 'Dominique', 'dominique@obsio.fr');
    await setStaff(owner.db, 'dominique@obsio.fr', true);
    const dominiqueId = (await dominique.get('/api/me')).json().user.id as string;

    const { admin, organisationId } = await openClient('Usine', 'Alice', 'alice@example.org');
    const created = (await admin.post('/api/support/tickets', ticket())).json().ticket;
    const path = `/api/console/support/${organisationId}/${created.id}`;

    const team = (await staff.get('/api/console/staff')).json();
    expect(team.map((m: { name: string }) => m.name)).toEqual(['Camille', 'Dominique']);

    // Un compte hors de l'équipe est refusé.
    const aliceId = (await admin.get('/api/me')).json().user.id as string;
    expect((await staff.patch(path, { assigneeId: aliceId })).statusCode).toBe(400);

    ctx.emailSender.sent.length = 0;
    const updated = await staff.patch(path, { priority: 'urgente', assigneeId: dominiqueId });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().ticket).toMatchObject({
      priority: 'urgente',
      assignee: { id: dominiqueId, name: 'Dominique' },
    });
    const assigned = ctx.emailSender.sent.find((m) => m.to === 'dominique@obsio.fr');
    expect(assigned?.subject).toBe('Support : demande de Usine à suivre');

    // La relance du client ne va plus qu'à la personne qui suit la demande.
    ctx.emailSender.sent.length = 0;
    await admin.post(`/api/support/tickets/${created.id}/messages`, { body: 'Des nouvelles ?' });
    expect(ctx.emailSender.sent.map((m) => m.to)).toEqual(['dominique@obsio.fr']);

    // Rien de cela côté client.
    const seen = (await admin.get(`/api/support/tickets/${created.id}`)).json().ticket;
    expect(seen).not.toHaveProperty('priority');
    expect(seen).not.toHaveProperty('assignee');

    const entry = (await staff.get('/api/console/audit'))
      .json()
      .find((e: { action: string }) => e.action === 'support.modifiee');
    expect(entry.details).toEqual({
      demande: created.id,
      priorite: { avant: 'normale', apres: 'urgente' },
      responsable: { avant: null, apres: 'Dominique' },
    });

    // Retirée : de nouveau toute l'équipe.
    await staff.patch(path, { assigneeId: null });
    ctx.emailSender.sent.length = 0;
    await admin.post(`/api/support/tickets/${created.id}/messages`, { body: 'Alors ?' });
    expect(ctx.emailSender.sent.map((m) => m.to).sort()).toEqual([
      'camille@obsio.fr',
      'dominique@obsio.fr',
    ]);
  });

  it('cherche dans le sujet et dans tous les messages, chez tous les clients', async () => {
    const staff = await staffConsole();
    const a = await openClient('Usine A', 'Alice', 'alice@example.org');
    const b = await openClient('Usine B', 'Bruno', 'bruno@example.org');
    const first = (await a.admin.post('/api/support/tickets', ticket('Export PDF'))).json().ticket;
    await a.admin.post(`/api/support/tickets/${first.id}/messages`, {
      body: 'Le dossier de preuves sort vide à 100 %.',
    });
    await b.admin.post('/api/support/tickets', ticket('Question sur les DOSSIERS'));

    const search = async (q: string) =>
      (await staff.get(`/api/console/support?q=${encodeURIComponent(q)}`))
        .json()
        .map((t: { subject: string }) => t.subject)
        .sort();
    expect(await search('dossier')).toEqual(['Export PDF', 'Question sur les DOSSIERS']);
    expect(await search('100 %')).toEqual(['Export PDF']);
    // % et _ sont cherchés tels quels, pas comme des jokers.
    expect(await search('%')).toEqual(['Export PDF']);
    expect(await search('_')).toEqual([]);
    expect(await search('')).toHaveLength(2);
  });

  it('date l’attente, la première réponse et la résolution', async () => {
    const staff = await staffConsole();
    const { admin, organisationId } = await openClient('Usine', 'Alice', 'alice@example.org');
    const created = (await admin.post('/api/support/tickets', ticket())).json().ticket;
    const path = `/api/console/support/${organisationId}/${created.id}`;
    const dates = async () => {
      const { awaitingSince, firstResponseAt, resolvedAt } = (await staff.get(path)).json().ticket;
      return { awaitingSince, firstResponseAt, resolvedAt };
    };

    const start = await dates();
    expect(start).toMatchObject({ firstResponseAt: null, resolvedAt: null });
    expect(start.awaitingSince).toBe(created.createdAt);

    await staff.post(`${path}/messages`, { body: 'On regarde.' });
    const answered = await dates();
    expect(answered.awaitingSince).toBeNull();
    expect(answered.firstResponseAt).not.toBeNull();

    // Deux relances : l'attente court depuis la première.
    await admin.post(`/api/support/tickets/${created.id}/messages`, { body: 'Et alors ?' });
    const waiting = (await dates()).awaitingSince;
    await admin.post(`/api/support/tickets/${created.id}/messages`, { body: 'Toujours rien.' });
    expect((await dates()).awaitingSince).toBe(waiting);

    // Une seconde réponse ne change pas la date de la première.
    await staff.post(`${path}/messages`, { body: 'Corrigé.', status: 'resolue' });
    const resolved = await dates();
    expect(resolved.firstResponseAt).toBe(answered.firstResponseAt);
    expect(resolved).toMatchObject({ awaitingSince: null, resolvedAt: expect.any(String) });

    // Rouverte par le client : de nouveau en attente, plus résolue.
    await admin.post(`/api/support/tickets/${created.id}/messages`, { body: 'Revenu.' });
    const reopened = await dates();
    expect(reopened.resolvedAt).toBeNull();
    expect(reopened.awaitingSince).not.toBeNull();
  });

  it('prévient l’auteur sur son téléphone, sans le texte de la réponse', async () => {
    const staff = await staffConsole();
    const { admin, organisationId } = await openClient('Usine', 'Alice', 'alice@example.org');
    const created = (await admin.post('/api/support/tickets', ticket())).json().ticket;
    ctx.push.jobs.length = 0;

    // Un message du client ne notifie personne sur le téléphone.
    await admin.post(`/api/support/tickets/${created.id}/messages`, { body: 'Une précision.' });
    expect(ctx.push.jobs).toHaveLength(0);

    await staff.post(`/api/console/support/${organisationId}/${created.id}/messages`, {
      body: 'Secret : le plan du site B.',
    });
    expect(ctx.push.jobs).toHaveLength(1);
    const [job] = ctx.push.jobs;
    expect(job).toMatchObject({
      title: 'Obsio',
      body: 'Obsio a répondu à votre demande',
      url: `/support/${created.id}`,
      tag: `support-${created.id}`,
    });
    expect(JSON.stringify(job)).not.toContain('Secret');
  });

  it('reste fermée aux comptes clients et répond 404 pour une demande d’un autre client', async () => {
    const staff = await staffConsole();
    const a = await openClient('Usine A', 'Alice', 'alice@example.org');
    const b = await openClient('Usine B', 'Bruno', 'bruno@example.org');
    const created = (await a.admin.post('/api/support/tickets', ticket())).json().ticket;

    expect((await a.admin.get('/api/console/support')).statusCode).toBe(404);
    expect(
      (
        await staff.post(`/api/console/support/${b.organisationId}/${created.id}/messages`, {
          body: 'Intrus',
        })
      ).statusCode,
    ).toBe(404);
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
