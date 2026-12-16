import { strFromU8, unzipSync } from 'fflate';
import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { setStaff } from '../src/console/staff.js';
import { createDatabase } from '../src/db/client.js';
import {
  buildTestApp,
  clientHelpers,
  resetDatabase,
  TEST_PASSWORD,
  TestClient,
} from './helpers.js';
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
  ctx.emailSender.sent.length = 0;
});

async function staffConsole() {
  const { admin } = await openClient('Obsio', 'Camille', 'camille@obsio.fr');
  await setStaff(owner.db, 'camille@obsio.fr', true);
  return passkeySessionFor(ctx, admin);
}

/** Clé d'accès utilisée il y a plus de 5 minutes : console ouverte, actions sensibles fermées. */
async function age(minutes: number) {
  await owner.db.execute(
    sql`update session set created_at = now() - make_interval(mins => ${minutes}) where console_until > now()`,
  );
}

describe('Actions sensibles de la console', () => {
  it('télécharge l’archive du client et l’inscrit au journal', async () => {
    const staff = await staffConsole();
    const client = await openClient('Usine Dupont', 'Alice', 'alice@dupont.fr');
    await client.admin.post('/api/sites', { name: 'Usine de Lyon' });

    const session = (await staff.get('/api/console/session')).json();
    expect(Date.parse(session.confirmedUntil)).toBeGreaterThan(Date.now());

    const response = await staff.get(`/api/console/clients/${client.organisationId}/export`);
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('application/zip');
    expect(response.headers['content-disposition']).toMatch(
      /^attachment; filename="obsio-export-usine-dupont-[0-9a-f-]*\d{4}-\d{2}-\d{2}\.zip"$/,
    );
    const files = unzipSync(new Uint8Array(response.rawPayload));
    expect(strFromU8(files['csv/membres.csv']!)).toContain('alice@dupont.fr');
    expect(Object.keys(files)).toContain('json/site.json');

    const logged = await owner.db.execute<{ target_organisation_id: string }>(
      sql`select target_organisation_id from console_audit where action = 'client.export'`,
    );
    expect(logged.rows).toEqual([{ target_organisation_id: client.organisationId }]);
  });

  it('demande la clé d’accès à nouveau après 5 minutes', async () => {
    const staff = await staffConsole();
    const client = await openClient('Usine Dupont', 'Alice', 'alice@dupont.fr');
    await age(6);
    expect((await staff.get('/api/console/session')).json().confirmedUntil).toBeNull();
    const exported = await staff.get(`/api/console/clients/${client.organisationId}/export`);
    expect(exported.statusCode).toBe(403);
    expect(exported.json().code).toBe('KEY_CONFIRMATION_REQUIRED');
    const reset = await staff.post(
      `/api/console/clients/${client.organisationId}/double-authentification`,
      { email: 'alice@dupont.fr' },
    );
    expect(reset.json().code).toBe('KEY_CONFIRMATION_REQUIRED');
    // La console elle-même reste ouverte.
    expect((await staff.get('/api/console/clients')).statusCode).toBe(200);
  });

  it('réinitialise la double authentification d’un membre du client et le prévient', async () => {
    const staff = await staffConsole();
    const client = await openClient('Usine Dupont', 'Alice', 'alice@dupont.fr');
    const other = await openClient('Usine B', 'Bruno', 'bruno@b.fr');
    ctx.emailSender.sent.length = 0;

    // Une adresse d'un autre client est refusée.
    const foreign = await staff.post(
      `/api/console/clients/${client.organisationId}/double-authentification`,
      { email: 'bruno@b.fr' },
    );
    expect(foreign.statusCode).toBe(404);
    expect((await other.admin.get('/api/me')).statusCode).toBe(200);

    const reset = await staff.post(
      `/api/console/clients/${client.organisationId}/double-authentification`,
      { email: 'Alice@Dupont.fr' },
    );
    expect(reset.statusCode).toBe(200);
    expect(reset.json()).toEqual({ name: 'Alice' });
    // Sessions fermées, avis envoyé, journal sans adresse.
    expect((await client.admin.get('/api/me')).statusCode).toBe(401);
    expect(ctx.emailSender.sent.map((mail) => mail.to)).toEqual(['alice@dupont.fr']);
    const logged = await owner.db.execute<{ details: string }>(
      sql`select details::text from console_audit where action = 'client.double_authentification'`,
    );
    expect(logged.rows[0]!.details).not.toContain('@');

    // Reconnexion par mot de passe seul, puis nouvelle application à configurer.
    const again = new TestClient(ctx);
    const login = await again.post('/api/auth/sign-in/email', {
      email: 'alice@dupont.fr',
      password: TEST_PASSWORD,
    });
    expect(login.statusCode).toBe(200);
    expect(login.json().twoFactorRedirect).toBeFalsy();
  });

  it('reste fermé aux clients', async () => {
    const client = await openClient('Usine Dupont', 'Alice', 'alice@dupont.fr');
    expect(
      (await client.admin.get(`/api/console/clients/${client.organisationId}/export`)).statusCode,
    ).toBe(404);
    expect(
      (
        await client.admin.post(
          `/api/console/clients/${client.organisationId}/double-authentification`,
          { email: 'alice@dupont.fr' },
        )
      ).statusCode,
    ).toBe(404);
  });
});
