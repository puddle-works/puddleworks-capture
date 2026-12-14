import { describe, expect, it } from "./test_bdd.ts";
import {
  DomainError,
  parseAmpUsage,
  usageByDay,
  type UsageRecord,
  usageRecord,
  UsageReportSchema,
  usageTokens,
} from "./index.ts";

/** What amp threads usage <thread> --details --start … --end … printed. */
const AMP_ONE_MODEL = `# Thread Usage

## Capture token tracking

Scope: 2026-12-06T09:00:00.000Z to 2026-12-06T09:40:00.000Z (end exclusive).

Cost: $0.00
Total tokens: 3,901,697
Input tokens: 3,883,849 (3,578,707 cache reads)
Output tokens: 17,848
Requests: 47

## Credits

| Type | Cost |
| --- | ---: |
| Amp paid tier (covered) | $0.00 |

## Models

| Model | Requests | Input | Output | Cost |
| --- | ---: | ---: | ---: | ---: |
| Opus 5.5 | 47 | 3,883,849 | 17,848 | $0.00 |

## Model Routing

| Model ID | Purpose | Routing | Requests | Cost |
| --- | --- | --- | ---: | ---: |
| anthropic/claude-opus-5-5 | Agent | Via Claude Subscription | 12 | $0.00 |
`;

const AMP_TWO_MODELS = AMP_ONE_MODEL.replace(
  "| Opus 5.5 | 47 | 3,883,849 | 17,848 | $0.00 |",
  "| Opus 5.5 | 40 | 3,800,000 | 17,000 | $0.00 |\n| Haiku 5.5 | 7 | 83,849 | 848 | $0.00 |",
);

const report = (input: Record<string, unknown>) =>
  UsageReportSchema.parse({ source: "amp", ref: "T-1@x", ...input });

const AT = "2026-12-06T10:00:00.000Z";

describe("usage", () => {
  it("reads Amp's usage text: its window, and each model's tokens from the Models table, not the routing one", () => {
    expect(parseAmpUsage(AMP_ONE_MODEL)).toEqual({
      start: "2026-12-06T09:00:00.000Z",
      end: "2026-12-06T09:40:00.000Z",
      models: [{
        model: "Opus 5.5",
        input: 3_883_849,
        output: 17_848,
        cacheRead: 3_578_707,
        cacheWrite: null,
      }],
    });
  });

  it("leaves cache reads unsaid when several models share them", () => {
    const { models } = parseAmpUsage(AMP_TWO_MODELS);
    expect(models.map((m) => [m.model, m.input, m.output, m.cacheRead]))
      .toEqual([
        ["Opus 5.5", 3_800_000, 17_000, null],
        ["Haiku 5.5", 83_849, 848, null],
      ]);
  });

  it("refuses text that isn't Amp's usage report, rather than record nothing as zero", () => {
    expect(() => parseAmpUsage("Error: thread not found")).toThrowError(
      DomainError,
    );
    expect(() =>
      parseAmpUsage(
        AMP_ONE_MODEL.replace(
          "| Opus 5.5 | 47 | 3,883,849",
          "| Opus 5.5 | 47 | n/a",
        ),
      )
    ).toThrowError(
      expect.objectContaining({
        message: expect.stringContaining("no token counts"),
      }),
    );
  });

  it("takes an Amp report's window as when it ran, unless the caller says", () => {
    const record = usageRecord(
      report({ ampUsage: AMP_ONE_MODEL }),
      "r-1",
      { userId: "u-1", name: "Olive" },
      AT,
    );
    expect(record.startedAt).toBe("2026-12-06T09:00:00.000Z");
    expect(record.spentAt).toBe("2026-12-06T09:40:00.000Z");
    const said = usageRecord(
      report({ ampUsage: AMP_ONE_MODEL, spentAt: "2026-12-06T09:30:00Z" }),
      "r-1",
      { userId: "u-1", name: "Olive" },
      AT,
    );
    expect(said.spentAt).toBe("2026-12-06T09:30:00.000Z");
  });

  it("takes a cli-agent invocation's model and tokens, counting cache writes once", () => {
    const record = usageRecord(
      report({
        source: "cli-agent",
        model: "sonnet",
        tokens: {
          input: 1_200,
          output: 300,
          cacheRead: 1_000,
          cacheWrite: 50,
          total: 2_550,
        },
      }),
      "r-1",
      { userId: "u-1", name: "Olive" },
      AT,
    );
    expect(record.models).toEqual([{
      model: "sonnet",
      input: 1_200,
      output: 300,
      cacheRead: 1_000,
      cacheWrite: 50,
    }]);
    // cli-agent's own total adds cache reads twice; ours doesn't.
    expect(usageTokens(record.models)).toBe(1_550);
    expect(record.spentAt).toBe(AT);
  });

  it("refuses tokens with none of the four counts, rather than record a run of zero", () => {
    // cli-agent sends tokens only with its counts; total alone isn't one.
    for (const tokens of [{}, { total: 2_550, reasoning: 40 }]) {
      expect(() =>
        usageRecord(
          report({ source: "cli-agent", model: "sonnet", tokens }),
          "r-1",
          { userId: "u-1", name: "Olive" },
          AT,
        )
      ).toThrowError(
        expect.objectContaining({
          message: expect.stringContaining("none of input, output"),
        }),
      );
    }
    // One count is enough; the others count as 0 or unsaid.
    expect(
      usageRecord(
        report({ source: "cli-agent", model: "sonnet", tokens: { output: 7 } }),
        "r-1",
        { userId: "u-1", name: "Olive" },
        AT,
      ).models,
    ).toEqual([{
      model: "sonnet",
      input: 0,
      output: 7,
      cacheRead: null,
      cacheWrite: null,
    }]);
  });

  it("wants the tokens one way only", () => {
    expect(() =>
      usageRecord(
        report({
          ampUsage: AMP_ONE_MODEL,
          models: [{ model: "x", input: 1, output: 1 }],
        }),
        "r-1",
        { userId: "u-1", name: "Olive" },
        AT,
      )
    ).toThrowError(
      expect.objectContaining({ message: expect.stringContaining("one way") }),
    );
    expect(() =>
      usageRecord(report({}), "r-1", { userId: "u-1", name: "Olive" }, AT)
    ).toThrowError(
      expect.objectContaining({ message: expect.stringContaining("one way") }),
    );
    expect(() =>
      usageRecord(report({ model: "sonnet" }), "r-1", {
        userId: "u-1",
        name: "Olive",
      }, AT)
    )
      .toThrowError(
        expect.objectContaining({
          message: expect.stringContaining("both model and tokens"),
        }),
      );
  });

  it("totals each day where the page runs, today first, with empty days at 0", () => {
    const run = (requestId: string, spentAt: string, input: number) =>
      ({
        requestId,
        spentAt,
        models: [{
          model: "m",
          input,
          output: 1,
          cacheRead: input - 1,
          cacheWrite: null,
        }],
      }) as UsageRecord;
    // A day an hour ahead of UTC, so 23:30 UTC is the next day's.
    const dayOf = (at: Date) =>
      new Date(at.getTime() + 3_600_000).toISOString().slice(0, 10);
    const days = usageByDay(
      [
        run("a", "2026-12-06T08:00:00Z", 10),
        run("b", "2026-12-05T23:30:00Z", 100),
        run("a", "2026-12-05T22:30:00Z", 1_000),
        run("a", "2026-12-04T10:00:00Z", 10_000),
        run("a", "2026-11-20T10:00:00Z", 99_999),
      ],
      new Date("2026-12-06T09:00:00Z"),
      dayOf,
      3,
    );
    expect(days.map((d) => d.day)).toEqual([
      "2026-12-06",
      "2026-12-05",
      "2026-12-04",
    ]);
    expect(days[0]).toEqual({
      day: "2026-12-06",
      tokens: 10 + 100 + 2,
      cacheRead: 9 + 99,
      runs: 2,
      requests: 2,
    });
    expect(days[1].tokens).toBe(1_001);
    expect(days[2].tokens).toBe(10_001);
  });
});
