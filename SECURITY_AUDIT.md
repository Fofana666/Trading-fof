# Audit de sécurité — Trading-fof

**Date :** 14 décembre 2026
**Nature :** revue statique corrective du site et de son workflow GitHub Pages. Ce document ne constitue pas une certification ni la preuve qu’aucune vulnérabilité ne subsiste.

## Périmètre

- `index.html` et sa copie `SignauxLive.html` : balises, scripts intégrés, points d’insertion DOM, appels réseau, entrées utilisateur et stockage navigateur.
- `.github/workflows/pages.yml` : contenu effectivement publié, permissions, actions tierces épinglées et configuration du déploiement.
- Analyse des données de marché externes et des données restaurées depuis `localStorage`.
- Vérification ponctuelle de la dépendance intégrée `lightweight-charts@4.2.3` avec le registre npm.

Le workflow Pages publie seulement `index.html` et `.nojekyll`. Les deux pages du dépôt sont synchronisées. L’interface reste statique sur GitHub Pages ; l’authentification email/mot de passe repose maintenant sur un projet Supabase Auth séparé, sans backend applicatif ni contrôle serveur de l’accès à la page. Les repères du graphique sont des signaux courants, pas des ordres exécutés ; aucun historique fabriqué ni backtest n’a été ajouté.

## Résumé exécutif

Les défauts de rendu DOM et de confiance dans les données locales relevés lors de l’audit précédent ont été corrigés dans les chemins examinés : les messages d’erreur sont rendus comme texte, les valeurs dynamiques utilisées dans les fragments HTML sont échappées, et les structures locales sont bornées/normalisées avant affichage. Les appels réseau sont maintenant soumis à un délai maximal et leurs réponses OHLC sont filtrées.

La politique CSP a été ajoutée au document avec des hashes pour les deux scripts inline et une liste restrictive de destinations réseau. Les actions GitHub du workflow ont également été mises à jour vers des versions épinglées compatibles Node.js 24 après un avertissement de dépréciation du runtime Node.js 20. Le token Telegram n’est plus conservé dans `localStorage`, mais **il ne peut pas être gardé secret dans une application statique** : une alerte Telegram appelle directement l’API depuis le navigateur et le token reste visible au client ainsi que dans la requête. Un relais serveur privé est nécessaire pour supprimer ce risque.

Aucun appel de placement d’ordre chez un courtier n’a été identifié. L’application lit les données publiques d’OKX, Kraken et Yahoo Finance ; Supabase Auth gère les comptes séparés et Telegram reste une destination d’écriture optionnelle pour les alertes. Aucun marché n’a été interrogé, aucune inscription Supabase ni aucun message Telegram n’a été effectué, et aucun ordre financier n’a été passé pendant les vérifications.

## Constats et mesures

### SEC-01 — DOM XSS — corrigé dans les flux audités

Les messages d’erreur provenant des API et plusieurs valeurs issues de l’état local étaient auparavant interpolés dans des sinks HTML. Cela pouvait transformer une réponse ou une donnée locale hostile en balisage dans l’origine du site.

**Mesures :**

- `setStatus()` et `toast()` utilisent `textContent`/des nœuds texte pour les messages, y compris les erreurs réseau et Telegram.
- Les champs de texte dynamiques encore insérés dans des templates `innerHTML`/`insertAdjacentHTML` sont échappés avec `escapeHtml`; les valeurs numériques sont formatées avant insertion. Les liens dynamiques concernés sont construits depuis des constantes et utilisent `rel="noopener noreferrer"` avec `target="_blank"`.
- Les résultats venant du cache sont normalisés avant le rendu ; les noms de marché, unités de temps, directions, statuts et classes sont limités à des valeurs connues ou échappés.
- La CSP refuse les scripts inline non autorisés et les scripts distants.

**État résiduel :** les templates HTML existent encore pour le balisage statique. Le contrôle automatisé vérifie les hashes et la syntaxe, mais ne prouve pas l’absence de toute future régression XSS. Une revue navigateur et un test d’intrusion restent à faire.

### SEC-02 — Données `localStorage` non fiables — atténué

L’historique, les alertes, l’état d’anti-doublon et le dernier scan sont des données modifiables par l’utilisateur ou par un script de même origine ; ils ne sont pas traités comme une source de confiance.

**Mesures :**

- Les accès `localStorage` sont protégés contre les erreurs d’accès/quota.
- Les enregistrements d’historique et d’alertes sont limités en nombre, dates, types, énumérations et valeurs numériques ; les alertes à date invalide ou future sont ignorées.
- Le cache de scan et les signaux qu’il contient sont réduits à un schéma borné, avec des chaînes limitées, des champs numériques finis et des catégories validées. Les clés de profil doivent être des propriétés propres connues.
- Le fuseau horaire restauré est borné. L’état d’anti-doublon utilise un objet sans prototype et rejette les horodatages hors fenêtre.

**Limite :** un utilisateur peut toujours modifier ou effacer son propre état local et fausser son affichage. Le stockage local n’est ni signé ni une preuve d’exécution d’un trade ; il ne sert pas à exécuter des ordres.

### SEC-03 — Token Telegram — persistance corrigée, exposition client non éliminable ici

Les anciennes versions stockaient le token et le chat ID en clair dans `localStorage`.

**Mesures :**

- L’ancienne clé `signaux_live_tg` est supprimée au chargement.
- Les identifiants saisis sont validés, le champ token est masqué, et les valeurs sont effacées des champs après chargement. Le token et le chat ID ne sont conservés qu’en mémoire de page et sont effacés à la désactivation.
- Les requêtes omettent les identifiants navigateur, ne suivent pas les redirections et n’envoient pas de référent.
- Un avertissement est affiché dans l’interface.

**Risque résiduel important :** l’API Telegram exige le token dans le chemin de l’URL. Le code client et les outils réseau du navigateur peuvent donc le voir, ainsi que tout code hostile de même origine. Le masquage visuel et l’absence de stockage persistant ne le rendent pas secret. N’utiliser qu’un bot dédié, révoquer immédiatement un token exposé et ne pas saisir de secret sensible sans relais serveur privé. La protection complète nécessite un backend avec secret conservé côté serveur.

### SEC-04 — CSP absente — corrigée côté document, limites d’hébergement

Une CSP hashée est maintenant déclarée dans `index.html` et la même politique se trouve dans `SignauxLive.html` : `default-src 'none'`, interdiction des objets, formulaires et frames imbriquées, scripts autorisés uniquement par hashes SHA-256, connexions limitées aux hôtes OKX/Kraken/Yahoo/Telegram et au projet Supabase Auth de Trading-fof, ainsi que `base-uri 'none'` et `upgrade-insecure-requests`. Une politique `no-referrer` est aussi déclarée.

`'unsafe-inline'` reste présent pour les styles, nécessaires aux styles intégrés et aux styles attribués par l’interface ; il n’est pas autorisé pour les scripts. `scripts/check-security.mjs` recalcule les hashes et échoue s’ils ne correspondent plus aux scripts.

**Limites GitHub Pages :** une balise meta ne peut pas fournir tous les en-têtes HTTP de sécurité et ne peut pas imposer `frame-ancestors`. Le workflow statique actuel ne configure pas d’en-têtes de réponse personnalisés ; la protection complète contre l’intégration en iframe et les en-têtes tels que `X-Content-Type-Options` exigent une plateforme ou un proxy qui les contrôle. La CSP meta est une défense en profondeur, pas un substitut à ces en-têtes.

### AUTH-01 — Inscription email/mot de passe — intégrée avec limite côté client

Un projet Supabase distinct, `trading-fof-auth` (`yxssdwryiiudtfdtmxmd`), est configuré pour les inscriptions email et l’URL GitHub Pages. Les comptes Trading-fof ne sont pas partagés avec RÉVISION INFAS. Le navigateur n’embarque qu’une clé Supabase publishable, prévue pour être publique ; aucune clé `secret` ou `service_role` n’est présente dans le dépôt. Le mot de passe n’est jamais écrit dans le stockage local ; le jeton de session l’est pour permettre de restaurer la connexion, avec renouvellement par l’API Auth.

**Limites importantes :** GitHub Pages livre le HTML/JavaScript à tous les visiteurs. Le verrouillage au démarrage masque l’interface, mais reste du code client modifiable et ne constitue pas un contrôle d’accès serveur ; il ne protège ni le code source ni des données/ressources publiques. Ne pas y placer de contenu privé. Pour imposer réellement l’accès, il faudra un backend/proxy authentifié ou un hébergement capable de protéger la page côté serveur. La confirmation email est désactivée (auto-confirmation) ; la récupération de mot de passe et la vérification d’adresse ne sont pas configurées et nécessiteraient un SMTP fiable. Le stockage local des jetons reste exposé à tout script exécuté sur la même origine.

Le projet Auth a été créé et configuré, mais aucune inscription réelle ni aucun test de connexion contre Supabase n’a été effectué pendant les vérifications automatisées.

### OBS-01 — Appels réseau sans délai — corrigé partiellement

Tous les appels `fetch` applicatifs passent par `fetchJSON()` : délai de 12 secondes avec `AbortController`, contrôle de `response.ok`, contrôle du type JSON lorsqu’il est fourni, `credentials: 'omit'`, `cache: 'no-store'`, `referrerPolicy: 'no-referrer'` et `redirect: 'error'`. Les bougies sont bornées/triées et doivent respecter les règles OHLC, avoir un prix positif, un timestamp millisecondes plausible et une amplitude maximale.

Il n’y a volontairement **pas de reprise automatique** : les fournisseurs peuvent limiter les requêtes et l’application utilise déjà un scan périodique configurable. Chaque cycle de scan ou de chargement du graphique partage désormais les requêtes de bougies identiques par marché/unité de temps, y compris un échec, ce qui évite les appels redondants entre profils et confirmations sans conserver de données entre les cycles. Aucun backoff, cache serveur ou limite de débit n’est possible dans le modèle statique ; les erreurs et `429` restent à gérer côté interface/utilisateur. Les champs de capital/risque rejettent les valeurs non finies, non positives ou hors plage numérique au lieu d’appliquer un défaut silencieux.

### OBS-02 — Bibliothèque intégrée ancienne — information, aucun avis npm trouvé

La page embarque Lightweight Charts `4.2.3`. Un `npm audit` ponctuel, exécuté dans un dossier temporaire avec cette version, a retourné **0 vulnérabilité connue** le 14 décembre 2026. Le registre npm renvoyait `5.4.0` comme version courante. La dépendance reste à mettre à jour et à tester lors d’une évolution planifiée ; elle n’a pas été remplacée dans cette réparation faute d’avis identifié et pour éviter un changement API non validé.

### OPS-01 — Runtime des actions GitHub — corrigé

Le premier déploiement Pages a réussi, mais ses annotations indiquaient que les actions épinglées ciblaient Node.js 20, désormais déprécié sur les runners et forcé vers Node.js 24. Les versions ont été mises à jour et restent épinglées par SHA immuable : `checkout` v7.0.1, `configure-pages` v6.0.0, `upload-pages-artifact` v5.0.0 et `deploy-pages` v5.0.1. Les trois actions JavaScript déclarent `node24` ; l’action composite d’upload utilise également `upload-artifact` v7.0.0 épinglée. Le run Pages `49519949081` sur le commit `3f110da` a terminé avec succès (build et déploiement) sans avertissement de runtime Node.js.

### Correctif fonctionnel associé — alerte du graphique

`graphAlert()` utilisait `rrT`/`tpRR` avant leur déclaration et pouvait échouer avant l’enregistrement. Les déclarations sont maintenant faites en premier ; la fonction attend le résultat de l’envoi Telegram et retourne séparément l’état de l’enregistrement local, de la tentative Telegram et de l’envoi confirmé. Le libellé distingue une alerte déclenchée d’un ordre exécuté.

## Vérifications effectuées

- `node scripts/check-security.mjs` : **réussi**. Vérifie que les deux pages sont identiques, que les actions du workflow sont épinglées par SHA, compile les deux scripts, recalcule leurs hashes CSP, vérifie les restrictions et le verrouillage initial, teste `fetchJSON()` avec des réponses simulées (succès, HTTP 204, HTTP 503, type non JSON et délai d’expiration), valide les paramètres de capital/risque, filtre des bougies OHLC valides/invalides, teste le client Supabase Auth avec un réseau simulé (inscription/connexion/renouvellement/déconnexion, restauration/normalisation de session et protection contre une réponse de renouvellement tardive après déconnexion), la déduplication des requêtes de bougies et le correctif de `graphAlert()`. Aucun appel réseau réel ni inscription de compte n’est fait par ce test.
- `git diff --check` : **réussi**.
- Workflow GitHub Pages `49519949081` : **build et déploiement réussis** sur le commit `3f110da`; aucune annotation de dépréciation Node.js dans ce run.
- Recherche statique des sinks DOM, des gestionnaires HTML inline, des URL `javascript:`, des scripts distants, des usages de `eval`/`Function` et des écritures Telegram persistantes : aucun nouveau vecteur non traité identifié dans les fichiers audités.
- Audit npm temporaire de `lightweight-charts@4.2.3` : **0 avis connus** au moment du contrôle.

**Non vérifié :** aucun navigateur/outil d’automatisation n’est disponible dans cet environnement ; il n’y a donc pas eu de test visuel ou de test dynamique complet, ni de vérification des réponses réelles des fournisseurs ou de Telegram. Ce rapport ne garantit pas l’absence de vulnérabilités inconnues, de compromission des fournisseurs, de données de marché erronées ou de risques propres au navigateur de l’utilisateur.

## Actions restantes recommandées

1. Pour une vraie protection du token Telegram, retirer l’appel direct et le remplacer par un relais serveur privé ; sinon, conserver l’avertissement et employer un bot à privilèges minimaux.
2. Pour vérifier les emails et permettre la récupération des mots de passe, configurer un fournisseur SMTP fiable dans le projet Auth ; l’auto-confirmation actuelle accepte des emails non vérifiés.
3. Pour réellement protéger l’application, remplacer le simple verrouillage client par un hébergement ou un proxy qui vérifie la session côté serveur.
4. Si l’hébergement évolue, imposer les en-têtes HTTP de sécurité côté plateforme/proxy, notamment `frame-ancestors`/`X-Frame-Options` et `X-Content-Type-Options`.
5. Revoir périodiquement la CSP, les fournisseurs de données et la version de Lightweight Charts ; recalculer les hashes en exécutant `node scripts/check-security.mjs` après toute modification des scripts inline.
6. Effectuer un test dans un navigateur réel avant tout usage de Telegram ou décision financière. Les résultats restent informatifs et ne représentent pas des ordres exécutés.
