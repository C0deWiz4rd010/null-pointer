# Fortschritt zum Verbesserungsplan A–Z

Fachliche Vorgabe: [`VERBESSERUNGSPLAN.md`](VERBESSERUNGSPLAN.md). Diese Datei hält fest, was erledigt ist, was gemessen wurde
und welche Entscheidungen unterwegs gefallen sind.

## Rahmen (vom Auftraggeber entschieden, 2026-12-24)

- Ohne Stopps durcharbeiten; Entscheidungen an I, J und L trifft der Bearbeiter und hält sie hier fest.
- Nach jedem Schritt `develop` pushen. Seit dem 25.12.2026 kommt jeder Stand, dessen Prüfungen auf GitHub grün sind, sofort nach `main` und ist damit
  online. Tags und Versionsnummern nur auf ausdrückliche Ansage.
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
| B Fehler | erledigt |
| C Absichern | erledigt (kein Release, das entscheidet der Auftraggeber) |
| D Kampf-Zustand | erledigt |
| E Ereignisstrom | erledigt |
| F Aktionsplan | erledigt |
| G Abspielreihenfolge | erledigt |
| H Kampfsystem | erledigt, bis auf Speichern mitten im Kampf |
| J–L, R, T, U Grafik | erledigt, vorgezogen auf Wunsch des Auftraggebers („sieht so generisch aus“) |
| M Modulfähigkeiten | erledigt |
| N Bretter | erledigt |
| O Gegnergruppen | erledigt |
| P Bosse | erledigt |
| Q Balance | erledigt |
| S Effekte und Klang | erledigt |
| V Karte mit Wegen | erledigt |
| W Modulkarten und Heap | erledigt |
| X Belohnungen | erledigt |
| Y Bühne und Einstieg | erledigt |
| Z Abschluss | erledigt |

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

## B – Fehler

Alle Punkte der Liste sind behoben, jeweils mit einem Test, der vorher rot war (`tests/rule-fixes.test.ts`,
`tests/reachability.test.ts`, `e2e/smoke.spec.ts`). Ein unabhängiges Review fand sieben weitere Fehler, auch die sind behoben.

Entscheidungen und Abweichungen:
- `MEMORY_LEAK` erhöht das CPU-Maximum um 1. Der Bonus „über dem Maximum“ wäre beim Nachladen wieder abgeschnitten worden.
- Mehrere „nächste Schadenskarte ×n“ stapeln sich: die neueste wirkt zuerst, ältere warten.
- Der Erreichbarkeitstest lässt acht statt sechs Runden zu, weil langsame Gegner erst laufen und dann einen Status setzen.
- `0x80` entzieht laufenden Gegnern CPU ohne spürbare Folge (volles Nachladen am Rundenende). Bleibt bis H, dort kommen neue Feldregeln.
- Zusätzlich gefunden und behoben: Einstellungen, Hilfe und Startbildschirm liefen auf Handys seitlich über; Figuren blieben nach
  dem Erscheinen klein; gehaltenes Enter klickte sich durch Folgebildschirme; Reste beim Abschalten der Effekte.

Bot nach B (300 Läufe je Modul): netfilter 12,0 %, ext4 9,3 %, nvidia 48,3 %, wireguard 7,0 %, bpf 3,0 %, Mittel **15,9 %**
(vorher 19,7 %). Schwerer, weil Gegner-Rüstung jetzt wirkt und Nahkämpfer überall ankommen. Der Schadensfaktor bleibt bis H
unverändert, dort wird ohnehin neu eingestellt.

## C – Absichern

- `tests/golden.test.ts`: 5 Module × 5 Seeds, eine Prüfsumme pro Zug über eine feste Feldliste (keine Texte, keine Log-Zeilen).
  Neu aufnehmen nur nach gewollter Regeländerung: `UPDATE_GOLDEN=1 npx vitest run tests/golden.test.ts`.
- Der Bot startet Läufe jetzt wie die App (`setSeed`, `setAscension`, `selectModule`), gleicher Seed heißt gleicher Lauf.
- `LICENSE` (MIT, Inhaber wie im GitHub-Konto) und Changelog ergänzt.

## D – Kampf-Zustand

- `src/game/combat/state.ts`: `EngineState` = Lauf + Kampf + Zufallsgeneratoren, reine Daten (JSON-fähig).
  `CombatSystem.capture()`, `load()`, `fork()` kopieren den kompletten Zustand.
- Der Zufallsgenerator kann seinen Stand speichern; die Zahlenfolge je Seed ist unverändert (Test mit festen Zahlen).
- Jede Kartenkopie (`c1`, `c2` …) und jede Figur (`p`, `e1` …) hat eine eigene `uid`. Zwei gleiche Karten auf der Hand
  sind jetzt einzeln wählbar.
- Module, Relikte, Gegner-Vorlagen und Speicherformat liegen in eigenen Dateien statt in `CombatSystem.ts`.
- Aufzeichnungs-Tests unverändert grün.

## E – Ereignisstrom

- `src/game/combat/events.ts`: Im Kampf ändert nur noch `applyEvent()` Figuren, Kartenstapel und Runde. „Alter Zustand +
  Ereignisse = neuer Zustand“ gilt damit durch den Aufbau und wird über 30 ganze Läufe geprüft.
- Jedes Ereignis nennt Verursacher und Grund (Karte, Gegner, Status, Feld, Relikt, Modul). `DamageEvent` ist weg.
- Sichtbar neu: Heilzahlen zeigen, was wirklich geheilt wurde (bei vollem Leben nichts).

## F – Aktionsplan

- `src/game/combat/enemyPlans.ts`: `planAction()` ist eine reine Funktion. Ankündigung und Ausführung lesen dasselbe Objekt;
  ein Test vergleicht beides über 12 Runden für jeden Gegner. `intents.ts` (Erkennung aus dem Text) ist gelöscht.
- Der Plan wird noch bei der Ausführung neu berechnet. Eingefroren wird er in H, weil das eine Regeländerung ist.
- Spezialfelder gehören zum Kampfzustand (`zones`).
- `RULES_VERSION` (derzeit 1) steht im Spielstand und als `rv` im Challenge-Link. H erhöht sie.
- Speichern mitten im Kampf folgt nach H, damit das Format nur einmal wechselt.
- Gegenprüfung von D–F: rund 1.400 Zufallsläufe alt gegen neu ergaben keinen Unterschied bei HP, Händen und Ankündigungen,
  mit einer Ausnahme: `0x7F` und verbrauchte Karten entfernen jetzt genau die gespielte Kopie statt der ersten gleichen
  Karte im Deck. Danach mischt derselbe Seed anders. Das ist gewollt und gehört zur Regelversion 2 (H).
- Neu sichtbar und gewollt: Heilzahl und Ton auch bei Regeneration, Reparatur nach dem Kampf, `SWAP_PARTITION` und `NULL_DEREFERENCE`.
- Behoben: Fokus springt nach dem Ausspielen auf die nächste gleiche Karte, Ereignisse einer Runde nennen ihre Ursache,
  `npm run screens` zeigt im Laden wieder Guthaben.

## G – Abspielreihenfolge

- `src/ui/timeline.ts`: `buildTimeline()` verteilt die Ereignisse eines Befehls auf Takte, `Playback` spielt sie ab.
  Gegnerphase höchstens 1,8 s, eigene Karte höchstens 0,9 s. Tempo 1× / 2× / sofort in den Einstellungen.
- Die Engine rechnet sofort. Der Bildschirm zeigt eine Kopie des Kampfes, die Takt für Takt aufholt.
- Während der Gegnerphase springt jede Eingabe nur ans Ende. Belohnung, Sieg und Niederlage erscheinen nach dem letzten Schlag;
  verbucht wird das Ergebnis aber sofort, damit Neuladen nichts ändert.
- Strahl und Ausfallschritt starten beim echten Angreifer, der handelnde Gegner ist markiert.
- Gegenprüfung: 11 Funde, alle behoben. Der wichtigste: Klicks gingen verloren, wenn ein Takt den gedrückten Knopf neu aufbaute.
- Dabei gefunden: Das wachsende Protokoll schob die Kartenhand auf dem Desktop um bis zu 214 px nach unten. Behoben.

## H – Kampfsystem (Regelversion 2)

- Ein Schritt pro Runde ist frei, jeder weitere kostet 2 CPU. Klick auf ein grünes Nachbarfeld oder Pfeiltasten und Enter.
- Gegner planen zu Rundenbeginn; der Plan bleibt fest. Verfolgende springen ein Feld nach, festgelegte Angriffe treffen
  markierte Felder (1,5-facher Schaden, auch andere Gegner). Erst handeln alle, dann gehen alle.
- Stoßen geht geradeaus, jeder blockierte Schritt macht 4 Schaden (höchstens 8) auf beiden Seiten.
- `0xFF`: ±50 % Schaden, 4 Schaden beim Verlassen oder am Zugende. `0x00`: erste Karte der Runde verpufft kostenlos.
- Vorschau: rote Felder mit Zahl, „Du verlierst 8 HP“ am Zugende-Knopf, Warnung bei tödlichem Zug. Alle Zahlen stammen aus
  einem echten Probelauf der Engine auf einer Kopie, sie können also nicht von den Regeln abweichen.
- Rückgängig mit `U` oder `Strg+Z`, bis etwas Neues sichtbar wird (Karten gezogen, Zufall benutzt, Zug beendet).
- Durch Tests gefunden: Ein Verfolger traf ein Feld weiter, als er ankündigte. Behoben.

Bot-Messung (40 Läufe je Modul), alter Bot gegen Positions-Bot:

| Modul | alter Bot | Positions-Bot | ausgewichen |
|---|---|---|---|
| netfilter | 15,0 % | 95,0 % | 55 % |
| ext4 | 7,5 % | 100,0 % | 53 % |
| nvidia | 7,5 % | 77,5 % | 52 % |
| wireguard | 10,0 % | 90,0 % | 63 % |
| bpf | 10,0 % | 95,0 % | 59 % |

Das Tor aus Schritt I ist damit rechnerisch erfüllt (15 Punkte Vorsprung verlangt, rund 80 gemessen). Ob es Spaß macht,
müssen Menschen beurteilen.

## J–L, R, T, U – Neuer Look

Die Richtung steht in [`BILDSPRACHE.md`](BILDSPRACHE.md): Man spielt im Rechner statt vor einem Terminal.

- **Blender:** 19 Figuren, 4 Orte (Schwarzmarkt, Rast, Ereignis, Pokal), 9 Kacheln und das Brett. Quellen in `art/`,
  fertige Bilder in `src/assets/art/` (rund 0,9 MB).
- **Karten** sind Lochkarten in zwei Druckfarben, mit 90 eigenen Bildern. Jedes ist ein kleiner Witz über den Kartennamen
  (`NOP` schläft, `JMP` ist ein Frosch). Dazu 19 Relikte und ein Symbolsatz, alles SVG, keine Emojis mehr.
- **Kampfbildschirm:** Das Brett füllt das Fenster, alles andere liegt darüber. Nichts scrollt, auch nicht auf dem Handy.
  Absichten stehen über den Gegnern und in ihrer Tafel. Das Protokoll liegt in einer Schublade.
- **Entscheidung an J (Neigung):** 0,75, gesetzt statt verglichen (0,80 und 0,85 wurden nicht gerendert). Man sieht so genug von der
  Vorderseite der Figuren, und die Kacheln haben eine Seitenfläche.
- **Entscheidung an L (Figurenstil):** ganze Figuren aus Blender statt Vektor-Teile. Silhouette und Augen
  bleiben auch klein erkennbar, Licht und Schatten passen von selbst zum Brett.
- Abweichung vom Plan: keine Einzelteil-Animation je Figur. Figuren atmen, federn, springen vor und kippen als Ganzes.
  Das hält 19 Figuren bezahlbar; Signatur-Effekte je Karte kommen mit S.
- CRT-Filter, Code-Regen und ASCII-Figuren sind gelöscht.

## M – Modulfähigkeiten

- Jedes Modul hat eine aktive Fähigkeit (Taste `Q`) und eine eigene passive. Werte stehen in `src/game/modules/moduleKits.ts`,
  die Regeln in `CombatSystem.useAbility()`.
- `netfilter` legt DROP-Fallen, `ext4` holt HP der letzten Gegnerphase zurück, `nvidia` halbiert Kosten und zahlt in der
  nächsten Runde drauf, `wireguard` tauscht Plätze, `bpf` würfelt seinen Multiplikator neu.
- Der Positions-Bot benutzt die Fähigkeiten.

## N – Bretter

- 8 Bretter mit je 19 Feldern in `src/game/data/boards.ts`, mit unterschiedlichen Spezialfeldern und Mauern. Jeder Run beginnt
  auf `page-zero`. Die Verteilung hat einen eigenen Zufallsstrom, Gegner und Karten je Seed bleiben also gleich.
- Mauern halten Schritte, Stöße und Reihenangriffe auf, Würfe fliegen darüber. Entfernungen für Schritte laufen um Mauern herum.
- 4 neue Karten verändern das Brett: `POKE`, `MPROTECT`, `MEMSET`, `MUNMAP`.
- Bot nach M und N (20 Läufe je Modul, also grob): netfilter 70 %, ext4 90 %, nvidia 75 %, wireguard 95 %, bpf 80 %,
  ausgewichen 51 bis 74 %. Zu leicht; die Balance ist Schritt Q.
- `RULES_VERSION` ist 2, veröffentlicht am 24.12.2026.

## Prüfung des neuen Looks

Sechs unabhängige Prüfer (Code, Renderer, Aussehen Desktop und Handy, Spielgefühl, Barrierefreiheit) meldeten 71 Punkte, viele davon
doppelt. Eine Gegenprüfung bestätigte alle bis auf einen, der im Spiel nicht erreichbar ist. Behoben sind vor allem:

- **Layout:** Jede Fensterform hat ihr eigenes Kampf-Layout, auch das Handy quer. Der Kartenfächer schließt sich so weit, dass kein
  Knopf verdeckt wird, und Karten passen ihren Text selbst ein. `e2e/layout.spec.ts` prüft das in acht Fenstergrößen.
- **Touch:** Der erste Tipp auf ein Feld zeigt die Wirkung, der zweite führt sie aus. Langes Drücken erklärt ein Feld.
- **Brett:** Das Modul steht als eigene Figur da (vorher immer `netfilter`), gültige Ziele sind klar markiert, geblockter Schaden,
  Fehlschläge und Status sind sichtbar, Gegner fallen erst, wenn das Geschoss ankommt.
- **Sprache:** Pläne, Sperrgründe und Status erscheinen in der gewählten Sprache. Englisch bleiben nur das Protokoll und die Namen der Aktionen.
- **Bedienhilfen:** Protokoll mit `L`, sichtbarer Fokus auf hellen Flächen, gesprochene Preise und Reichweiten, „Effekte aus“ schaltet
  auch die Oberfläche still.
- Bewusst so gelassen: Die HP in den Tafeln fallen mit dem Ereignis, nicht erst beim Einschlag (rund 0,15 s Unterschied).

## O – Gegnergruppen

- 17 feste Begegnungen in `src/game/data/encounters.ts` (12 normale, 2 Elite, 3 Bosse) mit einem bis vier Gegnern. Die Karte zeigt die ganze Gruppe.
- Vier Rollen: `proc.leak` hinterlässt `0x00`-Felder (höchstens 3), `zombie.proc` kehrt nach 2 Runden mit halben HP zurück,
  `fork.bomb` kopiert sich alle 3 Runden (höchstens 3), `watchdog.d` halbiert Treffer auf seine Nachbarn.
- Countdown und Rolle stehen in der Tafel des Gegners, die Rückkehr auch auf dem Brett.
- Auf dem Handy werden die Tafeln ab drei Gegnern einzeilig, sonst bliebe zu wenig Platz für das Brett.

## P – Bosse

- `gc.daemon` markiert die ganze Reihe durch den Spieler (Phase 2: zwei) und leert auch die Spezialfelder darauf.
- `systemd` bringt zwei `.service`-Einheiten mit: je lebender Einheit 25 % weniger Schaden, in Phase 2 alle 3 Runden ein Neustart.
- `kernel.panic` lässt in Phase 2 jede Runde ein angekündigtes Randfeld wegbrechen (10 Schaden), bis 9 Felder übrig sind.
  Das Brett bleibt dabei immer zusammenhängend.
- Die Aktionslisten der Gegner sind ab hier eingefroren.
- Bot (12 Läufe je Modul, also grob): netfilter, ext4, nvidia und bpf je 83 %, wireguard 100 %. Zu leicht, siehe Q.

## Prüfung von O und P

Vier unabhängige Prüfer (Engine, Vorhersage, Run und Speichern, Oberfläche) meldeten Funde, alle wurden gegengeprüft, bestätigt
und behoben. Die wichtigsten: Ein in der Gegnerphase gewonnener Bosskampf konnte noch als Niederlage enden, eine Mauer konnte das
Brett teilen, tote `fork.bomb` wurden als „kehrt zurück“ angezeigt, und mit sechs Gegnern lag das Brett auf kleinen Handys unter der Hand.

Der rote CI-Lauf auf `f4b871f` ließ sich auf einer gebremsten CPU nachstellen: Zwei Browsertests hingen vom Tempo der Maschine ab.
Sie messen jetzt in der Seite selbst.

## Q – Balance

- **CPU:** 5 je Runde, `wireguard` 4. Die Werte aus dem Plan (5 bis 7) reichten nicht: 76 bis 92 % der Hände blieben ganz spielbar,
  weil die Startdecks fast nur aus 1er-Karten bestanden. Jedes Startdeck außer `bpf` hat deshalb ein bis zwei schwerere Karten bekommen.
- **Brennen** hat nur noch eine Stärke. Es macht so viel Schaden und halbiert sich dann. Die Stärke addiert sich.
- **Stapel:** `LOOP` verbraucht 1 Eintrag, ein Überlauf trifft auch alle Gegner neben dir (20 Schaden).
- **Entzug:** 3 bis 5 schwächen jede Aktion eines großen Gegners (kleine teils schon 2). Die Tafel zeigt den nötigen Betrag.
- **Nahkampf** (Reichweite 1, stärker): `MOV`, `PUSH`, `XCHG`, `LOCK`, `DOUBLE_FREE`, `SMASH_STACK`, `BUFFER_OVERFLOW`, `PRIVILEGE_ESC`.
  **Fernkampf** (Reichweite 2 bis 4): `CALL`, `JNZ`, `tcpdump`, `SIGSTOP`, `HEARTBLEED`, `FORMAT_STR`.
- Angleichung: `nvidia` 80 HP, `wireguard` 70, `bpf` 100. Platztausch kostet 2, neu würfeln nichts. Gegnerschaden 0,75 statt 0,8.
- `RULES_VERSION` ist 3: Läufe aus der veröffentlichten Version werden nicht fortgesetzt.

Positions-Bot, 100 Läufe je Modul, vorher gegen nachher:

| Modul | Siegquote vorher | Siegquote nachher | Runden/Kampf | ausgewichen | Hand ganz spielbar |
|---|---|---|---|---|---|
| netfilter | 84 % | 60 % | 7,0 | 57 % | 39 % |
| ext4 | 79 % | 56 % | 9,3 | 54 % | 29 % |
| nvidia | 73 % | 62 % | 5,7 | 49 % | 27 % |
| wireguard | 99 % | 73 % | 9,9 | 63 % | 23 % |
| bpf | 81 % | 61 % | 7,3 | 58 % | 38 % |
| Mittel | 83 % | 62 % | | | |

- Der einfache Bot, der das Brett ignoriert, gewinnt keinen Lauf mehr (vorher 6 %) und schafft im Schnitt 3 bis 4 Kämpfe.
- 4 % der `ext4`-Läufe enden ohne Ergebnis, weil der Bot vor `gc.daemon` nicht mehrere Karten vorausplant. Für Spieler sind diese Kämpfe gewinnbar.
- Vier Prüfer fanden zusammen neun Punkte, alle behoben. Vier davon waren älter, darunter falsche Zahlen auf verbesserten Karten.

## S – Effekte je Karte, Treffer und Klang

- Das Bild einer Karte folgt aus ihren Werten (`src/renderer/recipes.ts`): acht Formen, vier Auftakte, zwölf seltene Karten mit
  einem eigenen Bild. Neue Karten bekommen ihren Effekt damit von selbst.
- Treffer haben drei Stufen nach Schaden im Verhältnis zu den HP, dazu den tödlichen: kurzer Halt (45, 80, 120 ms), Rückstoß in
  Schlagrichtung, Funken, Kameraruck. Mehrfachtreffer zählen hoch („3 ×4 = 12“), aber nur Schläge desselben Angriffs.
- Klänge hängen am Einschlag statt am Klick. Neu: Block, Schritt, Aufladen, Aufprall.
- Drei Prüfer (Ablauf, Klang, Bild) fanden elf bestätigte Punkte, alle behoben. Die wichtigsten: Eine verpuffte Karte zeigte ihre
  Explosion trotzdem, das Bild einer seltenen Karte konnte später an einem fremden Treffer erscheinen, beim Überspringen fehlte der
  Todesklang, und `ROWHAMMER` blinkte zu schnell (Grenze: drei Blitze je Sekunde).
- Bewusst nicht geändert: Flächenkarten mit Brennen klingen einmal je getroffenem Gegner.

## V – Karte mit Wegen

- Ein Run hat drei Akte mit je fünf Etagen (15 statt 12). Die Karte verzweigt: Von jedem Punkt führen nur manche Wege weiter, die
  gewählte Strecke schließt andere aus. Neu sind das unbewachte Lager und das unbekannte Signal.
- Was jeder Akt verspricht, steht als Liste in `ROUTE_RULES` (`src/game/run/route.ts`): zwei Eliten, nie auf demselben Weg und nie
  erzwungen, auf jedem Weg Rast oder Markt vor dem Boss, mindestens zwei Kämpfe, an jeder Gabelung Verschiedenes. Der Generator
  zieht, bis alles gilt, die Tests prüfen dieselbe Liste.
- Eliten und Bosse geben jetzt Relikt **und** Karte. So stand es schon immer auf der Karte, bekommen hat man nur eines davon.
- Speicherstand Version 2 mit dem gegangenen Weg, `RULES_VERSION` 4. Läufe aus der veröffentlichten Version werden nicht fortgesetzt.
- Gegner je Akt neu eingestellt (Akt 2: HP ×1,25, Schaden ×1,15; Akt 3: ×1,65 und ×1,5). Positions-Bot, 40 Läufe je Modul:
  netfilter 68 %, ext4 55 %, nvidia 45 %, wireguard 65 %, bpf 50 %, Mittel 56 % (gemessen nach der Prüfung; bei 40 Läufen
  schwankt ein einzelnes Modul um rund 8 Punkte). Nach W wird neu gemessen, weil neue Karten dazukommen.
- Drei Prüfer (Ablauf, Oberfläche, Balance) fanden zusammen zwölf verschiedene Punkte, alle behoben. Der wichtigste: Rund 40 % aller Runs
  begannen mit genau demselben ersten Akt, weil der Generator dort zu oft aufgab. Jetzt findet er über 500 verschiedene.

## W – Eigene Karten je Modul und der Heap

- 31 neue Karten (jetzt 125): fünf je Modul, die nur dort auftauchen, und sechs Dienste. Ein Dienst geht beim Spielen auf den
  Heap (höchstens fünf) und arbeitet dort bis zum Ende des Kampfs. Der erste Platz jeder Belohnung kommt aus dem eigenen Modul,
  nie zweimal hintereinander dieselbe Karte.
- Zehn schwache oder doppelte Karten haben eine neue Aufgabe. „Einmal je Kampf“ gibt es für Karten, die sonst zu viel könnten.
- Höchstens zehn Handkarten. **Neue Regel:** Was in dieser Runde gespielt wurde, wird erst ab der nächsten wieder eingemischt.
  Vorher reichte ein verbessertes `SHL` zusammen mit `OR` für einen Zug ohne Ende.
- Drei Prüfer (Regeln, Oberfläche, Balance) meldeten 22 Punkte, ohne Doppelte 18, alle bestätigt und behoben. Dazu gehören:
  `oom_killer` zahlte bei Toden außerhalb des Zuges nichts, `0x80` verdoppelte die Kosten auch ohne doppelte Wirkung, die Tasten 7 bis 0
  fehlten, Karten rund um die eigene Figur verlangten ein Ziel.
- Dienste einzeln gemessen (eine Karte mehr im Startdeck, 40 Läufe je Modul): ohne 66 %, mit Dienst 68 bis 77 %. Vor der
  Korrektur brachte `swapd` 82 % und `atd` 86 % (gegen 62 % ohne).
- Positions-Bot, 60 Läufe je Modul: netfilter 62 %, ext4 72 %, nvidia 68 %, wireguard 80 %, bpf 72 %, Mittel 71 %. Das ist
  gewollt noch zu leicht: Die Gegner werden nach X eingestellt, weil dort neue Relikte dazukommen.

## X – Belohnungen

- Relikte haben drei Stufen: gewöhnlich, selten und Boss. Ein Boss lässt drei von acht eigenen Relikten zurück, jedes mit einem
  Preis, eines darf man nehmen. Danach folgt die Karte. Eliten geben immer ein seltenes Relikt.
- 14 Ereignisse, keines wiederholt sich, bevor alle an der Reihe waren. Karten zum Verbessern, Entfernen und Kopieren sucht man
  selbst aus und sieht Vorher und Nachher. Was bei einer Wahl herauskam, zeigt ein eigener Bildschirm.
- Zwischen den Kämpfen stehen HP, Zyklen, Relikte und Deck immer oben. Belohnungen sagen, wie viele Karten derselben Art
  schon im Deck sind.
- Drei Prüfer (Regeln, Oberfläche, Balance) meldeten 21 Punkte, ohne Doppelte 19, alle bestätigt und behoben. Die wichtigsten: Eine Rast
  verbesserte beliebig viele Karten, ein zweiter Run in derselben Sitzung bekam bei gleichem Seed andere Ereignisse, und nach dem
  Aufgeben ersetzte ein alter Bildschirm die erste Belohnung des nächsten Runs.
- Gegner eingestellt: Akt 2 HP ×1,5 und Schaden ×1,35, Akt 3 ×2,2 und ×1,9; `netfilter` hat 104 statt 96 HP. Positions-Bot,
  100 Läufe je Modul: netfilter 57 %, ext4 64 %, nvidia 59 %, wireguard 72 %, bpf 48 %, Mittel 60 % (vorher 84 %).
  `wireguard` bleibt das stärkste Modul. Weniger HP halfen nicht: Der einfache Bot starb dann schon im ersten Akt.
- Boss-Relikte einzeln gemessen, dieselben Läufe ab dem ersten Boss, spätere Bosse ohne Relikt: ohne 21 %, mit Relikt 36 bis
  47 %. Ausnahmen: `OPEN_PORT` bringt dem Bot fast nichts (24 % gegen 20 %), weil er Zyklen kaum ausgibt. `PREEMPT_RT` kann er
  nicht nutzen, weil er nur einen Schritt vorausschaut (mit drei Schritten Vorausschau 86 % gegen 69 %, vor der neuen Gegnerstärke).

## Y – Bühne und Einstieg

- Startbildschirm: Module als Reiter mit großer Figur, Fähigkeit und Startdeck; der Startknopf ist auch bei 1280×720 ohne
  Scrollen sichtbar.
- Sechs spielbare Lektionen ersetzen die Hinweisfenster im ersten Kampf. Jede ist ein kleiner Kampf mit einer Aufgabe, lässt sich
  wiederholen und überspringen und ändert am laufenden Run nichts.
- Bestiarium (`B`) mit 16 Gegnern: Werte und Pläne kommen aus dem Spiel selbst. Unbekannte Gegner bleiben verdeckt.
- Bosse treten auf, in Phase zwei wird die Arena rot, der letzte Schlag läuft in Zeitlupe. Die Endbildschirme zeigen, wer
  zuletzt traf und mit welchem Deck gespielt wurde.
- Testbrowser zeichnen auf dem Prozessor (`--disable-gpu`), damit der Grafiktreiber dieses Rechners nicht belastet wird.
- Drei Prüfer (Ablauf, Oberfläche, Bild und Zeit) meldeten 22 Punkte, ohne Doppelte 20, alle bestätigt und behoben. Die wichtigsten: Eine
  Lektion lehrte eine Regel, die es nicht gibt (nicht gespielte Karten bleiben auf der Hand), das Bestiarium nannte bei Bossen zu
  niedrige Werte, die Zeitlupe lief in normalen Siegen nie, und mit großer Schrift verdeckte der Zettel auf Handys das Brett.

## Z – Abschluss

- Die Browser-Tests laufen jetzt gegen den echten Build statt gegen den Entwicklungsserver. Dazu gekommen sind: Spielen ohne Netz,
  Kontraste, Tastaturbedienung, Speicher über viele Kämpfe und der Vergleich von sechs Bildschirmen je Gerät mit Vorlagen.
- Größenlimit in der CI (`npm run budget`). Das ganze Spiel lädt rund 3 MB, davon 329 KB Skripte.
- Karten lassen sich mit Maus oder Finger auf das Brett ziehen. Anklicken und Tasten gehen weiterhin.
- Jeder Akt hat eine eigene Platine. Im Speicher liegt immer nur die aktuelle.
- Gefunden durch die neuen Tests: Ein langsamer Doppelklick auf ein Boss-Relikt nahm die erste Karte gleich mit.
- Drei Prüfer (Ziehen, Platinen, Prüfungen) meldeten 14 Punkte, alle bestätigt und behoben. Die wichtigsten: Eine zurückgelegte Karte wurde
  manchmal doch gespielt, dem Startbildschirm fehlte sein Hintergrundbild, ein Doppelklick auf „Überspringen“ wählte gleich den
  nächsten Weg, und der Bildvergleich war so großzügig, dass er eine falsche Platine durchließ.
- Als App installierbar (PWA): Knopf auf dem Startbildschirm, auf iPhones eine Anleitung, Vorschaubilder im Installationsdialog
  (`node scripts/install-pictures.mjs`) und ein Knopf, der eine neue Version lädt. Die Kennung der App war bisher die Wurzel der
  Domain, also dieselbe wie bei jedem anderen Spiel dort. Auf echten Handys noch nicht ausprobiert.
- Bewusst nicht umgesetzt: 150 Karten, Brett mit 37 Feldern, Blickrichtungen, geheimer Boss, Ascension 6–10, Verbrauchsgegenstände,
  Skins, Wechsel auf eine neue Vite- oder PixiJS-Version.

## Offen für den Auftraggeber

- Veröffentlichung: Online ist der Stand nach Z (25.12.2026), als App installierbar. Eine Versionsnummer wurde nicht vergeben.
- Spielspaß (Tor 1) können nur Testspieler beurteilen.
- Bildrate auf einem echten Mittelklasse-Handy.
- Klang und Musik anhören.
