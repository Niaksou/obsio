# Déploiement sur un serveur

Toute l'application tourne sur un seul serveur virtuel (VPS) avec Docker : front, API, worker, PostgreSQL, Redis, stockage des fichiers (RustFS, ou OVH Object Storage : voir « Fichiers chez OVH Object Storage »), et un proxy Caddy qui obtient seul les certificats HTTPS. Les e-mails partent par Brevo. Coût : le VPS (quelques euros par mois) et le nom de domaine.

Fichiers concernés : `deploy/compose.yml` (la pile), `deploy/compose.server.yml` (ajouts pour le serveur), `deploy/server/` (proxy et installation), `deploy/server.env.example` (variables).

Les exemples utilisent `preprod.obsio.fr` pour l'application et `stockage.preprod.obsio.fr` pour les fichiers : le navigateur y envoie directement photos et rapports.

## 1. Avant de commencer

- **VPS** : 2 vCores et 4 Go de mémoire au minimum, Debian 13 (ou Debian 12, Ubuntu 24.04), avec votre clé SSH. Hébergement dans l'Union européenne pour des données réelles (RGPD) : tant que le serveur est hors UE, uniquement des comptes et des rapports de test.
- **DNS** : dans la zone du domaine, deux enregistrements **A** vers l'adresse IP du VPS, `preprod` et `stockage.preprod`. Vérifier depuis votre poste qu'ils répondent avant de démarrer (Let's Encrypt en a besoin) :
  ```sh
  dig +short preprod.obsio.fr stockage.preprod.obsio.fr
  ```
- **Brevo** : compte gratuit, domaine d'envoi validé (enregistrements DNS fournis par Brevo à recopier dans la zone), identifiants SMTP dans « SMTP & API ».

## 2. Se connecter et récupérer le code

```sh
ssh debian@IP_DU_VPS          # « ubuntu@ » sur Ubuntu
```

Le dépôt GitHub est privé : le serveur le lit avec une clé de déploiement, en lecture seule.

```sh
ssh-keygen -t ed25519 -N '' -f ~/.ssh/obsio_deploy
cat ~/.ssh/obsio_deploy.pub
```

Sur GitHub : dépôt `obsio`, Settings > Deploy keys > Add deploy key, coller la clé, sans cocher « Allow write access ». Puis :

```sh
printf 'Host github.com\n  IdentityFile ~/.ssh/obsio_deploy\n' >> ~/.ssh/config
sudo apt-get update && sudo apt-get install -y git
git clone git@github.com:Niaksou/obsio.git && cd obsio
```

## 3. Préparer le serveur

```sh
sudo sh deploy/server/install.sh
```

Le script installe les mises à jour (puis les mises à jour de sécurité automatiques, avec redémarrage à 4 h si le noyau change), Docker, la mémoire d'échange (2 Go) et le dossier des sauvegardes `/var/backups/obsio`, et durcit le serveur (fichiers dans `deploy/server/hardening/`) :

- pare-feu qui n'ouvre que SSH (tentatives limitées), HTTP et HTTPS ; fail2ban bannit les adresses qui insistent ;
- SSH par clé uniquement, réservé à l'utilisateur courant, sans root, algorithmes récents ;
- noyau durci, pilotes et protocoles inutiles bloqués, journal d'audit (`sudo ausearch -k sudo`) ;
- conteneurs Docker sans élévation de privilèges, journaux bornés ;
- **sudo demande le mot de passe** de l'utilisateur (seulement s'il en a un) : une clé SSH volée ne suffit plus à administrer le serveur. À ranger dans un gestionnaire de mots de passe. Docker passe aussi par sudo : l'utilisateur n'est pas dans le groupe `docker`, qui équivaut à root.

Contrôle : `sudo lynis audit system` (indice de durcissement autour de 78/100 ; le reste concerne surtout des partitions séparées, impossibles sur un VPS).

### Pare-feu réseau OVH

En plus du pare-feu du serveur (ufw), le pare-feu réseau d'OVH filtre avant le serveur : il ne peut pas être désactivé depuis le serveur, et Docker ne le contourne pas. Espace client : Bare Metal Cloud > Adresses IP > l'IP du VPS > Edge Firewall. Source vide (toutes) et fragments décochés pour chaque règle :

| Séquence | Action | Protocole | Port source | Port de destination | Option TCP | Rôle |
|---|---|---|---|---|---|---|
| 0 | PERMIT | ICMP | | | | ping, diagnostic |
| 1 | PERMIT | TCP | | 22 | | SSH |
| 2 | PERMIT | TCP | | 80 | | HTTP (certificats) |
| 3 | PERMIT | TCP | | 443 | | HTTPS |
| 4 | PERMIT | UDP | | 443 | | HTTP/3 |
| 5 | PERMIT | TCP | | | ESTABLISHED | réponses aux connexions sortantes |
| 6 | PERMIT | UDP | 53 | | | réponses DNS |
| 7 | PERMIT | UDP | 123 | | | heure (NTP) |
| 19 | DENY | IPv4 | | | | tout le reste |

Ce pare-feu ne suit pas les connexions : sans les règles 5 à 7, le serveur ne recevrait plus les réponses à ses propres requêtes (mises à jour, DNS, Mistral, GitHub). Une fois les règles en place, l'activer avec l'interrupteur en haut de la page. En cas d'erreur, la console KVM de l'espace client reste accessible.

## 4. Configurer

Les adresses et réglages sont dans `deploy/server.env`, sans aucun secret :

```sh
cd obsio
cp deploy/server.env.example deploy/server.env
nano deploy/server.env
```

Remplacer chaque `changer-moi` et ajuster les adresses si le domaine diffère.

### Secrets (sur son poste, pas sur le serveur)

Les secrets (mots de passe de la base, de Redis et du stockage, clé de session, clé des notifications, mot de passe de la sauvegarde, clés Brevo, Mistral, Better Stack et OVH Object Storage) sont un fichier par secret, montés par Docker dans `/run/secrets` des seuls services qui en ont besoin : ils n'apparaissent ni dans les variables des conteneurs, ni dans `docker inspect`. L'exemplaire de référence est un fichier chiffré par [SOPS](https://getsops.io) avec une clé [age](https://age-encryption.org) que seul l'éditeur détient ; le serveur ne reçoit que les fichiers déchiffrés, dans `/etc/obsio/secrets`, lisible par root seulement.

Une seule fois, sur son poste :

```sh
brew install sops age
mkdir -p ~/.config/sops/age
age-keygen -o ~/.config/sops/age/keys.txt    # clé privée : la copier dans le gestionnaire de mots de passe (voir plus bas)
```

La ligne `public key: age1…` affichée est la clé publique. Dans `~/.zshrc` :

```sh
export SOPS_AGE_KEY_FILE=~/.config/sops/age/keys.txt
export SOPS_AGE_RECIPIENTS=age1…    # la clé publique
```

Sans la clé privée, les secrets chiffrés sont perdus : il faudrait les régénérer (et réinitialiser la base).

Créer les secrets, compléter les clés des services externes, puis chiffrer et effacer les fichiers en clair :

```sh
deploy/secrets.sh generer ~/obsio-secrets
nano ~/obsio-secrets/smtp_password ~/obsio-secrets/mistral_api_key ~/obsio-secrets/betterstack_token \
  ~/obsio-secrets/offsite_access_key ~/obsio-secrets/offsite_secret_key
deploy/secrets.sh chiffrer ~/obsio-secrets ~/obsio-secrets.sops.yaml
rm -r ~/obsio-secrets
```

Le fichier `obsio-secrets.sops.yaml` peut être sauvegardé n'importe où (les valeurs sont chiffrées), jamais dans le dépôt. Pour modifier un secret : `sops edit ~/obsio-secrets.sops.yaml`.

#### Copies hors du poste

Sans ces deux copies, la perte du poste rend illisibles les secrets, donc la sauvegarde hors du serveur (mot de passe `restic_password`).

- **La clé age**, une seule ligne `AGE-SECRET-KEY-…`, dans le gestionnaire de mots de passe, champ mot de passe (pas les notes, qui peuvent couper ou modifier le texte). Une seule fois, puisqu'elle ne change pas.
- **Le fichier chiffré `obsio-secrets.sops.yaml`**, n'importe où hors du poste (illisible sans la clé age), ici iCloud Drive. **À refaire après chaque `chiffrer` ou `sops edit`** ; `deploy/secrets.sh chiffrer` le rappelle.

Copier la clé dans le gestionnaire (sans l'afficher), puis vider le presse-papiers :

```sh
grep AGE-SECRET-KEY ~/.config/sops/age/keys.txt | tr -d '\n' | pbcopy
# coller dans une entrée « Obsio – clé age » du gestionnaire, champ mot de passe, puis :
pbcopy < /dev/null
```

Vérifier la copie : copier le mot de passe depuis le gestionnaire, puis **taper** (et non coller, ce qui remplacerait le presse-papiers) :

```sh
[ "$(pbpaste)" = "$(grep AGE-SECRET-KEY ~/.config/sops/age/keys.txt)" ] && echo IDENTIQUE || echo DIFFERENT
pbcopy < /dev/null
```

Copier le fichier chiffré :

```sh
mkdir -p ~/Library/Mobile\ Documents/com~apple~CloudDocs/Obsio
cp ~/obsio-secrets.sops.yaml ~/Library/Mobile\ Documents/com~apple~CloudDocs/Obsio/
```

Déposer les secrets sur le serveur (à refaire après chaque modification, puis relancer les services) :

```sh
deploy/secrets.sh envoyer ~/obsio-secrets.sops.yaml debian@IP_DU_VPS
```

Les fichiers sont déchiffrés sur le poste, transmis par SSH en mémoire vive (`/dev/shm`), puis installés par sudo (mot de passe du serveur demandé) dans `/etc/obsio/secrets`, dossier de root en 0700 ; l'archive est aussitôt effacée.

## 5. Démarrer

Raccourci, à ajouter une fois pour toutes :

```sh
echo "alias obsio='sudo docker compose -f ~/obsio/deploy/compose.yml -f ~/obsio/deploy/compose.server.yml --env-file ~/obsio/deploy/server.env'" >> ~/.bashrc
source ~/.bashrc
```

```sh
obsio up -d --build --wait
```

La première construction prend plusieurs minutes, et le premier démarrage de l'antivirus aussi : ClamAV télécharge ses signatures (environ 300 Mo) avant que l'API démarre. Il occupe ensuite environ 1 Go de mémoire. Ensuite, https://preprod.obsio.fr répond (le certificat est obtenu à la première visite, quelques secondes).

Ouvrir un client (pas d'inscription libre) ; le responsable reçoit l'invitation par e-mail :

```sh
obsio exec api node dist/cli/create-organisation.js "Usine Test" responsable@exemple.fr
```

Ou depuis la console Obsio (https://preprod.obsio.fr/console), qui fixe aussi la licence du client. La console est réservée aux comptes de l'équipe : le compte doit déjà exister (invité dans une organisation, double authentification activée), puis il est nommé avec le rôle propriétaire de la base. Elle s'ouvre avec une clé d'accès, à créer dans « Mon compte » :

```sh
obsio run --rm setup node dist/cli/grant-staff.js prenom@obsio.fr            # --revoke pour retirer
```

### Sans Brevo (en test)

Les e-mails peuvent rester sur le serveur, dans Mailpit, au lieu de partir : variables décrites dans `deploy/server.env.example`. Mailpit n'écoute que sur le serveur lui-même ; pour lire les e-mails (liens d'invitation compris), ouvrir un tunnel depuis son poste puis http://localhost:8125 :

```sh
ssh -N -L 8125:127.0.0.1:8125 debian@IP_DU_VPS
```

Pour une démonstration, une fois le compte de l'administrateur créé (lien de l'invitation), remplir son organisation avec des données fictives (deux sites, plans, rapports, réserves à tous les stades, intervenants) ; la commande affiche les liens d'intervention à ouvrir sur un téléphone :

```sh
obsio exec api node dist/cli/seed-demo.js responsable@exemple.fr
```

## Au quotidien

Après une mise à jour qui ajoute une variable à `deploy/server.env.example`, l'ajouter à `deploy/server.env` avant de relancer : sans elle, `docker compose` refuse de démarrer et nomme la variable manquante. Un nouveau secret s'ajoute avec `sops edit`, puis `deploy/secrets.sh envoyer`.

Passage aux secrets Docker (novembre 2026), pour un serveur dont les secrets sont encore dans `deploy/server.env` : récupérer le fichier sur son poste, en reprendre les valeurs (la base et le stockage existent déjà avec elles), les chiffrer et les envoyer, puis retirer les secrets du fichier du serveur :

```sh
scp debian@IP_DU_VPS:obsio/deploy/server.env /tmp/ancien.env
deploy/secrets.sh importer /tmp/ancien.env ~/obsio-secrets
deploy/secrets.sh generer ~/obsio-secrets          # ne complète que les secrets absents
deploy/secrets.sh chiffrer ~/obsio-secrets ~/obsio-secrets.sops.yaml
rm -r ~/obsio-secrets /tmp/ancien.env
deploy/secrets.sh envoyer ~/obsio-secrets.sops.yaml debian@IP_DU_VPS
```

Sur le serveur, mettre `deploy/server.env` à jour d'après `deploy/server.env.example` (ajouter `SECRETS_DIR=/etc/obsio/secrets`, supprimer les lignes des mots de passe, clés et jetons), puis `obsio up -d --build --wait`.

Chiffrement entre les services (novembre 2026) : les certificats internes font partie des secrets. Pour un fichier chiffré créé avant, les ajouter puis renvoyer (les adresses de la base et de Redis passent en TLS au passage) :

```sh
deploy/secrets.sh dechiffrer ~/obsio-secrets.sops.yaml ~/obsio-secrets
deploy/secrets.sh generer ~/obsio-secrets          # ajoute l'autorité interne et les certificats
deploy/secrets.sh chiffrer ~/obsio-secrets ~/obsio-secrets.sops.yaml
rm -r ~/obsio-secrets
deploy/secrets.sh envoyer ~/obsio-secrets.sops.yaml debian@IP_DU_VPS
```

Notifications sur le téléphone (novembre 2026) : la clé VAPID (`vapid_private_key`) fait partie des secrets. Pour un fichier chiffré créé avant, l'ajouter puis renvoyer ; sans elle, l'API démarre sans notifications (l'e-mail reste) :

```sh
deploy/secrets.sh dechiffrer ~/obsio-secrets.sops.yaml ~/obsio-secrets
deploy/secrets.sh generer ~/obsio-secrets          # ajoute la clé VAPID
deploy/secrets.sh chiffrer ~/obsio-secrets ~/obsio-secrets.sops.yaml
rm -r ~/obsio-secrets
deploy/secrets.sh envoyer ~/obsio-secrets.sops.yaml debian@IP_DU_VPS
obsio up -d --build --wait
```

Ne pas changer cette clé sans raison : les appareils abonnés ne recevraient plus rien et devraient réactiver les notifications.

Dossiers de preuves signés (novembre 2026) : la clé et le certificat de signature (`document_signing_key`, `document_signing_cert`, certificat auto-signé de 10 ans) font partie des secrets, et l'API refuse de démarrer en production sans eux. Pour un fichier chiffré créé avant, les ajouter **avant** de mettre à jour le serveur :

```sh
deploy/secrets.sh dechiffrer ~/obsio-secrets.sops.yaml ~/obsio-secrets
deploy/secrets.sh generer ~/obsio-secrets          # ajoute la clé et le certificat de signature
deploy/secrets.sh chiffrer ~/obsio-secrets ~/obsio-secrets.sops.yaml
rm -r ~/obsio-secrets
deploy/secrets.sh envoyer ~/obsio-secrets.sops.yaml debian@IP_DU_VPS
obsio up -d --build --wait
```

Garder ce certificat : un changement n'invalide pas les dossiers déjà émis (leur empreinte reste au registre), mais leur signature renvoie à l'ancien certificat. Avant la production, le remplacer par un certificat d'une autorité de la liste AATL d'Adobe (voir `docs/securite.md`, « Écarts »).

Les certificats internes sont valables deux ans (date affichée à leur création). Avant l'échéance, les refaire tous, avec une nouvelle autorité, puis relancer tous les services :

```sh
deploy/secrets.sh dechiffrer ~/obsio-secrets.sops.yaml ~/obsio-secrets
deploy/secrets.sh certificats ~/obsio-secrets
deploy/secrets.sh chiffrer ~/obsio-secrets ~/obsio-secrets.sops.yaml
rm -r ~/obsio-secrets
deploy/secrets.sh envoyer ~/obsio-secrets.sops.yaml debian@IP_DU_VPS
obsio up -d --force-recreate --wait
```

| Besoin | Commande |
|---|---|
| Mettre à jour après un `git push` | `cd ~/obsio && git pull && obsio up -d --build --wait` |
| État des services | `obsio ps` |
| Journaux (ici de l'API) | `obsio logs -f --tail 100 api` |
| Arrêter / relancer | `obsio stop` / `obsio up -d --wait` |

Les services redémarrent seuls après un redémarrage du serveur. Les migrations de la base passent à chaque démarrage.

Passage de la sauvegarde à un utilisateur sans privilège (décembre 2026), pour un serveur installé avant : le service `backup` tourne sous l'UID 10001, qui doit posséder le dossier des sauvegardes ; le cache de restic, créé par root, est retiré (il se reconstruit à la sauvegarde suivante).

```sh
cd ~/obsio && git pull
obsio rm -sf backup
sudo chown -R 10001:10001 /var/backups/obsio
sudo docker volume rm obsio-preprod_backup-cache
obsio up -d --build --wait
obsio run --rm backup maintenant
```

## Journaux hors du serveur (Better Stack)

Les journaux de tous les conteneurs partent vers Better Stack, en Allemagne : ils restent consultables si le serveur tombe, et quelqu'un qui en prendrait le contrôle ne pourrait pas effacer ses traces.

1. Créer un compte sur https://betterstack.com, puis **Telemetry > Sources > Connect source** : plateforme **Vector**, centre de données **Europe (Germany)**.
2. Copier l'adresse d'ingestion (`s….eu-nbg-2.betterstackdata.com`) dans `deploy/server.env` (`BETTERSTACK_HOST`), avec `COMPOSE_PROFILES=journaux` (`local,journaux` si Mailpit est utilisé), et le jeton de la source dans le secret `betterstack_token` (`sops edit`, puis `deploy/secrets.sh envoyer`).
3. `obsio up -d --wait`, puis vérifier dans Better Stack (**Live tail**) que les lignes arrivent.
4. Créer une alerte sur les événements de sécurité : requête `securite:true`, par exemple plus de 20 `acces-refuse` ou un `fichier-infecte` en 5 minutes.

Les journaux contiennent des adresses IP et, pour les événements d'authentification, l'adresse e-mail saisie : Better Stack est un sous-traitant au sens du RGPD (accord de traitement à accepter dans son compte, à inscrire au registre). L'offre gratuite garde 3 jours ; prévoir une durée plus longue avant la mise en production.

## Demande d'un client : export ou suppression de ses données

Retrouver l'identifiant de l'organisation dans la sortie de `create-organisation.js`, ou par son slug (le nom en minuscules suivi de huit caractères, visible dans la base). Le conteneur de l'API est en lecture seule : l'archive passe par la sortie standard.

```sh
obsio exec -T api node dist/cli/export-organisation.js <identifiant ou slug> --out - > obsio-export.zip
```

La suppression est définitive. Elle passe par le service `setup`, seul à disposer du rôle propriétaire de la base (l'API ne l'a pas). Sans `--confirm`, la commande décrit seulement ce qu'elle supprimerait :

```sh
obsio run --rm setup node dist/cli/delete-organisation.js <identifiant ou slug>
obsio run --rm setup node dist/cli/delete-organisation.js <identifiant> --confirm "Nom exact"
```

Conserver la ligne datée qu'elle affiche à la fin (registre des demandes RGPD) : c'est la seule trace de la suppression. Les sauvegardes gardent les données supprimées jusqu'à leur rotation : sept jours sur le serveur, trois mois au plus hors du serveur (instantanés mensuels). Une restauration les ferait revenir : voir « Après une restauration : supprimer à nouveau », dans « Sauvegardes ».

## Double authentification perdue

Un utilisateur qui a perdu son téléphone et ses codes de secours demande une réinitialisation. Vérifier d'abord son identité auprès de l'admin de son organisation, par téléphone (jamais sur la seule foi d'un e-mail), puis :

```sh
obsio exec -T api node dist/cli/reset-two-factor.js <e-mail>
```

Ses sessions sont fermées ; à sa prochaine connexion, avec son mot de passe, il configure une nouvelle application.

## Fichiers chez OVH Object Storage

Par défaut, les fichiers (rapports, plans, photos, dossiers émis) sont dans RustFS, sur le disque du serveur, et la sauvegarde en garde une seconde copie sur ce même disque. Avec `deploy/compose.objectstorage.yml`, ils sont dans un bucket OVH Object Storage : le disque du serveur ne garde que la base, et sa taille ne limite plus le nombre de clients.

- Le navigateur passe toujours par `STORAGE_HOST` : le proxy transmet à OVH (en réécrivant `Host`, les liens signés restent valides), répond lui-même au CORS et garde les en-têtes de sécurité du stockage (`deploy/server/stockage-ovh.caddy`).
- L'API et le worker joignent OVH directement, en HTTPS (certificat public vérifié). Les liens sont signés pour l'adresse d'OVH (`S3_ENDPOINT`) et présentés sous l'adresse publique (`S3_PUBLIC_ENDPOINT`, posée par le fichier).
- Le service `setup` ne fait plus que les migrations : le bucket et les comptes se créent dans la console d'OVH.
- La sauvegarde copie les fichiers de bucket à bucket, chiffrés, sans passer par le disque (`OFFSITE_FILES`, voir « Sauvegardes »).

Le raccourci `obsio` prend alors un fichier de plus :

```sh
sed -i "s|compose.server.yml |compose.server.yml -f ~/obsio/deploy/compose.objectstorage.yml |" ~/.bashrc
source ~/.bashrc && alias obsio
```

### Mise en place

1. **Bucket des fichiers.** Chez OVH (Public Cloud > Object Storage), créer un conteneur S3 « Standard », sans accès public, **dans la région du serveur** (par exemple Gravelines, `gra`), nommé comme `S3_BUCKET` (`obsio-preprod`, `obsio-production`).
2. **Bucket de sauvegarde des fichiers.** Un second conteneur, **dans une autre région** (celle de `OFFSITE_REPOSITORY`, par exemple Paris), nommé par exemple `obsio-sauvegardes-fichiers`.
3. **Comptes.** Afficher, sur son poste, les politiques à importer (elles viennent du code, les mêmes que pour RustFS) :

   ```sh
   pnpm --filter @obsio/api storage:policies obsio-preprod
   ```

   Dans Object Storage > Utilisateurs S3 :
   - créer l'utilisateur de l'application (`obsio-app`), lui importer la première politique (lecture, écriture, suppression et liste de ce seul bucket) et noter ses clés ;
   - créer l'utilisateur de la sauvegarde (`obsio-backup`), lui importer la seconde politique (lecture et liste seulement) et noter ses clés ;
   - donner à l'utilisateur de la sauvegarde hors du serveur (clés `offsite_*`) l'accès au bucket de sauvegarde des fichiers, en plus de celui de restic. Politique à importer, en remplaçant les noms des deux conteneurs :

     ```json
     {
       "Version": "2012-10-17",
       "Statement": [
         {
           "Effect": "Allow",
           "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
           "Resource": ["arn:aws:s3:::obsio-sauvegardes/*", "arn:aws:s3:::obsio-sauvegardes-fichiers/*"]
         },
         {
           "Effect": "Allow",
           "Action": ["s3:ListBucket", "s3:GetBucketLocation"],
           "Resource": ["arn:aws:s3:::obsio-sauvegardes", "arn:aws:s3:::obsio-sauvegardes-fichiers"]
         }
       ]
     }
     ```

4. **Secrets**, sur le poste : créer le mot de passe de la copie chiffrée des fichiers (`files_backup_password`), et remplacer `s3_access_key`, `s3_secret_key`, `s3_backup_access_key` et `s3_backup_secret_key` par les clés de ces deux utilisateurs. Garder `s3_admin_*` tant que RustFS tourne : ils servent à recopier ses fichiers.

   ```sh
   deploy/secrets.sh dechiffrer ~/obsio-secrets.sops.yaml ~/obsio-secrets
   deploy/secrets.sh generer ~/obsio-secrets          # files_backup_password, rien d'autre ne change
   nano ~/obsio-secrets/s3_access_key ~/obsio-secrets/s3_secret_key \
     ~/obsio-secrets/s3_backup_access_key ~/obsio-secrets/s3_backup_secret_key
   deploy/secrets.sh chiffrer ~/obsio-secrets ~/obsio-secrets.sops.yaml
   rm -r ~/obsio-secrets
   ```

   Ne pas encore envoyer les secrets au serveur (voir « Passer un serveur existant de RustFS à OVH »). Pour un nouveau serveur, les envoyer (`deploy/secrets.sh envoyer`), puis copier le fichier chiffré hors du poste (« Copies hors du poste »).

5. **Variables** dans `deploy/server.env` (modèle : `deploy/server.env.example`) :

   ```sh
   S3_ENDPOINT=https://s3.gra.io.cloud.ovh.net
   S3_REGION=gra
   S3_BUCKET=obsio-preprod
   OFFSITE_FILES=https://s3.eu-west-par.io.cloud.ovh.net/obsio-sauvegardes-fichiers
   ```

   `STORAGE_HOST` ne change pas : c'est l'adresse que voit le navigateur.

6. **Démarrer** : `obsio up -d --build --wait`, puis les vérifications ci-dessous.

### Passer un serveur existant de RustFS à OVH

Après les étapes 1 à 3 et la modification des secrets sur le poste (étape 4) :

1. Arrêter ce qui écrit dans le stockage, pour ne rien oublier pendant la copie :

   ```sh
   obsio stop api worker
   ```

2. Envoyer les secrets depuis le poste (`deploy/secrets.sh envoyer ~/obsio-secrets.sops.yaml debian@IP_DU_VPS`), puis copier le fichier chiffré hors du poste. Rien ne redémarre : RustFS garde son compte principal (`s3_admin_*`, inchangé).
3. Copier les fichiers de RustFS vers OVH, avec le compte principal de RustFS d'un côté et le nouveau compte de l'application de l'autre (adresse et région d'OVH à adapter) :

   ```sh
   obsio run --rm --user root --entrypoint sh -v /etc/obsio/secrets:/cles:ro backup -c '
     export RCLONE_CONFIG_RUSTFS_TYPE=s3 RCLONE_CONFIG_RUSTFS_PROVIDER=Other RCLONE_CONFIG_RUSTFS_FORCE_PATH_STYLE=true
     export RCLONE_CONFIG_RUSTFS_ENDPOINT="$S3_ENDPOINT" RCLONE_CONFIG_RUSTFS_REGION="$S3_REGION"
     export RCLONE_CONFIG_RUSTFS_ACCESS_KEY_ID="$(cat /cles/s3_admin_access_key)"
     export RCLONE_CONFIG_RUSTFS_SECRET_ACCESS_KEY="$(cat /cles/s3_admin_secret_key)"
     export RCLONE_CONFIG_OVH_TYPE=s3 RCLONE_CONFIG_OVH_PROVIDER=Other RCLONE_CONFIG_OVH_FORCE_PATH_STYLE=true RCLONE_CONFIG_OVH_NO_CHECK_BUCKET=true
     export RCLONE_CONFIG_OVH_ENDPOINT=https://s3.gra.io.cloud.ovh.net RCLONE_CONFIG_OVH_REGION=gra
     export RCLONE_CONFIG_OVH_ACCESS_KEY_ID="$(cat /cles/s3_access_key)"
     export RCLONE_CONFIG_OVH_SECRET_ACCESS_KEY="$(cat /cles/s3_secret_key)"
     rclone copy "rustfs:$S3_BUCKET" "ovh:$S3_BUCKET" --transfers 4 --stats-one-line --stats 10s &&
     rclone check "rustfs:$S3_BUCKET" "ovh:$S3_BUCKET" --one-way'
   ```

   `rclone check` doit conclure à 0 différence.

4. Sur le serveur, arrêter RustFS avec le raccourci actuel, puis renseigner les variables de l'étape 5, ajouter le fichier au raccourci `obsio` (voir plus haut) et démarrer :

   ```sh
   obsio rm -sf storage
   nano ~/obsio/deploy/server.env
   cd ~/obsio && git pull && obsio up -d --build --wait
   ```

5. Faire les vérifications ci-dessous.
6. Quelques jours plus tard, une fois les sauvegardes passées sans erreur, libérer le disque : volume de RustFS, ancienne copie locale des fichiers, images et cache de construction inutilisés.

   ```sh
   sudo docker volume rm obsio-preprod_storage-data
   sudo rm -r /var/backups/obsio/fichiers
   sudo docker image prune -a && sudo docker builder prune
   ```

   Les secrets `s3_admin_*` ne servent plus ; ils restent dans le fichier des secrets, sans effet.

Retour en arrière, tant que le volume de RustFS existe : remettre l'ancien raccourci, les anciennes variables et les anciens secrets, puis `obsio up -d --wait`. Les fichiers déposés entre-temps sont seulement chez OVH.

### Vérifications

- Déposer un rapport, une photo de preuve (depuis la vue de l'intervenant) et un plan ; les rouvrir ; émettre un dossier de preuves. Le dépôt par le navigateur utilise un formulaire signé (POST) : s'il échoue chez OVH, regarder la réponse dans les outils du navigateur.
- En-têtes du stockage, sur un lien de lecture copié depuis l'application (`content-security-policy` avec `sandbox`, `x-content-type-options`, `cross-origin-resource-policy`) :

  ```sh
  curl -sI "<lien de lecture>" | grep -iE 'content-security|nosniff|cross-origin|access-control'
  ```

- Sauvegarde : `obsio run --rm backup maintenant` (le journal annonce « Fichiers hors du serveur »), puis `obsio run --rm backup rclone lsf chiffre:courant | head`.

## Sauvegardes

Le service `backup` tourne chaque nuit à 3 h (heure de Paris), et au démarrage si la sauvegarde du jour manque (script : `deploy/server/backup/backup.sh`) :

1. la base (`pg_dump`) dans `/var/backups/obsio`, sept jours conservés sur le serveur ;
2. hors du serveur, la base du jour, envoyée par [restic](https://restic.net) vers un bucket OVH Object Storage : **chiffrée sur le serveur avant l'envoi** (mot de passe du dépôt : secret `restic_password`), seuls les blocs nouveaux partent, instantanés datés conservés (7 quotidiens, 4 hebdomadaires, 3 mensuels) ;
3. les fichiers du bucket (rapports, plans, photos, dossiers émis), lus avec un compte du stockage en lecture seule (`obsio-backup`) :
   - **fichiers chez OVH** (`OFFSITE_FILES`, voir « Fichiers chez OVH Object Storage ») : copiés directement dans un bucket de sauvegarde d'une autre région, **chiffrés pendant la copie** par rclone (contenu et noms, mot de passe `files_backup_password`), sans passer par le disque du serveur. La copie à jour est dans `courant/` ; un fichier remplacé ou retiré du bucket part dans `supprimes/AAAA-MM-JJ/`, gardé 90 jours ;
   - **fichiers dans RustFS** : copiés dans `/var/backups/obsio/fichiers`, puis envoyés par restic avec la base ;
4. le dimanche, contrôle du dépôt restic (structure, et 5 % des données relues et vérifiées) et purge des instantanés oubliés ; avec `OFFSITE_FILES`, chaque fichier du bucket est aussi relu et comparé à sa copie chiffrée (`rclone cryptcheck`).

En cas d'échec, un e-mail part vers `OPERATOR_EMAIL` avec la fin du journal. Une sauvegarde qui ne tourne plus du tout (service arrêté) ne prévient pas : jeter un œil aux journaux de temps en temps (`obsio logs backup`).

Les mots de passe `restic_password` et `files_backup_password` sont dans le fichier chiffré des secrets : sans eux, la sauvegarde hors du serveur est illisible. Ne jamais changer `files_backup_password` sur un bucket de sauvegarde existant : les fichiers déjà copiés ne se liraient plus (repartir d'un bucket vide). Garder la clé age et une copie à jour du fichier `obsio-secrets.sops.yaml` hors du poste : voir « Copies hors du poste », dans « Secrets ».

### Mettre en place la sauvegarde hors du serveur

1. Chez OVH (Public Cloud > Object Storage), créer un conteneur S3 « Standard » **dans une autre région que le serveur**, par exemple Roubaix (`rbx`) ou Strasbourg (`sbg`), nommé par exemple `obsio-sauvegardes`, sans accès public.
2. Créer un utilisateur S3 (Object Storage > Utilisateurs S3), avec le rôle d'accès à ce seul conteneur si OVH le propose, et noter sa clé d'accès et sa clé secrète.
3. Ajouter les secrets sur le poste, **avant** de mettre à jour le serveur :

   ```sh
   deploy/secrets.sh dechiffrer ~/obsio-secrets.sops.yaml ~/obsio-secrets
   deploy/secrets.sh generer ~/obsio-secrets          # compte obsio-backup et restic_password
   nano ~/obsio-secrets/offsite_access_key ~/obsio-secrets/offsite_secret_key
   deploy/secrets.sh chiffrer ~/obsio-secrets ~/obsio-secrets.sops.yaml
   rm -r ~/obsio-secrets
   deploy/secrets.sh envoyer ~/obsio-secrets.sops.yaml debian@IP_DU_VPS
   ```

4. Dans `deploy/server.env` du serveur, renseigner l'adresse du dépôt et la région (modèle dans `deploy/server.env.example`) :

   ```sh
   OFFSITE_REPOSITORY=s3:https://s3.rbx.io.cloud.ovh.net/obsio-sauvegardes
   OFFSITE_REGION=rbx
   ```

5. Mettre à jour, lancer une première sauvegarde tout de suite, puis essayer l'alerte :

   ```sh
   cd ~/obsio && git pull && obsio up -d --build --wait
   obsio run --rm backup maintenant
   obsio run --rm backup alerte-test
   ```

Sans `OFFSITE_REPOSITORY`, le service ne sauvegarde que la base, sur le serveur, et le dit dans son journal.

### Consulter et restaurer

Lister les instantanés hors du serveur :

```sh
obsio run --rm --entrypoint /opt/obsio/restic.sh backup snapshots
```

Restaurer le dernier instantané dans `/var/backups/obsio/restauration` (ou un instantané précis par son identifiant à la place de `latest`) :

```sh
obsio run --rm --entrypoint /opt/obsio/restic.sh backup restore latest --target /backups/restauration
```

Le dossier contient alors `backups/obsio-AAAA-MM-JJ.dump` (la base) et, si les fichiers sont dans RustFS, `backups/fichiers/` (le bucket). Restaurer la base (remplace son contenu actuel). L'API et le worker restent arrêtés jusqu'à la fin de « Après une restauration : supprimer à nouveau » :

```sh
obsio stop api worker
obsio exec -T postgres pg_restore -U postgres -d obsio --clean --if-exists < /var/backups/obsio/restauration/backups/obsio-2026-11-17.dump
```

Remettre les fichiers dans le bucket, avec le compte de l'application (les fichiers déjà présents et identiques ne sont pas recopiés) :

```sh
obsio run --rm --user root --entrypoint sh -v /var/backups/obsio/restauration:/restauration:ro \
  -v /etc/obsio/secrets:/cles:ro backup -c '
  export RCLONE_CONFIG_DEST_TYPE=s3 RCLONE_CONFIG_DEST_PROVIDER=Other RCLONE_CONFIG_DEST_FORCE_PATH_STYLE=true
  export RCLONE_CONFIG_DEST_ENDPOINT="$S3_ENDPOINT" RCLONE_CONFIG_DEST_REGION="$S3_REGION"
  export RCLONE_CONFIG_DEST_ACCESS_KEY_ID="$(cat /cles/s3_access_key)"
  export RCLONE_CONFIG_DEST_SECRET_ACCESS_KEY="$(cat /cles/s3_secret_key)"
  rclone copy /restauration/backups/fichiers "dest:$S3_BUCKET"'
```

Effacer ensuite `/var/backups/obsio/restauration`.

Avec les fichiers chez OVH (`OFFSITE_FILES`), ils se restaurent depuis la copie chiffrée, déchiffrés au passage, avec le compte de l'application. Les fichiers d'Obsio ne sont jamais modifiés une fois déposés : la copie `courant/`, complétée par les dossiers `supprimes/` datés **après** le jour visé, redonne le bucket de ce jour-là (avec en plus les fichiers déposés depuis, sans effet sur une base plus ancienne).

```sh
obsio run --rm backup rclone lsf --dirs-only chiffre:supprimes      # jours disponibles
# Secrets du serveur montés en /cles : remote « dest », le bucket avec le compte de l'application.
obsio run --rm --user root -v /etc/obsio/secrets:/cles:ro backup rclone copy chiffre:courant dest:obsio-preprod
# puis, pour chaque jour postérieur à la date visée :
obsio run --rm --user root -v /etc/obsio/secrets:/cles:ro backup rclone copy chiffre:supprimes/AAAA-MM-JJ dest:obsio-preprod
```

Remplacer `obsio-preprod` par la valeur de `S3_BUCKET`.

Le service `backup` tourne sous un utilisateur sans privilège (UID 10001) ; `--user root` ne sert qu'à lire les secrets du serveur (`/etc/obsio/secrets`, réservé à root), sans aucune capacité Linux.

Dans les deux cas, suivre ensuite « Après une restauration : supprimer à nouveau ».

Les sauvegardes locales de la base restent disponibles pour une erreur récente (même règle : API et worker arrêtés jusqu'à la nouvelle suppression) :

```sh
obsio stop api worker
obsio exec -T postgres pg_restore -U postgres -d obsio --clean --if-exists < /var/backups/obsio/obsio-2026-11-02.dump
```

### Après une restauration : supprimer à nouveau

Une restauration ramène les organisations supprimées après la date de l'instantané (base et fichiers). Le RGPD exige qu'elles restent supprimées : une donnée effacée ne doit jamais revenir en service. **Avant de redémarrer l'API**, à chaque restauration, qu'elle concerne la base, les fichiers ou les deux :

1. Dans le registre des demandes RGPD (les lignes datées affichées par `delete-organisation.js`, conservées hors du serveur), relever chaque suppression datée **après** l'instantané restauré : `obsio-AAAA-MM-JJ.dump` pour la base, la liste des instantanés (voir plus haut) pour l'heure exacte d'un instantané hors du serveur. En cas de doute sur une date, la reprendre : si rien n'est revenu, la commande répond seulement « Aucune organisation […], ni aucun fichier à son nom ».
2. Pour chacune, relancer la suppression avec l'identifiant noté dans le registre, d'abord en simulation pour voir ce qui est revenu :

   ```sh
   obsio run --rm setup node dist/cli/delete-organisation.js <identifiant>
   obsio run --rm setup node dist/cli/delete-organisation.js <identifiant> --confirm "<nom affiché>"
   ```

   Si seule la base a été restaurée, ou seulement les fichiers, la commande supprime ce qui est revenu (pour des fichiers sans organisation dans la base, le nom à confirmer est l'identifiant).

3. Redémarrer : `obsio up -d --wait`.
4. Ajouter au registre une ligne datée : restauration de l'instantané du JJ/MM, suppressions refaites (identifiants), ou « aucune suppression à refaire ».

Le registre doit donc rester hors du serveur (gestionnaire de mots de passe ou dossier de l'éditeur) : une restauration du serveur ne doit pas pouvoir l'effacer.

Faire un essai de restauration complet tous les trimestres, sur un poste ou un serveur de test : restaurer le dernier instantané, charger la base, ouvrir quelques photos.

## Changer de serveur

Recommencer les étapes 2 à 5 sur le nouveau, restaurer le dernier instantané hors du serveur (base et fichiers, voir « Consulter et restaurer », sans oublier « Après une restauration : supprimer à nouveau »), puis faire pointer les enregistrements DNS vers la nouvelle adresse IP.
