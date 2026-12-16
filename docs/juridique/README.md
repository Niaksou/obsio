# Documents juridiques

Brouillons rédigés d'après le fonctionnement réel d'Obsio (`docs/SPEC.md`, `docs/securite-documentation.md`). **À faire relire par un juriste avant toute signature** (avocat, CCI, incubateur).

| Fichier | Document | Public |
| --- | --- | --- |
| `mentions-legales.md` | Mentions légales (LCEN) | Page publique `/mentions-legales` |
| `cgv.md` | Conditions générales de vente : le contrat avec l'organisation cliente | Page publique `/conditions` |
| `cgu.md` | Conditions générales d'utilisation : les règles pour chaque utilisateur | Page publique `/conditions`, acceptées à la première connexion |
| `dpa.md` | Accord de sous-traitance (article 28 du RGPD), annexe des CGV | Page publique `/conditions` |
| `confidentialite.md` | Politique de confidentialité | Page publique `/confidentialite` |
| `sous-traitants.md` | Liste des sous-traitants ultérieurs | Page publique `/sous-traitants` |
| `bon-de-commande.md` | Modèle de bon de commande, signé par chaque client | Envoyé en PDF au client |
| `registre-traitements.md` | Registre des traitements (article 30) | Interne, jamais publié |

## Acceptation (décidée le 24 novembre 2026)

- L'organisation cliente signe un **bon de commande** qui renvoie aux CGV, au DPA et à la liste des sous-traitants, dans leur version du jour.
- Chaque utilisateur coche « J'accepte les conditions générales d'utilisation » à sa première connexion ; l'application enregistre la date et la version. Une nouvelle version des CGU est redemandée à la connexion suivante.
- L'intervenant qui passe par un lien ne crée pas de compte : la page du lien affiche un renvoi aux CGU et à la politique de confidentialité.

## Emplacements à remplir à la création de l'entreprise

`[RAISON SOCIALE]`, `[FORME JURIDIQUE]` (par exemple « EI », « SASU au capital de … € »), `[ADRESSE DU SIÈGE]`, `[SIREN]`, `[RCS OU RNE]`, `[NUMÉRO DE TVA]` ou la mention de franchise, `[DIRECTEUR DE LA PUBLICATION]`, `[VILLE DU TRIBUNAL]`, `[DATE D'ENTRÉE EN VIGUEUR]`.

En micro-entreprise avec franchise de TVA, chaque facture porte « TVA non applicable, art. 293 B du CGI ».

## Règles proposées par défaut, à valider

Faute de règle métier décidée, ces valeurs sont écrites dans les textes ; chacune se change en un endroit.

1. **Durée du contrat** : un an, renouvelé par tacite reconduction, résiliable par l'une ou l'autre partie jusqu'à un mois avant l'échéance (`cgv.md`, article 4).
2. **Paiement** : facture à la commande puis à chaque période, payable à 30 jours ; pénalités de retard de trois fois le taux d'intérêt légal et indemnité forfaitaire de 40 € (obligatoires entre professionnels, `cgv.md`, article 6).
3. **Retard de paiement** : passage en lecture seule 15 jours après une mise en demeure restée sans effet (`cgv.md`, article 6).
4. **Fin du contrat** : accès en lecture seule et export pendant **3 mois**, puis suppression des données par l'éditeur, avec un e-mail de rappel 30 jours avant (`cgv.md`, article 12 ; répond à la question ouverte de la spec « durée de conservation après résiliation »).
5. **Suppression sur demande** : sous 30 jours (`dpa.md`, article 10).
6. **Notification d'une violation de données** au client : sous 48 heures après sa découverte (`dpa.md`, article 8).
7. **Nouveau sous-traitant** : annoncé 30 jours avant, le client peut s'y opposer en résiliant (`dpa.md`, article 6).
8. **Audit** : une fois par an, prévenu 30 jours avant, aux frais du client, d'abord sur documents (`dpa.md`, article 11).
9. **Support** : depuis la page « Aide et support » de l'application ou par e-mail à `contact@obsio.fr`, réponse visée sous 2 jours ouvrés ; aucun engagement de disponibilité chiffré avec pénalités (`cgv.md`, article 7).
10. **Modification des CGV** : annoncée 30 jours avant ; le client qui la refuse peut résilier sans frais (`cgv.md`, article 15).

## À vérifier avant publication

- **Mistral** : signer son accord de traitement (DPA) et confirmer, pour l'offre payante utilisée, l'absence d'entraînement sur les données et la durée de conservation des requêtes.
- **Brevo, Better Stack, OVH** : accepter leur DPA dans chaque console (souvent une case dans les paramètres du compte).
- **Serveur** : les pages ne doivent pas être publiées tant que le serveur est hors de l'UE (aujourd'hui au Canada) : les textes décrivent un hébergement en France.
- **Assurance** : une responsabilité civile professionnelle couvrant l'édition de logiciel est vivement conseillée, en complément du plafond de responsabilité.
