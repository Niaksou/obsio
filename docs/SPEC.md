# Spécification produit — Obsio

Version du 24 octobre 2026 · Clément Palanca

## Vision et périmètre

Obsio transforme le rapport annuel de vérification électrique en une liste de réserves suivies jusqu'à leur levée, localisées sur le plan du bâtiment et prouvées.

**Problème.** Chaque année, un organisme de contrôle remet un rapport PDF listant les non-conformités. L'employeur doit les corriger et formaliser leur levée dans le registre de sécurité. En pratique, le suivi se fait sur Excel ou pas du tout, et les mêmes réserves reviennent d'une année sur l'autre.

**Cible du MVP.** Sites industriels et PME multi-bâtiments, côté responsable maintenance ou HSE. Les collectivités et gestionnaires de patrimoine, déjà visés par les registres généralistes, viennent plus tard.

**Proposition de valeur.**

- Import du rapport en quelques minutes, sans ressaisie, grâce à l'extraction automatique validée par l'utilisateur.
- Chaque réserve rattachée à un équipement placé sur le plan, avec son historique.
- L'électricien corrige et prouve depuis son téléphone, sans compte.
- Un dossier de preuves prêt pour l'inspection du travail, l'assureur ou la prochaine visite.

**Différenciation.** Les registres de sécurité dématérialisés existants couvrent tous les registres de façon générale. Ce produit va en profondeur sur l'électrique : lecture des rapports, modèle par équipement, boucle avec le prestataire.

**Principe directeur.** Un produit solide avant de vendre : extraction fiable, validation humaine systématique, aucune réserve perdue.

## Personas et parcours

Trois rôles de compte et un accès sans compte : un qui paie et administre, un qui pilote au quotidien, un qui corrige les réserves qu'on lui confie, et l'électricien externe.

| Persona | Rôle dans le produit | Besoin principal | Accès |
| --- | --- | --- | --- |
| Responsable maintenance ou HSE | Administrateur de l'organisation | Savoir ce qui reste ouvert et prouver la conformité | Compte, web desktop |
| Chef d'équipe maintenance | Responsable | Suivre sites, rapports et réserves ; gérer les collaborateurs | Compte, web desktop |
| Technicien interne | Collaborateur | Corriger et documenter les réserves qui lui sont confiées | Compte, PWA mobile |
| Électricien prestataire | Intervenant externe | Voir ses réserves, prouver la correction | Lien signé, PWA mobile, sans compte |

**Parcours 1 — Importer le rapport annuel (responsable)**

1. Dépose le PDF du rapport sur un site.
2. Attend l'analyse (quelques dizaines de secondes à quelques minutes).
3. Revoit chaque réserve extraite à côté de l'extrait surligné du PDF, corrige si besoin.
4. Confirme le rattachement proposé à un équipement du plan, ou le choisit.
5. Valide l'import : les réserves deviennent actives, les reconduites sont signalées.

**Parcours 2 — Faire lever les réserves (responsable puis électricien)**

1. Le responsable sélectionne des réserves et les assigne à un intervenant avec une échéance.
2. L'électricien reçoit un lien par e-mail, ouvre la liste sur son téléphone, y compris hors réseau.
3. Pour chaque réserve : photo, commentaire, statut « corrigée ».
4. Le responsable reçoit une notification, vérifie et clôt la réserve.

**Parcours 3 — Préparer un contrôle (responsable)**

1. Ouvre le tableau de bord du site : réserves ouvertes, en retard, reconduites.
2. Exporte le dossier de preuves en PDF (réserves, dates, intervenants, photos).

## Fonctionnalités du MVP

Le MVP couvre la boucle complète import → assignation → preuve → export, en 2D uniquement.

**Dans le MVP**

- Organisation, utilisateurs, rôles (admin, responsable, collaborateur), invitations par e-mail.
- Sites, bâtiments, étages ; import d'un plan par étage (PDF ou image).
- Équipements (tableaux électriques en priorité) placés sur le plan 2D.
- Import d'un rapport PDF avec extraction automatique et écran de validation.
- Vérifications demandées par l'assureur, en plus des rapports du Code du travail : comptes rendus Q18 (référentiel APSAD D18) et thermographie infrarouge Q19 (référentiel APSAD D19). Une même anomalie signalée dans plusieurs documents est une seule réserve avec plusieurs sources.
- Réserves : statut, gravité, échéance, assignation, commentaires, historique.
- Détection des réserves reconduites d'un rapport à l'autre.
- Lien intervenant signé, à durée limitée, limité aux réserves assignées.
- PWA mobile avec prise de photo et file d'envoi hors ligne.
- Tableau de bord par site et notifications e-mail (assignation, correction, retard).
- Export PDF du dossier de preuves.

**Hors MVP (plus tard)**

- Vue 3D par extrusion des plans (React Three Fiber) : confirmée après le MVP, faute de murs dans un plan PDF ou image. Livrée après J6, avec le calibrage de l'échelle des étages (voir « Après le MVP »).
- Import BIM (IFC) et détection automatique des murs.
- Autres vérifications périodiques : incendie, levage, gaz, portes automatiques.
- Planning des prochaines visites et relances de l'organisme de contrôle : livré après J6 (voir « Après le MVP »).
- Facturation en libre-service, multi-langue, API publique, SSO.

## Architecture technique

Un front React et une API Node séparés, en TypeScript de bout en bout, avec l'extraction isolée dans un worker.

```
┌────────────────────┐  HTTPS   ┌──────────────────────┐ ──▶ ┌──────────────────────┐
│ Front React (PWA)  │ ───────▶ │ API Fastify          │     │ PostgreSQL (RLS)     │
│ Desktop : resp.    │          │ Auth, cloisonnement  │ ──▶ ├──────────────────────┤
│ Mobile : électric. │          │ Liens signés         │     │ Stockage objet S3    │
└────────────────────┘          └──────────┬───────────┘ ──▶ ├──────────────────────┤
                                           │ enfile          │ Service e-mail       │
                                           ▼                 └──────────────────────┘
                                ┌──────────────────────┐
                                │ File BullMQ (Redis)  │
                                └──────────┬───────────┘
                                           ▼
┌────────────────────┐          ┌──────────────────────┐
│ Mistral (UE)       │ ◀──────▶ │ Worker d'extraction  │
│ OCR + extraction   │          │ Lit le PDF, Zod,     │
│ JSON structurée    │          │ écrit le brouillon   │
└────────────────────┘          └──────────────────────┘

Hébergement : un VPS OVH (société française, serveur dans l'Union européenne pour des données réelles) qui fait tout tourner avec Docker Compose, au coût le plus bas ; sans Kubernetes. Les services gérés (PostgreSQL, stockage S3) viendront pour la production, chez le même hébergeur. Procédure : `docs/deploiement.md`.

Livraison : trois images construites par le même `Dockerfile`. `api` (avec les migrations, `node dist/db/migrate.js`, l'ouverture d'un client, `node dist/cli/create-organisation.js`, l'export et la suppression de ses données, `export-organisation.js` et `delete-organisation.js`). Le rôle propriétaire de la base n'est donné qu'au service `setup` (migrations, suppression d'une organisation), jamais à l'API ni au worker ; l'API et le worker utilisent un compte de stockage limité au bucket, créé par `setup` avec le compte principal de RustFS (chez OVH Object Storage, créé dans sa console avec la même politique, `storage:policies`) ; Redis exige un mot de passe, `worker`, et `web` (Caddy, qui sert le front et transmet `/api` à l'API : une seule origine publique, donc des cookies de session sans CORS). L'URL publique est fixée au build du front (`VITE_API_URL`). Derrière un proxy, `TRUST_PROXY=true` pour que la limitation de débit voie l'adresse du client. `deploy/compose.yml` monte la pile complète (avec PostgreSQL, Redis, RustFS et Mailpit) pour une préproduction sur une seule machine. Sur le serveur, `deploy/compose.server.yml` s'y ajoute : un proxy Caddy prend les ports 80 et 443 avec HTTPS automatique (Let's Encrypt) pour l'application et pour le stockage, servi sur son propre sous-domaine puisque le navigateur y envoie les fichiers directement ; Mailpit laisse la place au SMTP de Brevo ; sauvegarde chaque nuit (service `backup`, `deploy/server/backup/`) : la base (`pg_dump`, sept jours sur le serveur), puis la base chiffrée par restic vers OVH Object Storage, dans une autre région que le serveur (7 instantanés quotidiens, 4 hebdomadaires, 3 mensuels, contrôle chaque dimanche), et les fichiers (compte du stockage en lecture seule) : chez OVH, copiés de bucket à bucket dans cette autre région et chiffrés par rclone, un fichier remplacé ou retiré gardé 90 jours, contenu relu chaque dimanche ; dans RustFS, copiés sur le serveur puis envoyés par restic avec la base ; e-mail à l'éditeur en cas d'échec. Fichiers chez OVH Object Storage (`deploy/compose.objectstorage.yml`, retenu pour la production, la taille du disque du VPS ne limitant plus le nombre de clients) : RustFS n'est plus démarré ; le navigateur passe toujours par le sous-domaine du stockage, où le proxy transmet à OVH en réécrivant `Host` et garde ses en-têtes de sécurité et le CORS ; l'API signe les liens pour l'adresse d'OVH (`S3_ENDPOINT`) et les présente sous l'adresse publique (`S3_PUBLIC_ENDPOINT`).
```

Le front ne parle qu'à l'API ; l'import d'un rapport est mis en file et traité par le worker, qui appelle Mistral puis écrit un brouillon en base.

| Brique | Choix | Pourquoi |
| --- | --- | --- |
| Code partagé | Monorepo (pnpm workspaces), package commun de types et schémas Zod | Front et back séparés sans dupliquer les types |
| Front | React + Vite, PWA (service worker, IndexedDB), Konva pour le plan 2D | Une seule app desktop et mobile, mode hors ligne |
| 3D (plus tard) | React Three Fiber | Écosystème Three.js le plus confortable en React |
| Back | Node.js, Fastify, validation des routes par Zod | Même langage que le front, léger, peu de code répétitif |
| Base de données | PostgreSQL + Drizzle, Row Level Security | Cloisonnement garanti par la base ; Drizzle reste proche du SQL et déclare les politiques RLS |
| Tâches de fond | BullMQ sur Redis | Imports longs hors des requêtes HTTP |
| Fichiers | Stockage objet compatible S3, URLs signées (RustFS en local, OVH Object Storage sur le serveur) | PDF, plans et photos hors de la base ; disque du serveur réservé à la base |
| Antivirus | ClamAV (clamd), interrogé par l'API à chaque dépôt | Fichiers infectés refusés avant tout traitement |
| Extraction | Mistral OCR + modèle Mistral en sortie structurée | Hébergé dans l'UE, bon sur les tableaux |
| Auth | Better Auth (plugins organisation et double authentification TOTP, obligatoire) ; jetons signés pour les intervenants | Organisations, rôles, invitations et TOTP fournis ; pas de compte pour l'électricien |
| E-mail | Brevo (France), en SMTP | Notifications et envoi des liens ; offre gratuite suffisante au départ |
| Notifications sur le téléphone | Web Push (standard du navigateur, clés VAPID, bibliothèque `web-push`), file BullMQ dans l'API | Sans application à publier ; sur iPhone, Obsio doit être ajouté à l'écran d'accueil |
| Hébergement | VPS OVH avec Docker Compose (services gérés pour la production) | Coût minimal, société française, argument RGPD |

## Pipeline d'extraction (Mistral)

L'extraction propose, l'utilisateur valide : aucune réserve ne devient active sans relecture humaine.

1. **Dépôt.** L'API stocke le PDF sous `organisations/{organisation}/imports/{import}/rapport.pdf` (`reportImportKeys`), crée un `ImportRapport` au statut `en_analyse` et enfile une tâche BullMQ `extract-report`.
2. **OCR.** Le worker appelle Mistral OCR avec une version de modèle figée (OCR 4 ou plus, pour les blocs classés et leurs positions dans la page). Sortie : markdown par page, tableaux en HTML, blocs positionnés.
3. **Extraction.** Le texte part vers un modèle Mistral en sortie structurée (schéma JSON). Sortie : en-tête du rapport (organisme, date, site) et liste des réserves.
4. **Validation technique.** Zod valide le JSON ; en cas d'échec, une nouvelle tentative, puis statut `erreur` visible par l'utilisateur.
5. **Rapprochement.** Pour chaque réserve : proposition d'équipement à partir de `localisation_texte`, et détection des reconduites par comparaison avec les réserves ouvertes du site.
6. **Brouillon.** Les réserves sont stockées en `ReserveBrouillon`, statut de l'import `a_valider`. C'est l'API qui range le résultat (`extraction.json`) en base, dès la fin de la tâche (événements BullMQ) et à chaque consultation de l'import ; le worker n'accède pas à la base.
7. **Validation humaine.** Écran côte à côte : réserve extraite et passage surligné du PDF. Les réserves à faible confiance sont mises en avant.
8. **Activation.** À la validation, les brouillons deviennent des `Reserve` actives.

**Champs extraits par réserve**

| Champ | Exemple | Usage |
| --- | --- | --- |
| `reference` | Obs. 12 | Retrouver la réserve dans le rapport papier |
| `article_reglementaire` | référence du texte cité | Affichage, filtre |
| `description` | Absence de différentiel 30 mA sur le circuit prises | Texte principal (le constat) |
| `preconisation` | A remplacer par un interrupteur de calibre 63 A | Ce que l'électricien doit faire |
| `localisation_texte` | TD2 atelier, départ 4 | Proposition d'équipement |
| `gravite` | à traiter rapidement | Tri, échéance par défaut |
| `nouvelle_ou_reconduite` | reconduite | Indicateur du tableau de bord ; lu dans le rapport quand l'organisme le marque (colonne « déjà signalée », astérisque, date de premier signalement, gras, badge) |
| `page_source` + blocs | page 7 | Surlignage dans le PDF |
| `confiance` | 0,86 | Mise en avant à la relecture |

Le contrat de sortie est `extractedReportSchema` (`packages/shared/src/extraction.ts`) et les règles de saisie sont dans `docs/extraction-conventions.md`, qui sert aussi au prompt.

**Traçabilité et qualité**

- Chaque extraction garde la version du modèle OCR, du modèle d'extraction, du prompt, et la sortie brute.
- Le fournisseur est derrière une interface `ExtractionProvider` pour pouvoir en changer.
- Le worker range à côté du PDF le résultat de l'OCR (`ocr.json`, réutilisé si la tâche est relancée, car l'OCR est facturé à la page) et le résultat de l'extraction (`extraction.json`, validé par `extractionOutcomeSchema` : rapport ou erreur, avec la traçabilité). Une sortie qui reste invalide après le nouvel essai n'est pas relancée ; les erreurs réseau ou de quota le sont.
- Un jeu de test de vrais rapports anonymisés, issus de plusieurs organismes de contrôle, avec le résultat attendu, est passé à chaque changement de modèle ou de prompt.
- Toute extraction corrigée à la main par un utilisateur est candidate au jeu de test.

## Modèle de données

La hiérarchie suit le terrain : Organisation → Site → Bâtiment → Étage → Équipement → Réserve. Une réserve vient d'un rapport et se rattache à un équipement.

| Entité | Champs clés | Relations |
| --- | --- | --- |
| `Organisation` | nom, SIRET, plan d'abonnement | possède sites ; a des membres |
| `Utilisateur` | e-mail, nom | membre d'une ou plusieurs organisations, avec un rôle (admin, responsable, collaborateur) dans chacune ; le premier admin est « fondateur » |
| `Site` | nom, adresse | appartient à une organisation ; contient bâtiments |
| `Batiment` | nom | appartient à un site ; contient étages |
| `Etage` | nom, niveau, fichier du plan, échelle | appartient à un bâtiment |
| `Equipement` | type (TGBT, TD, coffret, armoire, éclairage de sécurité, prise de courant, luminaire, transformateur, onduleur, borne de recharge, machine, autre), repère ou nom de machine propre à l'entreprise (« TD2 », « Presse 3 »), position x/y sur le plan (en proportion de l'image, de 0 à 1), alias textuels | placé sur un étage ; porte des réserves |
| `Zone` | nom, contour sur le plan (angles en proportion de l'image, 3 à 100, côtés sans croisement : rectangle, pièce en L, toute forme) | appartient à un étage ; un équipement est dans la plus petite zone qui contient son repère (aucun lien stocké) |
| `RapportVerification` | organisme, date de visite, type de document (`periodique`, `initiale`, `q18`, `q19`), numéro, fichier PDF ; pour un Q18, état des 8 constatations standard et conclusion ; pour un Q19, nombre d'anomalies par priorité | concerne un site ; produit des réserves (un PDF importé peut contenir plusieurs documents) |
| `ImportRapport` | statut (`en_analyse`, `a_valider`, `valide`, `erreur`), versions modèles et prompt, sortie brute | un par rapport importé |
| `ReserveBrouillon` | champs extraits, confiance, équipement proposé | appartient à un import ; devient une réserve |
| `Reserve` | description, gravité, statut (`ouverte`, `assignee`, `corrigee`, `levee`), échéance, reconduite de | liée à un équipement ; a une ou plusieurs sources |
| `SourceReserve` | document (rapport du Code du travail, Q18, Q19), référence, code d'observation, texte, article, page, constatation Q18, relevé thermique | relie une réserve à chaque document qui la signale |
| `Intervenant` | nom, société, e-mail | externe à l'organisation |
| `Assignation` | réserves, intervenant, échéance, jeton signé, expiration | donne accès aux réserves assignées |
| `ReserveCollaborateur` | réserve, membre, assignée par, date, retrait | membres de l'organisation chargés de corriger une réserve (table `reserve_member`) |
| `Preuve` | photo(s), commentaire, date, auteur | jointe à une réserve |
| `Evenement` | type, auteur, date, avant/après | journal d'audit de chaque réserve |
| `EcheancierVerification` | type (`periodique`, `q18`, `q19`), suivie ou non, périodicité en mois, visite programmée, contact de l'organisme | un par site et par type ; la dernière visite vient des rapports validés (table `inspection_plan`) |

**Règles notables**

- Décisions prises en J3, à relire :
  - Validation d'un import : chaque brouillon doit être retenu ou écarté un par un, il n'y a pas de « tout retenir ».
  - Une réserve reconduite reste en base avec son historique, mais sort des listes de réserves en cours dès qu'une réserve d'un import suivant la reconduit : la nouvelle prend le relais.
  - L'import, la relecture et la validation sont réservés à l'admin ; les membres consultent.
  - En développement, `EXTRACTION_PROVIDER=fixtures` rejoue le résultat attendu d'un PDF du jeu de test pour démontrer l'import sans Mistral ; ce mode est refusé en production.
- Décisions prises en J4 et J5, à relire :
  - Statuts : `ouverte` → `assignee` (lien envoyé ou collaborateur chargé) → `corrigee` (preuve avec « corrigée », par un membre ou l'intervenant) → `levee` (admin). L'admin peut refuser la correction : la réserve revient à `assignee` si un lien est encore actif ou un collaborateur chargé, sinon à `ouverte`. Révoquer le dernier lien actif ou retirer le dernier collaborateur ramène une réserve assignée à `ouverte`.
  - Une réserve est « en retard » si elle est ouverte ou assignée et que son échéance est passée (date du jour à Paris) ; une réserve corrigée attend l'admin et n'est plus en retard.
  - L'échéance de l'assignation devient celle des réserves assignées. Une réserve corrigée ou levée ne peut pas être assignée ; une réserve réassignée sort de la vue du lien précédent.
  - Modification d'une réserve (description, préconisation, échéance, équipement), assignation, révocation et levée : admin ou responsable. Consultation, commentaires et preuves : admin, responsable, et collaborateur pour les réserves qui lui sont confiées.
  - Une preuve contient au moins une photo ou un commentaire (6 photos au plus, réduites à 2000 px dans le navigateur). Les preuves ne sont ni modifiées ni supprimées (droits retirés à `app_user`).
  - Le lien de l'intervenant n'est montré qu'une fois à l'admin (et envoyé par e-mail) : seule l'empreinte SHA-256 du jeton est stockée. L'API le retrouve par une politique RLS dédiée (`assignment_token_lookup`), puis travaille dans le cloisonnement de l'organisation.
  - Hors ligne : l'application est mise en cache par un service worker écrit à la main (`public/sw.js`, actif en production seulement) ; les preuves passent par une file IndexedDB rejouée au retour du réseau, sans doublon grâce au `clientId` choisi par le téléphone. La vue de l'intervenant garde sa dernière version sur l'appareil.
  - Relances de retard (J6) : chaque jour à 8 h (Paris), une tâche planifiée BullMQ dans l'API envoie aux admins, par site, le nombre de réserves en retard le jour où une réserve dépasse son échéance, et chaque lundi un récapitulatif s'il en reste. Pas de relance à l'intervenant (son lien n'est pas conservé en clair).
  - Le tableau de bord lit le dernier compte rendu Q18 validé du site (date de visite la plus récente) : alerte si sa conclusion est « risque », et liste des constatations cochées « non vérifié ».
  - Limitation de débit : 600 requêtes par minute et par adresse IP sur l'API, 60 sur les liens intervenant (compteurs dans Redis).

- Chaque table porte `organisation_id`, filtré par Row Level Security.
- `Reserve.reconduite_de` pointe vers la réserve de l'année précédente : c'est elle qui donne l'historique d'un équipement.
- Une anomalie signalée dans plusieurs documents (rapport du Code du travail et Q18, par exemple) est **une seule réserve avec plusieurs sources** : l'électricien la corrige une fois, une seule preuve la lève pour toutes ses sources, et l'export se filtre par origine (dossier pour l'assureur, dossier réglementaire). Le rapprochement est proposé automatiquement (même code d'observation, sinon texte et localisation proches) et confirmé par l'utilisateur à la validation.
- Q18 : chaque point de non-conformité est une source ; une constatation standard cochée en danger sans point rattaché est proposée comme réserve à la validation (texte de la constatation), jamais créée par l'IA.
- `Equipement.alias` (« TD2 », « tableau atelier ») améliore le rapprochement automatique au fil des imports.
- Seul l'admin crée et modifie sites, bâtiments, étages, plans et équipements ; les membres les consultent.
- Les liens site → bâtiment → étage → équipement passent par la paire (id, organisation_id) : une clé étrangère ne passe pas par la RLS, la paire interdit de rattacher une ligne au parent d'une autre organisation.
- Sites, bâtiments, étages et équipements sont archivés, jamais supprimés.
- Tables en anglais dans le code : `site`, `building`, `floor`, `equipment`.
- Rien n'est supprimé physiquement : une réserve levée reste consultable, et le journal `Evenement` sert de preuve.

## Sécurité, multi-tenant et RGPD

Un client ne doit jamais voir les données d'un autre : le cloisonnement est garanti par la base, pas seulement par le code.

Référentiel : niveau 2 de l'OWASP ASVS 5.0, avec une liste de contrôle à appliquer à chaque ajout et l'état de l'audit dans `docs/securite.md`.

**Cloisonnement**

- Row Level Security PostgreSQL sur toutes les tables métier, avec l'organisation courante posée en début de transaction.
- Tests automatisés qui tentent d'accéder aux données d'une autre organisation.

Mise en œuvre (J0) :

- Deux rôles PostgreSQL : `app_owner` possède les tables et passe les migrations ; `app_user` sert à l'application, sans droit de contourner la RLS ni de vider une table.
- Chaque table métier a une RLS activée et forcée (`FORCE ROW LEVEL SECURITY`, qui s'applique aussi au propriétaire) et une politique `organisation_id = app_current_organisation_id()`.
- L'API accède aux tables métier par `withOrganisation(db, organisationId, fn)`, qui pose `app.organisation_id` pour la seule transaction en cours. Sans organisation posée, aucune ligne n'est visible.
- Un test vérifie que toute table portant `organisation_id` a une RLS active, forcée et une politique.
- Exception : les tables `member` et `invitation` de Better Auth n'ont pas de RLS, car Better Auth les lit sans organisation posée (par exemple pour lister les organisations d'un utilisateur). Seuls Better Auth et la route `GET /api/invitations/:id` (détail d'une invitation, limité à l'adresse de l'invité connecté) y accèdent ; l'appartenance est relue en base à chaque requête par le garde `requireOrganisation`, pas seulement dans la session.

**Comptes et rôles (J0)**

- Pas d'inscription en libre-service : le produit est vendu sur devis. Une organisation (le compte d'une entreprise cliente) est ouverte par l'éditeur avec `pnpm org:create "<nom>" <e-mail>`, qui crée l'organisation et invite son premier `admin`.
- L'inscription n'est acceptée que pour une adresse ayant une invitation en attente et non expirée. Un utilisateur ne peut pas créer d'organisation lui-même.
- Les invitations de l'éditeur sont envoyées au nom d'un compte technique « opérateur » (`OPERATOR_EMAIL`), sans mot de passe ni appartenance. Comme Better Auth refuse d'afficher une invitation dont l'expéditeur n'est pas membre, la page d'invitation lit son détail par `GET /api/invitations/:id`.
- L'admin d'une organisation invite ensuite les personnes de son équipe. Invitation valable 7 jours, acceptée uniquement par un compte dont l'adresse est vérifiée et correspond à celle invitée.
- Trois rôles (`@obsio/shared/roles` et `@obsio/shared/permissions`) :
  - `admin` : tout, y compris inviter, modifier et retirer n'importe quelle personne ;
  - `responsable` : même travail que l'admin (sites, rapports, réserves, intervenants, échéances), mais il n'invite, ne modifie et ne retire que des collaborateurs ;
  - `collaborateur` : ne voit que les réserves qui lui sont confiées (« Mes réserves », détail, emplacement sur le plan de l'étage, commentaires, photos et preuves) ; une réserve qui ne lui est plus confiée reste lisible, il n'y agit plus. Le reste de l'organisation lui est refusé (403 `ROLE_FORBIDDEN`) : une route ne lui est ouverte que si elle le déclare (`config: { collaborator: true }`) et filtre elle-même ce qu'elle renvoie.
- L'admin fondateur (`member.founder`, un par organisation : le premier admin, celui invité à l'ouverture du client) ne peut être ni rétrogradé, ni retiré, ni quitter l'organisation, y compris par un autre admin. Ces règles sont vérifiées avant les routes de Better Auth qui touchent aux personnes (`apps/api/src/organisations/people.ts`), car ses hooks ne disent pas qui agit.
- L'ancien rôle `membre` est devenu `responsable` (migration `0018_roles`).
- Un même utilisateur peut être membre de plusieurs organisations (par exemple quelqu'un qui intervient dans plusieurs usines clientes) ; il accepte chaque invitation avec le même compte et choisit l'organisation active dans l'en-tête.
- L'inscription demande le prénom et le nom (colonnes `first_name` et `last_name`) ; le nom affiché `name` en est composé (« Prénom Nom »).
- Connexion par e-mail et mot de passe (12 caractères minimum), adresse vérifiée avant toute connexion, puis code TOTP (double authentification obligatoire).
- Connexion par clé d'accès (passkey : déverrouillage de l'ordinateur, du téléphone ou clé de sécurité, sans dépendre d'Apple) : proposée sur l'accueil et sur « Mon compte » une fois la double authentification activée ; elle dispense du mot de passe et du code TOTP, qui reste la solution de secours (détails dans `docs/securite.md`).
- La suppression d'une organisation est désactivée dans l'application : seul l'éditeur peut la faire, à la demande du client (voir « RGPD »).
- Fichiers en stockage privé, servis uniquement par URLs signées à courte durée.

**Liens intervenant**

- Jeton signé, aléatoire, à expiration (30 jours par défaut, réglable), révocable.
- Accès limité aux réserves de l'assignation : lecture et ajout de preuves, rien d'autre.
- Chaque action via le lien est tracée dans le journal d'audit.

**RGPD**

- Le produit est sous-traitant des données de ses clients : contrat de sous-traitance (DPA) dans les conditions générales.
- Sous-traitants ultérieurs listés dans `docs/juridique/sous-traitants.md` : OVH (hébergement, sauvegardes), Mistral, Brevo, Better Stack. Tous dans l'UE ; contrats dans `docs/juridique/` (CGV, accord de sous-traitance).
- Notifications sur le téléphone : elles transitent par le service de notification du navigateur de l'appareil (Apple, Google, Mozilla, Microsoft, hors UE pour certains), choisi par l'utilisateur en activant les notifications. Le contenu est chiffré de bout en bout pour l'appareil et réduit au nom de l'organisation, au site et au nombre de réserves, ou à « Obsio a répondu à votre demande » pour le support ; à mentionner dans le DPA.
- Pas d'entraînement de modèles sur les données clients.
- Export et suppression des données d'une organisation à sa demande, par l'éditeur :
  - `pnpm org:export <identifiant ou slug>` produit une archive ZIP lisible sans Obsio : chaque table en CSV (point-virgule, UTF-8, pour Excel) et en JSON, les membres sans mot de passe, les fichiers déposés (rapports, plans, photos) et un dossier de preuves par site. `--out -` écrit l'archive sur la sortie standard (conteneur en lecture seule). Même archive depuis la fiche du client dans la console (« Demandes du client »), envoyée au fil de sa création.
  - `pnpm org:delete <identifiant ou slug>` est une simulation (lignes par table, comptes, fichiers) ; elle ne supprime qu'avec `--confirm "<nom exact>"`. Elle passe par le rôle `app_owner`, puisque `app_user` n'a pas le droit de supprimer réserves, preuves et journal ; refuse pendant l'analyse d'un rapport ; supprime en une transaction les données, les membres, les invitations et l'organisation, puis les comptes sans autre organisation (un compte membre ailleurs, ou encore cité par les données d'une autre organisation, est conservé) ; enfin les fichiers du préfixe `organisations/<id>/`. Si la suppression des fichiers échoue, relancer avec l'identifiant termine le travail. La ligne de journal affichée est la seule trace : l'éditeur la conserve dans son registre des demandes.
  - C'est la seule exception à la règle « pas de suppression physique » des réserves, preuves et événements d'audit. Les sauvegardes gardent les données supprimées jusqu'à leur rotation : sept jours sur le serveur, trois mois au plus hors du serveur. Après une restauration, les organisations supprimées depuis la date de l'instantané le sont à nouveau, d'après le registre des demandes RGPD (procédure dans `docs/deploiement.md`).
  - Un test échoue si une table portant `organisation_id` n'est ni exportée ni supprimée (`ORGANISATION_TABLES`, `apps/api/src/organisations/data.ts`).

**Bases**

- HTTPS partout, mots de passe gérés par la brique d'auth, sauvegardes quotidiennes de la base et des fichiers, chiffrées hors du serveur et testées en restauration.
- Limitation de débit sur l'API et sur les liens intervenant.

## Backlog par jalons

Sept jalons, chacun livrable et démontrable seul ; l'extraction est attaquée tôt car c'est le risque technique principal.

**J0 — Fondations**

- [x] Monorepo pnpm : `apps/web`, `apps/api`, `apps/worker`, `packages/shared`
- [x] Choix définitif Fastify ou NestJS : Fastify
- [x] PostgreSQL + ORM + migrations, RLS sur une première table (Drizzle, table `site`)
- [x] Auth, organisations, invitations (Better Auth)
- [x] CI : lint, tests, build (GitHub Actions)
- [x] Déploiement d'un environnement de préproduction : images prêtes (`Dockerfile`, cibles `api`, `worker`, `web`), pile complète `deploy/compose.yml` ; en ligne sur https://preprod.obsio.fr (VPS OVH, `deploy/compose.server.yml`, voir `docs/deploiement.md`). Le serveur est hors de l'UE : données de test uniquement, jusqu'au passage sur un serveur européen

**J1 — Jeu de test et extraction (preuve de faisabilité)**

- [x] Récupérer 5 à 10 rapports réels, de plusieurs organismes : 16 rapports publics (préfectures, communes) de 8 organismes, dont 5 comptes rendus Q18 et 5 contrôles Q19, tous en PDF texte ; il manque au moins un rapport scanné
- [x] Écrire le résultat attendu pour chacun (pré-rempli, 113 réserves dont 14 Q18 et 6 Q19 ; 04 et 01 relus)
- [x] Worker BullMQ : OCR Mistral puis extraction structurée, validation Zod (tâche `extract-report`, testée avec un faux fournisseur ; l'enregistrement en base vient en J3)
- [x] Script d'évaluation qui compare extraction et résultat attendu (`eval:extraction`, OCR mis en cache)
- [x] Critère de sortie (validé) : au moins 95 % des réserves retrouvées, aucune réserve inventée, au moins 90 % des descriptions fidèles. Atteint le 1er novembre 2026 avec mistral-ocr-4-1 et mistral-medium-2604 (prompt reserves-v2) : 113 réserves sur 113, aucune inventée, 97,3 % des descriptions fidèles. Le premier passage avait 2 réserves en double, car le modèle avait scindé un compte rendu Q19 en deux documents (synthèse puis fiches) : le worker fusionne désormais les documents de même type et de même numéro (`mergeDuplicateDocuments`). Points faibles à suivre, sur des résultats attendus pas encore tous relus : descriptions Q18 (78,6 %), localisation (64,6 %), nouvelle ou reconduite (32,7 %). La validation humaine reste la parade.

**J2 — Sites, plans, équipements**

- [x] CRUD sites, bâtiments, étages (modification réservée à l'admin, archivage sans suppression)
- [x] Import d'un plan par étage (PDF, page choisie et convertie en image dans le navigateur, ou image), affichage zoomable (Konva) ; calibrage de l'échelle reporté
- [x] Placement et édition des équipements sur le plan (repères en plaques, glisser-déposer, autres noms pour le rapprochement)

**J3 — Import et validation**

- [x] Dépôt du PDF, suivi du statut de l'import
- [x] Écran de validation côte à côte avec surlignage dans le PDF (passage retrouvé dans le texte de la page ; pas de surlignage sur un PDF scanné)
- [x] Rapprochement équipement et détection des reconduites
- [x] Activation des réserves

**J4 — Réserves et assignation**

- [x] Liste, filtres, détail d'une réserve, journal d'audit
- [x] Intervenants, assignations, liens signés, e-mails
- [x] Repères des réserves sur le plan, colorés par statut

**J5 — PWA mobile et preuves**

- [x] Vue intervenant mobile via lien
- [x] Prise de photo, commentaire, statut corrigée
- [x] File d'envoi hors ligne (service worker, IndexedDB) ; à éprouver sur un vrai téléphone en zone sans réseau
- [x] Clôture des réserves par le responsable

**J6 — Pilotage et bêta**

- [x] Tableau de bord par site : ouvertes, en retard, reconduites ; alertes quand le dernier Q18 conclut à un risque d'incendie ou contient des constatations « non vérifié »
- [x] Page d'un site refondue : en-tête avec « Réserves du site » et « Importer un rapport » ; alertes du Q18 dans un seul encart ; avancement (part des réserves levées, une barre par état, chaque état mène à la liste filtrée, étages où il reste du travail) ; bâtiments en cartes, ajout de bâtiment ou d'étage replié derrière un bouton ; échéances et rapports dans une colonne à droite ; archivage du site en bas de page
- [x] Export PDF du dossier de preuves (généré par l'API avec pdfkit, filtrable par origine et limité aux réserves levées si besoin)
- [x] Dossier de preuves signé et vérifiable :
  - accès : sur la page d'un site, bloc « Rapport de levée des réserves » sous l'avancement (téléchargement des réserves levées en un clic, admins et responsables, dès qu'une réserve est levée) ; sur la page des réserves, bouton « Rapport PDF » en tête qui mène au formulaire complet (origine, toutes les réserves ou les levées seulement) ;
  - mise en page : page de garde (avancement par état, cartouche avec le numéro du document et la personne qui l'émet, bloc de vérification avec QR code), sommaire des réserves en tableau, puis pour chaque réserve son origine, son historique (activation, assignations, preuves, correction, levée, avec date et auteur) et les photos ;
  - émission par `POST /api/sites/:id/proof-dossier` (admin ou responsable, permise en licence lecture seule) : signature électronique PDF (`adbe.pkcs7.detached`, SHA-256, `apps/api/src/documents/signing.ts`), puis empreinte SHA-256 du fichier final, fichier gardé dans `organisations/<id>/documents/` et ligne au registre `issued_document` (RLS forcée, ni modification ni suppression par `app_user`, exportée et supprimée avec l'organisation) ;
  - clé et certificat de signature : `DOCUMENT_SIGNING_KEY` et `DOCUMENT_SIGNING_CERT` (PEM), obligatoires en production, secrets du déploiement créés par `deploy/secrets.sh generer` (certificat auto-signé de 10 ans) ; hors production, certificat de développement tiré au démarrage ;
  - page publique `/verifier`, deux accès :
    - par le QR code du dossier (`?document=<id>`, souvent depuis un téléphone, sans le fichier) : `GET /api/documents/:id` affiche la fiche du document tel qu'il a été émis, à comparer avec le document qu'on a sous les yeux, imprimé ou à l'écran ; la politique RLS `issued_document_id_lookup` rend visible ce seul document à partir de son identifiant (UUID tiré au hasard) ; sous la fiche, le contrôle du fichier, qui dit si le PDF déposé est bien celui du QR code ;
    - par le fichier : le navigateur calcule l'empreinte du PDF déposé, seule l'empreinte part vers `POST /api/documents/verify` ;
    - sans session, 30 requêtes par minute ; les deux routes ne renvoient que le numéro, la date d'émission, l'organisation et le nombre de réserves (levées sur total) ;
  - les dossiers de l'export RGPD (`pnpm org:export`) ne sont ni signés ni enregistrés ;
  - reste à faire avant la production : certificat d'une autorité de la liste AATL d'Adobe (quelques centaines d'euros par an), sans quoi Adobe affiche « identité inconnue » ; signature PAdES B-B (attribut signing-certificate-v2), que node-forge ne sait pas produire.
- [x] Notifications de retard
- [ ] Premiers clients payants (pas de bêta gratuite, décidé le 24 novembre 2026), après le passage sur un serveur dans l'UE et la création de l'entreprise
- [ ] Documents juridiques (`docs/juridique/`) : mentions légales, CGV, CGU, accord de sous-traitance, politique de confidentialité, sous-traitants, modèle de bon de commande, registre des traitements ; brouillons rédigés, à faire relire par un juriste. Acceptation : bon de commande signé par le client, et CGU acceptées par chaque utilisateur à sa première connexion (date et version enregistrées). Restent à faire : pages publiques et acceptation dans l'application

**Après le MVP — Échéancier des vérifications**

- [x] Prochaine visite par site et par type (vérification périodique du Code du travail, Q18, Q19) : dernière visite d'après les rapports validés, plus la périodicité ; visite programmée et contact de l'organisme saisis par l'admin ; page « Échéances de contrôle » pour tous les sites (À traiter, Planifiées, par date ; sans rapport et non suivies repliées) et section sur la page du site (une carte par contrôle, bouton « Programmer la visite » ou « Modifier la visite » pour l'admin)
- [x] Relances e-mail aux admins, avec les relances de retard de 8 h
- Décisions prises, à relire (règles par défaut, faute de règle métier confirmée) :
  - Périodicité proposée : 12 mois pour les trois types, réglable de 1 à 60 mois par site. Un type peut être « non suivi » (par exemple un Q19 que l'assureur n'exige pas).
  - La vérification initiale fait partir l'échéance de la périodique. Seuls les rapports validés et datés comptent.
  - États : à jour ; à programmer (échéance à 60 jours ou moins, sans visite programmée) ; programmée ; rapport à importer (visite programmée passée sans rapport plus récent) ; en retard ; aucun rapport. Une visite programmée ne compte plus dès qu'un rapport plus récent est validé.
  - Relances à jour fixe, sans suivi des envois : 60 et 30 jours avant l'échéance sans visite programmée, le lendemain de l'échéance, 7 jours avant une visite programmée (avec le nombre de réserves de ce type encore en cours, qui seront reconduites) et 7 jours après si le rapport n'est pas importé. Aucun e-mail à l'organisme lui-même.

**Après le MVP — Vue 3D d'un bâtiment**

- [x] Étages empilés selon leur niveau, chacun texturé par l'image de son plan (même largeur pour tous tant que l'échelle n'est pas calibrée), équipements en repères verticaux colorés comme sur le plan 2D (statut le plus urgent, hauteur selon le nombre de réserves, anneau si retard) ; écartement réglable, étage isolable, repère sélectionnable avec ses réserves et le lien vers le plan
- Choix techniques : three.js et React Three Fiber, chargés seulement à l'ouverture de la vue (`/batiments/:id/3d`) ; aucune nouvelle route d'API (étages, plans signés, équipements et réserves existants) ; message de repli sans WebGL. Pas de cloisons extrudées : un plan PDF ou image n'en décrit pas.

**Après le MVP — Réserves confiées à des collaborateurs**

- [x] L'admin confie une ou plusieurs réserves à un ou plusieurs membres de l'organisation (sélection multiple de la liste des réserves, ou fiche d'une réserve), avec échéance et message facultatifs ; e-mail aux collaborateurs nouvellement chargés (sauf à soi-même)
- [x] « Mes réserves » : page et entrée de menu, bandeau sur la liste des sites, filtre dans la liste des réserves d'un site
- [x] Notification sur le téléphone (Web Push) en plus de l'e-mail : « Usine de Lyon : 2 réserves à corriger » (une par site, sans le texte des réserves), le toucher ouvre la réserve ou « Mes réserves » ; activation par appareil sur « Mon compte » et proposée sur « Mes réserves ». Seul cet événement notifie pour l'instant (correction à vérifier, correction refusée et retards possibles ensuite)
- Décisions prises, à relire :
  - Plusieurs collaborateurs par réserve ; la première preuve « corrigée » de l'un d'eux la fait passer à `corrigee`. Cette assignation s'ajoute aux liens intervenant, sans les remplacer.
  - Comme pour un lien, l'échéance donnée devient celle des réserves ; une réserve corrigée ou levée ne peut pas être confiée.
  - Un collaborateur est retiré par l'admin, ou automatiquement quand il quitte l'organisation ; l'assignation est marquée retirée, jamais supprimée, et le journal de la réserve garde chaque ajout et retrait.

**Après le MVP — Tutoriels interactifs**

- [x] Visites guidées courtes sur les vrais éléments de la page (projecteur et bulle d'une phrase), sur l'application et la vue téléphone de l'intervenant : premiers pas, site, liste des réserves, fiche d'une réserve, plan, relecture d'un import, « Mes réserves », compte, intervention
- [x] Rejouables à tout moment depuis le bouton « Tutoriels » de l'en-tête (tutoriels de la page courante), et « Revoir les tutoriels d'accueil » relance les tutoriels automatiques
- Choix techniques : aucun appel à l'API ni donnée en base ; tutoriels vus mémorisés dans le navigateur (`localStorage`, clé `obsio-tutoriels-vus`). Seuls les premiers pas et la vue intervention se lancent seuls, à la première visite. Éléments repérés par l'attribut `data-tour` ; une étape dont l'élément est absent (droits, page vide) est sautée. Une étape « à faire » avance quand l'utilisateur touche l'élément. Bulle en bas de l'écran sur téléphone ; Échap ferme, flèches pour naviguer. Code dans `apps/web/src/tours/`.

**Après le MVP — Navigation**

- [x] Ordinateur : menu latéral, avec en bas une ligne « Mon compte » explicite (initiales, nom).
- [x] Téléphone : barre d'onglets en bas de l'écran (Mes réserves, Sites, Échéances, Plus) ; « Plus » ouvre un volet avec Mon compte, Organisation, Tutoriels, le choix de l'organisation et la déconnexion. En haut, le logo seul.

- [x] Plus d'onglet « Intervenants » : les électriciens externes sont dans la page Organisation, sous les membres, avec pour chacun le suivi de ce qui lui est confié (réserves en cours, en retard, corrigées à vérifier, lien expiré ; route `GET /api/contractors/reserves`). `/intervenants` redirige vers `/organisation`.

**Après le MVP — Échelle des étages**

- [x] Calibrage par l'admin : deux points cliqués sur une longueur connue du plan (cote, porte, mur), puis la longueur réelle ; l'échelle est stockée en mètres par pixel de l'image (`floor.scale`) et effacée quand le plan est remplacé
- [x] Barre d'échelle sur le plan, ajustée au zoom, et état « calibrée » dans le cartouche ; outil « Mesurer » pour tout membre une fois l'échelle connue
- [x] Vue 3D en vrais mètres quand tous les plans du bâtiment sont calibrés ; sinon largeur commune, pour ne pas mêler des étages à des échelles différentes

**Après le MVP — Lisibilité du plan**

- [x] Recherche d'un équipement (repère, autres noms, type ; sans accents ni casse ; les repères qui commencent par la recherche d'abord) ; Entrée ouvre le premier résultat et recentre le plan sur lui
- [x] Filtres : tous, avec réserves, en retard, à placer, et par type présent sur l'étage ; sur le plan, les repères écartés restent visibles mais pâlis, pour garder le repère des lieux
- [x] Légende des pastilles (statuts présents sur l'étage, retard), zoom au bouton (plus, moins, tout afficher), recentrage sur l'équipement choisi dans la liste
- [x] Zones d'un étage (atelier, quai, local TGBT), de n'importe quelle forme : l'admin clique chaque angle de la pièce, puis le premier (ou Entrée, ou « Fermer la zone ») pour refermer, et la nomme ; les côtés presque horizontaux ou verticaux sont redressés et le dernier angle s'aligne sur le premier, pour des pièces d'équerre sans effort ; « Annuler l'angle » (Retour arrière) retire le dernier. Renommer, redessiner le contour, retirer (archivage). Contour validé de la même façon par le navigateur et l'API (`zoneShapeSchema`, `@obsio/shared/polygon`). Sur le plan, contour en tirets et nom ; toucher le nom choisit la zone et la cadre. Liste des équipements groupée par zone (hors zone en dernier), filtre par zone. Routes `GET/POST /api/floors/:id/zones`, `PATCH /api/zones/:id`, `POST /api/zones/:id/archive` ; table `zone` cloisonnée par RLS
- [x] Actions rares de l'admin (tracer une zone, échelle, remplacer le plan, PDF d'origine, archiver l'étage) dans un menu « Plus » ; sur téléphone, plan bord à bord et sans cartouche (le titre nomme l'étage)

**Après le MVP — Console Obsio (équipe de l'éditeur)**

Interface réservée à l'équipe Obsio, jamais aux clients, dans l'application (`/console`, chargée à part). Décisions validées : licence par organisation (formule, date de fin, plafonds réglables) ; licence expirée, suspendue ou révoquée : lecture seule et export ; l'équipe ne voit que des chiffres, jamais le contenu d'un client, sauf les demandes que ses utilisateurs adressent eux-mêmes au support.

- [x] Comptes de l'équipe (`pnpm staff:grant <e-mail> [--revoke]`, rôle propriétaire de la base), console déverrouillée par clé d'accès pour 15 minutes d'inactivité, journal des actions en ajout seul (`console_audit`)
- [x] Licences : formule, état, échéance, plafonds ; effet sur l'application
  - Table `licence`, une ligne par organisation (RLS), écrite à l'ouverture du client (standard, sans échéance ni plafond par défaut) ; sans ligne, cette même licence par défaut s'applique. Formules : essai, standard, sur mesure. États : active, suspendue, révoquée. Échéance incluse, à l'heure de Paris.
  - Licence suspendue, révoquée ou échue : lecture seule. Les lectures et l'émission du dossier de preuves restent permises ; toute requête qui modifie les données du client répond 403 `LICENCE_READ_ONLY`, les invitations et les preuves déposées par lien intervenant sont refusées. Un bandeau l'indique à tous ; les admins sont prévenus 14 jours avant l'échéance.
  - Plafonds facultatifs : sites actifs, utilisateurs (membres et invitations en attente), analyses de rapport par mois civil (imports créés, échecs compris ; les relances restent bornées par le quota journalier).
- [x] Clients : liste (licence et sa durée, utilisateurs, sites, analyses du mois, dernière connexion), ouverture d'un client avec sa licence, prolongation, suspension, révocation, réactivation et plafonds ; journal lisible des changements (avant → après). Écran `/console` chargé à part, avec sa propre barre ; un compte client y voit « Page introuvable » ; lien « Console Obsio » dans le menu (barre latérale et volet « Plus » sur téléphone) affiché aux seuls membres de l'équipe, d'après `user.staff` de `/api/me`
- [x] Usage : extraction (pages OCR, jetons, coût estimé, échecs, qualité), pages vues
  - Écran « Usage » sur 7, 30 ou 90 jours : coût estimé par jour (graphique), par client, pages les plus vues, qualité par modèle et version du prompt (points extraits gardés tels quels, corrigés ou écartés à la validation). Coût estimé d'après les tarifs `PRICE_OCR_PER_1000_PAGES`, `PRICE_INPUT_PER_MILLION_TOKENS`, `PRICE_OUTPUT_PER_MILLION_TOKENS` (euros, à tenir à jour) appliqués aux compteurs de la trace d'extraction.
  - Pages vues : table `page_view` (RLS), un compteur par organisation, jour et modèle de page (`/etages/:id`), seulement pour la liste fermée `PAGE_PATTERNS` (`@obsio/shared`) ; ni utilisateur, ni adresse, ni cookie de mesure. La console et les pages publiques ne sont pas comptées.
- [x] À surveiller et fiche client : licences échues ou à moins de 30 jours de l'échéance, clients sans connexion depuis 30 jours (ou jamais, 14 jours après l'ouverture), plafond utilisé à 80 %, analyses en échec ce mois ; fiche avec activité sur 90 jours (pages vues, analyses), étapes du démarrage (site, plan, équipement placé, rapport importé puis validé, collègue invité, électricien assigné, réserve levée), licence et historique de ses changements

- [x] Fiche commerciale du client (registre de l'éditeur) : contrat en cours (formule, prix HT et sa périodicité, dates de signature, de début et de fin, reconduction tacite, note, bon de commande PDF signé) et contrats précédents ; interlocuteurs (nom, rôle : décideur, facturation, référent technique, autre ; fonction, e-mail, téléphone), modifiables et supprimables ; notes internes datées, en ajout seul. Tables `client_contact`, `client_contract`, `client_note` hors RLS sur le modèle de `console_audit` (voir `docs/securite.md`) : jamais montrées au client, hors de son export, gardées après la suppression de son organisation. Routes `/api/console/clients/:id/compte`, `…/interlocuteurs`, `…/contrats` (et `…/contrats/envois` pour le bon de commande), `…/notes`. Groupe « Contrats à renouveler » dans « À surveiller » : contrat sans reconduction tacite, fini sous 60 jours ou déjà fini sans nouveau contrat.

- [x] Annonces (`/console/annonces`) : e-mail aux admins de tous les clients ou de clients choisis (information, maintenance prévue, préavis de nouveau sous-traitant), avec le nombre de destinataires avant l'envoi, les clients sans admin signalés, un essai envoyé à son seul auteur, et une confirmation en deux temps. Le texte est encadré par « Bonjour, » et « L'équipe Obsio » et un lien vers Obsio. Chaque destinataire est inscrit avant l'envoi puis marqué envoyé ou en échec (`client_mailing`, `client_mailing_recipient`, registre de l'éditeur hors RLS, jamais supprimés) : la liste sert de preuve du préavis de 30 jours (accord de sous-traitance, article 6). L'envoi continue après la réponse de l'API ; un destinataire resté en attente se voit dans la console. Fiche du client : « E-mails reçus ». Routes `GET/POST /api/console/emails`, `GET /api/console/emails/:id`, `POST /api/console/emails/destinataires`, `POST /api/console/emails/essai`.

- [x] Bandeau dans l'application (même écran « Annonces ») : un message court (300 caractères, information ou maintenance) montré en haut de chaque page aux membres de tous les clients ou de clients choisis, entre une date de début et une date de fin saisies à l'heure de Paris ; programmé à l'avance, retiré à tout moment (`withdrawn_at`, jamais supprimé). Chaque utilisateur le ferme pour lui (mémoire du navigateur). Table `announcement_banner` (registre de l'éditeur, hors RLS, filtrée sur l'organisation du membre par `GET /api/bandeaux`, ouverte même en lecture seule) ; routes console `GET/POST /api/console/bandeaux`, `POST /api/console/bandeaux/:id/retrait`, inscrites au journal.

- [x] Demandes du client depuis sa fiche : export RGPD (archive ZIP, `GET /api/console/clients/:id/export`) et double authentification perdue (`POST /api/console/clients/:id/double-authentification`, adresse d'un membre de ce client seulement, avis envoyé à la personne). Ces deux actions exigent une clé d'accès utilisée depuis moins de 5 minutes (garde `requireRecentKey` : la session de console naît d'une connexion par clé d'accès, sa date de création en fait foi ; `confirmedUntil` dans `/api/console/session`), sinon la console la redemande. Inscrites au journal sans adresse. La suppression reste en ligne de commande : la fiche affiche la commande.

- [x] Facturation dans la fiche du client, suivie à la main (les factures sont faites dans l'outil de facturation) : libellé, montant HT (proposé d'après le contrat), date d'envoi prévue, état à envoyer, envoyée, payée ou annulée, numéro, dates d'envoi, d'échéance (30 jours proposés) et de paiement. Table `client_invoice` du registre de l'éditeur, gardée 10 ans, jamais supprimée (`DELETE` retiré). « À surveiller » signale une facture à envoyer dès sa date prévue et une facture impayée après son échéance. Routes `POST /api/console/clients/:id/factures`, `PUT …/factures/:itemId`, inscrites au journal (état seulement).

**Après le MVP — Support dans l'application**

Les clients signalent un problème, posent une question ou font une suggestion sans quitter Obsio ; l'équipe les traite dans la console. Décisions validées : un fil de messages par demande, avec pièces jointes des deux côtés (une capture peut montrer des réserves ou des plans : le client en est averti) ; priorité et responsable fixés par l'équipe seulement ; tout membre peut écrire, chacun ne voit que ses demandes, l'admin toutes celles de son organisation.

- [x] Page « Aide et support » (`/support`), liée dans le menu pour tous (barre latérale, volet « Plus » sur téléphone), collaborateurs compris et même avec une licence en lecture seule : type (un problème, une question, une suggestion), sujet, description ; la page d'où l'on vient (état du lien du menu), le navigateur (`User-Agent`, lu par l'API) et la taille de l'écran sont joints. Liste des demandes, la plus récemment active d'abord, avec leur état (nouvelle, en cours, résolue) et le repère « Nouvelle réponse » tant que l'auteur n'a pas ouvert une réponse de l'équipe. Une demande résolue dont la réponse a été lue sort de la liste et passe dans « Demandes résolues », section repliée sous la liste (rien n'est supprimé ; y répondre la rouvre). Chaque demande ouvre son fil (`/support/:id`) : la description en premier message, puis les échanges ; l'auteur, ou l'admin, y répond ; une demande résolue repasse en cours quand le client répond. Routes `GET/POST /api/support/tickets`, `GET /api/support/tickets/:id`, `POST /api/support/tickets/:id/messages` ; 20 demandes ou messages par heure et par organisation (`QUOTAS.support`).
- [x] Tables `support_ticket` et `support_message` cloisonnées par RLS, jamais supprimées par l'application (`DELETE` retiré à `app_user`, et `UPDATE` pour les messages), exportées et supprimées avec l'organisation (`ORGANISATION_TABLES`). La demande recopie la date et le côté (client ou équipe) de son dernier message, pour trier et repérer celles qui attendent une réponse.
- [x] Console, onglet « Support » : demandes de tous les clients (à traiter, résolues, toutes), nombre à traiter dans la barre ; « attend une réponse » quand le client a écrit en dernier ; fiche avec le fil, la réponse (et l'état après elle, en cours par défaut), le client, l'auteur (nom, rôle, e-mail), le contexte et l'état. Routes `GET /api/console/support`, `GET` et `PATCH /api/console/support/:organisationId/:id`, `POST /api/console/support/:organisationId/:id/messages`. Chaque réponse ou changement d'état est inscrit dans `console_audit`, sans le texte.
- [x] Notification sur le téléphone de l'auteur quand l'équipe répond (s'il a activé les notifications et est toujours membre) : « Obsio a répondu à votre demande », jamais le texte de la réponse (écran verrouillé) ; le toucher ouvre la demande, une notification par demande sur l'appareil. Les messages du client ne notifient pas l'équipe sur le téléphone (e-mail seulement).
- [x] Délais de réponse, d'après l'engagement des CGV (article 7) : une réponse est due avant la fin du 2e jour ouvré qui suit le premier message du client resté sans réponse (heure de Paris, hors week-ends et jours fériés de métropole, Pâques, Ascension et Pentecôte compris : `businessDeadline`, `@obsio/shared`). La demande garde le début de l'attente (`awaiting_since`, effacé par une réponse de l'équipe ou la résolution), la première réponse (`first_response_at`) et la résolution (`resolved_at`, effacée si elle est rouverte). Dans la console : échéance ou retard sur chaque demande, toujours sous la même forme (« Avant vendredi soir », « En retard depuis mardi »), vue « En retard », indicateurs sur 30 ou 90 jours (part des premières réponses dans l'engagement, médianes de la première réponse et de la résolution, demandes en retard), et section « Support en retard » dans « À surveiller ».
- [x] Recherche et filtres de la console : recherche dans les sujets et le texte de tous les messages (`GET /api/console/support?q=`, sans casse, `%` et `_` cherchés tels quels) ; vues « À traiter », « Attendent une réponse », « Résolues », « Toutes » ; filtres client, type, priorité, responsable (moi, personne, un membre) et période de réception (7, 30, 90 jours) ; filtres sur une seule rangée, avec le raccourci « À moi » (« Personne » et « Urgente » sont dans les listes de choix). Filtres dans l'adresse de la page (`?vue=…&q=…&client=…&type=…&priorite=…&suivi=…&periode=…`), pour partager une vue ; urgentes en tête, puis la plus récemment active.
- [x] Pièces jointes, côté client comme côté équipe : PNG, JPEG, WebP et PDF, 10 Mo au plus, 5 par message. Dépôt direct dans le stockage par lien signé (`POST /api/support/uploads`, `POST /api/console/support/:organisationId/uploads`), sous `organisations/<id>/support/` ; au moment d'envoyer le message, l'API vérifie que chaque fichier a été déposé pour cette organisation et jamais joint, que son contenu confirme son type, puis le passe à l'antivirus (infecté : supprimé, 422). Table `support_attachment` (RLS, ni modifiée ni supprimée). Images en vignettes, PDF téléchargés, par liens signés de 15 minutes. 60 dépôts par heure et par organisation (`QUOTAS.supportUploads`).
- [x] Priorité (basse, normale, urgente) et responsable (un membre de l'équipe, « Me la confier » en un clic), fixés par l'équipe dans la fiche et jamais montrés au client ; colonnes « Suivie par » et priorité dans la liste. Route `GET /api/console/staff` ; `PATCH /api/console/support/:organisationId/:id` change l'état, la priorité ou le responsable (un compte hors de l'équipe est refusé), inscrit dans `console_audit` (`support.modifiee`, avant → après).
- [x] E-mails : à chaque compte de l'équipe (`staff_member`) pour une nouvelle demande, et pour chaque message du client (au seul responsable si la demande en a un), sans leur contenu, avec le lien vers la fiche ; à l'auteur, avec le texte, à chaque message de l'équipe, s'il est encore membre de l'organisation ; au membre de l'équipe à qui une autre personne confie une demande.

## Risques et questions ouvertes

Le risque principal est l'accès à de vrais rapports : sans eux, l'extraction ne peut être ni construite ni évaluée.

| Risque | Conséquence | Parade |
| --- | --- | --- |
| Pas assez de rapports réels | Extraction optimisée sur un seul format | Solliciter anciens collègues et électriciens dès J0, sans rien vendre |
| Formats très variables selon l'organisme | Taux d'extraction insuffisant | Jeu de test multi-organismes, validation humaine systématique |
| Rapports scannés de mauvaise qualité | OCR dégradé | Mesurer en J1 ; service OCR dédié plus tard si besoin |
| Responsabilité en cas de réserve manquée | Litige client | Validation humaine obligatoire, mention dans les conditions générales |
| Concurrence des registres généralistes | Argument « on a déjà un outil » | Profondeur électrique, import automatique, boucle avec l'électricien |
| Temps disponible limité (M2, alternance) | Projet qui s'étire | Jalons courts et démontrables, périmètre MVP tenu |

**Questions ouvertes**

- Quel modèle Mistral pour l'extraction (taille, coût) ? À trancher sur le jeu de test.
- Une anomalie Q19 de priorité 3 (« à surveiller ») est-elle une réserve à lever, ou une simple information ? L'extraction la reprend dans tous les cas.
- Quel modèle de prix : par site, par bâtiment ou par nombre de réserves suivies ?
- Qui paie en priorité : l'entreprise utilisatrice ou l'entreprise d'électricité qui l'offre à ses clients ?
- Durée de conservation des rapports et des preuves après résiliation ? Proposé dans les CGV, à valider : trois mois en lecture seule avec export, puis suppression (rappel par e-mail 30 jours avant).
