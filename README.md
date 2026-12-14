# Trading-fof

## Fichier importé

- [SignauxLive.html](./SignauxLive.html) — interface de signaux de trading récupérée dans Google Drive le 14 décembre 2026. L'enveloppe Cloudflare a été retirée pour permettre l'exécution locale.

## Audit de sécurité

Voir [SECURITY_AUDIT.md](./SECURITY_AUDIT.md) pour le périmètre, les constats et les limites de l'audit.

- Aucun appel de placement d'ordre chez un courtier n'a été identifié ; la page lit des données de marché et calcule des signaux.
- Le scan périodique, le suivi du graphique et les alertes Telegram sont désactivés par défaut. Si Telegram est configuré, son token est stocké dans le navigateur.
