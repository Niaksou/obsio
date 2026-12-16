import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { setStaff } from '../src/console/staff.js';
import { createDatabase } from '../src/db/client.js';
import { buildTestApp, clientHelpers, resetDatabase, TestClient } from './helpers.js';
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

async function staffConsole() {
  const { admin } = await openClient('Obsio', 'Camille', 'camille@obsio.fr');
  await setStaff(owner.db, 'camille@obsio.fr', true);
  return passkeySessionFor(ctx, admin);
}

const notice = {
  category: 'sous_traitant',
  subject: 'Nouveau sous-traitant : Better Stack',
  body: 'À partir du 1er mars, nos journaux techniques seront conservés chez Better Stack.',
};

/** Attend la fin de l'envoi (il continue après la réponse). */
async function finished(staff: TestClient, id: string) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const detail = (await staff.get(`/api/console/emails/${id}`)).json();
    if (detail.recipients.every((r: { status: string }) => r.status !== 'en_attente')) {
      return detail;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('Envoi non terminé');
}

describe('E-mails de la console aux clients', () => {
  it('écrit aux seuls admins des clients choisis et garde la liste des destinataires', async () => {
    const staff = await staffConsole();
    const a = await openClient('Usine A', 'Alice', 'alice@a.fr');
    const b = await openClient('Usine B', 'Bruno', 'bruno@b.fr');
    // Un responsable de A ne reçoit pas l'annonce.
    const invitationId = await invite(a.admin, 'rachid@a.fr', 'responsable');
    const rachid = new TestClient(ctx);
    await rachid.signUpAndVerify('Rachid', 'rachid@a.fr');
    await join(rachid, invitationId);
    ctx.emailSender.sent.length = 0;

    const audience = await staff.post('/api/console/emails/destinataires', {
      organisationIds: [a.organisationId, b.organisationId],
    });
    expect(audience.json()).toEqual({ organisations: 2, recipients: 2, withoutAdmin: [] });

    const created = await staff.post('/api/console/emails', {
      ...notice,
      organisationIds: [a.organisationId, b.organisationId],
    });
    expect(created.statusCode).toBe(201);
    const detail = await finished(staff, created.json().id);
    expect(detail.mailing).toMatchObject({ recipients: 2, sent: 2, failed: 0, organisations: 2 });
    expect(detail.recipients.map((r: { email: string }) => r.email)).toEqual([
      'alice@a.fr',
      'bruno@b.fr',
    ]);
    expect(ctx.emailSender.sent.map((mail) => mail.to).sort()).toEqual([
      'alice@a.fr',
      'bruno@b.fr',
    ]);
    expect(ctx.emailSender.sent[0]!.subject).toBe(notice.subject);
    expect(ctx.emailSender.sent[0]!.text).toContain('Better Stack');

    // La fiche de A le montre ; le journal ne garde ni adresse ni texte.
    const account = (await staff.get(`/api/console/clients/${a.organisationId}/compte`)).json();
    expect(account.mailings).toEqual([
      expect.objectContaining({
        subject: notice.subject,
        recipients: [{ email: 'alice@a.fr', status: 'envoye' }],
      }),
    ]);
    const logged = await owner.db.execute<{ details: string }>(
      sql`select details::text from console_audit where action = 'clients.email.envoye'`,
    );
    expect(logged.rows).toHaveLength(1);
    expect(logged.rows[0]!.details).not.toMatch(/@|Better Stack/);
  });

  it('écrit à tous les clients, et envoie un essai au seul auteur sans rien inscrire', async () => {
    const staff = await staffConsole();
    await openClient('Usine A', 'Alice', 'alice@a.fr');
    ctx.emailSender.sent.length = 0;

    const trial = await staff.post('/api/console/emails/essai', {
      ...notice,
      organisationIds: null,
    });
    expect(trial.statusCode).toBe(204);
    expect(ctx.emailSender.sent.map((mail) => [mail.to, mail.subject])).toEqual([
      ['camille@obsio.fr', `[Essai] ${notice.subject}`],
    ]);
    expect((await staff.get('/api/console/emails')).json()).toEqual([]);

    const created = await staff.post('/api/console/emails', { ...notice, organisationIds: null });
    const detail = await finished(staff, created.json().id);
    // Tous les clients, l'organisation de l'équipe comprise.
    expect(detail.mailing.allClients).toBe(true);
    expect(detail.recipients.map((r: { email: string }) => r.email).sort()).toEqual([
      'alice@a.fr',
      'camille@obsio.fr',
    ]);
  });

  it('marque un destinataire en échec sans arrêter les autres', async () => {
    const staff = await staffConsole();
    const a = await openClient('Usine A', 'Alice', 'alice@a.fr');
    const b = await openClient('Usine B', 'Bruno', 'bruno@b.fr');
    const send = ctx.emailSender.send.bind(ctx.emailSender);
    ctx.emailSender.send = async (mail) => {
      if (mail.to === 'alice@a.fr') throw new Error('SMTP refusé');
      return send(mail);
    };
    try {
      const created = await staff.post('/api/console/emails', {
        ...notice,
        organisationIds: [a.organisationId, b.organisationId],
      });
      const detail = await finished(staff, created.json().id);
      expect(detail.mailing).toMatchObject({ sent: 1, failed: 1 });
    } finally {
      ctx.emailSender.send = send;
    }
  });

  it('refuse un envoi sans destinataire et reste fermé aux clients', async () => {
    const staff = await staffConsole();
    const { admin } = await openClient('Usine A', 'Alice', 'alice@a.fr');
    const none = await staff.post('/api/console/emails', {
      ...notice,
      organisationIds: [crypto.randomUUID()],
    });
    expect(none.statusCode).toBe(400);
    expect(
      (await admin.post('/api/console/emails', { ...notice, organisationIds: null })).statusCode,
    ).toBe(404);
    expect((await admin.get('/api/console/emails')).statusCode).toBe(404);
  });

  it('l’application ne peut ni modifier ni supprimer un e-mail envoyé', async () => {
    await expect(ctx.db.execute(sql`delete from client_mailing`)).rejects.toThrow();
    await expect(ctx.db.execute(sql`update client_mailing set subject = 'x'`)).rejects.toThrow();
    await expect(ctx.db.execute(sql`delete from client_mailing_recipient`)).rejects.toThrow();
  });
});

describe('Bandeau dans l’application', () => {
  const hour = 3_600_000;
  const at = (offset: number) => new Date(Date.now() + offset).toISOString();

  it('montre un bandeau en cours aux seuls clients visés, jusqu’à son retrait', async () => {
    const staff = await staffConsole();
    const a = await openClient('Usine A', 'Alice', 'alice@a.fr');
    const b = await openClient('Usine B', 'Bruno', 'bruno@b.fr');

    const forAll = await staff.post('/api/console/bandeaux', {
      message: 'Nouveau : export des réserves en tableur.',
      level: 'information',
      startsAt: at(-hour),
      endsAt: at(hour),
      organisationIds: null,
    });
    expect(forAll.statusCode).toBe(201);
    const forA = await staff.post('/api/console/bandeaux', {
      message: 'Maintenance jeudi de 7 h à 7 h 30.',
      level: 'maintenance',
      startsAt: at(-hour),
      endsAt: at(hour),
      organisationIds: [a.organisationId],
    });
    // Programmé : pas encore visible.
    await staff.post('/api/console/bandeaux', {
      message: 'Plus tard',
      level: 'information',
      startsAt: at(hour),
      endsAt: at(2 * hour),
      organisationIds: null,
    });

    const seen = async (client: TestClient) =>
      (await client.get('/api/bandeaux')).json().map((b: { message: string }) => b.message);
    expect(await seen(a.admin)).toEqual([
      'Nouveau : export des réserves en tableur.',
      'Maintenance jeudi de 7 h à 7 h 30.',
    ]);
    expect(await seen(b.admin)).toEqual(['Nouveau : export des réserves en tableur.']);

    const withdrawn = await staff.post(`/api/console/bandeaux/${forA.json().id}/retrait`);
    expect(withdrawn.json().withdrawnAt).not.toBeNull();
    expect(await seen(a.admin)).toEqual(['Nouveau : export des réserves en tableur.']);
    expect((await staff.get('/api/console/bandeaux')).json()).toHaveLength(3);
  });

  it('refuse une fin avant le début, un client inconnu, et reste fermé aux clients', async () => {
    const staff = await staffConsole();
    const { admin } = await openClient('Usine A', 'Alice', 'alice@a.fr');
    const banner = {
      message: 'x',
      level: 'information',
      startsAt: at(hour),
      endsAt: at(-hour),
      organisationIds: null,
    };
    expect((await staff.post('/api/console/bandeaux', banner)).statusCode).toBe(400);
    expect(
      (
        await staff.post('/api/console/bandeaux', {
          ...banner,
          startsAt: at(-hour),
          endsAt: at(hour),
          organisationIds: [crypto.randomUUID()],
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await admin.post('/api/console/bandeaux', {
          ...banner,
          startsAt: at(-hour),
          endsAt: at(hour),
        })
      ).statusCode,
    ).toBe(404);
    await expect(ctx.db.execute(sql`delete from announcement_banner`)).rejects.toThrow();
  });
});
