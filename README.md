# Trading-fof

Application HTML/JavaScript statique pour afficher des analyses techniques et des signaux courants. Elle lit des données publiques de marché ; aucun appel de placement d’ordre chez un courtier n’a été trouvé. L’accès à l’interface utilise Supabase Auth avec des comptes email/mot de passe isolés de RÉVISION INFAS.

## Fichiers

- [`index.html`](./index.html) — version utilisée par le workflow GitHub Pages.
- [`SignauxLive.html`](./SignauxLive.html) — copie synchronisée de l’application.
- [`SECURITY_AUDIT.md`](./SECURITY_AUDIT.md) — constats, corrections et limites de sécurité.

Le workflow Pages publie uniquement `index.html` et `.nojekyll`.

## Vérification

Avec Node.js 18 ou plus récent :

```sh
node scripts/check-security.mjs
```

Ce contrôle vérifie les hashes CSP et la syntaxe des scripts, les SHA épinglés du workflow, exerce le réseau et le client Supabase Auth avec des réponses simulées, teste la restauration et la normalisation des sessions ainsi que la course déconnexion/renouvellement, le filtrage OHLC, les entrées de capital/risque, la déduplication des requêtes de bougies et le correctif de `graphAlert()`, puis vérifie la synchronisation des deux pages. Il ne crée aucun compte et n’effectue aucun appel réel à Supabase, aux fournisseurs de marché ou à Telegram ; il ne remplace pas un test dans un navigateur.

Les champs de capital et de risque doivent contenir des nombres finis strictement positifs ; les valeurs vides, partielles ou trop grandes sont rejetées au lieu d’être remplacées silencieusement. Chaque cycle de scan ou de chargement du graphique partage les mêmes bougies pour un couple marché/unité de temps : les requêtes identiques (y compris les échecs) ne sont faites qu’une fois durant ce cycle. Cela réduit la pression sur les fournisseurs et évite que plusieurs vues/profils d’un même chargement calculent sur des instantanés différents. Ce cache est éphémère et ne modifie ni la stratégie ni les données du prochain cycle.

## Authentification

- Le projet Supabase séparé `trading-fof-auth` (`yxssdwryiiudtfdtmxmd`) gère les comptes Trading-fof ; les comptes de RÉVISION INFAS ne sont pas partagés.
- L’inscription et la connexion utilisent email + mot de passe. L’interface impose au moins 8 caractères et ne stocke jamais le mot de passe. Les jetons de session sont conservés dans le stockage local du navigateur et renouvelés via Supabase.
- L’auto-confirmation email est activée pour permettre l’inscription immédiate ; l’adresse email n’est donc pas vérifiée. La réinitialisation du mot de passe et la vérification email nécessitent une configuration SMTP et ne sont pas incluses.
- GitHub Pages sert toujours le HTML et le JavaScript publiquement. Le verrouillage de l’interface est côté navigateur et peut être contourné ; il ne protège pas le code source ou les appels publics. Pour imposer l’accès à du contenu réellement privé, il faudra déplacer le contrôle derrière un serveur ou un proxy authentifié.

## Limites de sécurité importantes

Telegram reste optionnel. Son token n’est plus enregistré dans le stockage persistant et n’est gardé qu’en mémoire jusqu’au rechargement/à la fermeture de la page. Comme le site est statique, le navigateur doit toutefois appeler Telegram directement : le token demeure visible au code client et dans les outils réseau. Pour le protéger réellement, il faut un relais serveur privé ; voir l’audit avant d’y saisir un token.

Les repères du graphique signalent des configurations actuelles : ils ne représentent pas des ordres exécutés. L’historique local de signaux ne constitue ni une preuve d’exécution ni un backtest.
