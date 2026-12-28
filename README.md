# dosimetrieRIV

Application web de calcul des durées de restriction de contact après Radiothérapie Interne Vectorisée (RIV), intégrant l'API RadIV / SFMN et des modèles Xplore téléchargeables.

## Architecture du dépôt et du site

Le dépôt sépare ce qui est **public** de ce qui est **privé** :

```
public/            → copié dans la racine web (front-end)
  index.html, pages, app.js, vendor/, downloads/, config.js (généré), robots.txt...
  api/index.php      façade publique : la SEULE partie PHP servie (≈ 25 lignes)
  api/.htaccess      réécrit /api/* vers index.php
  api/backend.php    (généré) emplacement du backend
core/              → copié dans backend/core/ (moteur de calcul partagé, privé ; voir core/README.md)
  src/ data/ VERSION  moteur (src/*.php), données (data/*.json), version ; tests/ et la documentation ne sont jamais déployés
demo/              application simple (API, page de saisie, installeur ; voir demo/README.md) ; seule demo/web/index.html et config.js
                   sont copiées dans backend/demo/web/ (onglet « Mini-site » de /auth) ; le reste n'est jamais déployé
backend/           → copié dans le dossier du backend (privé)
  .htaccess          « Require all denied » (toujours, même hors de la racine web)
  src/               code PHP (app.php, lib/*.php)
  assets/            ressources de l'administration (Leaflet, mesures.js, test-sfmn.*), servies par PHP derrière la session
  config/            runtime.env (généré, 600) et local.env (réglages locaux, jamais écrasé)
  data/              logs/ (mesures), var/ (sessions, version installée, sauvegarde, compteurs)
tests/             outillage de développement (jamais déployé)
docs/references/   articles scientifiques de référence (PDF) : dans le dépôt, jamais déployés ni publiés (voir leur README)
install.php, update.php   installation web (seule méthode) et mise à jour de secours (jamais publiés par une mise à jour)
```

- **Où est le backend ?** Par défaut dans la racine web, sous `backend/`, protégé ; il peut être placé ailleurs (de préférence **hors** de la racine web) avec le champ « Dossier du backend » d'`install.php` (ou `BACKEND_DIR` dans le fichier de configuration qu'il lit). La façade `api/index.php` le trouve dans cet ordre : variable d'environnement `RADIV_BACKEND`, fichier `api/backend.php` (généré par l'installation), puis `<racine web>/backend`. Déplacer le backend plus tard = déplacer le dossier et changer une ligne de `api/backend.php`.
- **Où sont les données ?** Dans `backend/data/` par défaut ; `DATA_DIR` (dans `config/runtime.env`) les place ailleurs (chemin absolu ou relatif au backend).
- **Le navigateur ne connaît aucun dossier** : `config.js` ne contient que des adresses (site, API).
- **Protection** (le backend peut être dans la racine web, donc plusieurs couches indépendantes) : `backend/.htaccess` refuse tout (recréé s'il manque) ; une règle en tête du `.htaccess` racine interdit l'adresse du backend ; chaque fichier PHP du backend refuse de s'exécuter hors de l'API ; l'installation **vérifie en HTTP, avant d'y écrire des secrets**, que le backend est illisible et s'interrompt sinon (demandant un dossier hors de la racine web) ; droits `600` sur les secrets, `750` sur `config/` et `data/`.

## Pages et fichiers frontend (`public/`)

| Fichier | Description |
|---|---|
| `/` (sans fichier) | **Page de garde**, écrite par `backend/src/lib/accueil.php` : « Je suis soignant » (calculateur, et liens vers ses langues actives) ou « Je suis patient ou proche » (fiches). |
| `/patient` (sans fichier) | **Choix de la fiche** (`accueil.php`) : la fiche générale d'abord (une tuile, deux liens : la fiche à lire et la vidéo), puis les fiches publiées, avec titre, sous-titre et vignette du champ `tile` de `fiches_data.php` (`public/img/tuile-*.webp`). |
| `/patient/video-consignes` (sans fichier) | **Vidéo « Comprendre les consignes »** (`accueil.php`, constantes `VIDEO…` : fichier, durée, date, texte lu affiché sous la vidéo et repris dans le JSON-LD `VideoObject`). Fichier : `downloads/video-consignes-radiv.mp4` (moins de 10 Mo, limite par fichier des mises à jour) ; image : `img/video-consignes.webp`. Les fiches publiées sont listées sous le lecteur. Rien n'est téléchargé avant la lecture. |
| `index.html` | Calculateur (`/calculateur`) : saisie dosimétrique, calcul des consignes, résultat interactif. |
| `print.html` | Version imprimable A4 du résultat (PDF, image, copie). |
| `xplore.html` | Page de téléchargement des modèles Xplore RIS (questionnaire QUDEM + insertion automatique). |
| `contact.html` | Formulaire de contact protégé par ALTCHA (anti-robots local), envoi email côté backend. |
| `img/*.webp` | Illustrations de la page `/patient` et des fiches (textes alternatifs : `IMAGES` dans `fiches.php`) (images WebP, dossier autorisé dans la liste blanche de l'installeur, de `update.php` et de `/auth` : `public/img/<nom-en-minuscules>.webp` uniquement). Générées par IA, retouchées (pas de valeur chiffrée, frise sans numéros de jour, pastilles « À limiter »), mentionnées dans les mentions légales. |
| `patient.html` | Fiche générale « Comprendre les consignes » (`/patient/comprendre-les-consignes` ; l'ancienne adresse `/informations` est redirigée en 301 vers `/patient`) : explications pour les patients et l'entourage (restriction de contact, contamination, origine des calculs). Indexable, servie par le backend (balises propres à l'adresse du site) ; le calculateur, destiné aux professionnels, renvoie vers `/patient` par un bandeau en haut de page. Fiches par radiopharmaceutique (`/patient/<produit>`) : publiées ou en **brouillon** (l'état est le champ `status` ; aujourd'hui les deux fiches de l'iode 131 (hyperthyroïdie, cancer de la thyroïde) et Pluvicto sont publiées, Lutathera reste en brouillon), non publiées (contenu dans `backend/src/lib/fiches_data.php`, rendu `fiches.php`), relues dans l'onglet **Fiches** de `/auth` (chaque fiche renvoie vers le calculateur, isotope présélectionné par `/calculateur?isotope=<code>` ; les anciens liens `/?isotope=<code>` sont redirigés : hyperthyroïdie → `iode131_benin`, cancer de la thyroïde → `iode131_0_fixation` ; les fiches ne donnent aucune durée ni consigne chiffrée) (aperçu avec bandeau « brouillon » et points à vérifier, jamais indexable). **Publication** = passer `status` à `'published'` dans `fiches_data.php` : la fiche est alors servie à `/patient/<produit>` (canonique, FAQ structurée, plan du site) et listée sur la page `/patient`. Testé par `test-fiches-publish.js`. |
| `mentions-legales.html` | Mentions légales (éditeur : Dr Jean Cyril Bourre, médecin nucléaire, hébergeur O2SWITCH), conditions générales d'utilisation (absence de garantie de justesse et de disponibilité, recours à l'intelligence artificielle : création du site, jamais les calculs) et protection des données (RGPD) : la section RGPD est générée depuis `GET /api/config` et `GET /api/public-config`, reste donc correcte sans édition manuelle si la configuration change. |
| `api-fonctionnement.html` | Documentation publique du contrat API ; les tableaux des isotopes et des scénarios sont lus en direct sur `GET /api/config` (rien à maintenir à la main). |
| `test-api.html` | Page de test manuel des endpoints API. |
| `config.js` | Configuration runtime (URLs API/site) générée par `install.php` (jamais écrasée par les mises à jour). |
| `vendor/` | Polices et bibliothèques d'impression hébergées sur le site (aucun CDN ; licences dans `vendor/LICENSES.txt`). |
| `downloads/` | Modèles Xplore à importer dans un RIS Xplore (voir `xplore.html`) et vidéo d'information des patients. |
| `robots.txt` | Autorise l'indexation des pages publiques (voir [Référencement](#référencement)). |

`install.php` ajoute dans `.htaccess` des raccourcis sans `.html` pour ces pages : `/legal`, `/contact`, `/print`, `/doc` (→ `api-fonctionnement.html`),
`/test-api`, `/xplore`. La consultation des mesures n'a plus de page statique : elle fait partie
de l'administration du site, derrière la connexion Google (voir [Administration](#administration-du-site-auth--connexion-google-mesures-mises-à-jour)).

`/tox` (et `/tox.html`, `/tox/<chemin>`) est **redirigé de façon permanente (301) vers `https://tox.radiv.fr/`**, le site `tox` étant devenu indépendant : `install.php` (et `update.php` pour un site déjà installé) place la règle en tête du `.htaccess`, avant toute ancienne règle `/tox`. Les pages `tox.html` et `.tox-complet.html` ne font plus partie du dépôt.

## Référencement

Pages indexables : la page de garde (`/`), le calculateur (`/calculateur`, `/en/`, `/de/`), le choix des fiches (`/patient`), les fiches (`/patient/…`) et les mentions légales (`/legal`). Toutes les autres portent `<meta name="robots" content="noindex, nofollow">`
(contact, impression, documentation de l'API, page de test, modèles Xplore) : cela bloque l'indexation même si un lien
externe pointait vers elles, et elles ne sont liées depuis aucune page publique.

- **Balises dépendant de l'adresse du site, rendues par le backend** : l'adresse du site n'étant connue qu'à l'installation, `index.html` et
  `mentions-legales.html` contiennent un repère `<!--SEO-HEAD-->` que `backend/src/lib/seo.php` remplace à la volée, d'après `SITE_PUBLIC_URL` : **adresse canonique
  absolue** (propre à chaque page), `og:url`, `og:site_name`, `og:image` / `twitter:image` (`/og-image.png`, 1200×630), **données structurées JSON-LD** (`WebSite`,
  `Person` (éditeur), `WebApplication` pour le calculateur avec `dateModified` = date de la version installée, `WebPage` pour les autres pages) et **nom du site dans
  `og:site_name`** dès le HTML (sans attendre le JavaScript). Réponses avec `ETag`, `Cache-Control: public, max-age=300` et `304`. Si l'adresse du site n'est pas configurée
  ou si le fichier manque, la page est servie telle quelle (aucune erreur visible).
- **Fiches patient** (`/patient/<fiche>`) : auteur et date du texte affichés en bas de page et repris dans le JSON-LD et le plan du site, image de partage du site. La date est le champ `updated` de
  `fiches_data.php` : à changer seulement quand le texte de la fiche change. Référencement : `MedicalWebPage` (maladie, public « Patient », date de relecture, images), fil d'Ariane, titres de 60 caractères au plus,
  illustrations dans le plan du site, liens entre les fiches (« Autres fiches d'information ») et depuis la page de garde.
- **Fiche générale : séries d'illustrations.** Les six illustrations de `/patient/comprendre-les-consignes` existent en plusieurs séries : `img/<nom>.webp` (homme), puis `-serie-2` (femme), `-serie-3` (homme) et `-serie-4` (femme).
  À chaque ouverture, le serveur tire la série 3 ou la série 4, à parts égales ; les deux premières sont en réserve, non affichées (poids 0 dans `SERIES`, `fiches.php`). Une seule série par page ; une série en réserve ou à laquelle il manque
  un fichier n'est ni affichée ni inscrite au plan du site. La page est servie en `private, no-cache`.
- **`sitemap.xml`** est servi par le backend (toutes les pages indexables, avec leur date de dernière modification) ; `install.php` en écrit aussi une version statique
  de repli.
- **`robots.txt`** : tout est autorisé sauf `/api/` (les deux adresses `/api/config` et `/api/public-config` restent lisibles, y compris avec `?lang=…` pour `/en/` et `/de/`, pour que les robots puissent afficher la
  page) et `/downloads/` (modèles XML ; la vidéo d'information reste autorisée). L'adresse de l'administration n'y figure volontairement pas : le fichier est public. La ligne `Sitemap:` est ajoutée à
  l'installation et conservée par les mises à jour.
- **Vitesse** : le `.htaccess` active la compression (`mod_deflate`) et le cache navigateur (`mod_expires` : polices 1 an, images 1 mois, scripts et styles 1 heure). Les pages HTML sont revalidées à chaque visite (`Cache-Control: no-cache`, bloc `# Pages HTML toujours revalidées v1`), et `app.js` est appelé avec une version (`app.js?v=…`, empreinte de son contenu : `node tests/check-asset-version.js --fix` après toute modification) pour qu'une mise à jour s'applique sans attendre l'expiration du cache.
  Les polices et bibliothèques sont hébergées par le site (aucune requête vers un tiers). Une adresse `www` ↔ sans `www` redirige vers l'adresse officielle
  (301) quand `SITE_PUBLIC_URL` commence par `www.`.
- **Activation** : ces règles sont des blocs du `.htaccess` racine (`# /seo …`, `# Compression et cache v1`) ajoutés par `install.php`. Sur un site déjà installé,
  **ouvrir l'onglet Site de `/auth`** ajoute les règles qui manquent pour l'accueil, `/calculateur`, `/patient` et `/en/` `/de/` (le reste du fichier n'est pas touché) ; **lancer `update.php` une fois**
  (réparation idempotente) ajoute tous les blocs, compression et cache compris. Sans eux, le site fonctionne comme avant (calculateur à l'adresse `/`, sans canonique absolue).
- **Passage à la page de garde** : tant que la règle `# /calculateur … v1` (`RewriteRule ^calculateur/?$ api/index.php [L]`) manque dans le `.htaccess`, le calculateur reste à l'adresse `/` et tous les liens y mènent ; la page de garde apparaît dès que la règle est ajoutée (`Accueil\ready()`). Les adresses de l'API ne changent pas.

**Important** : ces mécanismes agissent sur l'indexation *future*. Ils ne retirent pas une page déjà indexée : en cas de doute, vérifiez la Google Search Console du
domaine et demandez une suppression manuelle si nécessaire.

Vérifié par `tests/test-install.js` (canonique, Open Graph, JSON-LD, ETag/304, plan du site, robots, `noindex`) et `tests/test-admin-site.js` (réparation par `update.php`).

## Backend

| Fichier | Description |
|---|---|
| `public/api/index.php` | Façade publique de l'API : trouve le backend et lui passe la requête. |
| `backend/src/app.php` | Application de l'API PHP : routage HTTP, sécurité. |
| `core/` | Moteur de calcul partagé (mode « local ») : données JSON, formules, validation et tests (rien d'autre : ni API HTTP, ni page). Sans dépendance au reste du site, destiné à être transféré tel quel dans un dépôt indépendant (open source) ; installé dans `backend/core/`. |
| `demo/` | Application simple au-dessus du moteur : API HTTP (`api/`), page de saisie en un seul fichier HTML (`web/`), installeur autonome (`install-core.php`) et leurs tests. Hors du moteur et non publiée avec lui ; voir `demo/README.md`. |
| `backend/src/lib/*.php` | Configuration, état partagé, HTTP, journal des mesures, géoIP, proxy SFMN, contact/SMTP, administration `/auth`, mises à jour. |
| `update.php` | Mise à jour de secours autonome et idempotente (voir [Mise à jour de secours](#mise-à-jour-de-secours-updatephp)). |
| `install.php` | Première installation sans SSH (voir [Première installation](#première-installation-sans-ssh-installphp-ex-hébergement-mutualisé-ovh)). |
| `.env.example` | Modèle de configuration pour le déploiement. |
| `formules.txt` | Documentation interne des formules et méthodes de calcul. |

## API

### `GET /api/config`

Retourne les radiopharmaceutiques disponibles, l'isotope par défaut, les nombres de cures autorisés par isotope (`cure_options_by_isotope`) et **la saisie attendue pour chaque isotope** (`isotope_inputs`) : pour chacun, `dose_rate`, `benign_activity_mbq`, `benign_fixation_pct` et `user_period_days` valent `required` (à renseigner), `optional` ou `ignored` (inutile : une interface peut le masquer). Ces informations viennent du moteur (profil de calcul de l'isotope) : une interface qui les lit n'a pas à connaître les codes d'isotopes, et un isotope ajouté dans les données s'affiche correctement sans la modifier. Pendant une maintenance, le champ `maintenance` s'ajoute.

**Intitulés des isotopes propres à RadIV** : l'API reste celle du moteur (`label` est l'intitulé du moteur dans `/api/config` et dans les réponses de `/api/calculate`, rien n'y est ajouté). Les intitulés de RadIV vivent dans une surcouche du site (`backend/src/lib/isotope_labels.php`, tableau `LABELS`) et ne sont publiés que par `GET /api/public-config` (la configuration propre au site) : `isotope_labels` (code → intitulé de RadIV) et `isotope_order` (les codes dans l'ordre d'affichage : alphabétique sur l'intitulé affiché, nombres dans l'ordre numérique, donc Iode 131 à 0 %, 5 % puis 25 %, « Personnalisé » (`non_defini`) en dernier). Seules les pages de RadIV et la page « Info API » les utilisent ; le script Xplore et les intégrateurs ne voient aucun changement. Un isotope ajouté plus tard dans le moteur n'est pas dans `LABELS` : il s'affiche sous son intitulé du moteur.

**Champs de saisie décrits par le moteur** : `GET /api/config` renvoie aussi `fields`, la description (code, libellé, unité, type `number` ou `choice`, bornes, aide) des champs de saisie (débit de dose, activité, fixation, période, taille du patient ; `core/data/fields.json`, guide `core/data/FIELDS.md`), en plus de `isotope_inputs` qui dit, pour chaque isotope, quels champs sont obligatoires, facultatifs ou ignorés. La page d'accueil de RadIV construit seule les champs qu'elle ne connaît pas (avec leur libellé, leur unité et leur aide) et ne les affiche que pour les isotopes dont la règle de calcul les utilise : **ajouter dans le moteur une règle qui s'appuie sur un nouveau champ ne demande aucune modification de la page**. Les nouveaux champs sont aussi enregistrés dans le journal des mesures. Pour afficher un autre nom que celui du moteur, ajouter une ligne dans `backend/src/lib/field_labels.php` (tableau `LABELS`, où figure déjà le libellé de RadIV pour la taille du patient, publié par `/api/public-config`, clé `field_labels`). Ne sont pas concernés : le questionnaire du script Xplore (fichier XML à compléter à la main) et la page d'impression. Vérifié par `tests/test-radiv-fields.js` (nouvelle règle ajoutée dans un moteur de test, page d'accueil dans un vrai navigateur).

### Langues (paramètre `lang`, pages `/en/` et `/de/`, page imprimable en neuf langues)

Le français est la langue de référence : sans réglage, rien ne change. Le **calculateur** existe aussi en anglais (`/en/`) et en allemand (`/de/`), la **page imprimable** peut en plus s'imprimer dans une autre langue, choisie par des boutons de langue à côté de « Ouvrir la version imprimable » (petit drapeau et code de langue, nom de la langue dans la langue du site au survol ; pastille « ع » pour l'arabe ; la page s'ouvre directement dans cette langue : `/print?lang=xx` ; boutons affichés seulement quand la version imprimable est disponible, après un calcul) ou par le menu « Langue du document » de la page imprimable. Seuls les **textes destinés au patient** changent de langue (titre, résultat du calcul, avertissements, mention « la version française fait foi » et note sur l'harmonisation française des recommandations) : le **contexte** (boutons, liens, date, zone d'identité du patient, données saisies, références, période effective) reste dans la langue de la page d'origine (français, anglais ou allemand). Les libellés du résultat sont redemandés à l'API avec `lang`. Les pages patient (`/patient`), les mentions légales, le formulaire de contact et la documentation de l'API restent en français.

- **Activation** : onglet Site de `/auth`, carte « Langues » (une case « Calculateur » et une case « Page imprimable » par langue ; le français est toujours actif), état dans `data/var/languages.json` (`{"en":{"site":true,"print":true},"de":{"site":false,"print":true}}`). Tout est **désactivé par défaut** : une langue ne se publie qu'après relecture. Une langue désactivée n'apparaît plus (drapeaux, plan du site, `hreflang`), son adresse répond 404 et son `lang` est ignoré.
- **Adresses et référencement** : `/en/` et `/de/` (règle `# /langues … v1` du `.htaccess`, ajoutée par `install.php` et `update.php`, et par l'onglet Site de `/auth` si elle manque ; si le `.htaccess` n'est pas modifiable, le message le dit : `RewriteRule ^(en|de)/?$ api/index.php [L]` à ajouter à la main). Chaque version porte sa canonique, ses `hreflang` (dont `x-default`) et son JSON-LD ; le plan du site les liste avec leurs alternatives. Sélecteur de drapeaux en haut à droite du calculateur, qui conserve `?isotope=…`.
- **API** : `lang` (`fr`, `en`, `de` ; facultatif, `fr` par défaut, valeur inconnue ou langue désactivée ignorée) dans le corps de `POST /api/calculate` ou dans l'adresse de `GET /api/config`, `GET /api/public-config` et des erreurs. Seuls les **libellés** sont traduits (situations, conditions d'exposition avec décimales locales, intitulés, situation et remarque de l'isotope, noms et aides des champs, messages d'erreur du moteur et de l'API) ; **les codes, noms de paramètres, valeurs et références bibliographiques ne changent jamais**. La réponse porte `lang` seulement quand il a été demandé ; sans `lang`, elle est identique à celle du moteur. `GET /api/i18n?lang=xx` renvoie les textes de la page imprimable (404 pour `fr` ou une langue désactivée). `GET /api/public-config` annonce aussi `languages` (langues actives du calculateur et de la page imprimable).
- **Textes** : `backend/src/lib/i18n_data.php` est **généré** depuis le classeur de traductions (feuilles Site, Impression, Moteur, Compléments ; colonnes Français / English / Deutsch) par `python3 tests/i18n-from-xlsx.py classeur.xlsx` ; ne pas le modifier à la main. Les pages françaises ne sont pas modifiées : le serveur retrouve chaque texte français dans la page et le remplace par sa traduction (`backend/src/lib/i18n.php`), les textes dynamiques de `app.js` sont injectés dans la page. Ajouter une langue = une colonne dans le classeur, une ligne dans `I18n\ALL`. Un nouveau texte français dans une page doit être ajouté au classeur (test : `node tests/test-i18n.js`, navigateur : `node tests/test-browser-i18n.js`).
- **Langues d'impression seulement** : espagnol, italien, portugais, roumain, turc et arabe (`es`, `it`, `pt`, `ro`, `tr`, `ar`, constante `I18n\PRINT_ONLY`) n'existent que pour la **page imprimable** : pas de pages `/es/`, pas de drapeaux, pas de `hreflang` ni de plan du site ; la carte « Langues » ne propose pour elles que la case « Page imprimable ». Elles traduisent les libellés de la page imprimable, des situations, des traitements, des champs et des messages d'erreur (textes générés par `python3 tests/i18n-from-xlsx.py principal.xlsx impression_langues.xlsx`, le second classeur ajoutant ces langues aux clés existantes). L'arabe s'affiche de droite à gauche (`dir="rtl"`), avec la police Noto Sans Arabic hébergée (`vendor/fonts-arabic.css`, `vendor/fonts/noto-sans-arabic-*.woff2`, licence OFL dans `vendor/LICENSES.txt`) ; chiffres occidentaux, unités et codes en caractères latins, isolats bidirectionnels autour des valeurs chiffrées. Ces traductions sont à faire relire par un locuteur natif avant activation.
- **Situation personnalisée** : sur la page imprimable, la ligne du scénario saisi par le médecin s'appelle « Situation personnalisée » et n'apparaît que si ce scénario est rempli. L'API et le calculateur français gardent le libellé du moteur, « Scénario utilisateur ».
- **Statistiques** : changer la langue du document sur la page imprimable refait un calcul (même saisie) : il s'ajoute au journal des mesures.

### `POST /api/calculate`

Calcule les durées de restriction recommandées.

Payload JSON :

```json
{
  "isotope_code": "iode131_25_fixation",
  "dose_rate": 20,
  "patient_size_cm": 160,
  "user_period_days": null,
  "user_hours_1": null,
  "user_distance_1": null,
  "user_hours_2": null,
  "user_limit": null,
  "benign_activity_mbq": null,
  "benign_fixation_pct": null,
  "cure_count": 1,
  "provider": "MonRIS 2.1"
}
```

- Les champs absents sont traités comme `null`.
- Un ancien paramètre `calculation_mode` (quelle que soit sa valeur) est **ignoré sans erreur** : l'API ne propose qu'un calcul, et la réponse ne contient plus ce champ.
- Pour `iode131_benin` : `benign_activity_mbq` et `benign_fixation_pct` sont obligatoires ; `dose_rate` est ignoré.
- Pour `non_defini` : `user_period_days` est obligatoire (> 0). Sur la page du site, ce champ n'est proposé (sous la taille du patient, comme l'activité de l'iode bénin) que pour « Personnalisé », placé en fin de liste ; l'API, elle, accepte `user_period_days` pour tout isotope.
- `provider` : optionnel, **origine de la requête** (nom du logiciel ou du service qui appelle l'API, ex. `MonRIS 2.1`). Réduit à 64 caractères (lettres, chiffres, espace et `. _ : / @ + ( ) -`), retiré du calcul, il est enregistré dans le journal des mesures (champ `provider`, absent si non déclaré), affiché dans la colonne « Origine » de l'onglet Mesures de `/auth` (recherchable) et exporté en CSV. Les requêtes du site envoient le nom du site (`radiv.fr`). C'est une simple déclaration de l'appelant, non vérifiée : à ne pas utiliser pour une décision de sécurité.
- `cure_count` : optionnel (défaut `1`). Pris en compte pour `radium223`, `psma_177lu`, `lutetium177_net`.

En mode `local`, l'arrondi des durées de restriction (en jours) dépend de `RESTRICTION_ROUNDING_MODE` :
`round` (défaut, arrondit au jour le plus proche — légèrement plus protecteur) ou `floor`
(troncature, reproduit exactement les valeurs de l'outil SFMN de référence — vérifié sur les
7 scénarios avec Radium-223, 100 µSv/h, 150 cm).

`SFMN_CALCULATOR_URL` est l'adresse de l'outil en ligne de la SFMN : proposée en lien (« accéder à l'outil de la SFMN ») dans l'en-tête de l'accueil (avec la mention d'indépendance du site), sur la page « version explicative » et sur la page de maintenance ; **plus sur la version imprimable** (elle ne porte que le document remis au patient) ; elle est lue à chaud dans `config/runtime.env` (rendue côté serveur pour l'accueil et les mentions légales, par `/api/public-config` pour les autres pages ; le fichier HTML porte une adresse de repli). Elle sert aussi à la seule page de test de l'administration (voir plus bas) : l'interrogation de cet outil n'est **pas** accessible par l'API publique, qui ne calcule qu'avec le moteur (`core/`).

**Scénarios** : les lignes de résultat (`rows`, `recommendations_days`) correspondent aux scénarios déclarés dans `core/data/scenarios.json` (guide : `core/data/SCENARIOS.md`). Ajouter un scénario dans ce fichier ajoute automatiquement une ligne au tableau de la page d'accueil, à la version imprimable et aux consignes patient (consigne générique) ; le modèle Xplore l'ajoute aussi (consigne générique avec le libellé annoncé). Le moteur ne se limite donc pas à 7 lignes : les interfaces doivent afficher toutes les lignes reçues.

### Exemple de réponse

```json
{
  "ok": true,
  "selected": { "api_code": "iode131_25_fixation", "label": "Iode-131-25%-fixation" },
  "cure_count": 1,
  "cure_count_allowed": [1],
  "computed_dose_rate": 20,
  "effective_days": 0.66,
  "effective_hours": 16,
  "errors": [],
  "recommendations_days": {
    "conjoint_plus_60": 0,
    "conjoint_moins_60": 0,
    "conjointe_enceinte": 0,
    "transport_commun": 0,
    "enfant_moins_3_ans": 0,
    "enfant_3_11_ans": 0,
    "collegues_travail": 0,
    "scenario_utilisateur": null
  }
}
```

**Recommandation d'intégration** : identifier un scénario par son `audience_code` (ou sa clé dans `recommendations_days`), **jamais par le texte** de `label` ou de `condition` de `rows`. Ces textes sont destinés à l'affichage et peuvent être reformulés d'une version à l'autre sans changer le sens ni les valeurs ; les codes et les noms de champs, eux, sont stables.

En cas d'erreur : `ok: false` + `error.code`, `error.message`, `error.reason`, `error.expected_payload`.

## Formulaire de contact

- Page : `contact.html`
- `GET /api/public-config` : retourne les réglages d'affichage (nom du site, copyright, date de mise à jour, niveau de journalisation…), dont `core_version` : la version du moteur de calcul (`core/VERSION`) réellement actif, affichée discrètement en bas de la page d'accueil (« Moteur de calcul v2.3.0 »). Elle suit l'épinglage éventuel d'un moteur depuis `/auth/moteur`
- `GET /api/captcha` : remet au navigateur un défi ALTCHA signé (preuve de travail, sans cookie ni service tiers).
- `POST /api/contact` : envoi email côté backend (destinataire non exposé au frontend)

Variables `.env` requises :

```
SMTP_HOST
SMTP_PORT
SMTP_SECURE
SMTP_USER
SMTP_PASS
SMTP_FROM
CONTACT_DEST
```

## Journalisation des mesures

Chaque appel `POST /api/calculate` est loggé dans `backend/data/logs/measurements-AAAA-MM.jsonl` (un
fichier par mois) : `timestamp`, `ip`, `input`, `result`. Le découpage mensuel
et la lecture en flux évitent de bloquer le serveur le temps de charger un historique
qui grossit sans limite. Un ancien `measurements.jsonl` (avant ce découpage) est
scindé automatiquement en fichiers mensuels, puis archivé en `.migrated`.
Chaque fichier mensuel est en plus limité par `LOGS_MAX_BYTES` (défaut 50 Mo) : au-delà,
il est basculé en `.1` avant de reprendre à zéro.

`MEASUREMENT_LOGGING_LEVEL` contrôle ce qui est écrit (minimisation RGPD) : `none` (rien),
`user` (horodatage + IP + géolocalisation uniquement, pas les données du calcul), `full`
(défaut, comportement ci-dessus). `LOGS_RETENTION_MONTHS` purge automatiquement (au plus
une fois par jour, déclenchée par une requête) les fichiers mensuels plus vieux que N mois ; vide par
défaut = 12 mois ; `0` = rétention illimitée.

Ces deux réglages sont reflétés automatiquement sur `mentions-legales.html` (via
`GET /api/public-config`) : la section protection des données décrit toujours l'état réel
de la configuration, sans édition manuelle à chaque changement de `.env`.

**Affichages des pages (« Informations patient »)** : l'onglet Mesures a deux vues, **Calculs (soignants)** et **Informations patient** (`?view=patient`). La seconde compte les affichages de la liste des fiches et de chaque fiche, les arrivées depuis un moteur de recherche et les passages de robots, par jour ou par mois (`backend/src/lib/pageviews.php`). Le comptage est **anonyme** : seuls des totaux par jour et par page sont écrits dans `data/var/pages-AAAA-MM.json`, sans adresse IP, cookie ni information sur le visiteur (mentions légales à jour) ; il ne dépend pas de `MEASUREMENT_LOGGING_LEVEL` et n'est pas purgé. Une page relue depuis le cache du navigateur (5 minutes) n'est pas comptée. Les **lectures de la vidéo** (lancée, moitié regardée, 90 % regardés, sans les passages sautés) sont comptées de la même façon : la page de la vidéo les envoie à `POST /api/video-vue` (même site exigé, 30 par minute et par adresse, réponse 204). Testé par `test-admin-login.js`.

**Consultation** : réservée à l'administration du site, derrière la connexion Google de la page
`/auth` (onglet « Mesures », voir [Administration](#administration-du-site-auth--connexion-google-mesures-mises-à-jour)).
Il n'existe aucune route d'API publique ni jeton pour lire les mesures.
`ADMIN_MEASUREMENTS_ENABLED=false` désactive entièrement cet onglet.

## Modèles Xplore RIS

Le dossier `downloads/` contient deux modèles prêts à importer dans Xplore :

| Fichier | Type | Description |
|---|---|---|
| `MN_Radiopro_APIRADIV_generique.xml` | QUDEM | Questionnaire de saisie dosimétrique avec bouton RadIV intégré. |
| `MN_Consignes-radioprotection_RadIV.xml` | INSER | Insertion automatique générant la fiche consignes patient. |

Voir `xplore.html` pour les instructions d'installation et les points d'adaptation par centre.

Le modèle générique **reprend automatiquement** de `GET /api/config` la liste des radiopharmaceutiques, les nombres de cures autorisés et la saisie attendue (débit de dose, ou activité et fixation) : un isotope ajouté dans le moteur apparaît et se saisit correctement sans modifier le modèle. Si RadIV est injoignable, le script retombe sur ses règles intégrées (isotopes historiques). Les isotopes qui exigent une période effective (« Personnalisé ») sont écartés, le modèle n'ayant pas de champ pour la saisir. Test : `node tests/test-xplore.js` (le script est exécuté avec un faux `Tools` branché sur le moteur).

## Lancement local

Depuis la racine du dépôt (sert aussi les pages statiques) :

```bash
php -S 127.0.0.1:8081 -t public tests/dev-router.php
```

## Installation et mises à jour

- **Installation** : uniquement par la page web `install.php` (voir [Première installation](#première-installation-sans-ssh-installphp-ex-hébergement-mutualisé-ovh)), sans SSH ni `git`.
- **Mises à jour courantes** : depuis la page d'administration `/auth` (voir [Administration](#administration-du-site-auth--connexion-google-mesures-mises-à-jour)), avec sauvegarde, contrôle de fonctionnement et retour arrière.
- **Secours** : `update.php`, à copier dans la racine web si `/auth` est inutilisable (voir [Mise à jour de secours](#mise-à-jour-de-secours-updatephp)).

## Façade et backend PHP

Backend PHP : routes `/health`, `/api/config`, `/api/public-config`, `/api/calculate`, `/api/contact`.
Aucun `.php` n'apparaît dans les URLs : les appelants externes (notamment le questionnaire
RIS Xplore) utilisent `/api/...` tel quel.

PHP s'exécute par requête sous Apache : déployer = copier des fichiers, aucun process à
relancer ni à surveiller.

| Fichier | Rôle |
|---|---|
| `public/api/index.php` | Façade publique (la seule partie PHP servie) : localise le backend. |
| `public/api/.htaccess` | Réécrit tout `/api/*` vers la façade. |
| `backend/src/app.php` | Routage et sécurité de l'API. |
| `core/src/*.php`, `core/data/*.json` | Moteur de calcul (formules, validation, données). |
| `backend/src/lib/*.php` | Config, état partagé (rate-limit, cache géoIP), HTTP, journal des mesures, géoIP, SFMN, contact/SMTP, accès admin. |
| `tests/` | Outillage de développement (jamais déployé) : tests, faux services (Google, GitHub, SMTP), routeur de dev. |

### Prérequis hébergement

- **PHP ≥ 8.0** choisi pour le site dans cPanel (Sélecteur PHP), extensions `curl`, `mbstring`, `json`, `openssl` (activées par défaut sur o2switch).
- `APCu` est **optionnel** : s'il est présent il porte le rate-limit par IP et le cache géoIP ; sinon ils sont stockés dans `backend/data/var/` (fichiers JSON verrouillés). `RATE_LIMIT_BACKEND=auto|apcu|file` force le choix. Sous LiteSpeed/LSAPI la mémoire APCu n'est pas forcément partagée entre processus : en cas de doute, `RATE_LIMIT_BACKEND=file` est le choix sûr.
- Vérifier APCu : cPanel → Sélecteur PHP → Extensions, ou `php -m | grep apcu`.

### Configuration

Variables documentées dans `.env.example`. Le backend lit `config/runtime.env`
(généré par `install.php`) puis `config/local.env` (réglages purement locaux, jamais
écrasé) ; une variable déjà définie dans l'environnement du serveur l'emporte. Ces fichiers sont relus à
chaque requête : toute modification est immédiate. `RATE_LIMIT_BACKEND` choisit le stockage du rate-limit,
`DATA_DIR` l'emplacement des données.

### Première installation sans SSH (`install.php`, ex. hébergement mutualisé OVH)

Quand l'hébergement n'offre ni SSH ni `git` (cas de l'offre gratuite incluse avec un nom de domaine chez OVH), le site s'installe avec **un seul fichier** envoyé par FTP :

1. Générez une clé secrète (`openssl rand -hex 24`) et collez-la dans `install.php`, à la place de `CHANGEZ-MOI` (`const INSTALL_KEY`). Sans clé d'au moins 24 caractères, la page refuse tout.
2. Envoyez **uniquement** `install.php` à la racine web (dossier `www/` chez OVH) puis ouvrez `https://<votre-domaine>/install.php`. HTTPS est exigé (secrets saisis dans la page).
3. Saisissez la clé, la page **vérifie l'hébergement** (PHP ≥ 8.0, extensions cURL / zip / mbstring / OpenSSL, droits d'écriture, accès à GitHub, espace disque, `mod_rewrite` si détectable) et bloque l'installation si un point critique échoue.
4. Renseignez le formulaire : dépôt et version à installer (un **tag validé** de préférence), **jeton d'accès GitHub** (lecture seule, jamais enregistré), adresse du site, connexion Google (identifiant, secret, adresses autorisées), formulaire de contact (SMTP), options (arrondi, journalisation, conservation, taille des journaux, mode SFMN). **Ou, plus simple : fournissez un fichier de configuration** (modèle : `.env.example`) (voir ci-dessous), la page ne demande alors plus que la version, le jeton et ce qui manque dans le fichier. Le champ **Dossier du backend** (vide = `backend` dans la racine web ; sinon relatif, absolu ou `~/…`, de préférence hors de la racine web) place le code, la configuration et les données.
5. La page télécharge l'archive du commit exact, la valide **avant la moindre écriture** (mêmes contrôles que les mises à jour : chemins, liens symboliques, tailles, liste blanche, syntaxe PHP, version capable de se mettre à jour), sauvegarde ce qui existait (ex. page d'attente de l'hébergeur), installe (`public/` dans la racine web, `backend/` dans le dossier du backend), génère `config.js`, `sitemap.xml`, `api/backend.php`, `config/runtime.env` (600), complète le `.htaccess` **sans toucher à ses règles existantes**, **vérifie en HTTP, avant d'y écrire des secrets, que le backend n'est pas lisible depuis le web** (sinon tout est annulé et la page demande un dossier hors de la racine web), puis contrôle `/api/config`, `/health` et `/auth`. **Au moindre échec pendant l'écriture, tout est remis dans l'état précédent.**
6. Elle se **supprime** (`install.php` n'est jamais publié par une mise à jour) et pose un verrou ; si la suppression automatique est impossible, supprimez-le par FTP (il est déjà inactif). Si un contrôle final échoue (réécriture d'URL absente...), le fichier est conservé et la page peut être relancée.

**Installer à partir d'un fichier de configuration (`.env` ou ancien `runtime.env`)** : `install.php` lit un fichier au même format que `.env.example`. Il le cherche, dans l'ordre : à l'emplacement de la constante `ENV_FILE` en tête de `install.php` (par défaut `../.env`, le dossier **parent** du site : chez OVH, au-dessus de `www/`, donc **non accessible depuis le web** ; chemin absolu ou `~/…` acceptés, `''` désactive cet emplacement), puis `.env` et `.runtime.env` **dans la racine du site**. Ce dernier cas permet de **réinstaller sur un site existant en copiant simplement son ancien `config/runtime.env` (ou `.runtime.env`) dans la racine** : il sert de `.env`, et il est supprimé à la fin de l'installation puisqu'il se trouvait dans le dossier public. Quand le fichier est trouvé, la page affiche la configuration lue (secrets masqués, jamais renvoyés au navigateur), puis ne demande que **la version** (préremplie par `GIT_BRANCH`), **le jeton** et, au besoin, **le dossier du backend**. **Ce qui manque ou est invalide dans le fichier est demandé à ce moment-là** (par groupe : site, connexion Google, SMTP, options) ; les valeurs saisies remplacent seulement celles qui manquaient, un secret laissé vide reste celui du fichier, et le navigateur ne peut jamais modifier ce que le fichier renseigne correctement. Les variables reconnues : celles de `.env.example` (`SITE_PUBLIC_URL`, `GOOGLE_*`, `ADMIN_GOOGLE_EMAILS`, `ADMIN_UPDATE_ENABLED`, `SMTP_*`, `CONTACT_DEST`, `RECAPTCHA_*`, `SFMN_*`, `RESTRICTION_ROUNDING_MODE`, `MEASUREMENT_LOGGING_LEVEL`, `LOGS_*`, `CALCULATE_RATE_LIMIT`, `TRUSTED_PROXIES`, `SITE_NAME`, `COPYRIGHT_OWNER`, `DATA_DIR`, `BACKEND_DIR`...), et le dépôt vient de `UPDATE_GITHUB_REPO` ou de `GIT_REPO`. Le fichier lu n'est jamais modifié, sauf s'il se trouvait dans le dossier public (supprimé après l'installation).

Le jeton peut être saisi dans la page, ou mis dans ce `.env` pour ne plus rien taper : `UPDATE_GITHUB_TOKEN` (reporté dans `config/runtime.env`, 600, pour que `/auth` ne le redemande pas) ou `GIT_TOKEN` (utilisé pour l'installation seulement, non reporté ; `/auth` en demandera un). Un jeton du `.env` refusé par GitHub est ignoré et la page en redemande un. **Ne mettez jamais le jeton dans `install.php` lui-même** : ce fichier est servi par le site, et un échec de sa suppression le laisserait en ligne.

Ensuite : déclarez dans Google Cloud l'URI de redirection `https://<votre-domaine>/auth/callback`, connectez-vous sur `/auth` ; les mises à jour suivantes se font depuis cette page. Au plus 10 clés incorrectes par heure et par adresse. Écrit en PHP 7.0 pour afficher un message clair, plutôt qu'une erreur blanche, sur un hébergement resté en PHP ancien. Si l'extension `zip` ou les connexions sortantes manquent, la page l'indique : installez alors les fichiers par FTP (voir le dépôt : `public/` dans la racine web, `backend/` dans le dossier du backend).

Vérification : `tests/test-install.js` (140 contrôles sur un Apache vierge : clé absente/courte/fausse/limitée, lecture du `.env` (emplacements parent / public / `~/` / absolu, jetons valides ou périmés, `.env` invalide, secrets jamais renvoyés), diagnostic, 15 saisies invalides, jeton refusé, 6 archives piégées, retour arrière complet sur échec d'écriture, fichiers préexistants de l'hébergeur conservés ou restaurés, version qui ne démarre pas, installation réussie, jeton jamais écrit, listes blanches).

### Mise à jour de secours (`update.php`)

Pour mettre le site à jour ou le **réparer** quand `/auth` est inutilisable (connexion Google indisponible, code du site endommagé ou incomplet...) :
1. Remplacez la clé `UPDATE_KEY` en tête de `update.php` par une valeur secrète d'au moins 24 caractères.
2. Envoyez le fichier seul à la racine web (FTP) et ouvrez `https://<votre-domaine>/update.php` (HTTPS exigé).
3. Saisissez la clé et la version voulue (tag, branche ou commit, préremplie avec la version installée) ; un jeton d'accès n'est demandé que si celui de `config/runtime.env` manque ou n'est plus accepté par GitHub, et n'est jamais conservé.

**Autonome** : le script ne dépend d'aucun code du site installé ; il retrouve le backend comme la façade (variable `RADIV_BACKEND`, `api/backend.php`, `<racine>/backend`) et lit seulement `config/runtime.env` (dépôt, adresse du site, jeton éventuel). Il télécharge la version, la valide **avant toute écriture** (chemins, liens symboliques, tailles, liste blanche, syntaxe PHP), sauvegarde ce qu'il remplace dans le même format que `/auth` (le retour arrière manuel y reste possible), remplace les fichiers (backend d'abord, façade en dernier), **répare ce qui manque** (`.htaccess` du backend et des dossiers de données, `api/backend.php`, blocs du `.htaccess` racine, `config.js`, `sitemap.xml`, ligne `Sitemap` de `robots.txt` — sans jamais écraser l'existant), contrôle que l'API répond et **revient en arrière automatiquement** sinon. La configuration (`config/`) et les données (`data/`) ne sont jamais touchées.

**Migration de l'ancienne structure** : si le site est encore dans l'ancienne disposition (tout dans `api/` : `api/.runtime.env`, `api/lib/`, `api/logs/`, `api/var/` — l'ancienne page `/auth` refuse alors la nouvelle version avec « Version cible incomplète ou trop ancienne »), `update.php` la détecte, l'annonce, puis **déplace** (renomme, sans copie) `api/.runtime.env` → `backend/config/runtime.env`, `api/.env` → `backend/config/local.env`, `api/logs/` → `backend/data/logs/` et `api/var/` → `backend/data/var/` (configuration, journaux et sessions conservés), installe la nouvelle version, crée `api/backend.php`, complète le `.htaccess`, vérifie l'API puis supprime l'ancien code d'`api/` (`lib/`, `assets/`, `calculation.php`). Tout est validé avant le premier déplacement ; en cas d'échec ou si l'API ne répond pas, déplacements et fichiers sont **rétablis** (ancienne structure intacte). L'ancienne sauvegarde de `/auth` (autre format) n'est plus utilisable après une migration réussie.

**Redistribution des dossiers (`BACKEND_DIR`, `DATA_DIR`)** : `config/runtime.env` porte l'emplacement voulu du backend et des données. Pour déplacer le backend (par exemple hors de la racine web), modifiez la ligne `BACKEND_DIR="..."` de ce fichier (chemin absolu, `~/...` ou relatif à la racine du site ; non défini = emplacement actuel), puis lancez `update.php` : il **déplace** le dossier (renommage ou, entre deux volumes, copie vérifiée dont l'original n'est supprimé qu'après le succès de tout), met à jour `api/backend.php`, complète le `.htaccess`, installe la version et contrôle l'API. Il en va de même pour `DATA_DIR` (journaux, sessions, sauvegarde), mémorisé dans `config/.data-dir`. Le nouvel emplacement doit être inexistant ou vide et ne pas être imbriqué dans l'ancien ; rien n'est jamais supprimé, et en cas d'échec (ou d'API muette) tout est remis à sa place.

**Fichier `runtime.env` lisible** : s'il date d'un ancien format, `update.php` le réécrit une fois avec des sections, un commentaire par réglage et les valeurs conservées (réglages inconnus regroupés en fin de fichier ; droits 600 ; ancienne version gardée dans `config/runtime.env.bak`). `install.php` produit le même format.

**Idempotent** : le relancer avec la version déjà installée réinstalle les mêmes fichiers et redonne exactement le même état (c'est une réparation) ; la sauvegarde de la version précédente (retour arrière de `/auth`) est alors conservée. Après un succès le fichier **se supprime** ; en cas d'échec il est conservé pour un nouvel essai (supprimez-le par FTP si vous y renoncez). Au plus 10 clés incorrectes par heure et par adresse. Écrit en PHP 7.0 pour afficher un message clair sur un hébergement resté en PHP ancien. Ses fonctions communes avec `install.php` sont des copies identiques (vérifiées par `tests/check-shared-code.js`, de même que les listes blanches). Vérifié par `tests/test-admin-site.js` (migration, déplacement du backend et des données, remise en forme de `runtime.env`, clé, jeton, archives piégées, retour arrière automatique, idempotence, réparation d'un site endommagé, jeton de la configuration).

**Configuration lue** : la page `/auth` affiche une zone qui compare `config/runtime.env` à ce que chaque fonctionnalité exige (adresse du site, connexion Google, formulaire de contact, SFMN) : « complet », ou la liste des **champs manquants** avec la conséquence (ex. « envoi des messages refusé »). Un volet replié liste les réglages facultatifs non définis (valeur par défaut utilisée). Aucune valeur n'est affichée, seulement les noms.

#### Onglet « Fournisseurs » : clés d'API (obligatoires si l'administrateur l'exige)

Tout appel **extérieur** à `POST /api/calculate` (logiciel de RIS, script Xplore, service tiers...) doit présenter une **clé d'API** propre à son fournisseur (c'est ce que la documentation destinée aux intégrateurs annonce), dans l'en-tête `X-API-Key: rdv_xxxxxxxx_…` (ou `Authorization: Bearer …`), jamais dans l'adresse. Sans clé, **quand le serveur applique l'obligation** (voir « Application de l'obligation ») : `401` `API_KEY_REQUIRED` ; clé invalide, expirée, révoquée ou fournisseur suspendu : `401` `API_KEY_INVALID` (même message dans tous les cas, la raison précise n'est qu'inscrite au journal d'erreurs). `GET /api/config` et `/health` restent publics. Les **pages du site** (navigateur sur le site lui-même, en-tête `Origin` du site) en sont dispensées : un site web ne peut pas garder de secret. Cette dispense n'est donc pas une preuve d'identité (un script peut écrire cet en-tête) : elle laisse le site fonctionner, sous le plafond habituel par adresse IP.

- **Créer et gérer** : onglet **Fournisseurs** de `/auth` (connexion Google récente exigée, comme pour les mises à jour). Un fournisseur a un identifiant (minuscules, chiffres, `-`, `_`), un nom, un plafond de requêtes par minute (défaut `PROVIDER_RATE_LIMIT`, 300) et une ou plusieurs clés ; chaque clé peut avoir une durée de validité. **La clé n'est affichée qu'une fois**, à sa création : seule son empreinte SHA-256 est conservée (`config/providers.json`, droits 600, jamais écrasé par une mise à jour). Révoquer une clé ou suspendre un fournisseur est immédiat. Rotation : générer la nouvelle clé, la déployer, puis révoquer l'ancienne.
- **Identification** : les mesures portent `provider_id` (fournisseur identifié par sa clé, ou nom du site pour ses propres pages) et, à part, le `provider` que l'appelant déclare (nom et version de son logiciel) ; l'onglet Mesures les affiche dans « Origine » et l'export CSV a les colonnes `provider_id` et `provider`.
- **Protection** : comparaison à temps constant ; toutes les limites par adresse IP du site comptent une IPv6 par bloc /64 (un abonné en possède un entier) ; 20 clés refusées par minute et par adresse IP au plus (puis `429`) ; plafond propre à chaque fournisseur (`429`).
- **Application de l'obligation (désactivée pour le moment)** : la documentation (`api-fonctionnement.html`, `xplore.html`, script Xplore) présente la clé comme obligatoire si l'administrateur l'exige (en bas de la page d'API), et le serveur ne la fait respecter que lorsque l'administrateur l'active. Tant qu'elle n'est pas activée, les appels extérieurs **sans clé sont acceptés** (une clé valide reste reconnue et identifie son fournisseur ; une clé invalide est toujours refusée). L'activer ou la désactiver se fait par le bouton **« Rendre la clé obligatoire / facultative »** de l'onglet Fournisseurs (effet immédiat, sans fichier à modifier) ; à défaut de ce choix, la variable `API_KEY_REQUIRED` de `config/runtime.env` s'applique (`false` par défaut). Le choix de l'administration est enregistré dans `config/providers.json` et l'emporte sur la variable ; la zone « Configuration lue » de `/auth` indique l'état. Conseil : distribuer d'abord les clés, vérifier dans les mesures (colonne « Origine ») que chaque intégration est identifiée, puis activer l'obligation.
- **Script Xplore** : dans `downloads/MN_Radiopro_APIRADIV_generique.xml`, la clé se renseigne **tout en haut du script** du questionnaire, ligne `var RADIV_API_KEY = "";` (la page `/xplore.html` le rappelle) ; le script l'envoie dans `X-API-Key` et affiche un message explicite si elle est refusée. Ne pas diffuser une copie du modèle qui contient la clé.

Vérifié par `tests/test-admin-site.js` (création, clé affichée une fois, empreinte seule dans le registre, X-API-Key et Bearer, clé dans l'adresse ignorée, altérée, révoquée, expirée, rotation, suspension, plafond par fournisseur, limitation des essais, dispense du site, CORS, migration) et `tests/test-install.js`.

#### Messages du formulaire de contact

Chaque message reçu par le formulaire est envoyé par e-mail (`CONTACT_DEST`) **et conservé 6 mois** sur le serveur (`contact_archive.php`) : un fichier JSON par message (expéditeur, texte, adresse IP, date, état de l'envoi du courriel) dans `data/var/contact/`, dossier privé, droits 0600. Le message est enregistré **avant** l'envoi, donc rien n'est perdu si le serveur SMTP est en panne (l'état « échec » le montre). Les messages refusés (robot, lien, limite de requêtes) ne sont jamais enregistrés. L'onglet **Messages** de `/auth` les liste, permet de lire chacun et de le **supprimer** (demande de l'expéditeur, connexion récente exigée) ; la suppression automatique des messages de plus de 6 mois a lieu à chaque nouveau message, à l'ouverture de l'onglet et une fois par jour avec la maintenance des journaux. Les mentions légales et le texte du formulaire l'indiquent (6 mois, suppression sur demande). Vérifié par `test-contact-archive.js` et `test-admin-login.js`.

#### Comparaison automatique avec la SFMN

Onglet **Comparaison SFMN** de `/auth` (à côté de « Test SFMN » ; **désactivée par défaut**, interrupteur « Activer / Désactiver » ; code dans `sfmn_audit.php`). Chaque jour (Europe/Paris), **un radiopharmaceutique** est tiré dans un cycle mélangé (les 14 que la SFMN sait calculer, chacun repasse tous les ~14 jours) et **quatre cas** aux valeurs élevées, aberrantes en clinique, sont calculés par le moteur (arrondi `floor`, celui de la SFMN) **et** par l'outil SFMN : débit de dose 300-1 500 µSv/h, taille 120-210 cm, nombre de cures permis ; **iode bénin** : les trois fixations standard (15, 25, 30 %) plus une répétée, activités de 6 000 à 8 000 MBq. Les durées de chaque situation sont comparées **exactement** ; la période effective et le débit de dose calculé avec une **tolérance de 1 %** (la SFMN les affiche arrondis et peut employer une période physique très légèrement différente, par exemple 2,669 j contre 2,68 j pour l'yttrium 90) : **toute autre différence est une anomalie** (elle témoigne d'une modification du mode de calcul).

Pas de cron : le travail est déclenché par **la première consultation du site après 1 h**, **un cas à la fois**, au moins 120 s entre deux appels à la SFMN, **sans jamais faire attendre le visiteur** : si le serveur offre `fastcgi_finish_request`, la réponse part d'abord puis le travail suit ; sinon le site s'envoie à lui-même une **requête interne** (`POST /api/audit-tick`, jeton secret `data/var/sfmn-audit/token`, sans jeton valide : 404) qu'il n'attend pas, et c'est elle qui fait le travail (un contrôle léger vérifie d'abord qu'un cas est dû). L'onglet affiche le **dernier contrôle fait à l'occasion d'une visite** et son issue, pour savoir si le déclenchement fonctionne ; le bouton de lancement manuel reste utilisable en toute circonstance. Les jours manqués sont rattrapés (7 au plus ; les plus anciens sont ignorés et signalés dans l'e-mail). Une SFMN indisponible fait l'objet de 3 nouveaux essais espacés d'une heure avant conclusion.

**Lancement manuel** (même onglet, y compris avant d'activer la comparaison) : le bouton fait ce qui est utile à ce moment-là : *requêtes du jour pas encore lancées* → les 4 cas du jour, l'un après l'autre (10 s entre deux appels), en arrière-plan ; *journée entamée* → les cas restants ; *requêtes du jour déjà faites* → **la première requête planifiée demain**, lancée tout de suite (les autres cas suivront demain, les visites n'y touchent pas avant 1 h) ; *demain déjà démarré* → rien. Une SFMN indisponible n'est pas martelée (nouvel essai programmé). Sans `fastcgi_finish_request`, un seul cas par clic.

**Tâche CRON facultative (hébergement OVH)** : pour exécuter le travail de nuit plutôt qu'à la première visite, planifiez `backend/src/cron_sfmn_audit.php` avec l'argument `run` (gestionnaire OVH, onglet « Tâches CRON » de l'hébergement : script `www/backend/src/cron_sfmn_audit.php run`, version PHP 8.1 ou plus, une fois par jour vers 3 h 30 ; un second passage vers 5 h reprend d'éventuels nouveaux essais). Le script traite la journée entière en un passage (4 cas espacés de 120 s, ≈ 10 minutes ; jusqu'à 25 minutes pour rattraper des jours manqués), respecte l'interrupteur de la carte (désactivée : ne fait rien) et le même verrou que le déclenchement par les visites : si la tâche ne s'exécute pas, la première visite du site prend le relais, sans doublon. Silencieux sauf anomalie ou erreur ; `run -v` affiche chaque pas. L'onglet indique la date du dernier passage de la tâche.

**E-mail uniquement en cas d'anomalie** (même destinataire que le formulaire de contact, SMTP existant), une fois par journée, avec les cas séparés par catégorie : *Discordance de calcul* (tableau des valeurs saisies, champ, RadIV, SFMN, écart), *SFMN indisponible*, *Format de la page SFMN modifié*, *Réponse SFMN vide ou illisible* (valeurs refusées, ou tableau modifié), *Erreur du moteur RadIV*. Chaque rapport (graine de tirage comprise, pour rejouer les mêmes cas) est conservé dans `data/var/sfmn-audit/runs/` (120 jours) et consultable depuis la carte. Les appels ne contiennent aucune donnée personnelle ; volume : environ 4 calculs par jour. Vérifiez les conditions d'utilisation de l'outil SFMN avant d'activer. Vérifié par `test-sfmn-audit.js` (SFMN simulée, aucun appel réel).

#### Onglet « Test SFMN »

`https://<votre-domaine>/auth/test-sfmn` permet d'essayer le calcul de l'outil SFMN en le comparant au moteur : c'est la **page d'accueil du site elle-même** (`index.html` + `app.js`, donc toujours à jour avec elle), servie avec une autre feuille de style (fond orangé, bandeau « TEST SFMN », `api/assets/test-sfmn.css`) pour ne pas la confondre avec le site. Le calcul SFMN y est proposé et choisi par défaut ; les appels passent par `/auth/test-sfmn/api/*` (réservés à une session d'administration, même origine exigée, 20 essais par minute), jamais par l'API publique. **Rien n'est enregistré dans les mesures.** Sous le tableau, deux volets repliés (`api/assets/test-sfmn.js`) : la **comparaison avec le calcul local** (écart par scénario) et les **détails techniques SFMN** (échanges avec le site distant, même si `SFMN_DEBUG=false`). La page n'ajoute aucun script tiers : la CSP n'autorise que les scripts du site. Vérifié par `test-admin-site.js` et `test-browser-admin.js`.

### Sécurité et conformité (RGPD)

- **Aucun service tiers au simple affichage d'une page** : polices (Archivo, Source Sans 3, IBM Plex Mono) et bibliothèques d'impression (html2canvas, jsPDF) sont hébergées dans `vendor/` (licences dans `vendor/LICENSES.txt`) ; Leaflet l'est dans `api/assets/`. Les empreintes SRI de l'ancienne version CDN ont été vérifiées identiques aux fichiers hébergés.
- **Anti-robots du formulaire de contact : ALTCHA** (logiciel libre MIT, éditeur européen), hébergé dans `vendor/altcha/` : aucun service tiers, aucun cookie, aucun transfert de données personnelles, donc aucune case d'accord. Le navigateur résout un court calcul (SHA-256, une à deux secondes) sur un défi signé par le serveur (`GET /api/captcha`, HMAC avec une clé propre au site créée automatiquement dans `data/var/captcha-secret.key`) ; la preuve est vérifiée à l'envoi : signature, solution exacte, défi non expiré (15 min), au moins 2 s après l'émission, usage unique. Un champ piège invisible (`website`) écarte les robots simples. Contre les spams rédigés pour paraître légitimes (qui résolvent le calcul sans peine), le serveur refuse aussi tout message contenant un **lien** (`http(s)://`, `www.`, domaine suivi d'un chemin) et limite à **3 messages par heure et par adresse IP** (en plus de 5 par minute). Remplace Google reCAPTCHA : les variables `RECAPTCHA_*` n'existent plus (ignorées si présentes).
- **Taille des journaux** : une ligne ne garde que ce qui varie d'un calcul à l'autre : date, IP, lieu, **valeurs saisies** (`input`) et **résultat chiffré** (`result` : réussite, durées en jours par scénario `recommendations_days`, période effective, erreurs). Les textes identiques à chaque ligne (fiche du radiopharmaceutique `selected`, libellés et conditions des scénarios `rows`) et les données de diagnostic SFMN ne sont jamais écrits : environ 700 octets par ligne au lieu de 2 400 (≈ 20 Mo par mois à 1 000 calculs par jour au lieu de 68). Les anciennes lignes restent lisibles telles quelles ; l'export CSV de l'onglet Mesures a une colonne `recommendations_days` à la place de `rows`. De plus, l'adresse de `ip_geo` n'est pas réécrite quand elle est identique à `ip` (doublon exact) ; elle est rétablie à la lecture, donc l'onglet Mesures et l'export CSV voient les mêmes données, et les anciennes lignes restent lisibles.
- **Espace disque** : l'occupation du site (racine web, backend et données) est mesurée par rapport à `DISK_QUOTA_MB` (le quota de l'hébergement, ex. 100 ; vide = disque du serveur, peu utile en mutualisé) et affichée sur la page `/auth`. Quand l'espace **libre** (quota moins occupation) passe sous `DISK_MIN_FREE_MB` Mo (30 par défaut, `0` = jamais), les journaux de mesures **les plus anciens sont supprimés**, un par un (les rotations `.1` avant le fichier du mois), jusqu'à retrouver ce minimum plus 10 % (3 Mo pour 30) ; le fichier du mois en cours n'est jamais supprimé (seule sa rotation `.1` l'est en dernier recours). Sans cron : contrôle déclenché par les requêtes, au plus toutes les 10 minutes ; chaque purge est inscrite dans le journal (`updates.jsonl`, action `disk_purge`) et dans le journal d'erreurs PHP.
- **Conservation des journaux** : 12 mois par défaut (`LOGS_RETENTION_MONTHS`), `0` pour une conservation illimitée. La purge s'applique aussi aux journaux existants, au plus une fois par jour. Les mentions légales (`/legal`) décrivent automatiquement la configuration réelle ; services de géolocalisation d'IP et reCAPTCHA y sont déclarés.
- **HTTPS et en-têtes** : `install.php` (et `update.php` si besoin) ajoute dans `.htaccess` (si le site est en `https://`) une redirection HTTP → HTTPS en tête de fichier (308 : un POST garde sa méthode et son corps) et, pour les pages, des en-têtes `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, une CSP limitée aux directives sans effet sur les scripts en ligne (`frame-ancestors`, `base-uri`, `object-src`, `form-action`) et HSTS (sans `includeSubDomains`, pour ne pas imposer HTTPS à d'éventuels sous-domaines). Ils ne remplacent pas ceux de l'API et de `/auth`, plus stricts (`setifempty`). Nécessite `mod_headers` (sinon ignorés sans erreur).
- **Envois multipart refusés** (précaution après les failles PHP « PHP2Shell », CVE-2026-109618 et CVE-2026-109619, d'octobre 2026, déclenchées par un envoi multipart forgé que PHP traite avant le code du site) : `public/api/.htaccess` répond 403 à toute requête dont le `Content-Type` est `multipart` ; le site n'a aucun envoi de fichier (JSON et formulaires classiques). C'est une couche de plus, qui **ne remplace pas la mise à jour de PHP par l'hébergeur**. Elle ne couvre pas les fichiers PHP de la racine (`install.php`, `update.php`, supprimés après usage) : si l'un d'eux est présent, ajoutez les trois lignes `RewriteCond %{HTTP:Content-Type} multipart [NC]` / `RewriteRule ^ - [F,L]` en tête du `.htaccess` racine.
- **Adresse IP derrière un proxy** : `X-Forwarded-For` est lu de droite à gauche en ignorant les proxys déclarés dans `TRUSTED_PROXIES` ; ce qui est à gauche est écrit par le client et n'est jamais cru.
- **À faire de votre côté** (hors code) : registre des traitements, accords de sous-traitance (hébergeur, messagerie), procédure en cas de violation de données, qualification éventuelle du logiciel au regard du règlement (UE) 2017/745 sur les dispositifs médicaux, et accord du site SFMN pour l'interrogation automatisée de son outil.

Vérifié par `test-client-ip.php`, `test-config-store.php`, `test-captcha.js`, `test-browser-contact.js`, `test-install.js` et `test-admin-site.js`.

### Tests

Depuis la racine du dépôt (Node ne sert qu'aux tests : faux services et navigateur de test) :

```bash
node tests/test-core-lab.js            # zone de test du moteur (/auth/moteur) : scénarios de candidats, application, retour arrière
node tests/test-core-contract.js       # contrat du site envers le moteur (version + cas figés propres au site)
node core/tests/test-calcul.js         # calcul: 381 cas figés, deux modes d'arrondi
php core/tests/test-profiles.php       # profils de calcul (isotopes ajoutés dans les données)
php core/tests/test-scenarios.php      # scénarios déclarés dans les données
php core/tests/test-fields.php         # champs de saisie et ajout d'une règle de calcul (exemple du guide de core/src/profiles.php)
php demo/tests/test-api.php            # API de l'application simple (demo/)
node tests/check-runtime-layout.js     # mise en forme de config/runtime.env
```

`test-calcul.js` compare le moteur (`core/`) à `core/tests/golden-calcul.json`. Les tests dans un navigateur
(`test-minisite.js` : page de `demo/` ; `test-radiv-fields.js` : accueil de RadIV, avec une règle de calcul ajoutée dans un moteur de test)
utilisent Playwright et `php -S`, sans Apache. Les tests d'intégration (`test-install.js`, `test-admin-site.js`, `test-browser-admin.js`)
ont besoin d'un Apache avec mod_php et des faux services `fake-services.js` / `fake-smtp.js`.

### Administration du site (`/auth` : connexion Google ou identifiant + TOTP, mesures, mises à jour)

Une seule page d'administration, à l'adresse **`https://<votre-domaine>/auth`**. Aucune page du site n'y renvoie, aucun raccourci, et `/admin` n'existe pas : seule la personne qui connaît l'adresse la trouve. Sans session, `/auth` envoie directement vers la **connexion Google** ; avec une session valide, elle affiche la page.

- **Qui peut entrer** : uniquement les adresses écrites dans `ADMIN_GOOGLE_EMAILS` (`.env`), comparées exactement après vérification par Google (pas de domaine entier, pas de joker). Un autre compte Google, même valide, reçoit « Accès refusé ».
- **Ce que la page propose** : la version installée ; un onglet **Mesures** (choix de l'antériorité 1/7/30/90 jours, 1 an ou tout, ou d'un mois précis ; statistiques, graphique par jour/mois, **carte Leaflet** auto-hébergée, filtres, pagination, **export CSV**) ; la **mise à jour** du site depuis le dépôt GitHub privé ; le **retour à la version précédente** ; l'historique des opérations.
- **Sécurité** : OpenID Connect avec PKCE, state et nonce à usage unique ; cookie `HttpOnly` / `SameSite=Lax` / `Secure` limité au chemin `/auth` ; session de 30 min d'inactivité (8 h au maximum) ; jeton CSRF et contrôle de l'origine sur chaque formulaire ; **nouvelle connexion Google exigée si la dernière date de plus de 10 minutes** avant une mise à jour ; HTTPS exigé ; politique CSP stricte (JavaScript uniquement sur la carte, servi par le site lui-même, aucune ressource tierce hors tuiles OpenStreetMap) ; toutes les valeurs des journaux (venues d'appelants anonymes) sont échappées ; export CSV protégé contre l'injection de formules. Tant que la configuration n'est pas complète, ou sans session valide, ou si une règle n'est pas respectée, les adresses autres que `/auth` répondent le 404 générique de l'API.

| URL | Rôle |
|---|---|
| `/auth` | Entrée : redirige vers Google, ou affiche la page si la session est ouverte. |
| `/auth/callback` | Retour de Google (à déclarer comme URI de redirection). |
| `/auth/mesures`, `/auth/mesures.csv` | Mesures (`?year=2026&month=9`) et export, sur session valide. |
| `/auth/update`, `/auth/rollback`, `/auth/logout` | Actions (formulaires `POST`). |
| `/auth/xplore/<fichier>.xml` | Téléchargement des modèles Xplore par un administrateur, même quand l'accès public est coupé. |

Après la déconnexion, la page affiche un lien « Se reconnecter ».

**Connexion alternative : identifiant + mot de passe + code TOTP** (facultative, en plus ou à la place de Google). Si les deux méthodes sont configurées, `/auth` propose le choix ; s'il n'y en a qu'une, elle est utilisée directement ; `/auth` n'existe (404) que si au moins une est configurée. Mise en place : connecté avec Google, ouvrez l'onglet **Connexion** (`/auth/securite`) : choisissez identifiant et mot de passe (12 caractères au moins), scannez le QR code avec une application d'authentification (ou saisissez la clé), puis tapez le code à 6 chiffres affiché : les réglages ne sont écrits qu'après cette vérification, dans `config/local.env` (jamais écrasé par les mises à jour, droits 0600) ; le mot de passe n'est pas conservé, seulement son empreinte. L'onglet permet aussi de remplacer le mot de passe ou de retirer cette connexion (seulement si Google est configuré). Le QR code est dessiné dans votre navigateur (bibliothèque `qrcode-generator`, MIT, hébergée dans `backend/assets/`). Variante sans l'interface : `php tools/admin-login.php <identifiant> [nom-du-site]` sur votre poste affiche les trois lignes (`ADMIN_LOGIN_USER`, `ADMIN_LOGIN_PASSWORD_HASH`, `ADMIN_TOTP_SECRET`) à ajouter à `config/runtime.env`. Garde-fous : même message pour toute cause d'échec, vérification du mot de passe à durée constante, 5 essais par minute et par adresse IP, et 10 codes par quart d'heure toutes adresses confondues une fois le mot de passe trouvé (un inconnu qui se trompe de mot de passe ne bloque donc pas l'administrateur), jeton CSRF, code utilisable une seule fois (pas de rejeu), tolérance d'horloge d'un pas ; la session et la règle « connexion récente » pour les actions sensibles sont les mêmes que pour Google. Perte du téléphone : retirer les trois lignes (ou régénérer avec le script) dans `runtime.env`, ou se connecter avec Google.

**Mise en place Google** : console Google Cloud → *API et services* → *Identifiants* → client OAuth de type *Application Web*, avec pour URI de redirection `https://<votre-domaine>/auth/callback`. En mode « Test » de l'écran de consentement, ajoutez vos adresses comme utilisateurs de test : aucune validation par Google n'est nécessaire. Renseignez `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ADMIN_GOOGLE_EMAILS` et `SITE_PUBLIC_URL` (voir `.env.example`). `install.php` ajoute la règle `/auth` au `.htaccess`. `ADMIN_MEASUREMENTS_ENABLED=false` retire la section Mesures ; `ADMIN_SITE_ENABLED=false` coupe toute l'administration. Les mises à jour exigent en plus `ADMIN_UPDATE_ENABLED=true`.

**Jeton GitHub** : le dépôt étant privé, le téléchargement exige un jeton en lecture seule (*fine-grained token*, permission « Contents : lecture » sur ce seul dépôt). S'il est dans `.env` (`UPDATE_GITHUB_TOKEN`) et accepté par GitHub, il est utilisé. **S'il est absent ou refusé, la page affiche simplement un champ « Jeton d'accès »** pour en saisir un, valable pour l'opération en cours : il n'est jamais enregistré (ni disque, ni session, ni journal). Il n'est envoyé qu'à l'API GitHub, jamais à l'adresse de téléchargement vers laquelle GitHub redirige.

**Contrôle automatique des mises à jour** : à l'ouverture de l'onglet Site, la page compare seule la version installée à la dernière version du dépôt (tag le plus récent, à défaut `main`) et affiche soit « ✔ À jour », soit « Mise à jour disponible » avec la liste des modifications à appliquer (titres des commits, fusions masquées) et les fichiers du site concernés. Le résultat est gardé 5 minutes ; le lien « revérifier » (`/auth?verifier=1`) force un nouveau contrôle. Il exige `UPDATE_GITHUB_TOKEN` dans la configuration (dépôt privé) ; sans lui, la page l'indique. Rien n'est installé automatiquement : l'installation reste une action de l'administrateur (bouton « Installer »). Vérifié par `test-update-check.js`.

**Réinstaller la même version** : si le commit demandé est déjà installé, la mise à jour s'arrête (« déjà installée »). Cocher « Réinstaller même si cette version est déjà installée » recopie tous les fichiers de la liste blanche : utile quand une mise à jour ajoute de nouveaux fichiers autorisés (la liste blanche appliquée est celle du code *déjà* installé, donc un fichier nouvellement autorisé n'est copié qu'à l'installation suivante).

**Déroulement d'une mise à jour** : (1) le commit demandé (tag, branche ou SHA ; un tag validé est recommandé) est résolu en SHA exact ; (2) l'archive ZIP est téléchargée dans `backend/data/var/tmp/` (20 Mo maximum) ; (3) tout est validé **avant la moindre écriture sur le site** : dossier racine correspondant au SHA, aucun chemin `..`, absolu ou lien symbolique (l'archive entière est refusée), tailles et nombre de fichiers plafonnés, seuls les fichiers de la liste blanche sont extraits (jamais `.env`, `.htaccess` racine, `config.js`, `sitemap.xml`, `api/backend.php`, `backend/config/`, `backend/data/`, `tests/`), syntaxe de chaque fichier PHP contrôlée, version cible capable de se mettre elle-même à jour (sinon refusée) ; (4) la version en place est sauvegardée (une génération) ; (5) les fichiers sont remplacés un par un par renommage atomique (le code du backend d'abord, la façade `api/index.php` en dernier) ; (6) l'API est interrogée : **si elle ne répond pas correctement, l'ancienne version est rétablie automatiquement** ; (7) l'archive et les fichiers de préparation sont supprimés (même en cas d'échec), l'opération est journalisée (`backend/data/logs/updates.jsonl`) et un e-mail est envoyé à `CONTACT_DEST` si le SMTP est configuré. « Rétablir la version précédente » restaure la sauvegarde.

Limites : le `.htaccess` racine (seules les règles de l'accueil, de `/calculateur`, de `/patient` et de `/en/` `/de/` sont ajoutées par l'onglet Site si elles manquent), `config.js`, `sitemap.xml` et `api/backend.php` restent gérés par `install.php` (et réparés au besoin par `update.php`) ; l'extension PHP `zip` est requise (la page l'indique) ; la première installation se fait par `install.php` (voir plus haut), la connexion Google n'existant pas encore à ce stade ; la lecture d'un mois de mesures charge le fichier en mémoire (d'où l'intérêt de `LOGS_MAX_BYTES` et `LOGS_RETENTION_MONTHS` sur un petit hébergement).

Vérification : `tests/test-admin-site.js` (112 contrôles : connexion refusée/acceptée, PKCE, CSRF, connexion ancienne, mesures et export CSV avec valeurs hostiles, jeton invalide/valide/du `.env`, archives piégées, retour arrière automatique et manuel, fichiers hors liste blanche, jeton jamais écrit ni transmis au téléchargement, anciennes adresses `/api/admin/*` en 404) contre un site déployé sous Apache et `tests/fake-services.js` (faux Google + faux GitHub) ; les archives de test sont fabriquées par `tests/make-fixtures.php`.

### Modèles Xplore accessibles ou non (onglet Site de `/auth`)

Un bouton rend la page `/xplore` (`xplore.html`) et les fichiers `downloads/*.xml` **accessibles ou inaccessibles** (404). Ces fichiers étant servis directement par Apache, le bouton pose (ou retire) un bloc balisé `# >>> Xplore désactivé (administration) v1` tout en haut du `.htaccess` de la racine web ; le reste du fichier n'est jamais modifié et revient octet pour octet à l'identique à la réactivation. Une copie `.htaccess.bak-xplore` est faite avant chaque écriture (refusée par Apache comme tout fichier `.ht*`), le site est contrôlé ensuite et l'ancien contenu rétabli s'il ne répond plus. Après l'action, le site vérifie l'effet réel sur `/xplore.html` et avertit si l'hébergement ignore les règles `.htaccess`. Les mises à jour (`/auth`, `update.php`) conservent ce bloc. Les liens vers `/xplore` présents sur d'autres pages ne sont pas retirés (ils mènent alors à une page 404).

### Maintenance (onglet Site de `/auth`)

Deux interrupteurs, mémorisés dans `data/var/maintenance.json` (créer ou supprimer ce fichier par FTP a le même effet si `/auth` est inaccessible ; `{"mode":"site"}` ou `{"mode":"full"}`) :

- **Maintenance** : la page de garde (`/`) et le calculateur (`/calculateur`) répondent 503 (`Retry-After: 3600`, `noindex`) et n'affichent que « Site en maintenance » avec le lien vers l'outil de la SFMN (`SFMN_CALCULATOR_URL`) ; l'API continue de fonctionner. Si l'accueil est servi sans passer par PHP (blocs `.htaccess` SEO absents), `/api/config` annonce `maintenance` et `app.js` affiche le même avis en plein écran.
- **Maintenance complète** : en plus, `POST /api/calculate` répond 503 avec `{"ok":false,"error":{"code":"MAINTENANCE",…}}`.
- **Contact** : dans les deux cas, l'avis de maintenance renvoie vers le formulaire de contact (`contact.html`), dont l'envoi (`POST /api/contact`) reste disponible.

**Page d'attente du calculateur** : `index.html` s'ouvre sur un avis de maintenance quasi vide (le calculateur est masqué par une feuille de style en ligne) ; un script en ligne interroge `/api/config` et ne retire l'avis qu'une fois le site confirmé en service. API injoignable ou en maintenance : l'avis reste. Le bloc est balisé `<!--MAINTENANCE-GATE-->` (la page de test SFMN de l'administration le retire).

**Onglet Radiv (`/auth/radiv`)** : le site lui-même (sa page d'accueil, `index.html` + `app.js`, donc toujours à jour sans maintenance propre à cette vue) affiché dans l'administration, derrière la session. Ses appels passent par `/auth/radiv/api/*` (même origine exigée), qui ne dépendent pas de la maintenance : l'administrateur peut donc utiliser le calculateur **même en maintenance complète**, quand l'API publique répond 503. Ni avis de maintenance, ni mesure enregistrée.

**Onglet Mini-site (`/auth/minisite`)** : la page minimale de l'application simple (`demo/web/index.html` + `config.js`, copiées dans `backend/demo/web/` par les mises à jour : ce sont les deux seuls fichiers de `demo/` dans la liste blanche), telle qu'elle fonctionne seule, mais derrière la session d'administration. Elle sert à essayer le moteur lui-même (intitulés et scénarios du moteur, sans la surcouche ni les pages de RadIV), y compris pendant une maintenance : ses appels passent par `/auth/minisite/api/*` (mêmes protections que l'onglet Radiv : session, origine, limite de requêtes) et ne sont pas enregistrés dans les mesures. La page est servie telle quelle ; seuls l'en-tête d'administration, l'adresse de `config.js` et un nonce sur son script en ligne (que la politique de sécurité de la page n'autoriserait pas sans lui) sont ajoutés. Vérifié par `tests/test-admin-site.js` et `tests/test-browser-admin.js` (calcul dans un vrai navigateur).

Restent toujours disponibles : `/auth` (pour lever la maintenance), `/health`, `/api/config` et `/api/public-config` (lecture seule, utilisés par les contrôles des mises à jour). Les changements sont inscrits au journal des mises à jour.

### Zone de test du moteur (`/auth/moteur`)

Pour essayer une nouvelle version du moteur partagé (`core/`, typiquement une nouvelle majeure) **sans toucher au site** :

1. **Télécharger un candidat** (dépôt `propriétaire/nom`, tag/branche/commit) : seuls `src/`, `data/` et `VERSION` du moteur sont conservés, dans `data/var/core-lab/candidate/`. Le dépôt peut contenir le moteur dans `core/` ou à sa racine.
2. **Lancer les tests** : une batterie automatisée (≈ 180 cas × 2 modes d'arrondi) compare le candidat au moteur en service et le contrôle seul : identité, version et ancienneté (un candidat plus ancien que le moteur en service est signalé d'après l'historique GitHub, le numéro de version ayant déjà été remis à 1.0.0 ; sans réponse de GitHub, un candidat téléchargé avant la dernière mise à jour du site est signalé), analyse statique du code (seules des fonctions de calcul, de texte et de tableaux sont permises ; tout autre appel, direct ou détourné, fait refuser l'exécution ; c'est une précaution, pas un bac à sable : n'essayer que des moteurs d'origine connue), chargement, fonctions utilisées par le site, catalogue (isotopes, scénarios, cures), robustesse (exceptions, avertissements PHP), structure des réponses (champ supprimé ou changé de type = rupture, champ ajouté = compatible), écarts de résultats détaillés par scénario, cohérence physique (monotonie selon le débit, la limite et les cures, arrondis, déterminisme, dose faible) et performance. Le **compte rendu** (verdict *identique* / *compatible* / *évolution* / *bloquant*, explication de chaque test, détails) s'affiche dans la page et se télécharge en Markdown.
3. **Appliquer au site** (impossible si le verdict est *bloquant* ou *identique*, case de confirmation de lecture) : le moteur en service est sauvegardé (une génération), remplacé par le candidat (le réglage `data/settings.json` du site est conservé), le site est contrôlé et l'ancien moteur rétabli automatiquement s'il ne répond plus. Le nouveau moteur est **épinglé** (`data/var/core-pin.json`) : les mises à jour du site (`/auth` et `update.php`) ne modifient plus `backend/core/` tant que l'épinglage n'est pas retiré (bouton « Retirer l'épinglage »). **Rétablir le moteur précédent** annule l'application.

**Moteur et mises à jour du site** : tant que `core/` est dans ce dépôt, la mise à jour du site (`/auth` ou `update.php`) installe aussi le moteur (`src/`, `data/*.json`, `VERSION` dans `backend/core/`) et supprime les fichiers du moteur retirés entre deux versions. Seul un moteur **épinglé** (voir ci-dessus) échappe à la mise à jour. Vérifié par `tests/test-admin-site.js` (site resté sur un ancien moteur → moteur du dépôt installé octet pour octet, fichier retiré supprimé).

**Moteur dans un dépôt privé distinct** : renseignez `propriétaire/nom` du dépôt du moteur (il peut contenir le moteur à sa racine ou dans `core/`) et un jeton GitHub **en lecture du contenu** ayant accès à ce dépôt. Pour ne rien saisir, mettez dans le `.env` (reporté dans `config/runtime.env`) `CORE_GITHUB_TOKEN` (jeton lecture seule du dépôt du moteur) et, si vous voulez, `CORE_GITHUB_REPO` (dépôt proposé par défaut dans le formulaire). Jetons essayés dans l'ordre, le premier qui a accès au dépôt visé sert : `CORE_GITHUB_TOKEN`, `UPDATE_GITHUB_TOKEN` (celui du site), puis celui saisi dans la page (jamais conservé). Une fois un moteur appliqué (donc épinglé), l'archive du site peut ne plus contenir `core/` : la mise à jour (`/auth` et `update.php`) n'exige alors plus les fichiers du moteur et n'y touche pas. Sans moteur épinglé, une archive sans `core/` reste refusée (version incomplète).

Tests : `node tests/test-core-lab.js` (candidat identique, évolution, code dangereux, fonction manquante, bug d'arrondi, champ supprimé ; application, épinglage et retour arrière).

### Non vérifié de bout en bout

L'appel réel à Google (connexion de `/auth`), le téléchargement depuis le vrai GitHub et l'envoi vers un vrai serveur SMTP n'ont pas pu être testés (pas de réseau sortant dans l'environnement de test) : à contrôler avec les vraies clés lors de l'essai à blanc.
