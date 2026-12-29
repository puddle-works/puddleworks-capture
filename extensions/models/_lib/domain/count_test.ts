// How many requests are in each stage (#925): the stage names an answer shows,
// in the order a request goes through them, with zeros kept.
import { describe, expect, it } from "./test_bdd.ts";
import { countByStage, STAGE_NAMES } from "./count.ts";
import { REQUEST_STATUSES } from "./model.ts";

describe("counting requests by stage", () => {
  it("names all nine stages in the spec's words, in lifecycle order", () => {
    expect(Object.keys(STAGE_NAMES)).toEqual([...REQUEST_STATUSES]);
    expect(Object.values(STAGE_NAMES)).toEqual([
      "Draft",
      "Discussing",
      "Ready for agreement",
      "Agreed",
      "Building",
      "Released",
      "Withdrawn",
      "Declined",
      "Duplicate",
    ]);
  });

  it("counts every stage, keeping the ones with none as 0", () => {
    const count = countByStage(["draft", "agreed", "draft", "duplicate"]);
    expect(count.stage).toBe(null);
    expect(count.total).toBe(4);
    expect(count.stages.map((s) => [s.stage, s.name, s.requests])).toEqual([
      ["draft", "Draft", 2],
      ["discussing", "Discussing", 0],
      ["ready_for_agreement", "Ready for agreement", 0],
      ["agreed", "Agreed", 1],
      ["building", "Building", 0],
      ["released", "Released", 0],
      ["withdrawn", "Withdrawn", 0],
      ["declined", "Declined", 0],
      ["duplicate", "Duplicate", 1],
    ]);
    expect(count.nonEmpty.map((s) => s.stage)).toEqual([
      "draft",
      "agreed",
      "duplicate",
    ]);
  });

  it("counts one stage on its own", () => {
    const count = countByStage(["draft", "agreed", "draft"], "draft");
    expect(count).toEqual({
      stage: "draft",
      total: 2,
      stages: [{ stage: "draft", name: "Draft", requests: 2 }],
      nonEmpty: [{ stage: "draft", name: "Draft", requests: 2 }],
    });
  });

  it("gives a stage with none no non-empty entry", () => {
    const count = countByStage(["draft"], "ready_for_agreement");
    expect(count.total).toBe(0);
    expect(count.stages).toEqual([
      {
        stage: "ready_for_agreement",
        name: "Ready for agreement",
        requests: 0,
      },
    ]);
    expect(count.nonEmpty).toEqual([]);
  });

  it("counts any number, with no limit", () => {
    const many = Array.from({ length: 1200 }, () => "duplicate" as const);
    expect(countByStage(many, "duplicate").total).toBe(1200);
    expect(countByStage([...many, "draft"]).total).toBe(1201);
  });
});
