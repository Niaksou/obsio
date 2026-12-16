# Registre des traitements

Document interne, jamais publié. À tenir à jour à chaque nouveau traitement, sous-traitant ou client. Mis à jour le [DATE].

Responsable : [RAISON SOCIALE], [ADRESSE DU SIÈGE], représentée par [DIRECTEUR DE LA PUBLICATION], contact@obsio.fr. Pas de délégué à la protection des données (non obligatoire : pas de suivi à grande échelle ni de données sensibles).

## Partie 1 : traitements en tant que sous-traitant (article 30.2)

**Responsables de traitement pour le compte desquels l'Éditeur agit** : les organisations clientes. Leur liste à jour, avec le contact de l'administrateur fondateur, est tenue dans la console Obsio (`/console`, onglet Clients).

| | |
| --- | --- |
| **Catégories de traitements** | Hébergement et traitement des données du service Obsio pour chaque client : comptes des utilisateurs, intervenants, rapports de vérification, réserves, plans, photos de preuve, commentaires, journal des actions, dossiers de preuves émis, abonnements aux notifications |
| **Sous-traitants ultérieurs** | OVH SAS (hébergement, sauvegardes), Mistral AI SAS (extraction), Brevo (e-mails), Better Stack s.r.o. (journaux) : voir `sous-traitants.md` |
| **Transferts hors UE** | Notifications sur le téléphone, via le service de l'appareil (Apple, Google, Mozilla, Microsoft, États-Unis) : contenu chiffré de bout en bout, texte limité au nom de l'organisation, au site et au nombre de réserves, ou à l'annonce d'une réponse du support ; cadre UE–États-Unis de protection des données |
| **Mesures de sécurité** | Annexe de `dpa.md` ; détail technique dans `docs/securite.md` et `docs/securite-documentation.md` |

## Partie 2 : traitements en tant que responsable (article 30.1)

| Traitement | Finalité | Personnes | Données | Destinataires | Durée | Sécurité |
| --- | --- | --- | --- | --- | --- | --- |
| Relation commerciale | Devis, contrats, facturation, support | Contacts des clients et prospects | Identité, fonction, coordonnées professionnelles, échanges, notes internes sur la relation, contrats et bons de commande signés, factures et leur suivi de paiement ; annonces envoyées aux admins des clients depuis la console (e-mail du destinataire, date, état de l'envoi), gardées comme preuve des préavis | Éditeur, expert-comptable | Contrat + 3 ans ; factures 10 ans ; gardés après la suppression de l'organisation du client, puis effacés à la main à l'échéance | Messagerie et poste de l'éditeur protégés ; registre de la console (`client_contact`, `client_contract`, `client_note`, `client_invoice`, `client_mailing`) réservé à l'équipe Obsio, ouverte par clé d'accès, chaque écriture au journal sans donnée personnelle ; bons de commande vérifiés par l'antivirus ; un interlocuteur est effacé à sa demande ; hors de l'export du produit, communiqué sur demande (droit d'accès) |
| Support dans l'application | Répondre aux demandes (problème, question, suggestion) envoyées depuis « Aide et support » | Utilisateurs des clients | Nom et e-mail de l'auteur, rôle, texte de la demande et des messages échangés, pièces jointes (captures d'écran, PDF), page consultée, navigateur, taille de l'écran | Éditeur (console), Brevo (e-mail de réponse) | Jusqu'à la suppression de l'organisation (`pnpm org:delete`) ; comprise dans son export | Tables `support_ticket`, `support_message` et `support_attachment` sous RLS, jamais supprimées par l'application ; pièces jointes vérifiées par l'antivirus ; console par clé d'accès ; l'e-mail d'alerte à l'équipe ne contient pas la demande |
| Sécurité du service | Journaux, détection des abus, limitation de débit | Utilisateurs, visiteurs | Adresse IP, e-mail saisi à la connexion, navigateur, horodatage | Éditeur, Better Stack | Quelques jours (rotation) | Accès réservé à l'éditeur |
| Vérification des dossiers | Page publique `/verifier` | Visiteurs | Adresse IP (limitation de débit), empreinte du fichier | Éditeur | Quelques minutes | Aucun stockage durable |
| Console de l'éditeur | Administration des clients et des licences | Équipe de l'éditeur | Identité, e-mail, journal des actions de la console | Éditeur | Durée de la fonction | Clé d'accès, verrouillage après 15 minutes |
| Mesure d'audience interne | Améliorer le service | — | Compteurs agrégés par type de page, sans donnée personnelle | Éditeur | — | — |

## Partie 3 : registre des demandes RGPD

Une ligne par demande (export, suppression, exercice de droits) et par restauration de sauvegarde, à tenir **hors du serveur** (voir `docs/deploiement.md`, « Après une restauration : supprimer à nouveau »).

| Date | Client ou personne | Demande | Action et ligne affichée par la commande | Date de réponse |
| --- | --- | --- | --- | --- |
| | | | | |
