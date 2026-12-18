/**
 * How much a query would delete or change, read from its EXPLAIN plan.
 * The numbers are the planner's estimates: good enough to tell "one node"
 * from "the whole database", not exact.
 */

/** The part of the driver's plan that matters here. */
export type PlanNode = {
  operatorType: string;
  arguments: Record<string, unknown>;
  children: PlanNode[];
};

export type QueryRisk = {
  /** Estimated nodes and relationships deleted. */
  deletes: number;
  /** Estimated nodes and relationships changed (properties, labels). */
  changes: number;
};

/** From here on the editor asks before running. */
export const RISK_LIMITS: QueryRisk = { deletes: 25, changes: 250 };

const DELETES = new Set(["Delete", "DetachDelete"]);
const CHANGES = new Set([
  "SetLabels",
  "RemoveLabels",
  "SetProperty",
  "SetNodeProperty",
  "SetRelationshipProperty",
  "SetProperties",
  "SetNodeProperties",
  "SetRelationshipProperties",
  "SetPropertiesFromMap",
  "SetNodePropertiesFromMap",
  "SetRelationshipPropertiesFromMap",
]);

/**
 * Words a query needs to delete or change anything that exists. Without
 * them there is no need to ask the server. (CREATE and MERGE only add.)
 */
export const mayChange = (query: string) =>
  /\b(DELETE|SET|REMOVE)\b/i.test(query);

export function planRisk(plan: PlanNode): QueryRisk {
  const risk: QueryRisk = { deletes: 0, changes: 0 };
  const visit = (node: PlanNode) => {
    // Neo4j 5 adds the database: "DetachDelete@neo4j".
    const operator = node.operatorType.split("@")[0];
    const rows = Math.round(Number(node.arguments.EstimatedRows ?? 0));
    if (DELETES.has(operator)) risk.deletes = Math.max(risk.deletes, rows);
    else if (CHANGES.has(operator)) risk.changes = Math.max(risk.changes, rows);
    else if (operator === "Foreach") {
      // What FOREACH does is only in its description.
      const details = String(node.arguments.Details ?? "");
      if (/\bDELETE\b/i.test(details))
        risk.deletes = Math.max(risk.deletes, rows);
      else if (/\b(SET|REMOVE)\b/i.test(details))
        risk.changes = Math.max(risk.changes, rows);
    }
    for (const child of node.children) visit(child);
  };
  visit(plan);
  return risk;
}

export const isRisky = (risk: QueryRisk) =>
  risk.deletes >= RISK_LIMITS.deletes || risk.changes >= RISK_LIMITS.changes;
