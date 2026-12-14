import { appPolicy, backupPolicy } from '../storage-admin.js';

// Politiques des comptes de stockage à importer dans la console d'OVH Object Storage, les mêmes
// que celles que setup pose sur RustFS : l'application (lecture, écriture, suppression et liste
// du bucket) et la sauvegarde (lecture et liste seulement).
//   pnpm --filter @obsio/api storage:policies <bucket>
//   docker compose … run --rm --no-deps setup node dist/cli/storage-policies.js <bucket>
const bucket = process.argv[2];
if (!bucket || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) {
  console.error('Usage : storage-policies <bucket> (nom du bucket S3)');
  process.exit(1);
}
console.log(`# Compte de l'application (secrets s3_access_key et s3_secret_key)`);
console.log(JSON.stringify(appPolicy(bucket), null, 2));
console.log(`\n# Compte de la sauvegarde (secrets s3_backup_access_key et s3_backup_secret_key)`);
console.log(JSON.stringify(backupPolicy(bucket), null, 2));
