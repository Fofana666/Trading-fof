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

Ce contrôle vérifie les hashes CSP et la syntaxe des scripts, les SHA épinglés du workflow, exerce le wrapper réseau avec des réponses simulées, teste le filtrage OHLC et le correctif de `graphAlert()`, puis vérifie la synchronisation des deux pages. Il n’effectue aucun appel de marché ni envoi Telegram et ne remplace pas un test d’intrusion dans un navigateur.

## Limites de sécurité importantes

Telegram reste optionnel. Son token n’est plus enregistré dans le stockage persistant et n’est gardé qu’en mémoire jusqu’au rechargement/à la fermeture de la page. Comme le site est statique, le navigateur doit toutefois appeler Telegram directement : le token demeure visible au code client et dans les outils réseau. Pour le protéger réellement, il faut un relais serveur privé ; voir l’audit avant d’y saisir un token.

Les repères du graphique signalent des configurations actuelles : ils ne représentent pas des ordres exécutés. L’historique local de signaux ne constitue ni une preuve d’exécution ni un backtest.
