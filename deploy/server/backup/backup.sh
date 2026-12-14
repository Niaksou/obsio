#!/bin/sh
# Sauvegarde quotidienne, à 3 h (heure de Paris), et au démarrage si celle du jour manque :
#   1. la base (pg_dump) dans BACKUP_DIR, sept jours conservés sur le serveur ;
#   2. hors du serveur, si OFFSITE_REPOSITORY est renseigné : envoi chiffré de la sauvegarde de la
#      base par restic, qui garde des instantanés datés (7 quotidiens, 4 hebdomadaires, 3 mensuels) ;
#      les fichiers du bucket (compte du stockage en lecture seule) :
#      - avec OFFSITE_FILES (fichiers chez OVH Object Storage) : copiés directement de bucket à
#        bucket, chiffrés par rclone (secret files_backup_password), sans passer par le disque ;
#        un fichier remplacé ou retiré du bucket est déplacé dans supprimes/AAAA-MM-JJ, gardé
#        90 jours ;
#      - sinon (RustFS sur le serveur) : copiés dans BACKUP_DIR, puis envoyés par restic ;
#   3. le dimanche, contrôle du dépôt restic (structure et 5 % des données relues) et purge des
#      instantanés oubliés ; avec OFFSITE_FILES, contrôle du contenu des fichiers chiffrés.
# En cas d'échec, e-mail à OPERATOR_EMAIL avec la fin du journal.
set -u
BACKUPS=/backups
FILES=$BACKUPS/fichiers
RESTIC=/opt/obsio/restic.sh

PGPASSWORD=$(cat /run/secrets/postgres_password)
export PGPASSWORD

# Bucket de l'application, lu par son adresse publique (certificat vérifié).
export RCLONE_CONFIG=/tmp/rclone.conf
: >"$RCLONE_CONFIG"
export RCLONE_CONFIG_SOURCE_TYPE=s3
export RCLONE_CONFIG_SOURCE_PROVIDER=Other
export RCLONE_CONFIG_SOURCE_ENDPOINT="$S3_ENDPOINT"
export RCLONE_CONFIG_SOURCE_REGION="$S3_REGION"
export RCLONE_CONFIG_SOURCE_FORCE_PATH_STYLE=true
RCLONE_CONFIG_SOURCE_ACCESS_KEY_ID=$(cat /run/secrets/s3_backup_access_key)
RCLONE_CONFIG_SOURCE_SECRET_ACCESS_KEY=$(cat /run/secrets/s3_backup_secret_key)
export RCLONE_CONFIG_SOURCE_ACCESS_KEY_ID RCLONE_CONFIG_SOURCE_SECRET_ACCESS_KEY

# Copie chiffrée des fichiers hors du serveur (OFFSITE_FILES=https://adresse/bucket) : remote
# « hors » (bucket de sauvegarde, clés offsite_*), et « chiffre » par-dessus, qui chiffre contenu
# et noms. Restauration : docs/deploiement.md.
offsite_files_remote() {
  [ -s /run/secrets/files_backup_password ] ||
    { echo "Secret files_backup_password vide (deploy/secrets.sh generer)"; return 1; }
  export RCLONE_CONFIG_HORS_TYPE=s3
  export RCLONE_CONFIG_HORS_PROVIDER=Other
  export RCLONE_CONFIG_HORS_ENDPOINT="${OFFSITE_FILES%/*}"
  export RCLONE_CONFIG_HORS_REGION="${OFFSITE_REGION:-}"
  export RCLONE_CONFIG_HORS_FORCE_PATH_STYLE=true
  # Bucket créé dans la console : le compte n'a pas le droit d'en créer.
  export RCLONE_CONFIG_HORS_NO_CHECK_BUCKET=true
  RCLONE_CONFIG_HORS_ACCESS_KEY_ID=$(cat /run/secrets/offsite_access_key)
  RCLONE_CONFIG_HORS_SECRET_ACCESS_KEY=$(cat /run/secrets/offsite_secret_key)
  export RCLONE_CONFIG_HORS_ACCESS_KEY_ID RCLONE_CONFIG_HORS_SECRET_ACCESS_KEY
  export RCLONE_CONFIG_CHIFFRE_TYPE=crypt
  export RCLONE_CONFIG_CHIFFRE_REMOTE="hors:${OFFSITE_FILES##*/}"
  RCLONE_CONFIG_CHIFFRE_PASSWORD=$(rclone obscure - </run/secrets/files_backup_password)
  export RCLONE_CONFIG_CHIFFRE_PASSWORD
}

# Bucket de l'application vers le bucket de sauvegarde, chiffré. Rien n'est effacé : ce que la
# copie n'a plus à garder part dans supprimes/<date>, retiré après 90 jours (la durée des
# instantanés restic, « trois mois au plus hors du serveur »).
backup_files_offsite() {
  offsite_files_remote
  today=$(date +%F)
  # Peu de transferts en parallèle : la sauvegarde partage un petit serveur.
  rclone sync "source:$S3_BUCKET" chiffre:courant --backup-dir "chiffre:supprimes/$today" \
    --fast-list --transfers 2 --checkers 4 --stats 0
  rclone check "source:$S3_BUCKET" chiffre:courant --size-only --one-way \
    >/tmp/rclone-check.log 2>&1 || { cat /tmp/rclone-check.log; return 1; }
  echo "Fichiers hors du serveur : $(rclone size chiffre:courant | tr '\n' ' ')"
  limit=$(date -d "@$(($(date +%s) - 90 * 86400))" +%F)
  for day in $(rclone lsf --dirs-only chiffre:supprimes 2>/dev/null); do
    day=${day%/}
    if [ "$day" \< "$limit" ]; then
      rclone purge "chiffre:supprimes/$day"
      echo "Fichiers retirés du $day effacés de la sauvegarde (plus de 90 jours)."
    fi
  done
  if [ "$(date +%u)" = 7 ]; then
    # Relit chaque fichier et le compare à sa copie chiffrée.
    rclone cryptcheck "source:$S3_BUCKET" chiffre:courant --one-way --checkers 2 \
      >/tmp/rclone-cryptcheck.log 2>&1 || { tail -n 20 /tmp/rclone-cryptcheck.log; return 1; }
    echo "Contrôle des fichiers chiffrés : identiques au bucket."
  fi
}

run() (
  set -e
  dump=$BACKUPS/obsio-$(date +%F).dump
  pg_dump -Fc obsio >"$dump.tmp"
  mv "$dump.tmp" "$dump"
  echo "Base : $dump ($(du -h "$dump" | cut -f1))"
  find "$BACKUPS" -maxdepth 1 -name 'obsio-*.dump' -mtime +7 -delete

  if [ -z "${OFFSITE_REPOSITORY:-}" ]; then
    echo "Sauvegarde hors du serveur désactivée : OFFSITE_REPOSITORY vide (deploy/server.env)."
    return 0
  fi
  [ -s /run/secrets/s3_backup_access_key ] || { echo "Secret s3_backup_access_key vide"; exit 1; }
  [ -s /run/secrets/offsite_access_key ] || { echo "Secret offsite_access_key vide"; exit 1; }

  if [ -n "${OFFSITE_FILES:-}" ]; then
    backup_files_offsite
    paths=$dump
  else
    mkdir -p "$FILES"
    # Peu de transferts en parallèle : le stockage et la sauvegarde partagent un petit serveur.
    rclone sync "source:$S3_BUCKET" "$FILES" --fast-list --transfers 2 --checkers 4 --stats 0
    # Chaque objet du bucket doit être dans la copie (une différence fait échouer la sauvegarde).
    rclone check "source:$S3_BUCKET" "$FILES" --size-only --one-way >/tmp/rclone-check.log 2>&1 ||
      { cat /tmp/rclone-check.log; exit 1; }
    echo "Fichiers : $(find "$FILES" -type f | wc -l) ($(du -sh "$FILES" | cut -f1))"
    paths="$dump $FILES"
  fi

  $RESTIC cat config >/dev/null 2>&1 || $RESTIC init
  # shellcheck disable=SC2086 # deux chemins au plus, sans espace
  $RESTIC backup --host obsio --tag quotidienne --no-scan --quiet $paths
  # Regroupés par machine seulement : le nom du dump change chaque jour, et le regroupement par
  # défaut (machine et chemins) ferait de chaque instantané un groupe à part, jamais oublié.
  $RESTIC forget --host obsio --group-by host --keep-daily 7 --keep-weekly 4 --keep-monthly 3 --quiet
  if [ "$(date +%u)" = 7 ]; then
    $RESTIC prune --quiet
    $RESTIC check --read-data-subset 5%
  fi
  $RESTIC snapshots --host obsio --group-by host --latest 1 --compact
  echo "Sauvegarde hors du serveur terminée."
)

# E-mail d'alerte par le SMTP de l'application (TLS exigé quand il est authentifié).
alert() {
  log=$1
  subject="Obsio : échec de la sauvegarde du $(date +%F) sur ${APP_HOST:-le serveur}"
  from=$(printf '%s' "$MAIL_FROM" | sed -n 's/.*<\(.*\)>.*/\1/p')
  [ -n "$from" ] || from=$MAIL_FROM
  message=/tmp/alerte.eml
  {
    printf 'From: %s\r\nTo: %s\r\n' "$MAIL_FROM" "$OPERATOR_EMAIL"
    printf 'Subject: =?UTF-8?B?%s?=\r\n' "$(printf '%s' "$subject" | base64 | tr -d '\n')"
    printf 'Date: %s\r\n' "$(date -R)"
    printf 'MIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\n'
    printf 'Content-Transfer-Encoding: 8bit\r\n\r\n'
    printf 'La sauvegarde nocturne a échoué. Fin du journal :\r\n\r\n'
    tail -n 40 "$log" | sed 's/$/\r/'
    printf '\r\nJournal complet : obsio logs backup\r\n'
  } >"$message"
  if [ "$SMTP_PORT" = 465 ]; then url="smtps://$SMTP_HOST:465"; else url="smtp://$SMTP_HOST:$SMTP_PORT"; fi
  set -- --silent --show-error --url "$url" --mail-from "$from" --mail-rcpt "$OPERATOR_EMAIL" \
    --upload-file "$message"
  if [ -n "${SMTP_USER:-}" ]; then
    # Identifiants passés par l'entrée standard, pas dans la ligne de commande.
    printf 'user = "%s:%s"\n' "$SMTP_USER" "$(sed 's/[\\"]/\\&/g' /run/secrets/smtp_password)" |
      curl --ssl-reqd --tlsv1.2 --config - "$@"
  else
    curl "$@"
  fi && echo "Alerte envoyée à $OPERATOR_EMAIL." || echo "Alerte non envoyée."
}

backup() {
  log=/tmp/sauvegarde.log
  echo "Sauvegarde du $(date '+%F %H:%M')"
  run >"$log" 2>&1
  status=$?
  cat "$log"
  if [ "$status" -ne 0 ]; then
    echo "Échec de la sauvegarde (code $status)."
    alert "$log"
  fi
  return "$status"
}

# Secondes jusqu'à la prochaine heure de sauvegarde.
until_next() {
  now=$(date +%s)
  next=$(date -d "$(date +%F) 03:00" +%s)
  [ "$next" -gt "$now" ] || next=$((next + 86400))
  echo $((next - now))
}

case "${1:-}" in
  # obsio run --rm backup maintenant : une sauvegarde tout de suite, puis fin.
  maintenant) backup; exit $? ;;
  alerte-test) echo "Essai de l'alerte" >/tmp/essai.log; alert /tmp/essai.log; exit 0 ;;
  # obsio run --rm backup rclone lsf chiffre:supprimes : rclone avec les remotes source (bucket de
  # l'application, lecture seule) et chiffre (copie chiffrée hors du serveur). Pour restaurer,
  # monter les secrets du serveur en /cles : remote dest, le bucket avec le compte de l'application.
  rclone)
    shift
    offsite_files_remote || exit 1
    if [ -r /cles/s3_access_key ]; then
      export RCLONE_CONFIG_DEST_TYPE=s3 RCLONE_CONFIG_DEST_PROVIDER=Other
      export RCLONE_CONFIG_DEST_ENDPOINT="$S3_ENDPOINT" RCLONE_CONFIG_DEST_REGION="$S3_REGION"
      export RCLONE_CONFIG_DEST_FORCE_PATH_STYLE=true RCLONE_CONFIG_DEST_NO_CHECK_BUCKET=true
      RCLONE_CONFIG_DEST_ACCESS_KEY_ID=$(cat /cles/s3_access_key)
      RCLONE_CONFIG_DEST_SECRET_ACCESS_KEY=$(cat /cles/s3_secret_key)
      export RCLONE_CONFIG_DEST_ACCESS_KEY_ID RCLONE_CONFIG_DEST_SECRET_ACCESS_KEY
    fi
    exec rclone "$@"
    ;;
esac

[ -e "$BACKUPS/obsio-$(date +%F).dump" ] || backup
while true; do
  sleep "$(until_next)"
  backup || true
done
