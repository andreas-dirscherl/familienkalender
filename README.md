# Familienkalender

Erstelle Jahres- und Geburtstagskalender aus einer selbst gehosteten Immich-Mediathek. Die App verbindet sich serverseitig mit Immich und speichert Einstellungen und Gruppenzuordnungen lokal.

## Installation mit Docker / Unraid

### Alternative: Docker Compose

Repository auf dem Server bereitstellen, `.env.example` nach `.env` kopieren und `APPDATA_PATH` auf ein persistentes Verzeichnis setzen, z. B. `/mnt/user/appdata/familienkalender`. `PORT` bestimmt den Host-Port (Standard: 3000). Das Verzeichnis muss für die Container-UID/GID `1000:1000` beschreibbar sein. Zuerst die Authentifizierungsvariablen und den HTTPS-Proxy wie unten beschrieben einrichten. Danach:

```sh
docker compose up -d --build
```

Bei einem Update bestehende Kalenderdaten behalten und zuerst die Authentifizierungsvariablen und den HTTPS-Proxy wie unten beschrieben einrichten. Bis dahin verweigert die API den Zugriff.

### Unraid: Container über das Formular hinzufügen

Diese Anleitung gilt für **Docker → Add Container** in Unraid, nicht für Docker Compose. Feldnamen können je nach Unraid-Version geringfügig abweichen. Für Felder wie Icon und WebUI gegebenenfalls oben rechts die **erweiterte Ansicht** einschalten.

**Image vorbereiten:** Das Repository baut bei einem Push auf `main` das Image `ghcr.io/andreas-dirscherl/familienkalender:latest`. Nur bereits gepushte Änderungen sind darin enthalten. Insbesondere müssen die Benutzerverwaltung und die nachfolgenden Authentifizierungsvariablen in dem tatsächlich verwendeten Image vorhanden sein. Nach einem Push den erfolgreichen Build abwarten und das neue Image aktualisieren; ein älteres Image nicht unverändert ins Internet stellen.

Alternativ lässt sich auf dem Unraid-Server aus einer vollständigen Kopie des gewünschten Projektstands ein lokales Image bauen. Dabei müssen auch neue, noch nicht eingecheckte Dateien mitkopiert werden:

```sh
cd /pfad/zum/familienkalender
docker build -t familienkalender:lokal .
```

Anschließend unter **Docker → Add Container** eintragen:

| Feld | Wert |
| --- | --- |
| **Name** | `familienkalender` |
| **Repository** | `ghcr.io/andreas-dirscherl/familienkalender:latest` nach erfolgreichem Build; bei lokalem Build stattdessen `familienkalender:lokal` |
| **Network Type** | Ein vorhandenes, benutzerdefiniertes Docker-Bridge-Netzwerk, in dem auch der HTTPS-Reverse-Proxy erreichbar ist, z. B. `calendar-proxy`. Dieses Netzwerk muss vorher bestehen. |
| **WebUI** | Die eigene HTTPS-Adresse, z. B. `https://familienkalender.domain.de/` |
| **Icon URL** | `https://raw.githubusercontent.com/andreas-dirscherl/familienkalender/main/client/public/icons/icon-192.png` |
| **Console shell** | `sh`, falls angezeigt |
| **Privileged** | Aus |
| **Extra Parameters / Post Arguments** | Leer lassen; für eine optionale lokale Portfreigabe siehe unten. |

Der Proxy-Container muss im **selben benutzerdefinierten Netzwerk** sein. Ein solches Netzwerk lässt sich bei Bedarf auf dem Unraid-Terminal mit `docker network create calendar-proxy` anlegen. Ein bereits vom Proxy verwendetes benutzerdefiniertes Netzwerk kann stattdessen genutzt werden; Änderungen an dessen Netzwerkzuordnung können andere Dienste beeinflussen.

Dort kann der Proxy den Familienkalender über `http://familienkalender:3000` erreichen. Das ist eine interne HTTP-Verbindung; der Browser verbindet sich ausschließlich per HTTPS mit dem Proxy. Der Name im Proxy-Ziel muss dem tatsächlich vergebenen Container-Namen entsprechen. Ein Docker-Netzwerk ist keine vollständige Sicherheitsgrenze: Nur vertrauenswürdige Container anschließen und den Zugang zu Unraid und Docker einschränken.

Unter **Add another Path, Port, Variable, Label or Device** folgende Einträge ergänzen:

| Typ | Name / Key | Wert bzw. Zuordnung | Erforderlich |
| --- | --- | --- | --- |
| Path | z. B. `Appdata` | **Container Path:** `/app/data`; **Host Path:** `/mnt/user/appdata/familienkalender`; **Access Mode:** Read/Write | Ja |
| Variable | `AUTH_PUBLIC_URL` | Exakte öffentliche bzw. intern genutzte HTTPS-Origin, z. B. `https://familienkalender.domain.de`, ohne abschließenden Schrägstrich | Ja |
| Variable | `AUTH_HTTP_URL` | Nur für den unverschlüsselten lokalen Notzugang: exakte HTTP-Adresse mit privater IPv4 und Host-Port, z. B. `http://192.168.178.162:30003` | Optional |
| Variable | `AUTH_SECRET` | Ein eigener, zufälliger geheimer Wert mit mindestens 32 Zeichen | Ja |
| Variable | `AUTH_SETUP_CODE` | Ein zweiter, unabhängig erzeugter geheimer Wert mit mindestens 32 Zeichen; nach der Ersteinrichtung entfernen | Nur für die Ersteinrichtung |
| Variable | `AUTH_TRUST_PROXY` | Die **vom Kalender-Container aus gesehene Quell-IP** des vertrauenswürdigen Reverse-Proxys, z. B. dessen feste IP im gemeinsamen Docker-Netz; mehrere Adressen kommagetrennt | Optional, siehe Proxy-Vertrauen |
| Variable | `IMMICH_ALLOWED_HOSTS` | Erlaubter Immich-Host einschließlich Port, z. B. `immich:2283`; mehrere Hosts kommagetrennt. Der Wert muss zum Host in der später eingetragenen Immich-URL passen. | Empfohlen |

Für das gemeinsame Docker-Netz ist **kein Port-Eintrag** erforderlich. `PORT=3000`, `DATA_DIR=/app/data` und `NODE_ENV=production` sind bereits im Image gesetzt. `APPDATA_PATH` und `BIND_ADDRESS` sind dagegen Compose-Platzhalter und keine Variablen für das Unraid-Containerformular. Die Container-UID/GID ist `1000:1000`; das Appdata-Verzeichnis muss beschreibbar sein. `PUID` und `PGID` werden von diesem Image nicht ausgewertet. Für ein Update denselben Appdata-Pfad weiterverwenden und nicht zwei Instanzen gleichzeitig darauf zugreifen lassen.

Je einen unabhängigen Wert für `AUTH_SECRET` und `AUTH_SETUP_CODE` erzeugen, beispielsweise zweimal auf dem Unraid-Terminal:

```sh
openssl rand -base64 48
```

Die Ausgaben getrennt in die passenden Felder einfügen. `AUTH_SECRET` dauerhaft unverändert und sicher aufbewahren. Umgebungsvariablen sind für Personen mit Zugriff auf Unraid bzw. Docker einsehbar; eine eventuelle Maskierung im Formular ist keine Verschlüsselung.

**Proxy-Vertrauen:** Für die HTTPS-Erkennung ist `AUTH_TRUST_PROXY` nicht erforderlich. Ohne diese Einstellung werden Anfragen über den Proxy für die IP-basierte Begrenzung dessen Adresse zugeordnet. Soll stattdessen die Client-IP berücksichtigt werden, eine feste Proxy-IP im gemeinsamen Netzwerk verwenden und ausschließlich diese Adresse in `AUTH_TRUST_PROXY` eintragen. Sie muss die Adresse sein, von der die Verbindung tatsächlich beim Kalender ankommt; sie kann von der LAN-Adresse des Unraid-Hosts abweichen. Auf dem Unraid-Terminal lassen sich die Netzadressen eines Containers anzeigen:

```sh
docker inspect --format '{{range $name, $network := .NetworkSettings.Networks}}{{$name}}: {{$network.IPAddress}}{{"\n"}}{{end}}' PROXY-CONTAINERNAME
```

`PROXY-CONTAINERNAME` durch den tatsächlichen Namen ersetzen und die Adresse des gemeinsamen Netzwerks prüfen. Bei Host-Netzwerk, weiteren Proxys oder NAT kann die tatsächlich ankommende Adresse anders sein; nicht blind `127.0.0.1` oder ein ganzes Subnetz vertrauen. Der Proxy muss `X-Forwarded-Proto: https` setzen und von Clients gelieferte Weiterleitungsheader ersetzen. Ändert sich seine Quell-IP, muss `AUTH_TRUST_PROXY` angepasst und der Kalender-Container neu erstellt werden.

Den Container erstellen und den Proxy für die gewählte HTTPS-Adresse konfigurieren. Beispielsweise werden im Nginx Proxy Manager als Domain `familienkalender.domain.de`, als Scheme `http`, als Forward Hostname `familienkalender` und als Forward Port `3000` eingetragen. Zusätzlich ist ein gültiges Zertifikat für die Domain nötig; der Domainname muss von den verwendeten Geräten auf den Proxy aufgelöst werden. Ein Zugriff ausschließlich im lokalen Netz ist möglich und erfordert keine Portweiterleitung ins Internet. Danach die HTTPS-Adresse öffnen und mit `AUTH_SETUP_CODE` das erste Administratorkonto anlegen sowie den Authenticator und die Wiederherstellungscodes einrichten. Anschließend den Container in Unraid bearbeiten, `AUTH_SETUP_CODE` entfernen und die Änderung übernehmen. Die Immich-Verbindung kann nur ein Administratorkonto einrichten.

**Optional: Host-Port 30003.** Für den oben beschriebenen Proxy im gemeinsamen Docker-Netz ist er nicht nötig. Soll stattdessen ein auf dem Unraid-Host selbst laufender Proxy über `127.0.0.1:30003` zugreifen, bei **Network Type** `bridge` wählen und in der erweiterten Ansicht ausschließlich unter **Extra Parameters** `--publish=127.0.0.1:30003:3000/tcp` eintragen. Dafür keinen zusätzlichen Port-Eintrag für denselben Container-Port anlegen. Ein Proxy in einem anderen Container erreicht damit nicht automatisch die Loopback-Adresse des Hosts; dafür das gemeinsame Netzwerk verwenden. Bei Docker-Versionen vor 28.0.0 ist die Isolation von Loopback-Portfreigaben laut [Docker-Dokumentation](https://docs.docker.com/engine/network/port-publishing/) unter Umständen unzureichend. Ein gewöhnlicher Port-Eintrag `30003 → 3000` ohne Host-IP kann dagegen auf allen Schnittstellen lauschen. Den Backend-Port weder ins Internet weiterleiten noch als Ersatz für den HTTPS-Proxy verwenden; nötigenfalls zusätzlich per Firewall auf den Proxy beschränken.

**Optional: lokaler HTTP-Notzugang.** Für den Zugriff bei Proxy-Ausfall `AUTH_HTTP_URL` explizit setzen, z. B. `http://192.168.178.162:30003`, und den Container-Port `3000` über den Host-Port `30003` im lokalen Netz erreichbar machen. In Unraid entspricht das einem Port-Eintrag **Host Port** `30003`, **Container Port** `3000`, Protokoll TCP. Einen passenden bereits vorhandenen Eintrag nicht doppelt anlegen; nicht gleichzeitig die oben genannte Loopback-Freigabe verwenden. Bei Compose `AUTH_HTTP_URL`, `PORT=30003` und `BIND_ADDRESS` auf die private Host-IP setzen. Ändert sich die IP oder der Port, muss `AUTH_HTTP_URL` angepasst und der Container neu erstellt werden. Nur private IPv4-Adressen oder Loopback sind zulässig; die Adresse muss exakt der im Browser verwendeten entsprechen. Die HTTPS- und HTTP-Adressen verwenden getrennte Anmeldungen, die beide zum Gerätelimit zählen.

**Achtung:** Über HTTP sind Passwort, Authenticator-Code, Sitzung und Kalenderdaten im Netzwerk unverschlüsselt mitlesbar. Den Port niemals ins Internet weiterleiten und per Firewall auf vertrauenswürdige lokale Geräte begrenzen. Installation als PWA und Push-Benachrichtigungen funktionieren über eine normale HTTP-IP nicht zuverlässig bzw. werden vom Browser gesperrt. Für den regulären Zugriff HTTPS verwenden.

Das Icon wird aus dem öffentlichen GitHub-Repository geladen; die URL enthält keine Zugangsdaten. Weitere Informationen zu den Formularfeldern bietet die [Unraid-Dokumentation](https://docs.unraid.net/unraid-os/using-unraid-to/run-docker-containers/managing-and-customizing-containers/).

Die App ist eine installierbare Web-App (PWA). Die Installation erfordert HTTPS mit einem vom Browser als vertrauenswürdig akzeptierten Zertifikat. Die App erstellt selbst kein Zertifikat. Ein Reverse-Proxy (z. B. Nginx Proxy Manager, Caddy oder Traefik) stellt HTTPS bereit. Eine stabile Domain wie `familienkalender.domain.de` vermeidet Zertifikatswechsel bei geänderter interner Server-IP.

Das Volume wird nach `/app/data` eingebunden und enthält `auth.sqlite` (Konten, Sitzungen, 2FA und Push-Schlüssel), `config.json` (Verbindung, Personen-Gruppen, Alben), `people.json` und `drafts/`. Für ein konsistentes Backup den Container stoppen und das gesamte Verzeichnis einschließlich eventuell vorhandener SQLite-WAL-Dateien sichern. `AUTH_SECRET` getrennt und sicher mitsichern: Ohne denselben Schlüssel können bestehende 2FA-Daten unbrauchbar werden. Zugriff auf Daten und Backups streng beschränken. Die Personenliste wird im Hintergrund aktualisiert; der Immich-Server muss vom Container aus erreichbar sein. `localhost` bezeichnet innerhalb des Containers nicht den Unraid-Host.

Nach der Anmeldung kann ausschließlich ein Administratorkonto die Immich-URL und den API-Key einrichten oder ändern. Der Schlüssel benötigt `person.read`, `album.read`, `asset.read`, `asset.view` und `asset.download`. Personen und deren Geburtsdaten werden in Immich gepflegt. Alle Konten teilen Kalender, Gruppen und Albenauswahl.

### Anmeldung und sicherer Betrieb

1. Bei Compose in `.env`, beim Unraid-Formular in den Variablenfeldern `AUTH_PUBLIC_URL` auf die exakte HTTPS-Adresse ohne abschließenden Schrägstrich setzen, z. B. `https://familienkalender.domain.de`. `AUTH_SECRET` und `AUTH_SETUP_CODE` mit zwei **unabhängigen**, zufälligen Werten von mindestens 32 Zeichen belegen, z. B. jeweils mit `openssl rand -base64 48` erzeugen. Niemals Beispiele als Geheimnisse verwenden.
2. Den Reverse-Proxy so einrichten, dass nur er den Backend-Port erreichen kann, und HTTPS sowie den korrekten `X-Forwarded-Proto`-Header verwenden. Compose bindet den Port standardmäßig an `127.0.0.1`; bei einem Proxy auf einem anderen Host muss `BIND_ADDRESS` auf eine passende private Schnittstelle gesetzt und der Zugriff zusätzlich per Firewall auf den Proxy beschränkt werden. Alternativ Container über ein privates Docker-Netz verbinden. Den Backend-Port **nicht ins Internet freigeben**.
3. Optional für die IP-basierte Begrenzung in `AUTH_TRUST_PROXY` ausschließlich die tatsächlich am Backend ankommenden Quell-IP-Adressen der vertrauenswürdigen Proxys kommagetrennt eintragen. Der Proxy muss von außen gelieferte Weiterleitungsheader ersetzen. Keine allgemein erreichbaren Netze oder pauschal alle Proxys vertrauen.
4. `IMMICH_ALLOWED_HOSTS` auf die tatsächlich genutzten Immich-Hosts einschließlich Port begrenzen. Container starten, die HTTPS-Adresse öffnen und mit dem Einrichtungscode das erste Administratorkonto erstellen. Den Einrichtungscode anschließend aus `.env` bzw. aus dem Unraid-Formular entfernen und den Container neu erstellen; `AUTH_SECRET` muss unverändert bleiben.
5. Für jedes Konto beim ersten Login einen Authenticator einrichten und die angezeigten Wiederherstellungscodes sicher und getrennt vom Gerät aufbewahren. Administratoren können weitere Konten erstellen. Ein vorläufiges Passwort muss sicher über einen separaten Kanal übermittelt und anschließend geändert werden. Ohne Authenticator oder Wiederherstellungscode ist kein Login möglich; bei Verlust kann ein anderes Administratorkonto das betroffene Konto löschen und neu anlegen. Für den Verlust des letzten Administratorkontos gibt es keine automatische Wiederherstellung.

Bis zu vier vollständig angemeldete Sitzungen pro Konto sind möglich. Beim fünften Gerät muss eine vorhandene Sitzung ausgewählt und abgemeldet werden. Unter „Konto“ lassen sich Geräte widerrufen, das Passwort ändern und Benachrichtigungen für das jeweilige Gerät aktivieren. Bei fehlgeschlagenen Anmeldungen werden allgemeine Web-Push-Meldungen an aktivierte Geräte versendet; Browserfreigabe, Internetverbindung und Erreichbarkeit des jeweiligen Browser-Push-Dienstes sind erforderlich. Eine Zustellung ist nicht garantiert; die Meldung enthält keine Kontodaten. Auf iOS/iPadOS kann Push die Installation zum Home-Bildschirm voraussetzen.

Absolute Sicherheit kann nicht garantiert werden. Vor einer Internetfreigabe sind eine unabhängige Sicherheitsprüfung, laufende Updates und eine gehärtete Reverse-Proxy-/Firewall-Konfiguration erforderlich; ein VPN oder zusätzlicher vorgeschalteter Zugriffsschutz bleibt empfehlenswert. Die Anwendung ist für eine einzelne Serverinstanz vorgesehen. Änderungen an Proxy-IP, Domain oder Zertifikat müssen kontrolliert in der Konfiguration nachvollzogen werden.

## Kalender erstellen

Personen gruppieren, gegebenenfalls Alben auswählen und Jahr, Format, Ausrichtung, Anzahl Fotos und Deckblatt einstellen. Fotos mit Geburtstagskind und Familienmitglied werden bevorzugt; wenn keine gefunden werden, folgen Einzelfotos bzw. ausgewählte Alben. In der Vorschau lässt sich der Bildausschnitt direkt im Kalender mit Maus oder Finger verschieben. Alternativ ein Foto auswählen und die Pfeiltasten oder die eingeblendeten Pfeil-Schaltflächen verwenden. Fotos lassen sich dort auch austauschen.

Beim Erstellen der Vorschau werden zunächst Familienfotos seitenweise geladen und anschließend die Monate zusammengestellt. Der Status zeigt die aktuelle Person, den Monat und gegebenenfalls Wiederholungsversuche; die Suche lässt sich abbrechen. Vorübergehend fehlgeschlagene Fotoanfragen werden bis zu zweimal wiederholt, bei Problemen auf der ersten Seite mit kleineren Seiten. Bei großen Mediatheken kann dies dauern. Fehler erscheinen direkt über dem Vorschau-Button; bei einem Verbindungsfehler Immich-Erreichbarkeit, API-Berechtigungen und Serverauslastung prüfen.

In der Vorschau können Deckblatt und alle Monate über die Seitenauswahl bearbeitet werden. Das Deckblatt erhält zunächst die Fotos des ersten Monats mit Bildern; seine Fotos und Bildausschnitte lassen sich danach unabhängig ändern. Für jedes ausgewählte Foto stehen eine Vergrößerung von 100 bis 300 Prozent und eine Rücksetzung des Ausschnitts zur Verfügung. Das allgemeine Seitenlayout, die Farbwelt und die Schriftgröße gelten für den gesamten Kalender.

Unter „Seitenvorlage“ lassen sich für das Deckblatt und jeden Monat unabhängig ein bis vier Fotos sowie die Anordnung „Klassisch“, „Nebeneinander“, „Übereinander“ oder „Blickfang“ auswählen. Beim Verringern der Fotozahl bleiben ausgeblendete Fotos und ihre Ausschnitte erhalten; beim Erhöhen erscheinen sie wieder und verfügbare Vorschläge werden ergänzt. Optional schmücken SVG-Grafiken zu Weihnachten, Fasching, Ostern oder Hochzeitstagen die jeweilige Seite. Alle Einstellungen erscheinen auch im Druck und werden im Entwurf gespeichert; ältere Entwürfe behalten beim Öffnen ihr bisheriges Aussehen.

Unter „Kalender“ können weitere Ereignisse einmalig oder jährlich angelegt und optional mit mehreren benannten Immich-Personen verknüpft werden, auch wenn diese keinen Geburtstag haben. Über das Suchfeld lassen sich Personen hinzufügen; ein Klick auf ein Personen-Badge entfernt die Verknüpfung wieder. Für ein Ereignis mit Personen sucht die App ein Foto, auf dem alle verknüpften Personen erkannt wurden. Es erscheint im Tagesfeld und, sofern dort Platz ist, bei den Monatsfotos. Ist kein gemeinsames Foto oder nicht genug Platz vorhanden, zeigt die App einen Hinweis. Ausgewählte Alben schränken auch diese Fotosuche ein. Ereignisse und ihre Fotoauswahl werden im Entwurf gespeichert.

Unter „Kalender“ lassen sich bayerische gesetzliche Feiertage sowie Schulferien und weitere unterrichtsfreie Tage getrennt einschalten. Mariä Himmelfahrt gilt nur in bestimmten Gemeinden, das Friedensfest nur in der Stadt Augsburg; beide sind deshalb separat auswählbar. Schulfreie Tage werden im Kalender markiert. Bei eingeschalteten Terminen wird im kleinen Format und im Querformat die Fotofläche zugunsten der Tagesfelder begrenzt. Die Ferientermine stammen aus dem [Kalender des Bayerischen Kultusministeriums](https://www.km.bayern.de/ferientermine-abonnieren). Es sind nur Kalenderjahre verfügbar, für die der Kalender vollständige Termine enthält; bei fehlenden Daten informiert die App. Beim Erstellen werden die Termine im Entwurf gespeichert und beim späteren Öffnen auch ohne erneuten Abruf angezeigt. Über „Termine neu laden“ können sie aktualisiert werden. Der Abruf erfolgt durch den App-Server ohne Immich-Zugangsdaten oder persönliche Daten.

Geburtstage und jährlich wiederkehrende Ereignisse am 29. Februar werden in Nicht-Schaltjahren am 28. Februar angezeigt. Einmalige Ereignisse erscheinen nur in ihrem angegebenen Jahr.

„Drucken / PDF speichern“ öffnet den Druckdialog. Dort **Als PDF speichern**, das gewählte Papierformat und die gewählte Ausrichtung sowie **100 % / tatsächliche Größe** einstellen. Browser-Kopf- und Fußzeilen deaktivieren. Die App verwendet Immich-Vorschaubilder und randlose `@page`-Regeln. Die erreichbare Druckauflösung hängt von den Bildern und den Druckeinstellungen ab; eine starke Vergrößerung kann sie verringern.

## Entwicklung

Node.js 24 vorausgesetzt. Auch lokal benötigt das Backend die oben beschriebenen Authentifizierungsvariablen und einen korrekt konfigurierten HTTPS-Proxy:

```sh
cd server && npm ci && DATA_DIR=../data npm start
cd client && npm ci && npm run dev
```

Der Vite-Entwicklungsserver leitet `/api` an Port 3000 weiter. Frontend-Prüfungen: `cd client && npm test && npm run lint && npm run build`. Backend-Prüfungen: `cd server && npm test`.

