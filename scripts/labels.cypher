// A small town of 200 nodes with 12 different labels, to see how legend,
// colours and captions cope with many kinds of nodes. Replaces everything
// in the database.
//
//   pnpm db:seed:labels
//
// Deterministic: picks come from a multiplicative hash of the node number
// (`seq`, counted per label), so every run gives the same graph.

// ---- clean up --------------------------------------------------------------

MATCH (n) CALL (n) { DETACH DELETE n } IN TRANSACTIONS OF 10000 ROWS;

// The Movies example makes names unique; here names may repeat.
DROP CONSTRAINT person_name IF EXISTS;
DROP CONSTRAINT movie_title IF EXISTS;

// ---- nodes -----------------------------------------------------------------
// One row per label: how many, the names to use (repeated with a number
// when there are fewer names than nodes) and one more property each.

UNWIND [
  {label: 'Person', count: 50, names: [
    'Mila Hartmann', 'Jonas Becker', 'Lea Okafor', 'Finn Novak',
    'Emma Lindqvist', 'Paul Tanaka', 'Hanna Moreau', 'Ben Yilmaz',
    'Sofia Weiss', 'Noah Brandt', 'Clara Kowalski', 'Elias Ferreira',
    'Lina Haas', 'Luis Schulte', 'Ida Nguyen', 'Theo Rossi',
    'Marie Petrov', 'Anton Jansen', 'Ella Costa', 'Henry Dubois',
    'Nora Keller', 'Oskar Sato', 'Frieda Larsen', 'Karl Mendes',
    'Greta Vogel', 'Emil Ozturk', 'Mara Berg', 'Jakob Kaya',
    'Rosa Silva', 'Felix Fischer', 'Yara Ahmadi', 'Samir Lund',
    'Alma Krause', 'Bruno Wolff', 'Cleo Martin', 'David Horn',
    'Edda Sommer', 'Fritz Adler', 'Gina Roth', 'Hugo Stern',
    'Inga Falk', 'Jule Winter', 'Kai Brenner', 'Lotte Engel',
    'Moritz Kern', 'Nele Busch', 'Ole Frank', 'Pia Lorenz',
    'Quirin Mai', 'Rieke Sand']},
  {label: 'Company', count: 20, names: [
    'Nordwind GmbH', 'Blauberg AG', 'Kranich & Co', 'Silberfisch GmbH',
    'Eisvogel Werke', 'Lichtung AG', 'Morgentau GmbH', 'Funkturm Media',
    'Hafenkran Logistik', 'Sternwarte Labs', 'Mühlstein KG',
    'Ahornblatt GmbH', 'Wellenbrecher AG', 'Kompass Software',
    'Feldlerche GmbH', 'Glasperle Design', 'Schwalbe Mobil',
    'Rotbuche Bau', 'Tiefsee Daten', 'Gipfelkreuz AG']},
  {label: 'Product', count: 20, names: [
    'Lampe Pro', 'Rucksack Mini', 'Fahrrad Pro', 'Kaffeemühle Mini',
    'Kopfhörer Pro', 'Zelt Mini', 'Uhr Pro', 'Teekanne Mini', 'Drohne Pro',
    'Kamera Mini', 'Lampe Mini', 'Rucksack Pro', 'Fahrrad Mini',
    'Kaffeemühle Pro', 'Kopfhörer Mini', 'Zelt Pro', 'Uhr Mini',
    'Teekanne Pro', 'Drohne Mini', 'Kamera Pro']},
  {label: 'City', count: 15, names: [
    'Hamburg', 'Berlin', 'München', 'Köln', 'Leipzig', 'Freiburg',
    'Bremen', 'Dresden', 'Wien', 'Graz', 'Zürich', 'Basel', 'Kopenhagen',
    'Aarhus', 'Amsterdam']},
  {label: 'Country', count: 6, names: [
    'Deutschland', 'Österreich', 'Schweiz', 'Dänemark', 'Niederlande',
    'Schweden']},
  {label: 'Event', count: 15, names: [
    'Sommerfest', 'Hackathon', 'Lesenacht', 'Stadtlauf', 'Jazzabend',
    'Flohmarkt', 'Filmnacht', 'Weinprobe', 'Konferenz', 'Kochkurs',
    'Turnier', 'Vernissage', 'Workshop', 'Konzert', 'Messe']},
  {label: 'Book', count: 12, names: [
    'Das leise Haus', 'Nordlicht', 'Die Karte der Wolken', 'Salz und Eisen',
    'Der letzte Fährmann', 'Zwischen den Gleisen', 'Rote Ahornblätter',
    'Das Glashaus', 'Winterkinder', 'Die Uhrmacherin', 'Kleine Stürme',
    'Der Garten am Fluss']},
  {label: 'Film', count: 12, names: [
    'Grauer Morgen', 'Hafenlichter', 'Die Brücke im Nebel', 'Kaltes Feuer',
    'Sieben Sommer', 'Der Funker', 'Tiefe Wasser', 'Die Wanderdüne',
    'Nachtzug', 'Papierflieger', 'Das blaue Zimmer', 'Ebbe']},
  {label: 'Song', count: 12, names: [
    'Leuchtturm', 'Regen auf Blech', 'Halbmond', 'Kreidezeit', 'Zugvögel',
    'Atlas', 'Neonherz', 'Treibholz', 'Papierboot', 'Sternstaub',
    'Glühwürmchen', 'Südwind']},
  {label: 'Animal', count: 12, names: [
    'Bello', 'Minka', 'Rocky', 'Luna', 'Krümel', 'Pepper', 'Frieda',
    'Momo', 'Socke', 'Balu', 'Kiwi', 'Tiger']},
  {label: 'Restaurant', count: 14, names: [
    'Zum Anker', 'Goldener Hirsch', 'Pasta Pia', 'Kleine Pause',
    'Ramen Ya', 'Fischbrötchen Ole', 'Café Kranich', 'Tapas Luz',
    'Grüner Salon', 'Dönerwerk', 'Linde', 'Bistro Blau', 'Pho Saigon',
    'Alte Mühle']},
  {label: 'School', count: 12, names: [
    'Gymnasium Ost', 'Kunstschule', 'Musikschule', 'Technische Uni',
    'Uni Nord', 'Volkshochschule', 'Sprachschule', 'Kochschule',
    'Fachhochschule', 'Tanzschule', 'Segelschule', 'Abendschule']}
] AS kind
UNWIND range(0, kind.count - 1) AS seq
WITH kind, seq, (seq * 2654435761 + size(kind.label) * 97531) % 4294967296 AS h
CREATE (n:$(kind.label) {
  seq: seq,
  name: kind.names[seq % size(kind.names)] +
        CASE WHEN seq >= size(kind.names)
             THEN ' ' + toString(seq / size(kind.names) + 1) ELSE '' END
})
// One property per kind, so the table has something of each type to show.
SET n += CASE kind.label
  WHEN 'Person' THEN {born: 1950 + h % 55}
  WHEN 'Company' THEN {founded: 1890 + h % 130}
  WHEN 'Product' THEN {price: 9.99 + (h % 500)}
  WHEN 'City' THEN {population: 50000 + (h % 2000) * 1000}
  WHEN 'Country' THEN {code: ['DE', 'AT', 'CH', 'DK', 'NL', 'SE'][seq]}
  WHEN 'Event' THEN {date: date('2026-01-01') + duration({days: h % 365})}
  WHEN 'Book' THEN {year: 1980 + h % 46}
  WHEN 'Film' THEN {year: 1960 + h % 66}
  WHEN 'Song' THEN {seconds: 150 + h % 180}
  WHEN 'Animal' THEN {species: ['Hund', 'Katze', 'Kaninchen', 'Papagei'][h % 4]}
  WHEN 'Restaurant' THEN {cuisine: ['deutsch', 'italienisch', 'japanisch',
                                    'vietnamesisch', 'spanisch'][h % 5]}
  ELSE {founded: 1800 + h % 220}
END;

// Cities have a place on the map (latitude, longitude).
UNWIND [
  [0, 53.55, 9.99], [1, 52.52, 13.40], [2, 48.14, 11.58], [3, 50.94, 6.96],
  [4, 51.34, 12.37], [5, 47.99, 7.84], [6, 53.08, 8.80], [7, 51.05, 13.74],
  [8, 48.21, 16.37], [9, 47.07, 15.44], [10, 47.37, 8.54], [11, 47.56, 7.59],
  [12, 55.68, 12.57], [13, 56.16, 10.20], [14, 52.37, 4.90]
] AS c
MATCH (city:City {seq: c[0]})
SET city.location = point({latitude: c[1], longitude: c[2]});

// ---- relationships ---------------------------------------------------------
// pick(seq, salt, n) = a number in 0..n-1 derived from seq and salt.

// Cities lie in their country (Schweden has none: a country on its own).
UNWIND [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [6, 0], [7, 0],
        [8, 1], [9, 1], [10, 2], [11, 2], [12, 3], [13, 3], [14, 4]] AS p
MATCH (a:City {seq: p[0]}), (b:Country {seq: p[1]})
CREATE (a)-[:IN]->(b);

// Companies, restaurants, schools and events are somewhere.
MATCH (a) WHERE a:Company OR a:Restaurant OR a:School OR a:Event
WITH a, (a.seq * 2654435761 + 11 * 97531) % 4294967296 % 15 AS c
MATCH (b:City {seq: c})
CALL (a, b) {
  WITH a, b WHERE a:Event
  CREATE (a)-[:HELD_IN]->(b)
  UNION
  WITH a, b WHERE NOT a:Event
  CREATE (a)-[:LOCATED_IN]->(b)
};

// Every product is made by a company.
MATCH (a:Product)
MATCH (b:Company {seq: (a.seq * 2654435761 + 12 * 97531) % 4294967296 % 20})
CREATE (b)-[:MAKES]->(a);

// People live somewhere, most work, half studied.
MATCH (p:Person)
WITH p, (p.seq * 2654435761) % 4294967296 AS h
MATCH (c:City {seq: h % 15})
CREATE (p)-[:LIVES_IN]->(c)
WITH p, h
MATCH (co:Company {seq: (h / 16) % 20}) WHERE p.seq % 5 <> 0
CREATE (p)-[:WORKS_AT {since: 2000 + h % 26}]->(co);

MATCH (p:Person) WHERE p.seq % 2 = 0
MATCH (s:School {seq: (p.seq * 2654435761 + 13 * 97531) % 4294967296 % 12})
CREATE (p)-[:STUDIED_AT]->(s);

// Friends: everyone knows one or two others.
MATCH (p:Person)
UNWIND [1, 2] AS salt
WITH p, salt, (p.seq * 2654435761 + salt * 97531) % 4294967296 % 50 AS other
WHERE other <> p.seq AND (salt = 1 OR p.seq % 3 = 0)
MATCH (q:Person {seq: other})
MERGE (p)-[:KNOWS]->(q);

// Works and their makers.
MATCH (b:Book)
MATCH (p:Person {seq: (b.seq * 7 + 3) % 50})
CREATE (p)-[:WROTE]->(b);
MATCH (f:Film)
MATCH (p:Person {seq: (f.seq * 11 + 5) % 50})
CREATE (p)-[:DIRECTED]->(f);
MATCH (s:Song)
MATCH (p:Person {seq: (s.seq * 13 + 1) % 50})
CREATE (p)-[:PERFORMED]->(s);
MATCH (an:Animal)
MATCH (p:Person {seq: (an.seq * 17 + 9) % 50})
CREATE (p)-[:OWNS]->(an);

// Taste: each person likes one or two things (books, films, songs, food).
MATCH (p:Person)
UNWIND [3, 4] AS salt
WITH p, salt, (p.seq * 2654435761 + salt * 97531) % 4294967296 AS h
WHERE salt = 3 OR p.seq % 2 = 1
WITH p, ['Book', 'Film', 'Song', 'Restaurant'][h % 4] AS kind, h
MATCH (x:$(kind)) WHERE x.seq = (h / 4) % (CASE kind WHEN 'Restaurant' THEN 14 ELSE 12 END)
MERGE (p)-[:LIKES]->(x);

// Some go to events.
MATCH (p:Person) WHERE p.seq % 3 <> 2
MATCH (e:Event {seq: (p.seq * 2654435761 + 5 * 97531) % 4294967296 % 15})
CREATE (p)-[:ATTENDED]->(e);

// ---- tidy up ---------------------------------------------------------------
// seq only served the picks above.

MATCH (n) REMOVE n.seq;
