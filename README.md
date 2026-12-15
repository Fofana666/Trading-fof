# Trading-fof

Application HTML/JavaScript statique pour afficher des analyses techniques et des signaux courants. Elle lit des données publiques de marché ; aucun appel de placement d’ordre chez un courtier n’a été trouvé.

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

Ce contrôle vérifie les hashes CSP et la syntaxe des scripts, les SHA épinglés du workflow, exerce le wrapper réseau avec des réponses simulées, teste le filtrage OHLC, les entrées de capital/risque et la déduplication des requêtes de bougies pendant un scan, ainsi que le correctif de `graphAlert()`, puis vérifie la synchronisation des deux pages. Il n’effectue aucun appel de marché ni envoi Telegram et ne remplace pas un test dans un navigateur.

Les champs de capital et de risque doivent contenir des nombres finis strictement positifs ; les valeurs vides, partielles ou trop grandes sont rejetées au lieu d’être remplacées silencieusement. Chaque cycle de scan ou de chargement du graphique partage les mêmes bougies pour un couple marché/unité de temps : les requêtes identiques (y compris les échecs) ne sont faites qu’une fois durant ce cycle. Cela réduit la pression sur les fournisseurs et évite que plusieurs vues/profils d’un même chargement calculent sur des instantanés différents. Ce cache est éphémère et ne modifie ni la stratégie ni les données du prochain cycle.

## Limites de sécurité importantes

Telegram reste optionnel. Son token n’est plus enregistré dans le stockage persistant et n’est gardé qu’en mémoire jusqu’au rechargement/à la fermeture de la page. Comme le site est statique, le navigateur doit toutefois appeler Telegram directement : le token demeure visible au code client et dans les outils réseau. Pour le protéger réellement, il faut un relais serveur privé ; voir l’audit avant d’y saisir un token.

Les repères du graphique signalent des configurations actuelles : ils ne représentent pas des ordres exécutés. L’historique local de signaux ne constitue ni une preuve d’exécution ni un backtest.
