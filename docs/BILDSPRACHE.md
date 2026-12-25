# Bildsprache

**Der Einfall:** Man spielt nicht *vor* einem Terminal, sondern *im* Rechner. Das Brett ist eine echte Platine, die Figuren
sind kleine Roboter aus Bauteilen, die Karten sind Lochkarten. Alles hat Material, Gewicht und Schatten.

**Was wir vermeiden:** Neongrün auf Schwarz, Scanlines, Leuchtränder, gleichförmige Kästen, Emojis.

| Rolle | Farbe | Herkunft |
|---|---|---|
| Grund | `#1a0f2b`, `#271a40`, `#38265a` | violetter Lötstopplack |
| Metall | `#d8a33f`, Licht `#f4d488` | vergoldete Kontakte |
| Schrift auf Platine | `#f3ead6`, gedämpft `#b9a9cb` | Siebdruck |
| Karten | Manila `#ead8ae`, Blau `#b9d3dc`, Lachs `#f0b79c` | Lochkarten-Karton: gewöhnlich, ungewöhnlich, selten |
| Tinte | `#2a1c3f` | Druck auf Karton |
| Du, Schritte, Heilung | `#63d3ae` | Kupferpatina |
| Gefahr, Gegner | `#ff5b3a` | Warnlack |
| Rüstung | `#a9bfe0` | Stahl |
| Geblockter Schaden | `#74d3f2` | kalter Funke auf Stahl, hebt sich von Rüstung und Heilung ab |

- **Schrift:** Barlow Condensed (Titel, Zahlen, Knöpfe), Barlow (Text), B612 Mono (Opcodes und Terminaltexte).
- **Figuren:** Jede hat ein Gesicht (Linse, Bildschirm, Augen) und eine Silhouette, die ihren Beruf zeigt. Spieler stehen auf
  einem Patina-Sockel und schauen mint, Gegner auf rotem Sockel und schauen rot. Elite: goldener Ring. Boss: größer.
- **Platine je Akt:** Userland grün, Heap violett, Ring 0 schwarz und rot (`ACTS` in `art/board.py`). Kacheln und Figuren bleiben
  gleich, damit man Regeln an denselben Farben erkennt.
- **Kamera:** orthografisch, 48,6° über dem Brett. Der Boden ist dadurch auf 75 % gestaucht (`TILT`), Höhen zählen zu 66 %.
- **Licht:** warmes Hauptlicht von links oben, violette Aufhellung von rechts, kaltes Kantenlicht von hinten.
- **Karten:** Die Löcher am unteren Rand sind der Kartenname im Hollerith-Code der echten Lochkarten.

Neu berechnen: `node art/render.mjs [name ...]` (braucht Blender 4.5, Pfad über `BLENDER`). Die fertigen Bilder liegen in
`src/assets/art/` und sind eingecheckt; zum Bauen des Spiels ist Blender nicht nötig.
