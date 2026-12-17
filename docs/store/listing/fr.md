# Auto Flow: listing in Français (`fr`)

Dashboard language: French. Translation of the English listing in [../listing.md](../listing.md), with the
terms of `src/i18n/fr.json`.

**Name** (from the package, `_locales/fr/messages.json`; 58 of 75 characters):

> Auto Flow – Clic automatique et remplissage de formulaires

**Short description / summary** (from the package, `_locales/fr/messages.json`; 126 of 132 characters):

> Clic automatique et remplissage automatique de formulaires : enregistrez clics et saisie, rejouez-les en un clic. 100 % local.

**Detailed description:**

> Auto Flow est un outil de clic automatique, de remplissage automatique de formulaires et
> d'enregistrement de macros pour Chrome. Lancez la capture, cliquez et tapez comme d'habitude, et
> Auto Flow enregistre chaque étape dans un flux. Appuyez sur Lancer pour le rejouer en un clic, ou activez
> l'Exécution auto pour un site afin que le flux se lance tout seul au chargement de la page, y compris
> lors des changements de page des applications monopage. Utilisez-le pour automatiser des tâches
> répétitives, comme remplir le même formulaire chaque jour, répéter des étapes de test QA ou parcourir un
> écran de routine en cliquant. C'est de l'automatisation du navigateur pour enregistrer et rejouer, sans
> code à écrire. Les valeurs que vous tapez sont chiffrées sur votre appareil, et rien n'est envoyé nulle
> part.
>
> Auto Flow clique sur les éléments de la page eux-mêmes, pas sur des points de l'écran : chaque étape
> trouve son élément grâce à un sélecteur CSS, donc un flux continue de fonctionner quand la fenêtre est
> redimensionnée ou que la page défile.
>
> Il enregistre les étapes répétitives que vous faites sur les pages que vous visitez souvent et
> les rejoue pour vous : fermer un bandeau de cookies, ouvrir le même menu, remplir les mêmes champs avec
> les mêmes valeurs.
>
> FLUX
> Un flux est une liste d'étapes enregistrée pour une page. Chaque étape clique sur un élément ou remplit
> un champ avec une valeur, et trouve son élément grâce à un sélecteur CSS. Une page peut avoir plusieurs
> flux, lancés de haut en bas ; faites-les glisser pour changer l'ordre. Une adresse avec * couvre
> plusieurs pages, par exemple tout un site.
>
> CAPTURER, CIBLE, MODIFIER
> • Capturer : faites les étapes vous-même ; chaque clic devient une étape de clic et chaque champ
>   modifié une étape de saisie.
> • Cible : choisissez l'élément d'une étape en cliquant dessus dans la page.
> • Modifiez à la main le sélecteur, la valeur et le délai de chaque étape. De courts messages confirment
>   l'enregistrement ou expliquent une erreur.
>
> LANCER OU EXÉCUTION AUTO
> • Lancer exécute un flux tout de suite, avec une barre dans la page qui montre chaque étape, Pause et
>   Arrêter. Si un élément n'apparaît jamais, l'exécution s'arrête sur cette étape et propose d'ouvrir le
>   flux pour le corriger.
> • Les étapes de clic sont de vrais clics de souris, envoyés par le débogueur de Chrome dans l'onglet où le flux
>   s'exécute ; Chrome affiche donc un message pendant ce temps. Si vous l'annulez, le flux continue avec des clics simulés.
> • L'Exécution auto est désactivée au départ. Activez-la pour un flux et, ensuite,
>   il se lance tout seul au chargement de la page, et aussi quand une
>   application monopage passe à cette adresse sans recharger. Il s'exécute un nombre limité de fois
>   d'affilée, il ne tourne donc jamais en boucle.
> • « Suspendre toutes les exécutions auto » les arrête toutes d'un coup.
>
> VOS DONNÉES RESTENT CHEZ VOUS
> • Les flux sont stockés dans votre profil Chrome (et synchronisés par Chrome avec vos autres appareils
>   si la synchronisation est activée). Rien n'est envoyé au développeur ni à qui que ce soit ; aucune
>   mesure d'audience.
> • Les valeurs à saisir sont chiffrées avec une clé qu'Auto Flow crée à l'installation, ou avec votre
>   propre phrase secrète (au moins 8 caractères) définie dans les Paramètres, où vous pouvez l'afficher
>   et la copier. La clé reste dans ce profil Chrome ; un autre profil ou appareil la demande une fois.
> • Les flux chiffrés avec une clé que ce profil n'a pas affichent un cadenas, Tous les enregistrements
>   indique combien de flux d'une page sont verrouillés, et l'icône de la barre d'outils affiche « ! »
>   jusqu'à ce que vous saisissiez la clé.
> • Auto Flow a accès à tous les sites, car vous pouvez enregistrer un flux pour n'importe quelle page. Il
>   n'agit que là où vous lancez, capturez ou choisissez un élément, et sur les pages des flux dont
>   l'Exécution auto est activée. Chrome permet de limiter cet accès dans les détails de l'extension.
> • Exporter enregistre tous vos flux dans un fichier chiffré avec une phrase secrète ; Importer ajoute
>   les flux d'un tel fichier sans modifier ceux que vous avez.
>
> DOUZE LANGUES
> English, 简体中文, हिन्दी, Español, Français, العربية, Português (Brasil), Русский, Deutsch, Italiano,
> 日本語 et 한국어.
> Auto Flow démarre dans la langue de votre navigateur si elle en fait partie ; changez-la dans
> Paramètres → Langue.
>
> APPLICATION LOCALE FACULTATIVE
> Une petite application locale (voir le README du projet) permet aux profils Chrome d'un même ordinateur
> de partager les mêmes flux. Quand Auto Flow est ouvert dans un autre profil, il apprend un changement
> aussitôt et demande la clé quand les flux partagés en ont besoin.
>
> Code source disponible (MIT + Commons Clause) : https://github.com/novatag-cc/auto-flow
