// The refresh gate: the shipped data passes it, and each check fails on the
// mistake it exists to stop. The validators it calls have their own tests;
// these cover only what the verifier adds.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DATASET_REGISTRY } from "../freshness-registry";
import { CURATED_FILES } from "../refresh-plan";
import { LEGACY_EXCEPTIONS, formatVerify, isAfter, isHttpsUrl, verifyRefresh, type CheckName, type Finding } from "../refresh-verify";

const TODAY = "2026-12-21";
const EM = "\u2014";

function shipped(): Record<string, unknown> {
  const names = new Set([...CURATED_FILES, ...DATASET_REGISTRY.filter((d) => d.source !== "live").map((d) => d.file)]);
  const out: Record<string, unknown> = {};
  names.forEach((f) => (out[f] = JSON.parse(readFileSync(join(process.cwd(), "server", "data", f), "utf-8"))));
  return out;
}

/** The shipped files with one of them changed. */
function withEdit(file: string, edit: (root: any) => void): Record<string, unknown> {
  const files = shipped();
  edit(files[file]);
  return files;
}

function run(files: Record<string, unknown>, base: Record<string, unknown> | null = null, today = todayForShipped()): Finding[] {
  return verifyRefresh({ files, base, today }).findings;
}

/** A day no shipped date is after, so the tests do not depend on the clock. */
function todayForShipped(): string {
  const now = new Date().toISOString().slice(0, 10);
  return now > TODAY ? now : TODAY;
}

const of = (findings: Finding[], check: CheckName) => findings.filter((f) => f.check === check);

test("the shipped data passes every check, against itself as the base", () => {
  const files = shipped();
  const result = verifyRefresh({ files, base: shipped(), today: todayForShipped() });
  assert.deepEqual(result.findings, [], formatVerify(result, "shipped"));
  assert.deepEqual(result.skipped, []);
});

test("every curated file has a schema, so a new file cannot go unchecked", () => {
  const result = verifyRefresh({ files: shipped(), base: null, today: todayForShipped() }, [...CURATED_FILES, "new-dataset.json"]);
  assert.equal(result.findings.length, 1);
  assert.match(result.findings[0].message, /missing or is not valid JSON/);
  const present = verifyRefresh({ files: { ...shipped(), "new-dataset.json": {} }, base: null, today: todayForShipped() }, [...CURATED_FILES, "new-dataset.json"]);
  assert.match(present.findings.map((f) => f.message).join(), /no schema is declared/);
});

test("without a base the comparison is skipped and said so, never passed silently", () => {
  const result = verifyRefresh({ files: shipped(), base: null, today: todayForShipped() });
  assert.deepEqual(result.skipped.map((s) => s.check), ["backwards"]);
  assert.match(formatVerify(result, "h"), /SKIP {2}backwards: no base branch/);
  assert.match(formatVerify(result, "h"), /PASS {2}5 of 6 checks ran/);
});

test("schema: a validator's complaint reaches the report", () => {
  const f = run(withEdit("change-log.json", (r) => (r.changes[0].sourceUrl = "http://example.com/a")));
  assert.match(of(f, "schema").map((x) => x.message).join(), /sourceUrl must be https/);
  const g = run(withEdit("frontier-models.json", (r) => (r.models[0].labId = "nobody")));
  assert.match(of(g, "schema").map((x) => x.message).join(), /missing lab nobody/);
  const h = run(withEdit("supply-chain-stages.json", (r) => (r.stages.transmission.evidence = [])));
  assert.match(of(h, "schema").map((x) => x.message).join(), /a status needs evidence/);
});

test("schema: a row added to the queue by hand must be counted in the headline", () => {
  const f = run(
    withEdit("interconnection-queue.json", (r) =>
      r.projects.push({ ...r.projects[0], id: "new-row", capacityMW: 500, sources: ["https://example.com/release"] }),
    ),
  );
  const where = of(f, "schema").map((x) => x.where);
  assert.ok(where.includes("headline.trackedProjects"));
  assert.ok(where.includes("headline.trackedCapacityGW"));
});

test("schema: duplicate ids, an undisclosed size written as text, and a capex total that is not its parts", () => {
  const dup = run(withEdit("clusters.json", (r) => r.clusters.push({ ...r.clusters[0] })));
  assert.match(of(dup, "schema").map((x) => x.message).join(), /duplicate id/);
  const size = run(withEdit("interconnection-queue.json", (r) => (r.projects[0].capacityMW = "undisclosed")));
  assert.match(of(size, "schema").map((x) => x.message).join(), /null when the parties have not disclosed/);
  const capex = run(withEdit("hyperscaler-capex.json", (r) => (r.fy2026.components[0].usdBillions += 5)));
  assert.match(of(capex, "schema").map((x) => `${x.where} ${x.message}`).join(), /fy2026\.totalUsdBillions .*components sum to/);
  const stamp = run(withEdit("interconnection-queue.json", (r) => (r.lastChecked = "2026-01-01")));
  assert.match(of(stamp, "schema").map((x) => x.message).join(), /before lastRefreshed/);
});

test("source: a new row with only a publication's name, or a link that is not one, fails", () => {
  const named = run(
    withEdit("interconnection-queue.json", (r) => {
      r.projects.push({ ...r.projects[0], id: "new-row", capacityMW: null, sources: ["Utility Dive"] });
      r.headline.trackedProjects += 1;
    }),
  );
  assert.deepEqual(of(named, "source").map((x) => x.where), ["projects[new-row].sources"]);

  const bad = run(withEdit("clusters.json", (r) => (r.clusters[0].sources[0] = "https://example .com/a b")));
  assert.match(of(bad, "source").map((x) => x.message).join(), /not a well-formed https link/);

  const plain = run(withEdit("hyperscaler-capex.json", (r) => (r.fy2026.components[0].sourceUrl = "http://example.com/ir")));
  assert.ok(of(plain, "source").length >= 1);
});

test("source: a date or a status needs the page it was read from", () => {
  const announced = run(withEdit("clusters.json", (r) => Object.assign(r.clusters.find((c: any) => !c.announced), { announced: "2026-12-01" })));
  assert.match(of(announced, "source").map((x) => x.where).join(), /announcedSource/);
  const firm = run(withEdit("interconnection-queue.json", (r) => delete r.projects.find((p: any) => p.firmness).firmnessSource));
  assert.match(of(firm, "source").map((x) => x.where).join(), /firmnessSource/);
  const event = run(withEdit("catalysts.json", (r) => delete r.find((c: any) => c.status !== "completed").sourceUrl));
  assert.match(of(event, "source").map((x) => x.message).join(), /needs the page its date is from/);
});

test("future-date: a review, a stamp or a publication date cannot be ahead of today", () => {
  const f = run(withEdit("clusters.json", (r) => (r.lastRefreshed = "2026-12-25")), null, TODAY);
  assert.deepEqual(of(f, "future-date").map((x) => x.where), ["lastRefreshed"]);
  const month = run(withEdit("gpu-rental-prices.json", (r) => (r.models[0].asOf = "2027-01")), null, TODAY);
  assert.equal(of(month, "future-date").length, 1);
  const review = run(withEdit("dataset-reviews.json", (r) => (r.reviews[0].reviewed = "2027-01-02")), null, TODAY);
  assert.equal(of(review, "future-date").length, 1);
});

test("future-date: the calendar, a state's next dates and online dates are meant to be ahead", () => {
  const f = run(
    {
      ...withEdit("catalysts.json", (r) => (r[0].date = "2028-01-15")),
      ...{ "clusters.json": withEdit("clusters.json", (r) => (r.clusters[0].onlineDate = "2029-06"))["clusters.json"] },
      ...{ "state-pages.json": withEdit("state-pages.json", (r) => (r.states[0].nextDates[0].date = "2028-03-01"))["state-pages.json"] },
    },
    null,
    TODAY,
  );
  assert.deepEqual(of(f, "future-date"), []);
  assert.equal(isAfter("2026-12", TODAY), false, "the current month is not the future");
  assert.equal(isAfter("2026-12-21T23:00:00Z", TODAY), false);
  assert.equal(isAfter("2026-12-22", TODAY), true);
});

test("backwards: a stamp, a state review or the newest ledger review cannot be older than the base's", () => {
  const base = shipped();
  const stamp = run(withEdit("interconnection-queue.json", (r) => (r.lastChecked = r.lastRefreshed = "2026-11-01")), base);
  assert.deepEqual(of(stamp, "backwards").map((x) => x.where).sort(), ["lastChecked", "lastRefreshed"]);

  const gone = run(withEdit("inference-prices.json", (r) => delete r.asOf), base);
  assert.match(of(gone, "backwards").map((x) => x.message).join(), /is gone/);

  const script = run(withEdit("power-plants.json", (r) => (r.retrieved = "2026-01-01")), base);
  assert.deepEqual(of(script, "backwards").map((x) => x.file), ["power-plants.json"]);

  const ledger = run(withEdit("dataset-reviews.json", (r) => (r.reviews = r.reviews.filter((x: any) => x.dataset !== "catalysts"))), base);
  assert.match(of(ledger, "backwards").map((x) => x.message).join(), /this branch records none/);

  const forward = run(withEdit("interconnection-queue.json", (r) => (r.lastChecked = todayForShipped())), base);
  assert.deepEqual(of(forward, "backwards"), []);
});

test("correction: a new one fails, whatever else is right about it", () => {
  const f = run(
    withEdit("change-log.json", (r) =>
      r.changes.push({ ...r.changes.find((c: any) => c.kind === "update"), id: "2026-12-21-new-fix", reviewed: "2026-12-21", kind: "correction" }),
    ),
  );
  assert.deepEqual(of(f, "correction").map((x) => x.where), ["changes[2026-12-21-new-fix]"]);
  assert.deepEqual(of(f, "schema"), [], "it is a valid entry; the kind is what is refused");
});

test("em-dash: one anywhere in a curated string fails and names the row", () => {
  const f = run(withEdit("catalysts.json", (r) => (r[0].title = `LBNL ${EM} published`)));
  assert.deepEqual(of(f, "em-dash").map((x) => `${x.file} ${x.where}`), [`catalysts.json [${shipped()["catalysts.json"] && (shipped()["catalysts.json"] as any)[0].id}].title`]);
  const nested = run(withEdit("state-pages.json", (r) => (r.states[0].documents[0].summary += ` ${EM}`)));
  assert.equal(of(nested, "em-dash").length, 1);
});

test("the legacy list only covers what is still on main, and is reported on every run", () => {
  const result = verifyRefresh({ files: shipped(), base: null, today: todayForShipped() });
  const hit = new Set(result.legacy.map((f) => `${f.check}|${f.file}|${f.where}`));
  // An exception whose data has been fixed is harmless, but more legacy
  // findings than exceptions would mean the list is matching loosely.
  assert.ok(result.legacy.length <= LEGACY_EXCEPTIONS.length);
  assert.equal(hit.size, result.legacy.length);
  if (result.legacy.length > 0) assert.match(formatVerify(result, "h"), /Already on main before this check existed/);
  // A legacy row does not excuse a second problem in the same row.
  const more = run(withEdit("interconnection-queue.json", (r) => (r.projects.find((p: any) => p.id === "ercot-generation").notes = `x ${EM} y`)));
  assert.deepEqual(of(more, "em-dash").map((x) => x.where), ["projects[ercot-generation].notes"]);
});

test("isHttpsUrl accepts a real link and nothing else", () => {
  assert.equal(isHttpsUrl("https://www.sec.gov/Archives/edgar/data/1/a.htm"), true);
  for (const bad of ["http://example.com", "https://", "https://localhost", "example.com", "https://example.com/a b", "", null, 5]) {
    assert.equal(isHttpsUrl(bad), false, String(bad));
  }
});
