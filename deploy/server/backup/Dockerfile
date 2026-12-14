# Sauvegarde du serveur (service backup de deploy/compose.server.yml) : pg_dump pour la base,
# rclone pour copier le bucket du stockage, restic pour l'envoi chiffré hors du serveur, curl
# pour l'alerte par e-mail.
FROM alpine:3.22
RUN apk add --no-cache ca-certificates curl postgresql17-client rclone restic tzdata
COPY backup.sh restic.sh /opt/obsio/
# Utilisateur sans privilège (UID fixe, propriétaire de /var/backups/obsio sur le serveur,
# deploy/server/install.sh) ; /cache, le cache de restic, lui appartient aussi.
RUN adduser -D -H -u 10001 obsio && install -d -o obsio -g obsio /cache
USER 10001
ENTRYPOINT ["/opt/obsio/backup.sh"]
