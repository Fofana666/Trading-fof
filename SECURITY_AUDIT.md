# Audit de sécurité — Trading-fof

**Date :** 14 décembre 2026

**Périmètre :** dépôt courant (`README.md`, `SignauxLive.html`) et serveur de prévisualisation actif. Le dépôt contient une page HTML/JavaScript autonome, sans backend ni manifeste de dépendances.

## Résumé exécutif

- **Aucun appel de placement d’ordre chez un courtier n’a été identifié.** L’application lit des bougies de marché publiques et calcule des signaux ; ce n’est pas un exécuteur de trades.
- Les scripts font trois types de requêtes de lecture de marché (OKX, Kraken, Yahoo Finance). L’unique requête d’écriture repérée est `sendMessage` vers Telegram, après activation de Telegram et enregistrement d’un token/chat ID.
- Aucun secret en dur n’a été détecté. Le token Telegram saisi par l’utilisateur est toutefois conservé en clair dans `localStorage` et utilisé dans le chemin de l’URL de l’API Telegram.
- **Constats principaux :** données d’erreur et données persistées interpolées sans échappement dans du HTML ; stockage persistant du token Telegram ; absence de politique CSP dans le fichier lui-même.
- L’analyse est un **audit statique approfondi du dépôt**, pas un test d’intrusion dynamique. Aucun scan de marché, message Telegram ni ordre financier n’a été envoyé pendant l’audit.

## Méthodes et vérifications

- Inventaire des balises HTML, scripts inline, liens, destinations réseau, stockage navigateur et points d’insertion DOM.
- Vérification syntaxique (`node --check`) des deux scripts inline : **réussie**.
- Vérification des appels : 4 sites `fetch` dans le code applicatif ; aucun `XMLHttpRequest`, WebSocket, `eval`, constructeur `Function`, accès cookies ou service worker détecté. Aucun script distant, formulaire, iframe, gestionnaire d’événement inline ou URL `javascript:` dans le HTML.
- Analyse de dépendance temporaire avec `npm audit` pour `lightweight-charts@4.2.3` : **0 vulnérabilité connue signalée** par le registre lors du contrôle. Le code embarqué correspond au fichier de production officiel publié pour cette version. La version courante publiée au registre était `5.4.0`.
- Contrôle HTTP local du serveur de prévisualisation : page `200`, CSP présente, `X-Content-Type-Options: nosniff`, et chemins `/.git/config` et `/README.md` refusés (`404`).

## Constats

### SEC-01 — Moyen — risque de DOM XSS via des messages d’erreur non échappés

`fetchKraken()` incorpore le texte renvoyé par l’API dans une exception (`SignauxLive.html:404`). Cette exception est ensuite insérée dans `innerHTML` par le gestionnaire d’erreur de l’analyse (`:1036-1037`) et par celui du graphique (`:3100`). De même, la description d’erreur renvoyée par Telegram est concaténée dans un toast (`:2314`), rendu avec `innerHTML` (`:2107`).

Si une de ces réponses externes contenait du HTML hostile, la page tenterait de l’interpréter. L’exploitation dépend d’une réponse malveillante ou compromise d’un service externe ; aucun champ libre utilisateur n’alimente directement ces appels. Sans CSP stricte sur l’hébergement, cela pourrait devenir une exécution de script dans l’origine de l’application et exposer notamment le token Telegram.

**Recommandation :** afficher les messages externes via `textContent`/nœuds texte ; réserver `innerHTML` au balisage constant. Valider le format des réponses et, si du balisage dynamique est indispensable, appliquer un échappement adapté au contexte.

### SEC-02 — Faible — données `localStorage` réinjectées sans validation dans le DOM

L’historique, les alertes et le dernier scan sont chargés depuis `localStorage`. Plusieurs valeurs de ces objets sont interpolées dans du HTML ou des attributs, notamment `h.market`, `h.tf`, `h.kind` et `h.id` (`:1336-1342`), `a.mname`, `a.tf` et `a.label` (`:2262-2273`), ainsi que le cache du scanner restauré au démarrage (`:3158-3161`).

Ces valeurs sont produites par l’application en usage normal, mais le stockage local n’est pas une frontière de confiance : une entrée altérée ou préremplie par un script de même origine pourrait produire une injection persistante. Ce n’est pas une voie distante autonome identifiée dans le flux normal.

**Recommandation :** valider le schéma et les types des objets restaurés ; construire les lignes avec `textContent` et des éléments DOM plutôt que concaténer des chaînes HTML, y compris pour les attributs `data-*`.

### SEC-03 — Moyen — token Telegram persistant et lisible côté navigateur

Le champ token est un champ texte ordinaire (`:145`). Le token et le chat ID sont enregistrés dans `localStorage` (`:2306-2307`), rechargés à l’ouverture (`:2297`) et le token est inclus dans le chemin de la requête Telegram (`:2169`). La désactivation met le drapeau `on` à faux, mais ne supprime pas le token stocké. Le contrôle d’activation est bien vérifié avant l’envoi (`:2167`) ; Telegram est désactivé par défaut.

Le token est une autorisation de bot : tout script exécuté sur la même origine ou toute personne ayant accès au profil du navigateur peut le lire. Le placer dans l’URL est requis par l’API Telegram, mais le rend également visible dans les outils réseau du navigateur et côté Telegram.

**Recommandation :** ne pas demander de vrai token sur une page statique hébergée publiquement. Préférer un relais serveur avec secret côté serveur ; sinon, ne pas persister le token par défaut, proposer une suppression explicite, le masquer à l’écran (`type="password"`) et expliquer le risque. Le masquage seul ne protège pas contre JavaScript de même origine.

### SEC-04 — Faible — CSP absente du fichier livré

Le fichier HTML ne définit pas de CSP. Une ouverture via `file://` ou un hébergement statique sans en-têtes laisse les scripts inline autorisés sans politique de défense en profondeur. Cela augmente l’impact d’une éventuelle injection HTML.

**Mesure temporaire active dans l’aperçu :** le serveur actif n’accepte que `/` et `/SignauxLive.html`, calcule une CSP avec les SHA-256 exacts des deux scripts inline, autorise les connexions à l’origine de l’aperçu et aux quatre hôtes nécessaires, et ajoute `nosniff` ainsi que `Referrer-Policy: no-referrer`. Cette configuration est dans le processus de prévisualisation, **pas dans le dépôt** ; elle devra être reproduite sur tout hébergement réel. `frame-ancestors` n’est pas imposé dans l’aperçu pour ne pas casser son intégration.

### OBS-01 — Faible — appels réseau sans délai maximal ni stratégie de reprise

Le scan permet un intervalle automatique de 1 minute et utilise quatre travailleurs concurrents (`:2423-2438`). L’option est désactivée par défaut (`:131-135`), ce qui est prudent, mais il n’y a pas de délai maximal, d’annulation ni de backoff explicite. Une API lente ou des scans fréquents peuvent bloquer l’interface ou faire appliquer des limites de débit par les fournisseurs.

**Recommandation :** ajouter un `AbortController` avec timeout, limiter les reprises et respecter les réponses de limitation (`429`/`Retry-After`).

### OBS-02 — Information — bibliothèque embarquée ancienne, sans vulnérabilité connue signalée

La page embarque `TradingView Lightweight Charts` `4.2.3` (licence Apache-2.0 et notice conservées). L’audit npm n’a signalé aucun avis connu pour cette version ; le registre proposait `5.4.0` lors du contrôle. Comme la bibliothèque est copiée dans le HTML et qu’aucun manifeste/lockfile n’est présent, ses mises à jour ne seront pas détectées automatiquement.

**Recommandation :** planifier une mise à jour et une vérification de compatibilité ; conserver provenance, version et licence. Le changement de version n’est pas exigé par un avis de vulnérabilité identifié ici.

## Anomalie fonctionnelle hors sécurité

Dans `graphAlert()` (`:2990-2994`), `rrT` et `tpRR` sont lus lors de la création de `rec` avant leurs déclarations `const`. Une alerte graphique qui atteint ce bloc provoquera une `ReferenceError`, interceptée par le `catch` (`:3019`). La fonction renvoie ensuite tout de même le niveau d’alerte, ce qui peut permettre à l’interface d’afficher « alerte envoyée » alors que l’enregistrement et l’envoi n’ont pas eu lieu. Déplacer ces déclarations avant `rec` et ne signaler le succès qu’après l’envoi effectif.

## Serveur d’aperçu

Le serveur initial utilisait `SimpleHTTPRequestHandler` à la racine du dépôt ; ce type de serveur peut exposer les fichiers du dépôt par chemin direct. Je l’ai arrêté et remplacé par un serveur qui ne sert que la page de trading et applique la CSP ci-dessus. Les contrôles actuels confirment que `/.git/config` et `/README.md` répondent `404`. Le journal visible de l’ancien processus ne montrait que des requêtes à `/` pendant mes vérifications ; je n’ai pas ouvert ni lu de fichier sous `.git`.

## Priorités recommandées

1. Corriger SEC-01 et SEC-02 en supprimant les interpolations non échappées dans les sinks HTML.
2. Revoir la gestion du token Telegram avant toute utilisation avec un vrai bot ou tout déploiement public.
3. Reproduire une CSP stricte et les en-têtes de sécurité sur l’hébergement cible.
4. Corriger l’anomalie `graphAlert()` et ajouter un test de non-régression.
5. Ajouter timeout/backoff aux appels de marché, puis mettre à jour la bibliothèque lors d’une évolution planifiée.
