// "Graph of the Gods", the classic example graph from TinkerPop/JanusGraph:
// Roman gods, a demigod, his mother, monsters and where they live.
// Load with `pnpm db:seed:gods` (replaces everything in the database).
// `place` on BATTLED is a geographic point, handy to test spatial values.

MATCH (n) DETACH DELETE n;

CREATE
  (saturn:Titan {name: 'saturn', age: 10000}),
  (sky:Location {name: 'sky'}),
  (sea:Location {name: 'sea'}),
  (jupiter:God {name: 'jupiter', age: 5000}),
  (neptune:God {name: 'neptune', age: 4500}),
  (hercules:Demigod {name: 'hercules', age: 30}),
  (alcmene:Human {name: 'alcmene', age: 45}),
  (pluto:God {name: 'pluto', age: 4000}),
  (nemean:Monster {name: 'nemean'}),
  (hydra:Monster {name: 'hydra'}),
  (cerberus:Monster {name: 'cerberus'}),
  (tartarus:Location {name: 'tartarus'}),

  (jupiter)-[:FATHER]->(saturn),
  (jupiter)-[:LIVES {reason: 'loves fresh breezes'}]->(sky),
  (jupiter)-[:BROTHER]->(neptune),
  (jupiter)-[:BROTHER]->(pluto),

  (neptune)-[:LIVES {reason: 'loves waves'}]->(sea),
  (neptune)-[:BROTHER]->(jupiter),
  (neptune)-[:BROTHER]->(pluto),

  (hercules)-[:FATHER]->(jupiter),
  (hercules)-[:MOTHER]->(alcmene),
  (hercules)-[:BATTLED {time: 1, place: point({latitude: 38.1, longitude: 23.7})}]->(nemean),
  (hercules)-[:BATTLED {time: 2, place: point({latitude: 37.7, longitude: 23.9})}]->(hydra),
  (hercules)-[:BATTLED {time: 12, place: point({latitude: 39.0, longitude: 22.0})}]->(cerberus),

  (pluto)-[:BROTHER]->(jupiter),
  (pluto)-[:BROTHER]->(neptune),
  (pluto)-[:LIVES {reason: 'no fear of death'}]->(tartarus),
  (pluto)-[:PET]->(cerberus),

  (cerberus)-[:LIVES]->(tartarus);
