# neo4j-viz – Modernisierungsplan (Stand 17.12.2026)

## 1. Ist-Zustand

Kleine, überschaubare Codebasis: ~4.800 Zeilen TS/TSX, letzter Commit Juni 2025.

| Bereich           | Heute                                                  | Aktuell verfügbar                                                                |
| ----------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------- |
| UI-Framework      | solid-js 1.9.7                                         | **solid-js 2.0.5** + `@solidjs/web` 2.0.5 (stabil seit 17.11.2026)               |
| Vite-Plugin       | vite-plugin-solid 2.11                                 | **@solidjs/vite-plugin 3.0.1** (braucht Vite ≥ 8, Solid ≥ 2)                     |
| Build             | Vite 6.3                                               | Vite 8.4                                                                         |
| TypeScript        | 5.8                                                    | 7.0 (nativer Compiler)                                                           |
| Rendering         | pixi.js 8.10, pixi-viewport 6, **@pixi/extract 7 (!)** | pixi.js 8.23, pixi-viewport 7.1, Extract ist in v8 eingebaut                     |
| DB-Treiber        | neo4j-driver 5.28                                      | neo4j-driver 6.3                                                                 |
| Cypher-Support    | @neo4j-cypher/language-support 2.0.0-next.20           | 2.0.0-next.40                                                                    |
| CSS               | Tailwind 4.1                                           | Tailwind 4.3                                                                     |
| Icons             | lucide-solid 0.515                                     | `lucide` 1.94 + eigene Solid-2-Komponente (lucide-solid ist nicht Solid-2-fähig) |
| i18n              | @solid-primitives/i18n 2.2                             | 3.0.1 (für Solid 2)                                                              |
| Tests / Lint / CI | keine                                                  | Vitest 5, @solidjs/testing-library 1.0 (rc)                                      |
| Runtime           | –                                                      | Solid 2 verlangt Node ≥ 22.12                                                    |

Architektur: Solid-Komponenten für die UI (schwebende Dialoge, BottomNav, Cypher-Editor) plus eine eigene Pixi-Grafikschicht (`src/graph/*`: Node/Edge als `Graphics`, eigene Force-/Radial-/Tree-Layouts). State liegt in modulweiten Signals in `src/store/*` und wird in localStorage gespeichert.

## 2. Gefundene Probleme (unabhängig vom Upgrade)

Kritisch / Sicherheit:

1. **Cypher-Injection**: `updateNodeProperties` baut `SET n.${key} = …` aus Property-Namen, die im Dialog eingegeben werden (`service/cypher.ts`). → `SET n += $updates`; Entfernen über Null-Werte in derselben Map.
2. **Passwort im Klartext in localStorage** und im Verbindungsdialog anzeigbar. → Standard: nicht speichern; optional „merken“ über sessionStorage, mit klarer Warnung.

Bugs:
3. **Node-Drag funktioniert nicht**: `Graph.tsx` erzeugt `new Node({... onDragStart})`, `NetworkGraph.addNode()` baut daraus ein _zweites_ `new Node(node)`. Die Instanz hat kein `onDragStart`-Feld, der Handler geht verloren (und jedes Node-Objekt wird doppelt erzeugt).
4. **Layout blockiert den Main-Thread**: `startSimulation()` ruft `loop()` synchron rekursiv auf (kein `requestAnimationFrame`/Ticker), bis zu 500 Iterationen mit O(n²)-Abstoßung. Ab einigen hundert Knoten friert die Seite ein, eine Animation ist nicht zu sehen. Zusätzlich werden Positionen doppelt integriert (im Layout _und_ in der Loop).
5. **Minimap-Leak**: Jede Abfrage hängt einen neuen Minimap-Container an die Stage, alte werden nie entfernt. `onMount`/`onCleanup` in `createMinimap` laufen außerhalb eines Owners (ohne Wirkung), Listener werden doppelt registriert. Die Minimap nutzt die Pixi-v7-API (`beginFill`, `lineStyle`, `drawCircle`).
6. `@pixi/extract` (v7-Paket) wird mit pixi.js 8 gemischt.
7. Beim Neuaufbau wird der alte Graph nur per `destroy()` ohne Children zerstört; `destroyGraph()` wird nie benutzt.
8. Im Properties-Dialog speichern Beziehungen über `updateNodeProperties` → `MATCH (n)` findet keine Relationship, das Speichern tut stillschweigend nichts.
9. Pro Zeile werden nur die ersten zwei Knoten und eine Beziehung ausgewertet. **Paths**, Listen von Knoten und mehr als drei Spalten gehen verloren.
10. Jede interne CRUD-Query landet (mit eingesetzten Werten) in der History.
11. Keine Datenbankauswahl: `driver.session()` nutzt immer die Default-DB.
12. Integer-Properties (`neo4j.Integer`) werden nur auf oberster Ebene umgewandelt.
13. i18n ist halb fertig: ~14 Stellen mit fest verdrahtetem Deutsch (BottomNav, Verbindungsdialog, Fehlertexte).

Projekt-Hygiene: README ist noch das Vite-Template, Docker kopiert ein lokal gebautes `dist/`, `package.json` heißt `vite-template-solid`, nginx setzt das veraltete `X-XSS-Protection` und keine CSP.

## 3. Was Solid 2 konkret in diesem Code bedeutet

| Solid 1                                    | Solid 2                                                                              | Betroffen                                                                                                                                                                                                              |
| ------------------------------------------ | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `render` aus `solid-js/web`                | `@solidjs/web`; tsconfig `jsxImportSource: "@solidjs/web"`                           | `index.tsx`, `tsconfig.json`                                                                                                                                                                                           |
| `solid-js/store`, `solid-js/h/jsx-runtime` | alles aus `solid-js`                                                                 | `store/dialog.ts`                                                                                                                                                                                                      |
| `createResource` + `Suspense`              | async `createMemo` + `<Loading>`                                                     | `AppContext.tsx` (Wörterbuch laden)                                                                                                                                                                                    |
| `createEffect(fn)` (ein Argument)          | `createEffect(compute, apply)`; die Ein-Argument-Form ist ein Fehler                 | ~9 Effects in `Graph.tsx`, `CypherEditor.tsx` u. a. Der async Schema-Effect wird zum async Memo.                                                                                                                       |
| `onMount`                                  | `onSettled` (kann Cleanup zurückgeben)                                               | 10 Dateien                                                                                                                                                                                                             |
| Sofortiges Lesen nach `set`                | **Batching**: Lesen direkt nach `set` liefert den alten Wert bis Microtask/`flush()` | **Echte Bugs nach der Migration**: `insertQuickQuery` (`setCurrentQuery` → `executeQuery()` liest den alten Text) und der Favoriten-Button (`remove…` → `isFavorite()`). Werte direkt durchreichen statt neu zu lesen. |
| Signal-Writes in Effect/Body               | Writes in „owned scope“ werfen im Dev-Modus                                          | Effects in `CypherEditor` umbauen (Write in die apply-Phase oder in Event-Handler)                                                                                                                                     |
| `{list.map(...)}`                          | `<For>` (keyed) / `<For keyed={false}>` statt `Index`                                | 9 Dateien, z. B. BottomNav, History, Favorites                                                                                                                                                                         |
| `ref={ref}` mit `let ref!`                 | Ref-Callbacks bevorzugt, Refs laufen _vor_ dem Einhängen                             | Canvas-Ref in `Graph.tsx`: Pixi-Init in `onSettled`                                                                                                                                                                    |
| `Show keyed` mit Funktions-Child           | Accessor-Child `{(x) => … x() …}`                                                    | `Graph.tsx` (PropertiesDialog)                                                                                                                                                                                         |

Nicht betroffen: `classList` und `use:`-Direktiven werden nicht verwendet.

## 4. Vorgehen in Phasen

Jede Phase endet mit einer lauffähigen App und einem eigenen Commit/PR.

### Phase 0 – Fundament (½ Tag) ✅ erledigt

Umgesetzt wie geplant. Abweichungen: Die Layout-Tests kommen mit dem Umbau in Phase 3, weil die Layouts bis dahin an Pixi-Objekten hängen. Die Neo4j läuft als `neo4j:5-community`, Beispieldaten über `:play movies`.

- Node 22 LTS, pnpm über `packageManager`-Feld, `.nvmrc`
- Biome (Lint + Format) statt nichts
- Vitest + jsdom, erste Tests für reine Logik: `service/cypher.ts` (Record → Graph-Mapping), `utils/*`, Layouts
- GitHub Actions: install, typecheck, test, build
- Lokale Neo4j per `docker-compose.yml` (Neo4j 5/2025.x mit Movies-Beispieldaten) zum manuellen Testen
- README neu schreiben

### Phase 1 – Alles außer Solid hochziehen (1 Tag) ✅ erledigt

Zusätzlich nötig geworden bzw. gleich mit erledigt:

- language-support next.40: `applySyntaxColouring` heißt jetzt `highlightSyntax`, `autocomplete()` nimmt ein Options-Objekt. Bei der Gelegenheit kommt das Highlighting wieder richtig an: Strings, Zahlen und Funktionen hatten vorher nie eine CSS-Klasse bekommen.
- Minimap-Leck (Bug 5) und Graph-Zerstörung (Bug 7) behoben, weil die Minimap ohnehin neu geschrieben wurde
- Interne CRUD-Queries landen nicht mehr in der History (Bug 10)
- Dockerfile baut jetzt selbst (Multi-Stage), `.gitattributes` erzwingt LF
- ~~Das Bundle ist 2,5 MB groß, vor allem durch den Cypher-Parser.~~ In Phase 4 gelöst: Der Parser wird nachgeladen.

Läuft noch auf Solid 1.9, damit Fehler eindeutig zuzuordnen sind.

- Vite 8, Tailwind 4.3, TypeScript 7 (bei Tooling-Problemen auf 6.x bleiben), pixi.js 8.23, pixi-viewport 7.1, neo4j-driver 6.3 (Breaking Changes lesen), language-support next.40
- `@pixi/extract` entfernen, Export über `renderer.extract`
- Minimap auf die Pixi-v8-Graphics-API umstellen (`rect().fill()`, `circle()`, `stroke()`)
- Sicherheitsfixes 1–2 (Injection, Passwort)

### Phase 2 – Solid 2 Migration (1–2 Tage) ✅ erledigt

Läuft auf solid-js 2.0.5. Abweichungen und Erkenntnisse:

- **lucide-solid läuft nicht mit Solid 2** (importiert `solid-js/web`, nutzt `splitProps` und `Context.Provider`). Ersetzt durch eine eigene kleine Icon-Komponente (`src/components/icons.tsx`), die die Daten aus dem framework-neutralen `lucide`-Paket rendert. Optisch identisch.
- `createResource` war nur fürs Laden der Sprachdateien da. Beide Wörterbücher werden jetzt direkt mitgebündelt, das ist einfacher. Das Schema-Popup nutzt dafür ein async Memo mit `<Loading>`/`<Errored>`.
- Unbekannte Browsersprachen (z. B. `fr`) führten vorher zu einem Fehler beim Laden der Sprachdatei, jetzt gibt es Englisch als Fallback.
- Die zwei Stellen mit veralteten Werten nach `set` sind umgebaut (Text wird explizit durchgereicht). Nebenbei behoben: Nach einem Autocomplete-Einfügen lief vorher der _alte_ Query-Text.
- Alter Bug behoben: Nach Minimieren oder „Verstecken“ war der Editor-Text weg.
- Die „Klick außerhalb schließt Popup“-Logik steckt jetzt in einem Helfer (`utils/clickOutside.ts`) statt fünfmal kopiert.
- Graph: Alle Pixi-Listener hängen an einem `AbortController` und werden beim Abbau entfernt. Vorher blieben Wheel- und Pointer-Listener hängen.
- Komponententests mit `@solidjs/testing-library` gibt es nicht (Bibliothek ist für Solid 2 erst RC); die Playwright-Browser-Tests in `e2e/` decken die Oberfläche stattdessen ab. Damals geprüft wurde manuell im Browser: Verbinden, Abfragen, Favoriten, Verlauf, Schema, Autocomplete, Layoutwechsel, Tray, Minimap. Dabei gab es keine Konsolenwarnungen.

- Pakete: `solid-js@2`, `@solidjs/web@2`, `@solidjs/vite-plugin@3`, `@solid-primitives/i18n@3`, `lucide-solid` (testen)
- Mechanisch: Imports, tsconfig, `onMount` → `onSettled`, `.map` → `<For>`
- Von Hand: alle Effects in die Zwei-Phasen-Form, `createResource` → async Memo + `<Loading>`, Stellen mit veralteten Werten nach `set` (siehe Tabelle)
- Graph-Komponente: Pixi-Lebenszyklus sauber an `onSettled`/Cleanup binden (behebt auch Bug 5 und 7)
- Prüfen: Komponententests mit `@solidjs/testing-library` (nach Asserts `flush()`), manueller Durchlauf aller Dialoge

### Phase 3 – Graph-Engine aufräumen (2–3 Tage) ✅ erledigt

Umgesetzt:

- **Datenmodell** (`src/graph/model.ts`): sammelt Knoten, Beziehungen und Paths aus allen Spalten, auch aus Listen und Maps (Bug 9). Beziehungen behalten ihre echte Richtung (`startNodeElementId`). Vorher war bei `(n)-[r]-(m)` jeder Pfeil „von n nach m“, auch wenn er in der Datenbank andersherum lief.
- **`NetworkGraph`** erzeugt als einzige Stelle Node- und Edge-Objekte. Ziehen von Knoten funktioniert (Bug 3); gezogene Knoten bleiben angepinnt wie im Neo4j Browser.
- **Force-Layout mit d3-force**, ein paar Schritte pro Frame im Pixi-Ticker. Die Animation ist sichtbar und die Seite blockiert nicht mehr (Bug 4). Radial und Baum sind reine, getestete Funktionen (`layout/static.ts`) mit weicher Übergangsanimation.
- **Zeichnen**: mehrere Beziehungen zwischen denselben Knoten werden auseinandergebogen, Selbstbeziehungen als Schleife in die freie Richtung, Klickfläche entlang der ganzen Linie. Farben pro Label (bleiben nach dem Neuladen gleich), Beschriftung aus `name`/`title`.
- **Ansicht**: Graph erscheint mittig und wird nach dem Layout eingepasst; Button „Alles zeigen“; Mausrad zoomt zur Mausposition. Heller Hintergrund, dunkle Bedienleisten.
- **Doppelklick auf einen Knoten lädt seine Nachbarn** dazu (inkrementell, kein Neuaufbau).
- **Beziehungs-Properties speichern** (Bug 8). Gelöschte Elemente verschwinden sofort aus dem Bild. Ganzzahlen bleiben beim Bearbeiten Ganzzahlen (vorher wurde aus `2000` ein `2000.0`). Integer in Tabellen werden auch in Listen/Maps umgewandelt (Bug 12).
- Beispieldaten: `pnpm db:seed` lädt einen kleinen ausgedachten Film-Graphen (47 Knoten, 132 Beziehungen, inkl. Doppelkanten und einer Schleife).

Web Worker fürs Layout: erledigt, siehe „Layout im Web Worker“ weiter unten. (Kantenbeschriftung beim Herauszoomen ausblenden und Minimap nur bei Änderung neu zeichnen sind erledigt, siehe Phase 4.)

- Datenmodell neu: aus _allen_ Werten eines Records rekursiv Knoten, Beziehungen und Paths sammeln (behebt Bug 9), Ergebnis als `{nodes: Map, rels: Map}`
- `NetworkGraph` als einzige Stelle, die Node/Edge-Objekte erzeugt (behebt Bug 3)
- Force-Layout auf **d3-force** umstellen, Schritte pro Frame im Pixi-Ticker (später optional in einem Web Worker). Damit läuft die Animation flüssig und die UI blockiert nicht mehr (Bug 4).
- Inkrementelle Updates statt Komplett-Neuaufbau: Knoten per Doppelklick erweitern („expand neighbours“)
- Relationship-Properties speichern (Bug 8), CRUD-Queries nicht mehr in die History (Bug 10)

### Phase 4 – Features und Feinschliff ✅ erledigt

Umgesetzt:

- **Datenbankauswahl** im Verbindungsdialog (`SHOW DATABASES`). Die Wahl wird pro Server gemerkt; Abfragen, Schema und Autocomplete laufen gegen die gewählte Datenbank.
- **Styling pro Label** wie im Neo4j Browser: Ein Klick auf ein Label in der Legende (oben links) öffnet Farbe, Größe (S/M/L) und Beschriftung (automatisch, Label-Name oder eine Property). Wird im Browser gespeichert.
- **i18n komplett**: Alle Texte kommen aus `de.json`/`en.json`, die Sprache lässt sich in den Einstellungen umschalten.
- **Dark Mode** (Hell, Dunkel, wie System) für Oberfläche und Graph. Nur CSS: Die Grauskala von Tailwind wird im dunklen Modus umgedreht, die Komponenten brauchen dafür keine eigenen `dark:`-Klassen.
- **Suche**: X-Button und Escape leeren das Suchfeld. Enter springt zum nächsten Treffer (zentriert und markiert ihn), Shift+Enter zum vorherigen; Treffer im Namen kommen zuerst.
- **Optik**: Die Leinwand rendert mindestens doppelt aufgelöst (schärfer auf normalen Monitoren), Schrift passt ihre Auflösung dem Zoom an. Kanten werden an der Beschriftung unterbrochen (wie im Neo4j Browser), Beschriftungen nur gezeigt, wenn sie passen. Knoten mit weichem Schatten und zweizeiligen Namen. Beim Überfahren oder Anklicken eines Knotens (oder einer Beziehung) treten seine Nachbarn hervor, der Rest wird blass; die Auswahl hält das, bis man ins Leere klickt.
- **Drill-down**: Doppelklick auf einen Knoten zeigt ihn mit seinen direkten Nachbarn (frisch aus der Datenbank, höchstens 150 Beziehungen), so kann man sich durch große Graphen hangeln. Brotkrumen oben links („Graph › Keanu Reeves › The Matrix“; Mehrfachklicks erzeugen keine doppelten Ebenen, ein schon besuchter Knoten springt zu seiner Ebene zurück), zurück per Klick, Backspace, Alt+← oder Maus-Zurück-Taste; jede Ebene kommt genau so wieder, wie man sie verlassen hat (Positionen und Ausschnitt). Shift+Doppelklick lädt wie bisher Nachbarn in die aktuelle Ansicht dazu.
- **Synthetische Testdaten** (`pnpm db:seed:synthetic`, `scripts/synthetic.cypher`): eine erfundene Firma mit Personen, Projekten, Teams und Themen in beliebiger Größe, deterministisch (gleiche Größe ergibt denselben Graphen). Durch die Bevorzugung kleiner Nummern entstehen Hubs wie in echten Netzen; Teams haben Geo-Punkte, Projekte Datumswerte. 2.000 Knoten und 4.435 Beziehungen laden in etwa 7 Sekunden.
- **Viele Labels** (`pnpm db:seed:labels`, `scripts/labels.cypher`): eine kleine Stadt mit 200 Knoten, 12 Labels und 435 Beziehungen in 14 Typen, jedes Label mit einer eigenen Eigenschaft (Zahl, Datum, Geo-Punkt, Text).
- **Labels auf dem Bildschirm haben nie dieselbe Farbe.** Bisher wurden Farben der Reihe nach über alle je gesehenen Labels vergeben; nach 12 Labels lief die Palette über und neue Labels bekamen schon vergebene Farben. Jetzt bekommt ein Label, dessen Farbe ein anderes sichtbares Label schon hat, eine freie; reicht die Palette nicht, werden weitere Farben im gleichen Ton erzeugt. Labels mit mehr Knoten behalten ihre Farbe, in der Legende selbst gewählte Farben bleiben immer. Das Grau ist Knoten ohne Label vorbehalten (die 12. Palettenfarbe ist jetzt ein helles Rosa).
- **Cypher-Editor wächst mit**: Das Feld ist so hoch wie der Text (ab drei Zeilen Mindesthöhe bis zur halben Fensterhöhe, danach scrollt es); wer den Dialog von Hand größer zieht, behält diese Höhe und der Editor füllt sie. Stern, Laufzeit, Knoten- und Beziehungszahl, Schnellabfragen und „Ausführen“ stehen in einer Leiste unter dem Text statt darüber. Zeilennummern bleiben bei umbrochenen Zeilen auf Höhe ihrer Zeile.
- **Enter macht einen Zeilenumbruch**: Vorschläge erscheinen nur noch, während ein Wort getippt wird (oder nach „:“), und nur solche, die das Wort fortsetzen. Vorher übernahm Enter nach einem Leerzeichen oder Zeilenumbruch den ersten Vorschlag („STARTS WITH“, „AND“ …).
- **Eigenschaften-Dialog neu gestaltet**: Der Titel ist, was der Graph als Beschriftung zeigt (bei Knoten z. B. der Name, bei Beziehungen „Start → Ende“). Darunter stehen links die Labels als farbige Chips wie in der Legende (bei Beziehungen der Typ) und rechts klein „ID 91“; ein Klick kopiert die vollständige Element-ID. Die Liste zeigt Typ-Symbol, Schlüssel und Wert ohne Anführungszeichen; die Symbole sind nach Art des Werts gefärbt (Text blau, Zahlen gelb, Ja/Nein violett, Datum und Zeit grün, Orte rosa, Listen und Maps türkis), auch im Typ-Menü, und die Schlüssel sind hell genug, um gut lesbar zu sein; alle Schlüssel stehen bündig in einer Spalte, lange Werte brechen um statt abgeschnitten zu werden, Koordinaten lesen sich als „53.55, 9.99“ (der Tooltip zeigt sie als Cypher); Text und Zahlen werden per Klick bearbeitet (Enter übernimmt, Escape verwirft), Wahrheitswerte per Häkchen. Datum, Koordinate, Liste und Map werden nur angezeigt, weil Bearbeiten als Text sie zu Text gemacht hätte. Kopieren und Löschen erscheinen beim Überfahren einer Zeile; geänderte und neue Werte haben einen blauen Strich. „Eigenschaft hinzufügen“ öffnet eine Zeile im selben Stil (Enter fügt hinzu, Escape schließt, Fehler stehen darunter statt in einem Browser-Popup); das Typ-Menü schwebt über der Seite statt eine zweite Scrollleiste zu erzeugen. Der Dialog ist so hoch wie sein Inhalt, nur die Liste scrollt; die Fußleiste zeigt „Löschen“ und, sobald etwas geändert ist, die Zahl der Änderungen mit „Abbrechen“ und „Speichern“. „Abbrechen“ nimmt alles zurück (vorher tat es sichtbar nichts, weil geänderte Werte gar nicht angezeigt wurden).
- **Neue Eigenschaften mit echtem Typ**: Was im Formular eingegeben wird, wird vor dem Speichern in den gewählten Neo4j-Typ umgewandelt (`src/utils/propertyValue.ts`, mit Tests). Vorher wurden Datum, Zeit, Zeitstempel, Dauer und Koordinate als Text gespeichert und Ganzzahlen als Kommazahl. Zeiten und Zeitstempel mit Zone bekommen die Zeitzone dieses Rechners; die Dauer wird als ISO 8601 eingegeben (`P1DT2H30M`), die Koordinate als „Breite, Länge“ und Listen kommagetrennt oder als JSON. Ungültige Eingaben werden mit einem Hinweis abgewiesen. „Map“ ist aus der Typ-Auswahl verschwunden, weil Neo4j Maps nicht als Eigenschaft speichern kann.
- **Große Graphen schneller** (gemessen mit 2.000 Knoten und 4.435 Beziehungen; Rechenzeit pro Bild, solange das Layout läuft):
  - Vorher etwa 150 ms (Layout und Kanten 60, Rendern 90), nachher etwa 40 ms (20 und 20).
  - Alle Linien und Pfeile in einer gemeinsamen Grafik, gebündelt nach Aussehen (ein Zeichenauftrag pro Farbe und Zustand statt einer Grafik pro Kante); gerade Kanten nur aus zwei Punkten statt 24.
  - Culling: Knoten, Beschriftungen und Linien außerhalb des Bildes werden nicht gezeichnet (bei Zoom 1 rund 1.900 von 2.000 Knoten).
  - Detailstufe: Unter Zoom 0,45 schlichte Knoten ohne Schatten und Glanz, gerade Linienenden.
  - Auswahl und Suche zeichnen nur Knoten neu, deren Zustand sich wirklich ändert (vorher bei jedem Klick alle samt Beschriftung).
  - Die Ansicht folgt einem neuen Ergebnis schon während des Layouts, statt erst am Ende einzupassen.
- **Menüs** unten schließen sich wieder per Klick aufs Symbol, Escape oder Klick daneben.
- **Docker**: Content-Security-Policy und weitere Sicherheitsheader (gelten für alle Antworten, auch `index.html`). Pixi läuft dafür im Modus ohne `eval` (`pixi.js/unsafe-eval`). Geprüft im echten Container: App läuft, keine CSP-Fehler.
- **Release-Workflow** (`.github/workflows/release.yml`): Ein Tag wie `v0.3.0` baut das Image für amd64 und arm64 und legt es unter `ghcr.io/unvirtualhh/neo4j-viz` ab.

- **Knoten und Beziehungen anlegen**: Rechtsklick öffnet ein Kontextmenü. Auf freier Fläche: „Knoten hier anlegen“ (Label und optional Name; der Knoten erscheint genau dort und bleibt angeheftet, sein Eigenschaften-Dialog öffnet sich). Auf einem Knoten: Eigenschaften, „Verbinden mit …“, Nachbarn laden, Löschen. Auf einer Beziehung: Eigenschaften, Löschen. Dazu ein „+“-Button unter den Layouts. Verbinden geht auch per Shift+Ziehen von Knoten zu Knoten; eine blaue Linie mit Pfeil zeigt Richtung und Ziel, Esc oder ein Klick ins Leere bricht ab. Danach fragt ein kleines Feld nach dem Typ. Labels und Typen schlägt die Datenbank beim Tippen vor. Labels und Typen werden in Backticks gesetzt (Backticks darin verdoppelt), Werte gehen als Parameter: keine Cypher-Injection, und es läuft auch auf Neo4j-Versionen ohne dynamische Labels. Angelegtes und Gelöschtes wird auch im Drill-down-Verlauf nachgezogen, damit „Zurück“ nichts wieder hervorholt. Ein Rechtsklick öffnet nicht mehr nebenbei den Eigenschaften-Dialog.

- **Labels und Typ ändern**: Im Eigenschaften-Dialog stehen die Labels als farbige Chips. × entfernt eines, „+“ fügt welche hinzu, mit Vorschlägen aus der Datenbank, und neue sind blau umrandet. Bei einer Beziehung lässt sich der Typ anklicken und ändern. Neo4j kann einen Typ nicht umbenennen, deshalb legt die App in einer einzigen Abfrage eine Kopie mit dem neuen Typ an (gleiche Richtung, gleiche Eigenschaften) und löscht das Original. Alles zusammen wird erst mit „Speichern“ geschrieben, und „Abbrechen“ setzt auch Labels und Typ zurück.
- **Datum, Zeit, Dauer und Koordinate bearbeiten**: Diese Werte waren bisher nur lesbar. Jetzt öffnet ein Klick die Datums- oder Zeitauswahl des Browsers (mit Sekunden) bzw. ein Textfeld für Dauer (`P1DT2H`) und Koordinate (`53.55, 9.99`). Ungültiges wird rot markiert statt gespeichert. Eine Zeit behält ihre Zeitzone, und bei benannten Zonen wie `Europe/Berlin` setzt Neo4j die Sommer- oder Winterzeit selbst. Ein Punkt behält sein Koordinatensystem.
- **Rückgängig**: Strg+Z (oder „Rückgängig“ in der Meldung) nimmt das letzte Anlegen oder Löschen zurück, bis zu 30 Schritte. Ein gelöschter Knoten kommt mit Labels, Eigenschaften und allen Beziehungen an seine alte Stelle zurück. Weil Neo4j dabei neue IDs vergibt, merkt sich die Liste die Umbenennungen, damit auch ältere Schritte ihren Knoten wiederfinden. In Textfeldern bleibt Strg+Z beim Text.

**Bewusst geändert: kein CodeMirror.** Gemessen hätte CodeMirror 6 rund 110 KB (gzip) zusätzlich gekostet, für Funktionen, die der Editor schon hat. Stattdessen:

- Der Cypher-Parser (größte Abhängigkeit) wird erst nach dem Start nachgeladen. Bis dahin zeigt der Editor normalen Text, danach Farben und Autocomplete. Das Start-Bundle hat sich dadurch etwa halbiert (gemessen: 603 KB → 301 KB gzip, der Parser kommt mit 256 KB gzip danach).
- Rückgängig (Strg+Z) funktioniert jetzt auch nach einer Autocomplete-Übernahme, und die Rechtschreibprüfung ist im Editor aus (`spellcheck={false}` kam bei Solid 2 nicht an).

- **Fehler beim Tippen**: Kurz nach dem Tippen prüft der Editor die Abfrage. Fehler bekommen eine rote Wellenlinie, unbekannte Labels und Funktionen sowie veraltete Funktionen eine orange. Unter dem Text steht die erste Meldung mit Zeile und Spalte, Fehler vor Warnungen, und ein Klick springt an die Stelle. Bewusst ohne die semantische Analyse des Pakets (`lintCypherQuery`): Die allein ist ein 5,7 MB großes Modul. Stattdessen nutzt `src/utils/editor/cypherLint.ts` die kleinen Prüfungen, die im Parser-Chunk ohnehin stecken, dazu eine eigene Rückfallprüfung für Grammatikfehler wie eine fehlende Klammer. Unbekannte Variablen oder falsche Typen meldet weiterhin die Datenbank beim Ausführen. Der Parser-Chunk ist dadurch nur 9 KB größer. Weil das Paket diese Teile nicht exportiert, holt sie ein Pfad-Alias (`@cypher-internals` in `vite.config.ts` und `tsconfig.json`); die Paketversion ist exakt festgelegt, und die Tests merken es, falls sich die Pfade bei einem Update ändern.
- **Signatur-Hilfe**: Steht der Cursor in einem Funktionsaufruf, zeigt eine Zeile unter dem Text die Parameter der Funktion. Der aktuelle Parameter ist hervorgehoben und seine Beschreibung steht daneben. Die Funktionen und Prozeduren liest der Editor beim Verbinden aus der Datenbank (`SHOW FUNCTIONS`, `SHOW PROCEDURES`).
- **Legende mit allen Labels**: Sie zählt jedes Label, nicht nur das erste eines Knotens. Labels, die nie an erster Stelle stehen, erscheinen gestrichelt und ohne Farbeinstellung, denn das Aussehen richtet sich nach dem ersten Label.
- **Rückgängig auch für Änderungen**: Gespeicherte Eigenschaften, Labels und Beziehungstypen lassen sich mit Strg+Z bzw. „Rückgängig“ zurücknehmen, nicht nur Anlegen und Löschen.
- **Listen bearbeiten**: Listen einfacher Werte werden in der Zeile bearbeitet (`a, b, c`, bei Kommas im Text als JSON). Die Einträge behalten ihren Typ: Ganzzahlen bleiben Ganzzahlen, Text bleibt Text, auch wenn er nach Zahl aussieht.
- **Ruhigeres Hervorheben beim Überfahren**: Ein Knoten wird erst hervorgehoben, wenn die Maus etwa 120 ms auf ihm bleibt, und beim Verlassen wartet die App kurz auf den nächsten Knoten. Das Abdunkeln blendet in rund 150 ms über, statt umzuspringen. Wer zügig über einen dichten Baum fährt, löst so kein Flackern mehr aus, und beim Wechsel zum Nachbarknoten wird das Bild zwischendurch nicht kurz hell.
- **Minimap**: Sie wird nur noch neu gezeichnet, wenn sich der Graph ändert. Der Graph führt dafür einen Änderungszähler. Vorher entstand sie in jedem Bild komplett neu, auch im Stillstand.

- **Abfrage formatieren**: Der Zauberstab-Knopf unter dem Editor oder Umschalt+Alt+F bringt die Abfrage in die übliche Cypher-Form: Schlüsselwörter groß, eine Klausel pro Zeile, lange Zeilen passend zur Editorbreite umbrochen. Strg+Z holt den alten Text zurück. Der Formatierer des Pakets liegt in einem eigenen Chunk (15 KB gzip), der erst beim ersten Formatieren geladen wird.
- **Lint-Warnungen aufgeräumt**: Biome meldet nichts mehr (vorher 24 Warnungen). Die `any`-Typen sind durch echte Typen ersetzt. Beim SVG-Export kam dabei heraus, dass er teils auf Kantenfelder zugriff, die es gar nicht gibt (Beschriftung, Linienstärke); er nutzt jetzt die echten. Der Zoom-Regler ist jetzt ein richtiger Schieberegler, auch per Pfeiltasten bedienbar, und die Autocomplete-Liste ist als Auswahlliste ausgezeichnet. Zwei Hinweise sind bewusst begründet abgeschaltet: Dialoge verschieben und in der Größe ändern geht nur mit der Maus, das ist ein Zusatz. Unbenutzte Reste aus der Projektvorlage (`logo.svg`, `App.module.css`) sind gelöscht.
- **Browser-Tests mit Playwright** (`e2e/`, `pnpm e2e`): Sie bedienen die App wie ein Mensch gegen eine echte Neo4j: Abfrage ausführen, Fehlermarkierung, Signatur-Hilfe, Formatieren, Knoten über „+“ anlegen, mit Umschalt+Ziehen verbinden, Eigenschaft ändern und Knoten löschen; Anlegen, Ändern und Löschen auch wieder rückgängig machen. Jeder Test legt seine Daten selbst an (Label `E2E`) und räumt sie wieder ab. In der CI laufen sie in einem eigenen Job gegen einen frischen Neo4j-Container. Damit ersetzen sie die geplanten Komponententests: Sie prüfen das Zusammenspiel und hängen nicht an einer Testbibliothek, die Solid 2 noch nicht stabil unterstützt.

### Layout im Web Worker ✅ erledigt

Die d3-Simulation rechnet nicht mehr im Haupt-Thread, sondern in einem Web Worker (`src/graph/layout/forceWorker.ts`). Der Kern (`layout/force.ts`) kennt nur Punkte, keine Pixi-Objekte, und läuft deshalb im Worker wie im Haupt-Thread gleich. Der Graph fragt pro Frame die nächsten Schritte an und übernimmt die neuesten Positionen, sobald sie da sind (eine Float32Array, per Transfer statt Kopie). Der Worker läuft nie voraus: Ist ein Layout teuer, bewegen sich die Knoten langsamer, aber Verschieben, Zoomen und Hover bleiben flüssig. Antworten, die nach einer Änderung (neue Knoten, Layoutwechsel) ankommen, werden verworfen. Gezogene Knoten werden im Worker angepinnt. Ohne Worker (Unit-Tests, blockierte Worker) und wenn er ausfällt, läuft derselbe Kern im Haupt-Thread weiter.

Gemessen mit einem Zufallsgraphen (Median der Frame-Zeit während das Layout läuft, Zoom 1): 1.000 Knoten 62 → 17 ms, 3.000 Knoten 49 → 30 ms, 6.000 Knoten 89 → 50 ms. Ein Simulationsschritt kostet bei 6.000 Knoten rund 58 ms, das fällt jetzt im Haupt-Thread ganz weg.

Was übrig bleibt, ist Zeichnen: In der Gesamtansicht von 6.000 Knoten braucht Pixi etwa 54 ms pro Frame, die Kantenlinien 15 ms. Dagegen hilft kein Worker, sondern weniger Zeichenobjekte beim Herauszoomen (z. B. alle Knoten als ein Graphics-Objekt oder Sprites statt eines Containers je Knoten). Das wäre der nächste Schritt, falls Graphen dieser Größe zum Alltag werden.

### Sichern und Wiederherstellen ✅ erledigt

Ein Assistent in der unteren Leiste (Datenbank-Symbol mit Pfeil), drei Reiter:

- **Sichern**: Daten und Schema in eine Datei, die ganze Datenbank oder nur Knoten mit bestimmten Labels (Beziehungen, wenn beide Enden dabei sind). Läuft über Bolt und damit überall, auch bei Community und Aura. Knoten und Beziehungen werden in einer Lesetransaktion Zeile für Zeile gestreamt und direkt in die Datei geschrieben (in Chrome/Edge per Speichern-Dialog direkt auf die Platte, sonst als Download), gzip übernimmt der Browser. Format: JSON Lines mit Kopf, Schema, Knoten, Beziehungen und einem Abschlusseintrag; Werte behalten ihren genauen Typ (`src/utils/backup/format.ts`).
- **Wiederherstellen**: Die Datei wird erst ganz gelesen und geprüft (Inhalt, Vollständigkeit), dann entweder hinzugefügt oder alles ersetzt. Ersetzen löscht vorher Daten, Constraints und Indexe und verlangt den Datenbanknamen als Bestätigung; das Ziel steht mit Serveradresse da, damit keine Verwechslung passiert. Eingespielt wird in Paketen zu 1.000; jeder Knoten bekommt bis zum Ende ein Hilfslabel mit indexierter Hilfs-ID, damit die Beziehungen ihre Enden schnell finden. Constraints kommen vor den Daten, Indexe danach. Wird abgebrochen oder schlägt etwas fehl, lässt sich alles Eingespielte über das Hilfslabel wieder entfernen.
- **Server-Backup**: Erzeugt die `neo4j-admin`-Befehle für ein echtes Backup, passend zu Installation (Docker Compose, Docker, Linux-Dienst, Zip/Tar, Aura), Edition (Community: Dump bei gestopptem Server; Enterprise: Online-Backup) und Terminal (Bash, PowerShell). Version und Edition liest die App aus der Datenbank.

Geprüft: Sicherung der Entwicklungsdatenbank, Ersetzen in einer Wegwerf-Datenbank, Vergleich aller Knoten und Beziehungen Zeile für Zeile (identisch), Constraint, Bereichs-, Volltext- und Beziehungsindex kommen wieder, Abbruch nach 34.000 von 200.000 Knoten und Entfernen der Reste. Die erzeugten Docker-Befehle für Dump und Load (PowerShell) wurden an der Wegwerf-Datenbank wirklich ausgeführt. Browser-Tests decken Sichern nach Labels, Hinzufügen, die Befehle und (nur in der CI) Ersetzen ab.

Bewusst nicht enthalten: Benutzer, Rollen und Einstellungen (liegen in der system-Datenbank), eine echte Momentaufnahme bei gleichzeitigem Schreiben (gibt Neo4j über Bolt nicht her), zeitgesteuerte Sicherungen (dafür ist eine Browser-App der falsche Ort; der Befehlsgenerator liefert die Befehle für einen Cronjob).

Nachgelegt:

- **Aktuelle Ansicht sichern**: dritter Umfang beim Sichern, genau die Knoten und Beziehungen, die der Graph gerade zeigt (über ihre Element-IDs), dazu das Schema ihrer Labels. Praktisch, um Ausschnitte zwischen Datenbanken zu kopieren oder Testdaten aufzuheben.
- **Warnung vor großen Änderungen**: Enthält eine Abfrage `DELETE`, `SET` oder `REMOVE`, holt der Editor vor dem Ausführen den Plan (`EXPLAIN`, führt nichts aus) und liest die geschätzten Zeilen der löschenden und ändernden Operatoren (`src/utils/queryRisk.ts`). Ab etwa 25 gelöschten oder 250 geänderten Elementen fragt er: abbrechen, ausführen oder erst die ganze Datenbank sichern und dann ausführen. Damit die Frage nicht nervt: kleine Änderungen, reine Leseabfragen und `CREATE`/`MERGE` fragen nie, dieselbe Abfrage wird nur einmal gefragt, „In dieser Sitzung nicht mehr fragen“ und ein Schalter in den Einstellungen. Der Dialog wird erst bei Bedarf geladen.

### Ausliefern ✅ erledigt

Ein Versions-Tag (`v0.4.0`) liefert alles aus, nachdem alle Prüfungen samt Browser-Tests durch sind (`.github/workflows/release.yml`):

- **GitHub Pages**: <https://unvirtualhh.github.io/neo4j-viz/>. Der Build nutzt relative Pfade und läuft deshalb unter jedem Pfad. Weil Pages keine Header setzen kann, steht die Sicherheitsrichtlinie (CSP) zusätzlich als Meta-Tag im HTML. Über HTTPS lässt der Browser nur verschlüsselte Verbindungen zu anderen Rechnern zu; der Verbindungsdialog weist darauf hin.
- **Docker-Image** auf ghcr.io (`0.4.0`, `0.4`, `latest`), für amd64 und arm64.
- **Desktop-App** mit Tauri (`src-tauri/`, `.github/workflows/desktop.yml`): dieselbe Web-App in einem eigenen Fenster, ohne eigenen nativen Code, ohne HTTPS-Einschränkungen. Windows-Installer, eine dmg für Apple Silicon und Intel (ad hoc signiert), AppImage und deb. Gebaut wird auf GitHub, auch für jeden Pull Request, der die App berührt.
- **GitHub-Release** mit dem Abschnitt aus `CHANGELOG.md` als Text, den Desktop-Installern und der Web-App als Zip.

Offen: Die Desktop-Builds sind nicht signiert (Windows warnt, macOS fragt einmal). Eine echte Signatur bräuchte ein Code-Signing-Zertifikat bzw. einen Apple-Developer-Account. Die Mac- und Linux-Builds sind nur auf GitHub gebaut, aber noch nicht auf echten Rechnern ausprobiert.

## 5. Risiken und offene Punkte

- ~~**lucide-solid** deklariert als Peer-Dependency noch `solid-js ^1.4.7`.~~ Eingetreten: läuft nicht mit Solid 2, gelöst über eigene Icon-Komponente (siehe Phase 2). Wenn lucide-solid Solid 2 unterstützt, kann man zurückwechseln.
- **@neo4j-cypher/language-support** gibt es nur als `next`-Prerelease, API-Änderungen sind möglich.
- **@solidjs/testing-library** für Solid 2 ist noch RC. Erledigt sich durch die Browser-Tests (siehe Phase 4); Komponententests bleiben optional.
- **TypeScript 7** ist neu. Falls Editor- oder Plugin-Tooling hakt, erst mal TS 6.
- Das Ökosystem rund um Solid 2 ist vier Wochen alt. Lieber wenige Bibliotheken einsetzen (dieses Projekt hat zum Glück ohnehin wenige).

## 6. Grober Aufwand

Phase 0–2 (gleiche App, moderner Stack, Sicherheitsfixes): **~3 Tage**. Phase 3 (deutlich bessere Graph-Darstellung): **+2–3 Tage**. Phase 4 nach Wunsch.

Quellen: npm-Registry (Versionen, Stand 17.12.2026); Solid 2.0.5 `CHEATSHEET.md` (https://cdn.jsdelivr.net/npm/solid-js@2.0.5/CHEATSHEET.md); Migrationsguide (https://deploy-preview-1437--solid-docs.netlify.app/guides/migrating-to-v2).
