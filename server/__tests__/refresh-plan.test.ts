// The refresh plan, the status report a scheduler reads, and the runbooks
// under ops/refresh/: every registered dataset has a decision, every runbook
// exists and carries the rules, and "days overdue" is the registry's own
// arithmetic.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { DATASET_REGISTRY, type DatasetSpec } from "../freshness-registry";
import type { ReviewRecord } from "../freshness";
import { CURATED_FILES, LEDGER_FILES, REFRESH_PLAN, REFRESH_RULES } from "../refresh-plan";
import { dueNow, formatRefreshStatus, refreshStatus } from "../refresh-status";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf-8");
const NOW = Date.parse("2026-12-21T12:00:00Z");
const EM = "\u2014";

test("every registered dataset has exactly one refresh decision, and no decision is for a stranger", () => {
  const ids = DATASET_REGISTRY.map((d) => d.id).sort();
  assert.deepEqual(Object.keys(REFRESH_PLAN).sort(), ids);
  for (const spec of DATASET_REGISTRY) {
    const plan = REFRESH_PLAN[spec.id];
    if (spec.source === "live") assert.equal(plan.mode, "machine", `${spec.id} is a live feed`);
    if (plan.mode === "machine") assert.equal(plan.runbook, null);
    else assert.ok(plan.runbook, `${spec.id} needs a runbook`);
    if (plan.mode === "research" || plan.mode === "script") assert.deepEqual(plan.files, [spec.file], `${spec.id} edits the file the registry reads`);
  }
});

test("the curated file list is the research and paused files plus the two ledgers, all present", () => {
  for (const f of LEDGER_FILES) assert.ok(CURATED_FILES.includes(f));
  for (const f of CURATED_FILES) assert.ok(existsSync(join(root, "server", "data", f)), f);
  assert.ok(!CURATED_FILES.includes("power-plants.json"), "script-written files are validated by their own tests");
});

test("every runbook exists, is listed in the index, and carries no em dash", () => {
  const index = read("ops/refresh/README.md");
  const runbooks = Array.from(new Set(Object.values(REFRESH_PLAN).map((p) => p.runbook).filter((r): r is string => r !== null)));
  for (const path of runbooks) {
    assert.ok(existsSync(join(root, path)), `${path} is missing`);
    assert.ok(index.includes(path.replace("ops/refresh/", "")), `${path} is not in ops/refresh/README.md`);
  }
  for (const name of readdirSync(join(root, "ops", "refresh"))) {
    assert.ok(!read(`ops/refresh/${name}`).includes(EM), `${name} contains an em dash`);
  }
  // No runbook on disk that the plan does not know about.
  const known = new Set([...runbooks.map((r) => r.replace("ops/refresh/", "")), "README.md", "DISPATCH.md"]);
  assert.deepEqual(readdirSync(join(root, "ops", "refresh")).filter((n) => !known.has(n)), []);
});

test("every runbook that changes data carries every rule word for word, its branch and its checks", () => {
  for (const [id, plan] of Object.entries(REFRESH_PLAN)) {
    if (plan.mode !== "research" && plan.mode !== "script") continue;
    const body = read(plan.runbook as string).replace(/\s+/g, " ");
    for (const rule of REFRESH_RULES) assert.ok(body.includes(rule), `${plan.runbook} (${id}) is missing the rule: ${rule}`);
    for (const need of ["npm run check", "npm test", "npm run refresh:verify", "gh api repos/aurph/GridTilt/pulls", "draft=true", "Seen but not added", `server/data/${plan.files[0]}`]) {
      assert.ok(body.includes(need), `${plan.runbook} does not mention ${need}`);
    }
  }
  const dispatch = read("ops/refresh/DISPATCH.md").replace(/\s+/g, " ");
  for (const rule of REFRESH_RULES) assert.ok(dispatch.includes(rule), `DISPATCH.md is missing the rule: ${rule}`);
  assert.ok(dispatch.includes("npm run refresh:status"));
});

test("the GPU price runbook says paused and nothing else to do", () => {
  const body = read("ops/refresh/gpu-prices.md");
  assert.match(body, /paused/i);
  assert.match(body, /written permission/);
  assert.match(body, /Do nothing/);
  assert.ok(body.length < 1500, "it is a stop sign, not a procedure");
  assert.ok(!/gh pr create/.test(body));
});

test("AGENTS.md points at the runbooks and does not carry a second copy of the agreements procedure", () => {
  const agents = read("AGENTS.md");
  assert.ok(agents.includes("ops/refresh/"));
  assert.ok(agents.includes("ops/refresh/power-agreements.md"));
  assert.ok(agents.includes("npm run refresh:verify"));
});

// ─── status ────────────────────────────────────────────────────────────────

const spec = (over: Partial<DatasetSpec>): DatasetSpec => ({
  id: "clusters",
  label: "Clusters",
  file: "clusters.json",
  read: { kind: "envelope", fields: ["lastRefreshed"] },
  expectedMaxAgeHours: 45 * 24,
  mechanism: "m",
  writes: "repo",
  ...over,
});

test("days overdue counts from the deadline, not from the last run", () => {
  const [onTime] = refreshStatus({ clusters: { lastRefreshed: "2026-11-10" } }, NOW, [], [spec({})]);
  assert.equal(onTime.overdue, false);
  assert.equal(onTime.action, "current");
  assert.equal(onTime.daysOverdue, 0);

  // 2026-10-30 plus 45 days is 2026-12-14; noon on the 21st is 7 days past it.
  const [late] = refreshStatus({ clusters: { lastRefreshed: "2026-10-30" } }, NOW, [], [spec({})]);
  assert.equal(late.overdue, true);
  assert.equal(late.daysOverdue, 7);
  assert.equal(late.action, "run");
  assert.equal(late.runbook, "ops/refresh/clusters.md");
  assert.equal(late.cadence, "run every 45d");
});

test("a review schedule is its own deadline, and the later of the two is reported", () => {
  const reviewed = spec({
    id: "interconnection-queue",
    file: "interconnection-queue.json",
    read: { kind: "envelope", fields: ["lastChecked", "lastRefreshed"] },
    expectedMaxAgeHours: 7 * 24,
    review: { owner: "Jack", everyDays: 90, scope: "s" },
  });
  const reviews: ReviewRecord[] = [{ dataset: "interconnection-queue", reviewed: "2026-09-28", outcome: "changed", scope: "s" }];
  const [row] = refreshStatus({ "interconnection-queue": { lastChecked: "2026-11-19" } }, NOW, reviews, [reviewed]);
  assert.equal(row.daysOverdue, 25, "32 days since the check, 7 allowed");
  assert.equal(row.why, "last run 2026-11-19");
  assert.equal(row.cadence, "run every 7d, review every 90d");

  const [both] = refreshStatus({ "interconnection-queue": { lastChecked: "2026-12-20" } }, Date.parse("2027-01-05T12:00:00Z"), reviews, [reviewed]);
  assert.match(both.why, /last run 2026-12-20; review was due 2026-12-27/);
  assert.equal(both.daysOverdue, 9);

  const never = spec({ id: "catalysts", file: "catalysts.json", read: { kind: "none" }, expectedMaxAgeHours: null, review: { owner: "Jack", everyDays: 14, scope: "s" } });
  const [row2] = refreshStatus({ catalysts: [] }, NOW, [], [never]);
  assert.equal(row2.action, "run");
  assert.equal(row2.why, "never reviewed");
});

test("paused and machine-written datasets are never handed to an agent, however old", () => {
  const rows = refreshStatus(
    { "gpu-rental-prices": { lastRefreshed: "2026-01-01" }, datacenters: { lastChecked: "2026-01-01" } },
    NOW,
    [],
    [
      spec({ id: "gpu-rental-prices", file: "gpu-rental-prices.json" }),
      spec({ id: "datacenters", file: "datacenters-freshness.json", read: { kind: "envelope", fields: ["lastChecked"] }, expectedMaxAgeHours: 48 }),
      spec({ id: "eia-grid-live", file: "EIA", source: "live", expectedMaxAgeHours: 6 }),
    ],
  );
  assert.deepEqual(rows.map((r) => r.action), ["paused", "machine", "machine"]);
  assert.deepEqual(dueNow(rows), []);
  assert.equal(rows[2].overdue, false, "a live feed has no committed stamp to be late");
  const text = formatRefreshStatus(rows, "2026-12-21");
  assert.match(text, /Nothing is overdue\./);
  assert.match(text, /Paused on purpose, do nothing: gpu-rental-prices/);
});

test("the report lists the most overdue first and names each runbook", () => {
  const rows = refreshStatus(
    { clusters: { lastRefreshed: "2026-10-30" }, "frontier-models": { asOf: "2026-10-01" } },
    NOW,
    [{ dataset: "frontier-models", reviewed: "2026-10-01", outcome: "changed", scope: "s" }],
    [spec({}), spec({ id: "frontier-models", file: "frontier-models.json", read: { kind: "envelope", fields: ["asOf"] }, expectedMaxAgeHours: null, review: { owner: "Jack", everyDays: 30, scope: "s" } })],
  );
  assert.deepEqual(dueNow(rows).map((r) => r.id), ["frontier-models", "clusters"]);
  const text = formatRefreshStatus(rows, "2026-12-21");
  assert.match(text, /- frontier-models: review was due 2026-10-31\. Follow ops\/refresh\/frontier-models\.md/);
  assert.ok(!text.includes(EM));
});

test("the shipped registry produces a row for every dataset", () => {
  const contents: Record<string, unknown> = {};
  for (const d of DATASET_REGISTRY) if (d.source !== "live") contents[d.id] = JSON.parse(read(`server/data/${d.file}`));
  const reviews = JSON.parse(read("server/data/dataset-reviews.json")).reviews as ReviewRecord[];
  const rows = refreshStatus(contents, Date.now(), reviews);
  assert.equal(rows.length, DATASET_REGISTRY.length);
  for (const r of rows) if (r.action === "run") assert.ok(r.runbook && existsSync(join(root, r.runbook)), r.id);
});
