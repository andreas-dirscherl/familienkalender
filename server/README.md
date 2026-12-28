# Calendar backend

Run `npm ci` and `npm start` in this directory with Node.js 24 or newer. The server listens on `PORT` (default 3000). Set `DATA_DIR` to a writable persistent directory for local development; it defaults to `/app/data`. Configuration is stored there in `config.json` with owner-only permissions. Existing keys are retained when a blank key is submitted for the same server; changing servers requires a key.

The server serves `/app/client/dist` when present, otherwise `../client/dist`. The Immich API key needs `person.read` (including person thumbnails), `album.read`, `asset.read` (search), `asset.view` (asset thumbnails), and `asset.download` (original files). Connection testing checks people and albums access; it does not verify asset permissions.

Authentication requires `AUTH_PUBLIC_URL`, `AUTH_SECRET` and an HTTPS reverse proxy. An optional `AUTH_HTTP_URL` enables unencrypted emergency access on an exact private IPv4 origin; see the root README for the risks and setup. See also the root README for proxy trust, backup, and security limitations. Only administrators may change or test Immich credentials. Set `IMMICH_ALLOWED_HOSTS` to a comma-separated list of permitted Immich hosts, including ports when applicable (for example `immich:2283`), to restrict outbound destinations. Redirects from Immich are not followed. The per-process IP rate limit is not a substitute for reverse-proxy protection.

Run tests with `npm test`.
