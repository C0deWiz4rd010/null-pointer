# NULL_POINTER: Verbesserungsplan A–Z

## Context

NULL_POINTER ist technisch solide (v0.2.0: 90 Karten, 5 Module, 14 Gegner, Tests, PWA). Drei Dinge bremsen das Spiel:

1. **Gameplay:** Das Hex-Brett ist fast nur Kulisse. 3 von 90 Karten bewegen dich, 47 von 49 Einzelziel-Karten reichen 2+ Felder weit, Gegnerangriffe zeigen keine Zielfelder. Dazu kommen Regelfehler.
2. **Figuren:** Jede Figur ist ein Kreis mit zwei Zeichen. Alle 5 Module sehen auf dem Brett gleich aus. Die Engine meldet nicht, wer wen angreift, daher kann heute nichts richtig animiert werden.
3. **Darstellung:** Ein ganzer Gegnerzug passiert in einem einzigen Frame. Der letzte Treffer eines Kampfes wird sofort vom Belohnungsbildschirm verdeckt.

**Deine Entscheidungen:** Neon-Vektor-Rigs · schräges 2.5D-Brett · Gameplay ausbauen (nicht ersetzen) · Blender und Aseprite sind vorhanden.

**Grundlage:** Quellcode-Analyse durch 6 Spezialisten-Agenten mit Gegenprüfung. Das Spiel wurde dabei **nicht gestartet** (`node_modules` fehlt lokal). Alle Zahlen für neue Regeln sind Startwerte und werden mit Bot und Playtest eingestellt.

### Vorgaben, die ich so annehme (bitte bei der Freigabe ändern, falls anders gewünscht)

| Thema | Annahme |
|---|---|
| Verteidigung | Gemischt: etwa die Hälfte der Angriffe ausweichbar, Rüstung bleibt wichtig |
| Alte Spielstände/Seeds | Dürfen **einmal** brechen, gebündelt unter einer neuen Regelversion |
| Lauflänge | 15 Etagen statt 12 |
| Undo | Ja, bis Karten gezogen wurden oder Zufall im Spiel war |
| `0x7F` löscht Karten | Bleibt als Belohnung, höchstens 1× pro Kampf |
| Brett | Bleibt bei 19 Feldern, Neigung wird einmal in Schritt J festgelegt |
| Git | Commits pro Schritt auf Feature-Branches. **Push, Merge nach `main` und Release nur nach deinem OK** |

### Farb- und Formregel für alles
Grün/Cyan = Spieler · Magenta/Rot = Gegner · Gelb = nur wählbares Ziel · Rot schraffiert = Gefahr. Kontur, Kern und Sockel zeigen immer die Seite. Die Identität kommt aus der **Silhouette**, die Akzentfarbe ist klein. Jeder Zustand hat zusätzlich eine Form.

---

## Phase 0: Stabile Basis

### A. Ausgangslage messen  [S]
- `npm ci`, dann Tests, Lint, Typecheck, Build; Screenshots aller Bildschirme (Desktop und Handy) als Vorher-Bild.
- Balance-Bot laufen lassen (`src/game/sim/simulate.ts`) und Siegquoten je Modul notieren.
- Aseprite-Pfad erfragen (nicht am Standardort gefunden). Blender 4.5.10 ist installiert.

### B. Fehler beheben, jeweils zuerst mit Test  [M]
**Regeln** (`src/game/combat/CombatSystem.ts`, `src/game/grid/HexGrid.ts`)
- Gegner-Rüstung wird in Zeile 1204 gelöscht, bevor du am Zug bist. Künftig erst zu Beginn der Gegnerphase löschen.
- Sichere Felder: Auf `(-1,1)` und `(-1,2)` erreichen dich Nahkämpfer nie, weil `0x0D` sie endlos zurückwirft. Rückstoß nur noch, wenn sie dorthin gestoßen wurden.
- Zwei Figuren können auf einem Feld stehen: überall `occupiedHexes()` benutzen.
- Relikt `MEMORY_LEAK` wirkt nicht. `gainCpu` muss Werte über dem Maximum mittragen.
- Root wirkt nicht auf Minions; `BIT_FLIP`-Bonus greift immer; Regen tickt einmal zu wenig.
- Tote Gegner zählen doppelt (Abschüsse, `CORE_DUMP`).
- Falsche Ankündigungen bei `kernel.panic`, `cron.d`, `heap.warden`.
- „Nächste Karte ×2“ wird nur noch von Schadenskarten verbraucht.
- `0x7F`: `MIN_DECK_SIZE` beachten. Kein unbezahlbarer Shop auf Etage 2.

**Oberfläche** (`src/styles.css`, `src/ui/`)
- Einstellungen und Hilfe liegen auf dem Startbildschirm unsichtbar dahinter (z-index 120 gegen 500): eine zentrale Ebenen-Skala.
- Neuer Lauf überschreibt den Spielstand ohne Nachfrage: Bestätigungsdialog, ebenso beim Freischalten.
- Handy-Karte: Knoten sind unlesbar schmal (Inline-Grid in `map.ts`).
- Gehaltene Taste `E` beendet mehrere Züge (`event.repeat` prüfen).

**Speicher und Offline**
- `restoreRun` darf bei beschädigtem Spielstand nicht abstürzen.
- Die Version des Service Workers (`tools/pwa.ts`) muss Dateiinhalte hashen, nicht nur Namen.
- Neuer **Erreichbarkeitstest:** Jeder Gegner muss jedes Feld innerhalb von 6 Runden angreifen können.

### C. Absichern und veröffentlichen  [S]
- Aufzeichnungs-Tests (`tests/golden.test.ts`): 5 Module × 5 Seeds, ein Prüfwert pro Zug. Erst **nach** B aufnehmen.
- **Release-Entscheidung für dich:** Die öffentliche Seite zeigt noch v0.1.0 vom Mai, `develop` ist 26 Commits voraus. Empfehlung: jetzt als v0.2.1 veröffentlichen. `LICENSE` fehlt, obwohl die README MIT nennt.

---

## Phase 1: Engine-Fundament (noch nichts sichtbar)

### D. `CombatState` herauslösen  [L]
- Kampfzustand als einfaches, kopierbares Objekt statt privater Felder in 2.396 Zeilen.
- Eindeutige `uid` für jede Figur und jede Kartenkopie; speicherbarer Zufallsgenerator (`src/core/RNG.ts`).
- Ermöglicht Undo, Zugvorschau, besseren Bot und Speichern **mitten im Kampf** (zu Rundenbeginn; Neuladen bringt dann keine neuen Karten mehr).

### E. Ein einziger Ereignisstrom  [M]
- Neu: `src/game/combat/events.ts` mit `seq`, `actorId`, `cause {kind,id}` und den Typen Aktion, Treffer (roh/geblockt/netto, Trefferindex), Bewegung mit Pfad, Rüstung, Status, Heilung, CPU, Stack, Karten, Feld, Kollision, Phase, Spawn, Tod, Kampfende.
- Ersetzt `DamageEvent`. Ein Helfer `withActor()` spart Umbauten an jeder Aufrufstelle.
- Schlüsseltest: Alter Zustand + Ereignisse = neuer Zustand.

### F. Ein Aktionsplan für alle Gegner  [M]
- `planAction()` liefert **dasselbe** Objekt für Ankündigung und Ausführung. Die vier handgeschriebenen Gegner ziehen nach `enemies.ts` um.
- Absichten als Daten statt Texterkennung (`intents.ts` entfällt als Ratespiel).
- Feldzonen werden Teil des Kampfzustands; Regelversion in Spielstand und Challenge-Link.

---

## Phase 2: Gameplay beweisen, noch mit Kreisen

### G. Abspielreihenfolge (Timeline)  [M]
- Pure Funktion `buildTimeline(events)` plus Abspieler. Die Engine rechnet weiter sofort, nur die Anzeige braucht Zeit.
- Gegnerphase höchstens 1,8 s, jede Eingabe überspringt (und löst dabei nichts anderes aus). Tempo 1× / 2× / sofort.
- Belohnung, Sieg und Niederlage erscheinen erst nach dem letzten Schlag.
- Bei `fx: off` laufen die Schritte weiter nacheinander, aber als stehende Posen ohne Bewegung.

### H. Das neue Kampfsystem als ein Paket  [L]
1. **Gratis-Schritt:** 1 Feld pro Runde frei, jeder weitere 2 CPU. `JMP` und `LEA` werden aufgewertet. Felder wirken pro Runde nur einmal auf dich.
2. **Neuer Gegnerzug:** geplante Aktion ausführen → bewegen → nächste Aktion planen und anzeigen.
   - *Verfolgend:* Gegner springt vor dem Schlag 1 Feld nach. Sonst wäre jeder Nahkämpfer durch einen Schritt wertlos.
   - *Festgelegt:* trifft markierte Felder, etwa 1,5× Schaden, ausweichbar, trifft auch andere Gegner.
   - Formen: Einzelfeld, Linie, Kegel, Explosion, Ring.
3. **Kollisionen:** Stoßen läuft in fester Richtung. Jeder blockierte Schritt macht 4 Schaden (höchstens 8), auch an der Figur im Weg. `SEGFAULT` und `HEARTBLEED` dafür senken.
4. **Felder entschärfen:** `0xFF` +50 % ausgeteilter **und** erlittener Schaden, 4 Schaden beim Verlassen oder am Zugende. `0x00`: erste Karte verpufft und erstattet CPU (statt 25 % Zufall).
5. **Ehrliche Vorschau:** rote Felder mit Schadenszahl, „Du verlierst 8 HP“ am Zugende-Knopf, Warnung bei tödlichem Schaden.
6. **Undo** (`U`, `Strg+Z`) und garantiert eine spielbare Karte in der Starthand.
7. **Zeitdruck:** ab Runde 8 +1 Gegnerschaden pro Runde gegen endloses Ausweichen.
8. **Positions-Bot:** bewertet Felder und weicht aus. Ziel: mindestens 15 Prozentpunkte mehr Siege als der alte Bot. Das beweist, dass das Brett zählt.

### I. ⛳ Tor 1: Macht es Spaß?
- Drei Testkämpfe, gespielt von dir und 3–5 weiteren Personen. Wenn nicht klar besser: Regeln ändern, solange es billig ist.

---

## Phase 3: Charaktermodelle beweisen

### J. Renderer vorbereiten  [L]
- **Neigung festlegen** (Start: 0,80) anhand eines Entwurfs, bevor irgendein Modell oder Blender-Bild entsteht. Anpassen: `hexGeometry.ts`, Klickerkennung, HP-Balken.
- `PixiRenderer.ts` (846 Zeilen) aufteilen: Brett, Figuren, Figuren-UI, Gefahren, Effekte, Kamera.
- PixiJS 8 in einem begrenzten Versuch. Ohne Gleichstand bleibt es bei 7.4. Nur zwei Dateien importieren Pixi.
- Partikel und Zahlen aus einem Vorrat statt ständig neuer Text-Objekte; Ticker pausiert hinter Menüs; CRT-Filter in Bildschirmauflösung.
- `theme.ts` als gemeinsame Farbquelle für Brett und CSS.

### K. Figuren-System  [L]
Neuer Ordner `src/renderer/characters/`:
- **`ModelDef`** als reine Daten: Teile mit Drehpunkt, Eltern und Ebene, Palette, Ansatzpunkte (Kopf, Kern, Hand, Boden, Rücken), Animationen, Aktionen je Label (z. B. `IRQ_STORM`).
- **Teile haben zwei Quellen:** `shapes` (Vektor, Standard) oder `sprite` (Blender/Aseprite). So lassen sich einzelne Teile später aufwerten, ohne das System zu ändern.
- **Animationen:** Ruhe, Bewegung, Angriff, Wirken, Deckung, Heilung, Treffer, Block, Betäubt, Phase 2, Erscheinen, Tod, **Fähigkeit**, **Kollision**.
- **Drei Schichten:** Haltung zeigt die Absicht (ausholen = Angriff, geduckt = Deckung) → Aktion → Trefferreaktion obendrauf.
- **Status am Körper statt Ringe:** Rüstung = Platten, Burn = Flammen, Root = Ketten, Vulnerable = gesprungenes Fadenkreuz, Shield Break = zerbrochene Platte, Regen = aufsteigende Pluszeichen.
- **Sockel:** Spieler Winkel, Gegner Stachelring, Elite Doppelring, Boss Zahnkranz.
- Detailstufen nach Feldgröße (Grenze 42 px), höchstens 22 Teile, Bosse 32. Unbekannte Figuren fallen auf den alten Kreis zurück.
- **Porträts** entstehen als SVG aus denselben Daten (`svg.ts`).
- **Galerie-Seite** nur für Entwicklung: jede Figur × jede Animation × 48/96/160 px, für deine Abnahme.

### L. Drei fertige Modelle + ⛳ Tor 2  [L]
- `netfilter`, `cron-d`, `proc-leak` mit allen Animationen, auf dem Brett und als Porträt.
- `cron-d` zusätzlich mit Blender-Teilen als direkter Vergleich. **Du entscheidest**, ob Bosse Vektor oder Mischform werden.
- Weiter nur, wenn: Figuren auf dem Handy erkennbar, Angreifer sofort klar, 60 fps Desktop und mindestens 45 fps Mittelklasse-Handy.

---

## Phase 4: Gameplay ausbauen

### M. Jedes Modul wird ein eigener Charakter  [L]
Aktive Fähigkeit auf Taste `Q`, Anzeige im HUD. Neu: `src/game/modules/moduleKits.ts`.

| Modul | Rolle | Passiv | Fähigkeit |
|---|---|---|---|
| `netfilter` | Gebietskontrolle | 3 statt 6 Schaden pro Runde | `iptables -A` (2 CPU, 1×/Runde): DROP-Feld legen, 7 Schaden beim Betreten, max. 3 |
| `ext4` | Rüstungsbank | bis 8 Rüstung bleibt erhalten | `rollback` (2 CPU, 1×/Kampf): verlorene HP der letzten Gegnerphase zurück, max. 20 |
| `nvidia` | Stack-Ausbruch | ab 4 Stack trifft Einzelschaden andere mit 40 % | `nvcc -O3` (0 CPU, 1×/Kampf): Karten kosten halb, nächste Runde +1 |
| `wireguard` | Positionstricks | +1 Rüstung je Status | `wg-quick up` (1 CPU, 1×/Runde): Platz mit einer Figur tauschen |
| `bpf` | Sichtbares Risiko | Rundenwurf ×0,75 bis ×2 auf erste Schadenskarte | `verifier retry` (1 CPU, 1×/Runde): neu würfeln |

### N. Abwechslungsreiche Bretter  [L]
- 6–8 Vorlagen (`src/game/data/boards.ts`) mit 3–5 Feldern und 0–3 Blockern. Jede besteht den Erreichbarkeitstest.
- Vier Feldkarten: `poke()` (0xFF setzen), `mprotect` (Blocker), `memset` (Umgebung nullen), `munmap` (Feld entfernen).
- Flächenkarten bekommen getrennte Werte für Reichweite und Radius.

### O. Echte Gegnergruppen  [L]
- 12 Begegnungen mit 1–4 Figuren statt immer Boss + Minion (`src/game/data/encounters.ts`).
- Rollen: `proc.leak` hinterlässt Null-Felder · `zombie.proc` steht nach 2 Runden wieder auf · `fork.bomb` kopiert sich nach Countdown (max. 3) · neu `watchdog.d` schützt Verbündete.
- Wiederbelebte und kopierte Gegner geben keine Zusatz-Belohnung; Siegprüfung anpassen.

### P. Bosse, die das Brett verändern  [L]
- **`gc.daemon`:** markiert eine Reihe und fegt sie nächste Runde leer, in Phase 2 zwei Reihen.
- **`systemd`:** startet zwei `.service`-Einheiten. Solange sie leben, erleidet er je Einheit 25 % weniger Schaden; in Phase 2 startet er eine zerstörte Einheit alle 3 Runden neu.
- **`kernel.panic`:** in Phase 2 fällt pro Runde ein Randfeld weg (mit Ansage, Ende bei 9 Feldern).
- Danach sind die Aktionslisten **eingefroren**, damit die Animationen dazu passen.

### Q. Ein gemeinsamer Balance-Durchgang  [M]
- CPU senken (Start: netfilter/ext4 6, nvidia/bpf 7, wireguard 5), damit nicht jede Hand komplett spielbar ist.
- Burn halbiert sich pro Tick statt endlos zu wachsen; `LOOP` verbraucht 1 Stack; Überlauf trifft auch Nachbarn.
- Gegner-CPU so, dass immer 3–5 Entzug zum Schwächen reicht, sichtbar angezeigt.
- Etwa 8 Karten werden stärkere Nahkampf-, 6 echte Fernkampfkarten.

---

## Phase 5: Alle Figuren und die große Optik

### R. Die übrigen Modelle  [L]
Reihenfolge: `gc-daemon` → `ext4`, `nvidia` → normale Gegner → Elites → `systemd`, `kernel-panic` → restliche Minions → `wireguard`, `bpf`. Dazu zwei kleine Neue: `watchdog.d` und die `.service`-Einheit.

**Spieler** (aufrecht, grüner Kern, je ein Akzent)

| ID | Figur | Ruhe | Angriff | Tod |
|---|---|---|---|---|
| `netfilter` | **Torwächter:** breite Brandmauer, Visier, Schulter-Tore, Stempel-Faust | Pakete prallen am Visier ab | Stempelschlag oder Paketsalve | Steine fallen von oben, Visier erlischt |
| `ext4` | **Archivar:** gedrungener Tresor, drei Platten, Schild-Tür | Platten drehen, Arm sucht | Arm-Stich, Sektor-Wurf | Platten gleiten auseinander |
| `nvidia` | **Shader:** schlank, drei Lüfter-Flügel, Kern-Raster | je Stack leuchtet eine Kachel | acht Strahlen treffen sich im Ziel | Schachbrett-Glitch |
| `wireguard` | **Kurier:** Kapuze, zwei verschränkte Ringe | Ringe drehen gegenläufig | Ring öffnet Tunnel, Paket folgt | Umhang zerfällt in Hex-Ziffern |
| `bpf` | **Sonde:** schwebendes Dreibein, Helix-Schweif, Linse | Linse zeigt den Rundenwurf | Helix wird zur Nadel | Stränge öffnen sich |

**Bosse** (ganze Feldhöhe) **und Elites**

| ID | Figur | Signatur | Phase 2 | Tod |
|---|---|---|---|---|
| `gc-daemon` | **Kehrmaschine:** Trichtermaul, Bürstenarme, Trommel | fegt die markierte Reihe | Deckel reißt ab, dritte Bürste | saugt sich selbst ein, implodiert zu „0“ |
| `systemd` | **Aufseher:** Säule mit „1“, Zahnkranz-Krone, Satelliten | Satelliten stürzen herab, Käfig bei `ISOLATE` | Krone bricht, Rundumlicht | Einheiten schalten rückwärts ab |
| `kernel-panic` | **Monolith:** gesprungene Platte, blauer Fehlerschirm | bäumt sich auf und schlägt; mehr Risse pro Runde | zerfällt in 3 Scherben um weißen Kern | kollabiert zu Linie und Punkt wie ein Röhrenbild |
| `oom-killer` | **Sensenmann:** Kapuze, Sense aus RAM-Riegel | Klinge hebt sich, wenn du unter der Schwelle bist | zweite Klinge | richtet sich selbst |
| `mcelog` | **Brennender Chip:** acht Pin-Beine, Kühlkamm | Pin-Stiche, Strahl bei `FATAL_MCE` | Kühler bricht, Kern tropft | schmilzt zum Brandfleck |

**Normale Gegner und Minions** (Minions 0,72×, max. 10 Teile)

| ID | Figur | Signatur | Phase 2 |
|---|---|---|---|
| `cron-d` | **Uhrwerk:** Zifferblatt-Kopf, Pendel | Ziffern zählen zum geplanten Schlag, Glockenschlag | Glas springt, schnelleres Pendel |
| `heap-warden` | **Kerkermeister:** Block-Golem mit Laterne | Lichtkegel, Blockkäfig | Zinnen wachsen, Licht rot |
| `ssh-agent` | **Eindringling:** Kapuze, `>_`-Visier, Schlüsselfinger | ein Dietrich-Stich je Treffer, Boden-Tunnel | Maske bricht, dritter Arm |
| `dockerd` | **Container-Krabbe:** vier Beine, Rammkolben | Türen auf, Kolben rammt | Container platzt, Kranarm |
| `ksoftirqd` | **Sturm:** Zickzack-Blitz, vier Lichtbögen | ein Arm je Treffer | sechs Arme |
| `rcu-gp` | **Rückforderer:** Mönch mit Sanduhr, zwei Geister | Geist schlägt zu, Uhr kippt zum Heilen | Sand fließt aufwärts |
| `proc-leak` | **Tropfen** mit gebrochenem Rohr | spritzt | zweiter Tropfen |
| `zombie-proc` | **Untoter** mit Z-Wirbelsäule | Klauenhieb, steht wieder auf | verliert Arm |
| `fork-bomb` | **Teiler:** zwei Halbkugeln, Zündschnur | schwillt, teilt sich | vier Kugeln |

### S. Effekte und Trefferwucht  [L]
- Effekt-Rezept automatisch aus Kartendaten (Nahkampf-Schnitt, Paket, Glut, Ketten, Stoßkegel …) plus höchstens 12 Signatur-Effekte, z. B. `FORK_BOMB`, `ROWHAMMER`, `MELTDOWN`.
- Trefferstufen leicht/mittel/schwer/tödlich mit Hit-Stop 0/45/80/120 ms, gerichtetem Rückstoß und dezenter Kamera.
- Mehrfachtreffer zählen hoch (`3 ×4 = 12`), geblockter Schaden in Cyan. Ton sitzt auf dem Einschlag; neue Klänge für Block, Dash, Aufladen, Kollision.
- Höchstens 3 Blitze pro Sekunde.

### T. Neuer Kampfbildschirm und neue Karten  [L]
- **Desktop ohne Scrollen:** oben schmale Leiste, links dein Porträt mit HP, rechts Inspektor, unten CPU-Anzeige, Handfächer, Zugende mit Vorschau.
- **Absichten direkt über den Gegnern** als Symbol mit großer Zahl. Debug-Werte und Log wandern in Schublade und Einstellungen.
- **Karten:** Kosten groß oben links (echter Wert), Bildfenster mit ca. 14 Motiven, eine große Hauptzahl, höchstens 3 Textzeilen (auf Deutsch geprüft), Rahmen nach Typ und Seltenheit. Gesperrte Karten bleiben lesbar.
- **Zielen:** Drag & Drop oder Klick, echte Explosionsfläche, Geisterfigur beim Bewegen, Pfeil beim Stoßen. Vorschau schon beim Überfahren.
- **Handy hoch:** alles auf einem Bildschirm, Zugende als Daumenknopf, erster Tipp zeigt Vorschau.
- **Tastatur:** Hex-Cursor, damit Bewegungs- und Flächenkarten endlich ohne Maus spielbar sind.

### U. Brett und Welt mit Blender  [L]
- Skript `art/blender/render_tiles.py`, headless aus **einer festen Kamera**: Feld-Prismen (3–4 Varianten), Blocker, sechs Zonen mit Material.
  - `0x0D` Wellen · `0x0A` Förderband · `0x80` erhöhtes Goldfeld · `0x00` Loch mit Sternen · `0xFF` Lavarisse · `0x7F` Schredder.
- Drei Akt-Kulissen: **Userland** (grüne Platine), **Heap** (violett-amber, treibende Blöcke), **Ring 0** (schwarz-rot, pulsierender Kern).
- Aseprite: kleine Symbole für Relikte, Status, Karte, Kartenmotive (ersetzen die Emojis).
- Quelldateien unter `art/`, fertige Atlanten über Vite importiert. Budget: 500 KB je Atlas, 3 MB gesamt, Offline-Cache getrennt nach Kern und Grafik.

---

## Phase 6: Lauf, Inhalte, Feinschliff

### V. Verzweigte Route  [L]
- Echter Graph pro Akt mit sichtbarem Boss, 15 Etagen, Wege schränken spätere Wahl ein. Zusammen mit dem neuen Kartenbildschirm gebaut.
- Regeln: jeder Weg hat Rast oder Shop vor dem Boss, 2 Elites pro Akt auf verschiedenen Wegen. Neu: Lager (Belohnung) und Signal (unbekannt).
- Spielstand Version 2 (`SaveService.ts` **und** `CombatSystem.ts`).

### W. Kartenpools und „Heap“  [L]
- Je Modul zuerst 5 eigene Karten (25). Pro Draft kommt eine aus dem Modul-Pool.
- **Heap:** dauerhafte Karten mit 5 Plätzen, die älteste fliegt raus. Zuerst 6 Stück, z. B. `kworker` (vierte Karte gratis), `swapd` (Bewegung gibt Rüstung).
- Rund 10 Doppelgänger-Karten überarbeiten, alte IDs per Alias ladbar halten. `ephemeral` und Handlimit 10 gegen Endlosschleifen.

### X. Belohnungen, Shop, Rast, Ereignisse  [L]
- Relikt-Stufen: Elites geben ein Relikt **zusätzlich**, Bosse 1 aus 3 mit Nachteil.
- Aufdeck-Animation für jede Belohnung; laufende Leiste mit HP, Zyklen, Deck auf allen Bildschirmen.
- Upgrade und Entfernen mit Vorher-Nachher-Vergleich, Draft mit Deck-Vergleich.
- Ereignisse: echte Entscheidungen statt „nichts tun“, keine Wiederholung im Lauf.

### Y. Bühne  [L]
- **Titelbildschirm** und **Modulauswahl** mit großer animierter Figur, Startdeck und Rolle in Worten.
- **Boss-Auftritt** (ca. 2,4 s, überspringbar), Phasenwechsel verändert die Arena, letzter Schlag in Zeitlupe.
- **Niederlage** zeigt, was dich getötet hat; **Sieg** mit Deck-Parade.
- **Bestiarium** mit Modellen, Mustern und kurzen `man`-Texten.
- **Tutorial neu**, erst jetzt, weil die Regeln vorher nicht feststehen: 6 spielbare Lektionen.

### Z. Zielgerade  [M]
- Bildvergleichs-Tests, Leistungs- und Größenbudget in der CI, Playwright gegen den echten Build.
- Barrierefreiheit: Farbenblind-Simulation, Screenreader, reduzierte Bewegung.
- Klang und Musik erstmals **anhören**; bisher nur per Test geprüft.
- `README`, `ARCHITECTURE.md`, `CHANGELOG`, Release nach deinem OK.

---

## Bewusst nicht jetzt
150 Karten, 37-Felder-Brett, Blickrichtungs-Regeln, Wechsel zu Three.js/Spine/Rive, neues Modul `kvm.ko`, Geheimboss `/sbin/init`, Ascension 6–10, Verbrauchsgegenstände, Skins, Handy-Querformat, Vite-Update.

## Wichtige Dateien und Wiederverwendung
- **Umbau:** `src/game/combat/CombatSystem.ts`, `enemies.ts`, `HexGrid.ts`, `RunPlan.ts`, `src/renderer/PixiRenderer.ts`, `hexGeometry.ts`, `src/ui/NullPointerApp.ts`, `components/{cards,hand,hud}.ts`, `styles.css`.
- **Wiederverwenden:** `HexGrid.reachable()`, `occupiedHexes()`, `previewCard()`, `TweenPool`/`damp`/`pulse`, `appState.ts`, `h()`, Glossar und Tooltips, `simulateRun()`.
- **Jeder neue Inhalt** braucht deutschen Text (`contentDe.ts`), Tests prüfen das.

## Überprüfung
Nach jedem Schritt:
1. `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:e2e`, `npm run build`.
2. Aufzeichnungs-Tests unverändert, außer bei gewollter Regeländerung (eigener Commit).
3. Bot-Bericht: Siegquote je Modul, Anteil ausgewichener Angriffe (Ziel 30–60 %), Rundenzahl.
4. Im Browser spielen: Desktop, 360×740 und 393×852, `fx` voll/niedrig/aus, Deutsch und Englisch, mit Screenshots.
5. Figuren in der Galerie: 48 px, Graustufen, Farbenblind-Simulation.

Fest eingeplante Stopps für dich: **I** (Spielspaß), **J** (Neigung), **L** (Figurenstil), jedes **Release**.

## Erste Etappe nach der Freigabe
Schritte **A–C**. Danach zeige ich dir das Ergebnis und mache mit D–H weiter.
