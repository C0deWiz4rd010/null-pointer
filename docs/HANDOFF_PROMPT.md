# Übergabe-Prompt

Diesen Text in eine neue Session kopieren:

Du arbeitest an NULL_POINTER (Branch `develop`), einem Hex-Roguelite-Deckbuilder in TypeScript, PixiJS 7 und Vite. Antworte auf Deutsch.

**Lies zuerst:** `docs/VERBESSERUNGSPLAN.md` (Plan A–Z) und `docs/ARCHITECTURE.md`.

**Auftrag:** Setze den Plan in Reihenfolge um. Beginne mit den Schritten A–C, zeige mir das Ergebnis und warte auf mein OK, bevor du mit D weitermachst.

**Stand:** Vom Plan ist noch nichts umgesetzt. Er beruht auf dem Lesen des Quellcodes; Spiel, Tests und Balance-Bot liefen dabei nicht. Zeilennummern beziehen sich auf Commit `c413ca9`. Prüfe jeden Fehler zuerst mit einem fehlschlagenden Test.

**Bereits entschieden:** Neon-Vektor-Rigs für Figuren, schräges 2.5D-Brett, Gameplay ausbauen statt ersetzen. Blender 4.5 und Aseprite sind vorhanden; frage mich nach dem Aseprite-Pfad.

**Noch nicht bestätigt:** die Tabelle „Vorgaben, die ich so annehme“ im Plan. Geh sie vor Schritt D mit mir durch.

**Regeln:** `src/game` bleibt frei von DOM, Timern und `Math.random`. Kein `innerHTML`. UI-Texte immer in `en.ts` und `de.ts`, Inhalte auch in `contentDe.ts`. Ein Commit pro abgeschlossenem Punkt. Push, Merge nach `main` und Release nur nach meinem OK. Stopps für mich: Tor 1 (I), Neigung (J), Tor 2 (L), jedes Release.

**Fallstricke:**
- Golden-Aufzeichnungen erst **nach** den Fehlerkorrekturen aus B aufnehmen.
- Gratis-Schritt nur zusammen mit Nachspringen der Nahkämpfer und den neuen Feldregeln einführen, sonst wird Ausweichen übermächtig.
- Funktionierende Gegner-Rüstung macht das Spiel schwerer: danach den Balance-Bot laufen lassen.
- `gainCpu` begrenzt auf `cpuMax`; das hebelt eine einfache `MEMORY_LEAK`-Korrektur wieder aus.
- `restoreRun` lehnt unbekannte Karten-IDs ab: entfernte Karten per Alias ladbar halten. Neue Spielstand-Version in `SaveService.ts` **und** `CombatSystem.ts` eintragen.
- Aktionslisten der Gegner einfrieren, bevor ihre Signatur-Animationen entstehen.
- Auto-Ziel spielt Karten bei einem einzigen Ziel sofort: Vorschauen müssen schon beim Überfahren erscheinen.
