# Fortschritt zum Verbesserungsplan A–Z

Fachliche Vorgabe: [`VERBESSERUNGSPLAN.md`](VERBESSERUNGSPLAN.md). Diese Datei hält fest, was erledigt ist, was gemessen wurde
und welche Entscheidungen unterwegs gefallen sind.

## Rahmen (vom Auftraggeber entschieden, 2026-12-24)

- Ohne Stopps durcharbeiten; Entscheidungen an I, J und L trifft der Bearbeiter und hält sie hier fest.
- Nach jedem Schritt `develop` pushen. `main`, Tags und Releases nur auf ausdrückliche Ansage (ein Push nach `main` veröffentlicht das Spiel).
- Die Tabelle „Vorgaben, die ich so annehme“ gilt komplett.
- Blender 4.5 für Brett-Kacheln, Symbole als SVG statt Aseprite.
- Gitflow: `main` ist der Produktions-Branch (kein eigener Branch `master`), Features unter `feature/<buchstabe>-<name>`.

## Werkzeuge

| Befehl | Zweck |
|---|---|
| `npm run check` | Alle Prüfungen: Typecheck, Lint, Unit-Tests, Build, E2E (`-- --quick` ohne Build und E2E) |
| `npm run bot -- 300` | Balance-Bericht je Modul |
| `npm run screens -- <ordner> <de\|en> <full\|low\|off>` | Alle Bildschirme in drei Größen aufnehmen (nicht eingecheckt) |

## Stand

| Schritt | Stand |
|---|---|
| A Ausgangslage | erledigt |

## A – Ausgangslage

Prüfungen auf `ae96df5`: Typecheck, Lint, Build und 361 Unit-Tests grün, E2E 17 grün und 1 übersprungen.

Zwei Messfehler vorab behoben:
- E2E lief auf Port 5173 und benutzte dort den Dev-Server eines anderen Projekts mit. Jetzt eigener Port 5273, kein Mitbenutzen.
- Der Bot hielt Karten wie `NOP` und `RET` für nicht gespielt (Vergleich über CPU + Handkarten).

Balance-Bot, 300 Läufe je Modul, Ascension 0:

| Modul | Siegquote | Kämpfe geschafft | Runden/Kampf | HP-Verlust/Kampf |
|---|---|---|---|---|
| netfilter | 22,3 % | 6,86 | 5,48 | 16,4 |
| ext4 | 15,0 % | 6,01 | 7,85 | 25,3 |
| nvidia | 43,7 % | 7,72 | 7,34 | 9,3 |
| wireguard | 15,0 % | 5,77 | 9,05 | 17,1 |
| bpf | 2,3 % | 3,83 | 6,12 | 23,6 |
| **Mittel** | **19,7 %** | | | |

## Offen für den Auftraggeber

- Spielspaß (Tor 1) können nur Testspieler beurteilen.
- Bildrate auf einem echten Mittelklasse-Handy.
- Klang und Musik anhören.
