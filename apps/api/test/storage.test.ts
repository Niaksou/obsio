import { afterAll, describe, expect, it } from 'vitest';
import { createStorage } from '../src/storage.js';
import { buildTestApp } from './helpers.js';

const ctx = await buildTestApp();
afterAll(() => ctx.close());

describe('liens de lecture du stockage', () => {
  it('servent un PDF en pièce jointe, une image telle quelle', async () => {
    const base = `essais/${crypto.randomUUID()}`;
    await ctx.storage.put(`${base}/rapport.pdf`, '%PDF-1.7', 'application/pdf');
    await ctx.storage.put(`${base}/photo.png`, 'png', 'image/png');

    const pdf = await fetch(await ctx.storage.signedDownloadUrl(`${base}/rapport.pdf`));
    expect(pdf.headers.get('content-disposition')).toBe('attachment; filename="rapport.pdf"');
    const image = await fetch(await ctx.storage.signedDownloadUrl(`${base}/photo.png`));
    expect(image.ok).toBe(true);
    expect(image.headers.get('content-disposition')).toBeNull();
  });
});

describe('adresse publique du stockage (proxy devant un hébergeur)', () => {
  const publicEndpoint = 'https://stockage.example.test';
  const storage = createStorage({ ...ctx.config, S3_PUBLIC_ENDPOINT: publicEndpoint });
  afterAll(() => storage.close());
  const endpoint = new URL(ctx.config.S3_ENDPOINT);
  // Ce que fait le proxy : même chemin et même requête, transmis au stockage.
  const toStorage = (url: string) => {
    const forwarded = new URL(url);
    forwarded.protocol = endpoint.protocol;
    forwarded.hostname = endpoint.hostname;
    forwarded.port = endpoint.port;
    return forwarded.toString();
  };

  it('présente les liens sous l’adresse publique, signés pour le stockage', async () => {
    const key = `essais/${crypto.randomUUID()}/photo.png`;
    const post = await storage.presignedUpload(key, 'image/png', 1024);
    expect(new URL(post.url).origin).toBe(publicEndpoint);

    const form = new FormData();
    for (const [name, value] of Object.entries(post.fields)) form.append(name, value);
    form.append('file', new Blob(['png'], { type: 'image/png' }));
    expect((await fetch(toStorage(post.url), { method: 'POST', body: form })).ok).toBe(true);

    const download = await storage.signedDownloadUrl(key);
    expect(new URL(download).origin).toBe(publicEndpoint);
    const response = await fetch(toStorage(download));
    expect(response.ok).toBe(true);
    expect(await response.text()).toBe('png');
  });
});
