// Sample graph for local development: a small, invented film studio.
// Load with `pnpm db:seed` (replaces everything in the database).
// All names are made up.

MATCH (n) DETACH DELETE n;

UNWIND ["Drama", "Komödie", "Sci-Fi", "Thriller", "Doku"] AS name
CREATE (:Genre {name: name});

UNWIND range(0, 27) AS i
WITH i, ["Ada", "Bruno", "Carla", "Dario", "Elif", "Finn", "Greta", "Hugo",
         "Ines", "Jonas", "Kira", "Lars", "Mira", "Nils", "Olga", "Paul",
         "Quinn", "Rosa", "Sven", "Tara", "Udo", "Vera", "Wim", "Xenia",
         "Yusuf", "Zoe", "Anton", "Bea"] AS first,
        ["Brandt", "Okafor", "Lindqvist", "Moreau", "Yilmaz", "Novak", "Haas",
         "Ferreira", "Kowalski", "Tanaka", "Weiss"] AS last
CREATE (:Person {
  name: first[i] + " " + last[i % size(last)],
  born: 1950 + (i * 7) % 50,
  rating: round(10.0 * (3 + (i * 13) % 20 / 10.0)) / 10.0
});

UNWIND range(0, 13) AS i
WITH i, ["Nebelwald", "Die letzte Fähre", "Kupferstadt", "Signal 7",
         "Sommer am Kanal", "Grenzlicht", "Die Uhrmacherin", "Orbitfall",
         "Kleine Wellen", "Nachtzug nach Irgendwo", "Salz und Stein",
         "Das blaue Archiv", "Funkstille", "Hafenkinder"] AS titles
CREATE (:Movie {title: titles[i], released: 1995 + (i * 3) % 30, minutes: 85 + (i * 11) % 60});

// Every movie belongs to one or two genres.
MATCH (m:Movie)
WITH m, toInteger(m.minutes) AS seed
MATCH (g:Genre)
WITH m, seed, collect(g) AS genres
FOREACH (g IN [genres[seed % size(genres)], genres[(seed / 3) % size(genres)]] |
  MERGE (m)-[:IN_GENRE]->(g));

// Cast and directors, spread deterministically.
MATCH (p:Person)
WITH collect(p) AS people
MATCH (m:Movie)
WITH people, m, toInteger(m.released) AS seed
UNWIND range(0, 3) AS k
WITH people, m, seed, k, people[(seed * 5 + k * 7) % size(people)] AS actor
MERGE (actor)-[r:ACTED_IN]->(m)
  ON CREATE SET r.roles = ["Rolle " + (k + 1)]
WITH DISTINCT people, m, seed
WITH m, people[(seed * 3) % size(people)] AS director
MERGE (director)-[:DIRECTED]->(m);

// Who knows whom: some one-way, some mutual (two parallel edges).
MATCH (p:Person)
WITH collect(p) AS people
UNWIND range(0, size(people) - 1) AS i
WITH people, i, people[i] AS a, people[(i * 7 + 3) % size(people)] AS b
WHERE a <> b
MERGE (a)-[:KNOWS {since: 2000 + i % 20}]->(b)
WITH people, i, a, b
WHERE i % 4 = 0
MERGE (b)-[:KNOWS {since: 2010}]->(a);

// One self-loop to check the rendering of edges that start and end on the same node.
MATCH (p:Person {name: "Ada Brandt"})
MERGE (p)-[:ADMIRES]->(p);

MATCH (n) RETURN labels(n)[0] AS label, count(*) AS count ORDER BY label;
