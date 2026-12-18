// Synthetic test graph of any size: an invented company with people,
// projects, teams and topics. Replaces everything in the database.
//
//   pnpm db:seed:synthetic                        (2,000 nodes)
//   pnpm db:seed:synthetic --param "size => 10000"
//
// The data is deterministic: the same size always gives the same graph,
// so measurements can be compared. "Random" choices come from a
// multiplicative hash of the node number. Choices skewed with r * r favour
// low numbers, which creates hubs (very connected nodes), as in real
// networks.
//
// Node number i decides the kind: i % 10 in 0..5 Person (60 %),
// 6..7 Project (20 %), 8 Team (10 %), 9 Topic (10 %).
// About 3.3 relationships per node.

// ---- clean up --------------------------------------------------------------

MATCH (n) CALL (n) { DETACH DELETE n } IN TRANSACTIONS OF 10000 ROWS;

// The Movies example makes names unique; synthetic names repeat.
DROP CONSTRAINT person_name IF EXISTS;
DROP CONSTRAINT movie_title IF EXISTS;

CREATE INDEX synthetic_id IF NOT EXISTS FOR (n:Synthetic) ON (n.id);
CALL db.awaitIndexes();

// ---- nodes -----------------------------------------------------------------

WITH
  toInteger($size / 10) * 10 AS n,
  ['Mila', 'Jonas', 'Lea', 'Finn', 'Emma', 'Paul', 'Hanna', 'Ben', 'Sofia',
   'Noah', 'Clara', 'Elias', 'Lina', 'Luis', 'Ida', 'Theo', 'Marie', 'Anton',
   'Ella', 'Henry', 'Nora', 'Oskar', 'Frieda', 'Karl', 'Greta', 'Emil',
   'Mara', 'Jakob', 'Rosa', 'Felix', 'Yara', 'Samir'] AS first,
  ['Hartmann', 'Becker', 'Okafor', 'Novak', 'Lindqvist', 'Tanaka', 'Moreau',
   'Yilmaz', 'Weiss', 'Brandt', 'Kowalski', 'Ferreira', 'Haas', 'Schulte',
   'Nguyen', 'Rossi', 'Petrov', 'Jansen', 'Costa', 'Dubois', 'Keller',
   'Sato', 'Larsen', 'Mendes', 'Vogel', 'Ozturk', 'Berg', 'Kaya', 'Silva',
   'Fischer', 'Ahmadi', 'Lund'] AS last
UNWIND range(0, n - 1) AS i
WITH i, first, last, (i * 2654435761) % 4294967296 AS h
WHERE i % 10 < 6
CREATE (:Synthetic:Person {
  id: i,
  name: first[(h / 65536) % size(first)] + ' ' + last[(h / 2048) % size(last)],
  born: 1960 + (h / 256) % 45
});

WITH
  toInteger($size / 10) * 10 AS n,
  ['Silent', 'Golden', 'Rapid', 'Hidden', 'Northern', 'Crimson', 'Quiet',
   'Bright', 'Frozen', 'Wild', 'Lunar', 'Iron', 'Velvet', 'Electric'] AS adj,
  ['Falcon', 'Otter', 'Lynx', 'Heron', 'Badger', 'Comet', 'Harbor', 'Summit',
   'Lantern', 'Compass', 'Maple', 'Glacier', 'Beacon', 'Anchor'] AS noun
UNWIND range(0, n - 1) AS i
WITH i, adj, noun, (i * 2654435761) % 4294967296 AS h
WHERE i % 10 IN [6, 7]
CREATE (:Synthetic:Project {
  id: i,
  name: adj[(h / 65536) % size(adj)] + ' ' + noun[(h / 2048) % size(noun)] +
        ' ' + toString(i / 10),
  budget: 10000 + ((h / 256) % 90) * 1000,
  started: date('2018-01-01') + duration({days: (h / 128) % 2500})
});

// Teams sit in German cities (latitude, longitude) to test spatial values.
WITH
  toInteger($size / 10) * 10 AS n,
  [['Hamburg', 53.55, 9.99], ['Berlin', 52.52, 13.40],
   ['Muenchen', 48.14, 11.58], ['Koeln', 50.94, 6.96],
   ['Leipzig', 51.34, 12.37], ['Freiburg', 47.99, 7.84],
   ['Bremen', 53.08, 8.80], ['Dresden', 51.05, 13.74]] AS cities
UNWIND range(0, n - 1) AS i
WITH i, cities, cities[(i / 10) % size(cities)] AS city
WHERE i % 10 = 8
CREATE (:Synthetic:Team {
  id: i,
  name: 'Team ' + city[0] + ' ' + toString(i / 10),
  location: point({latitude: city[1], longitude: city[2]})
});

WITH
  toInteger($size / 10) * 10 AS n,
  ['Graphs', 'Search', 'Payments', 'Security', 'Mobile', 'Data', 'Cloud',
   'Design', 'Testing', 'Machine Learning', 'Accessibility', 'Performance',
   'Billing', 'Onboarding', 'Analytics', 'Infrastructure'] AS topics
UNWIND range(0, n - 1) AS i
WITH i, topics, i / 10 AS k
WHERE i % 10 = 9
CREATE (:Synthetic:Topic {
  id: i,
  name: topics[k % size(topics)] +
        CASE WHEN k >= size(topics) THEN ' ' + toString(k / size(topics) + 1)
             ELSE '' END
});

// ---- relationships ---------------------------------------------------------
// r is a number in [0, 1) derived from the node number and a salt; target
// numbers follow from the layout above:
//   team k    -> id k * 10 + 8
//   project q -> id (q / 2) * 10 + 6 + q % 2
//   person p  -> id (p / 6) * 10 + p % 6
//   topic z   -> id z * 10 + 9

// Every person is in one team.
WITH toInteger($size / 10) * 10 AS n
UNWIND range(0, n - 1) AS i
WITH n, i, ((i * 2654435761 + 97531) % 4294967296) / 4294967296.0 AS r
WHERE i % 10 < 6
WITH i, toInteger((n / 10) * r) * 10 + 8 AS team
MATCH (a:Synthetic {id: i}), (b:Synthetic {id: team})
CREATE (a)-[:MEMBER_OF {since: 2010 + i % 15}]->(b);

// People work on one or two projects, popular projects more often.
WITH toInteger($size / 10) * 10 AS n,
     ['Lead', 'Developer', 'Designer', 'Tester'] AS roles
UNWIND range(0, n - 1) AS i
UNWIND [2, 3] AS salt
WITH n, roles, i, salt,
     ((i * 2654435761 + salt * 97531) % 4294967296) / 4294967296.0 AS r
WHERE i % 10 < 6 AND (salt = 2 OR i % 2 = 0)
WITH i, roles, toInteger(2 * (n / 10) * r * r) AS q
WITH i, roles, (q / 2) * 10 + 6 + q % 2 AS project
MATCH (a:Synthetic {id: i}), (b:Synthetic {id: project})
MERGE (a)-[w:WORKS_ON]->(b)
  ON CREATE SET w.role = roles[i % size(roles)];

// People know two others, well-known people more often.
WITH toInteger($size / 10) * 10 AS n
UNWIND range(0, n - 1) AS i
UNWIND [4, 5] AS salt
WITH n, i, ((i * 2654435761 + salt * 97531) % 4294967296) / 4294967296.0 AS r
WHERE i % 10 < 6
WITH i, toInteger(6 * (n / 10) * r * r) AS p
WITH i, (p / 6) * 10 + p % 6 AS other
WHERE other <> i
MATCH (a:Synthetic {id: i}), (b:Synthetic {id: other})
MERGE (a)-[:KNOWS]->(b);

// Every project belongs to a team.
WITH toInteger($size / 10) * 10 AS n
UNWIND range(0, n - 1) AS i
WITH n, i, ((i * 2654435761 + 6 * 97531) % 4294967296) / 4294967296.0 AS r
WHERE i % 10 IN [6, 7]
WITH i, toInteger((n / 10) * r) * 10 + 8 AS team
MATCH (a:Synthetic {id: i}), (b:Synthetic {id: team})
CREATE (a)-[:OWNED_BY]->(b);

// Projects are about one or two topics, some topics are very common.
WITH toInteger($size / 10) * 10 AS n
UNWIND range(0, n - 1) AS i
UNWIND [7, 8] AS salt
WITH n, i, salt,
     ((i * 2654435761 + salt * 97531) % 4294967296) / 4294967296.0 AS r
WHERE i % 10 IN [6, 7] AND (salt = 7 OR i % 3 = 0)
WITH i, toInteger((n / 10) * r * r) * 10 + 9 AS topic
MATCH (a:Synthetic {id: i}), (b:Synthetic {id: topic})
MERGE (a)-[:ABOUT]->(b);

// ---- tidy up ---------------------------------------------------------------
// :Synthetic only made the loading fast. Left on, it would be the first
// label of most nodes, and the app colours and groups by the first label.

MATCH (n:Synthetic) CALL (n) { REMOVE n:Synthetic } IN TRANSACTIONS OF 10000 ROWS;
DROP INDEX synthetic_id IF EXISTS;
