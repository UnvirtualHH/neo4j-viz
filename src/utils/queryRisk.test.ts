import { describe, expect, it } from "vitest";
import { isRisky, mayChange, type PlanNode, planRisk } from "./queryRisk";

const op = (
  operatorType: string,
  rows: number,
  children: PlanNode[] = [],
  details?: string
): PlanNode => ({
  operatorType: `${operatorType}@neo4j`,
  arguments: { EstimatedRows: rows, ...(details ? { Details: details } : {}) },
  children,
});

// Shapes as Neo4j 5.26 plans them.
const plan = (top: PlanNode) =>
  op("ProduceResults", top.arguments.EstimatedRows as number, [
    op("EmptyResult", top.arguments.EstimatedRows as number, [top]),
  ]);

describe("planRisk", () => {
  it("counts a detach delete of everything", () => {
    const p = plan(op("DetachDelete", 202, [op("AllNodesScan", 202)]));
    expect(planRisk(p)).toEqual({ deletes: 202, changes: 0 });
    expect(isRisky(planRisk(p))).toBe(true);
  });

  it("lets a single delete through", () => {
    const p = plan(
      op("Delete", 2.55, [op("Filter", 2.55, [op("NodeByLabelScan", 51)])])
    );
    expect(planRisk(p)).toEqual({ deletes: 3, changes: 0 });
    expect(isRisky(planRisk(p))).toBe(false);
  });

  it("counts property and label changes", () => {
    const set = plan(op("SetProperty", 300, [op("AllNodesScan", 300)]));
    expect(planRisk(set)).toEqual({ deletes: 0, changes: 300 });
    expect(isRisky(planRisk(set))).toBe(true);
    const labels = plan(op("RemoveLabels", 51, [op("NodeByLabelScan", 51)]));
    expect(planRisk(labels).changes).toBe(51);
    expect(isRisky(planRisk(labels))).toBe(false);
  });

  it("finds deletes inside CALL … IN TRANSACTIONS", () => {
    const p = plan(
      op("TransactionForeach", 202, [
        op("AllNodesScan", 202),
        op("DetachDelete", 202, [op("Argument", 202)]),
      ])
    );
    expect(planRisk(p).deletes).toBe(202);
  });

  it("reads what FOREACH does from its details", () => {
    const del = plan(
      op("Foreach", 90, [op("AllNodesScan", 90)], "x IN [1], DETACH DELETE n")
    );
    expect(planRisk(del)).toEqual({ deletes: 90, changes: 0 });
    const set = plan(
      op("Foreach", 90, [op("AllNodesScan", 90)], "x IN [1], SET n.z = x")
    );
    expect(planRisk(set)).toEqual({ deletes: 0, changes: 90 });
  });

  it("ignores reading and creating", () => {
    expect(planRisk(op("Create", 1))).toEqual({ deletes: 0, changes: 0 });
    expect(
      planRisk(
        op("ProduceResults", 5, [op("Limit", 5, [op("AllNodesScan", 5)])])
      )
    ).toEqual({ deletes: 0, changes: 0 });
  });
});

describe("mayChange", () => {
  it.each([
    ["MATCH (n) DETACH DELETE n", true],
    ["match (p) set p.x = 1", true],
    ["MATCH (p) REMOVE p:Person", true],
    ["MATCH (n) RETURN n", false],
    ["CREATE (n:Offset) RETURN n", false],
    ["MERGE (n:Person {name: 'x'})", false],
  ])("%s → %s", (query, expected) => {
    expect(mayChange(query)).toBe(expected);
  });
});
