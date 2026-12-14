import { readFileSync } from 'node:fs';
import {
  resolveFileVariables,
  databaseEnvSchema,
  nodeEnvSchema,
  parseEnv,
  redisEnvSchema,
  s3EnvSchema,
  smtpEnvSchema,
} from '@obsio/shared';
import { z } from 'zod';

const apiEnvSchema = z
  .object({
    ...nodeEnvSchema.shape,
    ...databaseEnvSchema.shape,
    ...redisEnvSchema.shape,
    ...smtpEnvSchema.shape,
    ...s3EnvSchema.shape,
    API_PORT: z.coerce.number().int().positive().default(3000),
    API_URL: z.url(),
    WEB_URL: z.url(),
    BETTER_AUTH_SECRET: z.string().min(32, 'au moins 32 caractères'),
    // Expéditeur des invitations envoyées à l'ouverture d'un client (compte sans connexion possible).
    OPERATOR_EMAIL: z.email(),
    OPERATOR_NAME: z.string().min(1),
    // Compte principal du stockage, pour le service setup seulement : il crée le compte restreint
    // de l'application (S3_ACCESS_KEY). Absent en développement, où S3_ACCESS_KEY est le principal.
    S3_ADMIN_ACCESS_KEY: z.string().min(1).optional(),
    S3_ADMIN_SECRET_KEY: z.string().min(1).optional(),
    // Compte en lecture seule de la sauvegarde hors du serveur, créé par setup s'il est fourni.
    S3_BACKUP_ACCESS_KEY: z.string().min(1).optional(),
    S3_BACKUP_SECRET_KEY: z.string().min(1).optional(),
    // Adresse du stockage vue par le navigateur, quand elle diffère de S3_ENDPOINT : stockage chez
    // un hébergeur (OVH Object Storage) servi par le proxy sous le domaine d'Obsio, avec ses
    // en-têtes de sécurité. Les liens sont signés pour S3_ENDPOINT (le proxy réécrit Host).
    S3_PUBLIC_ENDPOINT: z.url().optional(),
    // Vérification des mots de passe divulgués (Have I Been Pwned) : active hors tests par défaut.
    PASSWORD_BREACH_CHECK: z.stringbool().optional(),
    // Antivirus (service clamd) : obligatoire en production, facultatif en développement. Par
    // une socket Unix partagée en déploiement (les fichiers ne passent pas par le réseau).
    CLAMAV_HOST: z.string().min(1).optional(),
    CLAMAV_PORT: z.coerce.number().int().positive().default(3310),
    CLAMAV_SOCKET: z.string().min(1).optional(),
    // Certificat et clé de l'API : HTTPS entre le proxy et l'API (ASVS 12.3.3).
    TLS_CERT_FILE: z.string().min(1).optional(),
    TLS_KEY_FILE: z.string().min(1).optional(),
    // Console Obsio : tarifs Mistral pour le coût estimé des analyses, en euros (à tenir à jour
    // sur la grille de Mistral ; une estimation, pas la facture).
    PRICE_OCR_PER_1000_PAGES: z.coerce.number().nonnegative().default(2),
    PRICE_INPUT_PER_MILLION_TOKENS: z.coerce.number().nonnegative().default(0.4),
    PRICE_OUTPUT_PER_MILLION_TOKENS: z.coerce.number().nonnegative().default(2),
    // Notifications sur le téléphone (Web Push) : clé privée VAPID (P-256, 32 octets en
    // base64url), la clé publique en est dérivée. Absente : pas de notification, l'e-mail reste.
    VAPID_PRIVATE_KEY: z
      .string()
      .regex(/^[A-Za-z0-9_-]{43}$/, 'clé P-256 de 32 octets en base64url')
      .optional(),
    // Signature des documents émis (dossiers de preuves) : clé privée RSA et certificat, en PEM.
    // Absents hors production : certificat de développement tiré au démarrage.
    DOCUMENT_SIGNING_KEY: z.string().includes('PRIVATE KEY').optional(),
    DOCUMENT_SIGNING_CERT: z.string().includes('CERTIFICATE').optional(),
    // Derrière un proxy (Caddy, répartiteur de l'hébergeur) : l'adresse du client est lue dans
    // X-Forwarded-For, sinon la limitation de débit compterait tout le monde comme le proxy.
    TRUST_PROXY: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
  })
  .refine((env) => !env.S3_PUBLIC_ENDPOINT || env.S3_FORCE_PATH_STYLE, {
    path: ['S3_PUBLIC_ENDPOINT'],
    message:
      'S3_PUBLIC_ENDPOINT exige S3_FORCE_PATH_STYLE=true (le bucket doit être dans le chemin)',
  })
  .refine((env) => env.NODE_ENV !== 'production' || env.CLAMAV_HOST || env.CLAMAV_SOCKET, {
    path: ['CLAMAV_HOST'],
    message:
      'CLAMAV_HOST ou CLAMAV_SOCKET obligatoire en production (antivirus des fichiers déposés)',
  })
  .refine(
    (env) =>
      env.NODE_ENV !== 'production' || (env.DOCUMENT_SIGNING_KEY && env.DOCUMENT_SIGNING_CERT),
    {
      path: ['DOCUMENT_SIGNING_KEY'],
      message:
        'DOCUMENT_SIGNING_KEY et DOCUMENT_SIGNING_CERT obligatoires en production (signature des dossiers)',
    },
  )
  .refine((env) => !env.DOCUMENT_SIGNING_KEY === !env.DOCUMENT_SIGNING_CERT, {
    path: ['DOCUMENT_SIGNING_CERT'],
    message: 'DOCUMENT_SIGNING_KEY et DOCUMENT_SIGNING_CERT vont ensemble',
  })
  .refine((env) => !env.TLS_CERT_FILE === !env.TLS_KEY_FILE, {
    path: ['TLS_KEY_FILE'],
    message: 'TLS_CERT_FILE et TLS_KEY_FILE vont ensemble',
  });

export type ApiConfig = z.infer<typeof apiEnvSchema>;

export function loadConfig(source: Record<string, string | undefined> = process.env): ApiConfig {
  return parseEnv(apiEnvSchema, source, (path) => readFileSync(path, 'utf8'));
}

/**
 * Connexion du rôle propriétaire de la base (migrations, suppression d'une organisation), lue
 * dans DATABASE_OWNER_URL ou dans le fichier de DATABASE_OWNER_URL_FILE.
 */
export function ownerDatabaseUrl(source: Record<string, string | undefined> = process.env): string {
  const url = resolveFileVariables(source, (path) => readFileSync(path, 'utf8')).DATABASE_OWNER_URL;
  if (!url) throw new Error('DATABASE_OWNER_URL doit être défini');
  return url;
}
