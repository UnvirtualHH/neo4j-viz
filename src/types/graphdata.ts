import type { GraphData } from "../graph/model";

export type LabelStats = Record<string, number>;
export type RelationshipTypeStats = Record<string, number>;

export type CypherQueryResult = {
  graph: GraphData;
  nodeCount: number;
  relationshipCount: number;
  executionTimeMs: number;
  labelStats: LabelStats;
  relTypeStats: RelationshipTypeStats;

  columns?: PropertyKey[];
  tableRows?: Record<string, unknown>[];
  isGraphLike: boolean;
};
