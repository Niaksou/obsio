# Sous-traitants ultérieurs

Version 1.0, en vigueur au [DATE D'ENTRÉE EN VIGUEUR].

Pour fournir Obsio, [RAISON SOCIALE] fait appel aux prestataires suivants. Tout ajout ou remplacement est annoncé aux clients au moins 30 jours à l'avance (accord de sous-traitance, article 6).

| Prestataire | Rôle | Données concernées | Localisation |
| --- | --- | --- | --- |
| **OVH SAS** (Roubaix, France) | Hébergement du serveur, des données, des fichiers (stockage objet) et des sauvegardes hors du serveur | Toutes les données du service ; les sauvegardes y arrivent chiffrées, OVH ne peut pas les lire | France |
| **Mistral AI SAS** (Paris, France) | Lecture du texte des rapports (OCR) et extraction des réserves | Le rapport PDF déposé et son texte, au moment de l'analyse. Pas d'entraînement de modèles sur ces données | Union européenne |
| **Brevo / Sendinblue SAS** (Paris, France) | Envoi des e-mails (invitations, liens d'intervenant, relances, alertes) | Adresse e-mail et nom du destinataire, contenu de l'e-mail (nom de l'organisation, du site, liens) | Union européenne |
| **Better Stack s.r.o.** (Prague, République tchèque) | Centralisation des journaux techniques du serveur | Adresse IP, adresse e-mail saisie à la connexion, horodatage des requêtes | Union européenne |

## Services utilisés sans transmission de données personnelles

| Service | Rôle | Ce qui est transmis |
| --- | --- | --- |
| **Have I Been Pwned** | Refuser un mot de passe présent dans une fuite connue | Les 5 premiers caractères de l'empreinte du mot de passe : ni le mot de passe, ni l'adresse e-mail |

## Notifications sur le téléphone

Quand un utilisateur active les notifications sur son appareil, elles transitent par le service de notification de son navigateur ou de son système, choisi par l'appareil et non par Obsio :

| Service | Localisation |
| --- | --- |
| Apple Push Notification service (Apple Inc.) | États-Unis |
| Firebase Cloud Messaging (Google LLC) | États-Unis |
| Mozilla Push Service (Mozilla Corporation) | États-Unis |
| Windows Push Notification Services (Microsoft Corporation) | États-Unis |

Le contenu est chiffré de bout en bout pour l'appareil : ces services ne voient que l'appareil destinataire et l'heure. Le texte se limite au nom de l'organisation, au site et au nombre de réserves, ou à l'annonce d'une réponse du support, sans son contenu (accord de sous-traitance, article 7).
