# Familienkalender

Erstelle Jahres- und Geburtstagskalender aus einer selbst gehosteten Immich-Mediathek. Die App verbindet sich serverseitig mit Immich und speichert Einstellungen und Gruppenzuordnungen lokal.

## Installation mit Docker / Unraid

Repository auf dem Server bereitstellen, `.env.example` nach `.env` kopieren und `APPDATA_PATH` auf ein persistentes Verzeichnis setzen, z. B. `/mnt/user/appdata/familienkalender`. `PORT` bestimmt den Host-Port (Standard: 3000). Das Verzeichnis muss für die Container-UID/GID `1000:1000` beschreibbar sein. Dann:

```sh
docker compose up -d --build
```

Die App ist eine installierbare Web-App (PWA): Der Browser bietet „App installieren“ an, die App erscheint dann mit eigenem Symbol und Fenster. Browser erlauben das aus Sicherheitsgründen nur über **HTTPS** (oder `localhost`); unter `http://SERVER-IP:3000` ist eine Installation nicht möglich. Dafür die App hinter einem Reverse-Proxy mit Zertifikat betreiben (z. B. Nginx Proxy Manager, Caddy, Traefik oder Tailscale Serve).

Die App unter `http://SERVER-IP:3000` öffnen. Das Volume wird nach `/app/data` eingebunden und enthält alles, was die App speichert: `config.json` (Verbindung, Personen-Gruppen, Alben), `people.json` (synchronisierte Personen aus Immich) und `drafts/` (Kalender-Entwürfe). Diese Daten bleiben bei einem Container-Neustart oder -Update erhalten, solange `APPDATA_PATH` auf ein persistentes Host-Verzeichnis zeigt; ein Backup dieses Verzeichnisses sichert alles. Die Personenliste wird beim Start im Hintergrund aktualisiert: Die ersten Personen erscheinen sofort, die übrigen werden Seite für Seite nachgeladen und tauchen in der App nach und nach auf. Sie lässt sich in der App jederzeit neu synchronisieren. Der Immich-Server muss vom Container aus erreichbar sein. Bei getrennten Compose-Projekten kann dazu eine im Docker-Netz erreichbare Adresse erforderlich sein; `localhost` bezeichnet innerhalb des Containers nicht den Unraid-Host.

Beim ersten Start Immich-URL und API-Key eingeben. Der Schlüssel benötigt `person.read`, `album.read`, `asset.read`, `asset.view` und `asset.download`. Personen und deren Geburtsdaten werden in Immich gepflegt. Gruppen und optional gewählte Alben werden in der App gespeichert.

Die App hat keine eigene Anmeldung. Nur in einem vertrauenswürdigen Netzwerk betreiben oder durch einen authentifizierenden Reverse-Proxy schützen. Optional beschränkt `IMMICH_ALLOWED_HOSTS` die erreichbaren Immich-Hosts (siehe `server/README.md`). Der API-Key wird lokal in `/app/data` gespeichert; Zugriff auf dieses Verzeichnis und Backups entsprechend einschränken. Beim Ändern der Immich-URL muss der API-Key erneut eingegeben werden.

## Kalender erstellen

Personen gruppieren, gegebenenfalls Alben auswählen und Jahr, Format, Ausrichtung, Anzahl Fotos und Deckblatt einstellen. Fotos mit Geburtstagskind und Familienmitglied werden bevorzugt; wenn keine gefunden werden, folgen Einzelfotos bzw. ausgewählte Alben. Im Vorschaufenster lassen sich Fotos austauschen und Bildausschnitte verschieben.

Geburtstage am 29. Februar werden in Nicht-Schaltjahren am 28. Februar angezeigt.

„Drucken / PDF speichern“ öffnet den Druckdialog. Dort **Als PDF speichern**, das gewählte Papierformat und die gewählte Ausrichtung sowie **100 % / tatsächliche Größe** einstellen. Browser-Kopf- und Fußzeilen deaktivieren. Die App nutzt Originalbilder und randlose `@page`-Regeln; bei im Browser nicht darstellbaren Originalformaten wird das Immich-Vorschaubild verwendet. Die erreichbare Druckauflösung hängt von den Bildern und den Druckeinstellungen ab.

## Entwicklung

Node.js 24 vorausgesetzt:

```sh
cd server && npm ci && DATA_DIR=../data npm start
cd client && npm ci && npm run dev
```

Der Vite-Entwicklungsserver leitet `/api` an Port 3000 weiter. Frontend-Prüfungen: `cd client && npm test && npm run lint && npm run build`. Backend-Prüfungen: `cd server && npm test`.
