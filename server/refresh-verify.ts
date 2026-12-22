// ─── Refresh verifier (pure) ─────────────────────────────────────────────
//
// The gate a data refresh must pass before it can merge. A scheduled agent
// edits the hand-curated files under server/data/ and opens a draft PR; this
// decides whether that PR's data is acceptable, with no judgement involved.
//
// It extends the validators the server already has (it calls them, it does
// not restate them) with the checks a refresh can get wrong and no test
// catches:
//
//   schema       each curated file parses and passes its own validator
//   source       a row that carries a date or a figure names where it is from,
//                and every link is a well-formed https address
//   future-date  no "as of", "reviewed", "published" or similar date is ahead
//                of today (dates that are meant to be ahead are listed below)
//   backwards    no run stamp, review date or ledger entry is older than the
//                one on the base branch (needs the base branch's files)
//   correction   no new change-log entry of kind "correction"
//   em-dash      no em dash in any string
//
// Pure: no fs, no clock, no git. scripts/refresh-verify.ts does the reading.

import { validateChangeLog } from "./change-log";
import { DATASET_REGISTRY, type ReadStrategy } from "./freshness-registry";
import { parseStamp, readStamp } from "./freshness";
import { validateFrontierRegistry } from "./frontier-models";
import { validateInferencePrices } from "./inference-prices";
import { validateStatePages } from "./state-page";
import { validateStages, type StagesFile } from "./supply-chain";
import { CURATED_FILES } from "./refresh-plan";

export type CheckName = "schema" | "source" | "future-date" | "backwards" | "correction" | "em-dash";

export const CHECKS: CheckName[] = ["schema", "source", "future-date", "backwards", "correction", "em-dash"];

export interface Finding {
  check: CheckName;
  /** File name under server/data/. */
  file: string;
  /** Where in the file, by row id where the row has one. */
  where: string;
  message: string;
}

export interface VerifyInput {
  /** Parsed contents by file name under server/data/. A missing key is a missing file. */
  files: Record<string, unknown>;
  /** The same files on the base branch, or null when there is no base to compare with. */
  base: Record<string, unknown> | null;
  /** YYYY-MM-DD. Nothing may be dated after it. */
  today: string;
}

export interface VerifyResult {
  /** Problems. Any one fails the run. */
  findings: Finding[];
  /** Problems that were on main before this check existed. Reported, not failed. */
  legacy: Finding[];
  /** Checks that could not run, with the reason. */
  skipped: Array<{ check: CheckName; reason: string }>;
}

/**
 * What was already on main when this verifier landed (2026-12-21) and would
 * fail it. The verifier must pass on main as it is, and fixing data is a
 * refresh's job, so each is named here and reported on every run. Remove a
 * line when the data is fixed; never add one to get a refresh through.
 */
export const LEGACY_EXCEPTIONS: Array<{ check: CheckName; file: string; where: string }> = [
  // Corrections recorded before the owner's 2026-11-19 call to stop adding them.
  ...[
    "2026-09-28-data-center-electricity-use",
    "2026-09-28-lbnl-queued-up-calendar",
    "2026-09-28-stargate-abilene-rated-power",
    "2026-09-29-nerc-reserve-margins",
    "2026-10-27-mi325x-june-price-basis",
    "2026-10-30-ferc-large-load-response-date",
    "2026-10-30-research-posts-retracted-figures",
  ].map((id) => ({ check: "correction" as const, file: "change-log.json", where: `changes[${id}]` })),
  // Em dashes in three aggregate rows' notes.
  ...["ercot-large-load", "caiso-active-queue", "noniso-west"].map((id) => ({
    check: "em-dash" as const,
    file: "interconnection-queue.json",
    where: `projects[${id}].notes`,
  })),
  // Rows whose sources are publication names with no link.
  ...[
    "comanche-peak-3",
    "stargate-abilene",
    "meta-lebanon-in",
    "meta-beloit-wi",
    "ms-fairwater-wi",
    "google-midlothian-5",
    "xai-colossus-2",
    "galaxy-helios-ercot",
    "chevron-gevernova-multi",
    "dominion-va-aggregate",
    "duke-13gw-5yr",
    "vogtle-3-4",
    "nextera-dominion-merger",
    "pjm-transition-cycle-1",
    "ercot-large-load",
    "ercot-generation",
    "miso-active-queue",
    "caiso-active-queue",
    "noniso-west",
    "ge-vernova-83gw-backlog",
    "gas-share-2025",
    "google-13b-us-builds",
    "pjm-cifp-fast-track",
    "tx-sb6-large-load-rule",
  ].map((id) => ({ check: "source" as const, file: "interconnection-queue.json", where: `projects[${id}].sources` })),
];

const EM_DASH = "\u2014";
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DATE_LIKE = /^\d{4}-\d{2}(-\d{2})?(T[0-9:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;

/** A real calendar day written YYYY-MM-DD. */
export function isRealDay(v: unknown): v is string {
  if (typeof v !== "string" || !DAY.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v;
}

/** A well-formed https address with a host and no whitespace. */
export function isHttpsUrl(v: unknown): boolean {
  if (typeof v !== "string" || /\s/.test(v)) return false;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && u.hostname.includes(".");
  } catch {
    return false;
  }
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v != null && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

/** The name a row goes by in a finding: its id where it has one, else its position. */
function rowLabel(row: unknown, index: number): string {
  if (isObj(row)) {
    for (const k of ["id", "code", "model", "ticker"]) {
      const v = row[k];
      if (typeof v === "string" || typeof v === "number") return String(v);
    }
  }
  return String(index);
}

/** Visit every string in a parsed file with the path that leads to it. */
export function walkStrings(value: unknown, visit: (s: string, where: string, key: string) => void, where = "", key = ""): void {
  if (typeof value === "string") return visit(value, where, key);
  if (Array.isArray(value)) {
    value.forEach((item, i) => walkStrings(item, visit, `${where}[${rowLabel(item, i)}]`, key));
    return;
  }
  if (isObj(value)) {
    for (const [k, v] of Object.entries(value)) {
      if (k.includes(EM_DASH)) visit(k, where ? `${where}.${k}` : k, k);
      walkStrings(v, visit, where ? `${where}.${k}` : k, k);
    }
  }
}

// ─── schema ────────────────────────────────────────────────────────────────

/** Rows of a list must be objects with a unique id. */
function uniqueIds(rows: unknown[], list: string, add: (where: string, message: string) => void, idKey = "id"): void {
  const seen = new Set<string>();
  rows.forEach((row, i) => {
    const id = isObj(row) ? row[idKey] : undefined;
    if (typeof id !== "string" && typeof id !== "number") return add(`${list}[${i}]`, `${idKey} is required`);
    if (seen.has(String(id))) add(`${list}[${id}]`, `duplicate ${idKey}`);
    seen.add(String(id));
  });
}

type SchemaCheck = (root: unknown, add: (where: string, message: string) => void, today: string) => void;

/**
 * One entry per curated file. Where the server has a validator, this calls
 * it. Where it has none, this holds the file to its envelope, its row ids and
 * the totals the file states about its own rows; the field-level rules stay
 * in each dataset's tests.
 */
const SCHEMA: Record<string, SchemaCheck> = {
  "change-log.json": (root, add) => {
    for (const e of validateChangeLog((root as Obj)?.changes)) add("changes", e);
  },
  "frontier-models.json": (root, add) => {
    try {
      validateFrontierRegistry(root);
    } catch (err) {
      add("", (err as Error).message);
    }
  },
  "inference-prices.json": (root, add) => {
    try {
      validateInferencePrices(root);
    } catch (err) {
      add("", (err as Error).message);
    }
  },
  "state-pages.json": (root, add, today) => {
    for (const e of validateStatePages(root, today)) add("states", e);
  },
  "supply-chain-stages.json": (root, add) => {
    if (!isObj(root) || !isObj(root.stages)) return add("", "stages are required");
    for (const e of validateStages(root as unknown as StagesFile)) add("stages", e);
  },
  "dataset-reviews.json": (root, add) => {
    const reviews = (root as Obj)?.reviews;
    if (!Array.isArray(reviews)) return add("reviews", "reviews must be a list");
    const known = new Set(DATASET_REGISTRY.map((d) => d.id));
    reviews.forEach((r, i) => {
      const row = (r ?? {}) as Obj;
      const at = `reviews[${i}]`;
      if (!known.has(String(row.dataset))) add(at, `${String(row.dataset)} is not a registered dataset`);
      if (!isRealDay(row.reviewed)) add(at, "reviewed must be a real YYYY-MM-DD day");
      if (row.outcome !== "changed" && row.outcome !== "no-change") add(at, "outcome must be changed or no-change");
      if (!text(row.scope)) add(at, "a review says what it covered");
      if (!text(row.evidence)) add(at, "a review names its evidence (the branch or pull request)");
    });
  },
  "clusters.json": (root, add) => {
    if (!isObj(root)) return add("", "must be an object");
    if (!isRealDay(root.lastRefreshed)) add("lastRefreshed", "must be a real YYYY-MM-DD day");
    if (!Array.isArray(root.clusters) || root.clusters.length === 0) return add("clusters", "clusters must be a list with rows");
    uniqueIds(root.clusters, "clusters", add);
    for (const c of root.clusters as Obj[]) {
      const at = `clusters[${String(c?.id)}]`;
      for (const k of ["name", "operator", "status"]) if (!text(c?.[k])) add(at, `${k} is required`);
      if (c?.reviewed !== undefined && !isRealDay(c.reviewed)) add(at, "reviewed must be a real YYYY-MM-DD day");
    }
  },
  "interconnection-queue.json": (root, add) => {
    if (!isObj(root)) return add("", "must be an object");
    for (const k of ["lastRefreshed", "lastChecked"]) if (!isRealDay(root[k])) add(k, "must be a real YYYY-MM-DD day");
    if (isRealDay(root.lastRefreshed) && isRealDay(root.lastChecked) && root.lastChecked < root.lastRefreshed) {
      add("lastChecked", "is before lastRefreshed: a change cannot land without a check");
    }
    if (!Array.isArray(root.projects) || root.projects.length === 0) return add("projects", "projects must be a list with rows");
    uniqueIds(root.projects, "projects", add);
    const rows = root.projects as Obj[];
    for (const p of rows) {
      const at = `projects[${String(p?.id)}]`;
      for (const k of ["projectName", "sponsor", "type", "category"]) if (!text(p?.[k])) add(at, `${k} is required`);
      if (p?.capacityMW !== null && !(typeof p?.capacityMW === "number" && Number.isFinite(p.capacityMW) && p.capacityMW >= 0)) {
        add(at, "capacityMW is a number, or null when the parties have not disclosed it");
      }
      if (p?.reviewed !== undefined && !isRealDay(p.reviewed)) add(at, "reviewed must be a real YYYY-MM-DD day");
    }
    // The headline's two tracked figures are counts of the rows, the same
    // arithmetic the admin route applies (routes.ts). A refresh that adds a
    // row by hand has to redo them.
    const headline = isObj(root.headline) ? root.headline : {};
    const counted = rows.filter((p) => p?.category !== "aggregate");
    const gw = parseFloat((counted.reduce((s, p) => s + (typeof p?.capacityMW === "number" ? p.capacityMW : 0), 0) / 1000).toFixed(1));
    if (headline.trackedProjects !== counted.length) {
      add("headline.trackedProjects", `is ${String(headline.trackedProjects)}; the rows that are not aggregates number ${counted.length}`);
    }
    if (headline.trackedCapacityGW !== gw) {
      add("headline.trackedCapacityGW", `is ${String(headline.trackedCapacityGW)}; the rows that are not aggregates sum to ${gw}`);
    }
  },
  "catalysts.json": (root, add) => {
    if (!Array.isArray(root) || root.length === 0) return add("", "must be a list with rows");
    uniqueIds(root, "", add);
    for (const c of root as Obj[]) {
      const at = `[${String(c?.id)}]`;
      if (typeof c?.id !== "number") add(at, "id must be a number");
      const date = c?.date;
      if (!(isRealDay(date) || (typeof date === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(date)))) add(at, "date must be YYYY-MM-DD or YYYY-MM");
      for (const k of ["title", "category", "thesisImpact"]) if (!text(c?.[k])) add(at, `${k} is required`);
      if (!Array.isArray(c?.tickers)) add(at, "tickers must be a list");
      if (c?.status !== undefined && c.status !== "completed") add(at, 'status is "completed" or absent');
      if (c?.dateKind !== undefined && c.dateKind !== "confirmed" && c.dateKind !== "estimated") add(at, "dateKind is confirmed, estimated or absent");
    }
  },
  "hyperscaler-capex.json": (root, add) => {
    if (!isObj(root)) return add("", "must be an object");
    if (!isRealDay(root.lastRefreshed)) add("lastRefreshed", "must be a real YYYY-MM-DD day");
    const years = Object.keys(root).filter((k) => /^fy\d{4}$/.test(k));
    if (years.length === 0) add("", "at least one fiscal year block is required");
    for (const y of years) {
      const block = root[y] as Obj;
      const parts = Array.isArray(block?.components) ? (block.components as Obj[]) : [];
      if (parts.length === 0) add(y, "components are required");
      for (const c of parts) {
        const at = `${y}.components[${String(c?.ticker)}]`;
        for (const k of ["ticker", "company", "sourceLabel"]) if (!text(c?.[k])) add(at, `${k} is required`);
        if (!(typeof c?.usdBillions === "number" && c.usdBillions > 0)) add(at, "usdBillions must be a positive number");
      }
      // The file says each total is the sum of its components.
      const sum = Math.round(parts.reduce((s, c) => s + (typeof c?.usdBillions === "number" ? c.usdBillions : 0), 0) * 10) / 10;
      if (block?.totalUsdBillions !== sum) add(`${y}.totalUsdBillions`, `is ${String(block?.totalUsdBillions)}; the components sum to ${sum}`);
    }
  },
  "gpu-rental-prices.json": (root, add) => {
    if (!isObj(root)) return add("", "must be an object");
    if (!isRealDay(root.lastRefreshed)) add("lastRefreshed", "must be a real YYYY-MM-DD day");
    if (!Array.isArray(root.models) || root.models.length === 0) return add("models", "models must be a list with rows");
    uniqueIds(root.models, "models", add, "model");
  },
};

// ─── source ────────────────────────────────────────────────────────────────

/** Field names that hold a link, wherever they appear. */
const LINK_KEY = /^(url|[a-zA-Z]*Url|firmnessSource|announcedSource|outcomeSource)$/;

/** A list of sources must hold at least one link; names without one do not count. */
function needsLink(sources: unknown): boolean {
  return !Array.isArray(sources) || !sources.some(isHttpsUrl);
}

/** Per-file rules for which rows must name a source. */
const SOURCE_ROWS: Record<string, (root: unknown, add: (where: string, message: string) => void) => void> = {
  "clusters.json": (root, add) => {
    for (const c of (((root as Obj)?.clusters as Obj[]) ?? [])) {
      const at = `clusters[${String(c?.id)}]`;
      if (needsLink(c?.sources)) add(`${at}.sources`, "a row needs at least one linked source");
      if (c?.announced !== undefined && !isHttpsUrl(c?.announcedSource)) add(`${at}.announcedSource`, "an announcement date needs the page it was read from");
      (Array.isArray(c?.evidence) ? (c.evidence as Obj[]) : []).forEach((e, i) => {
        if (!isHttpsUrl(e?.url) || !text(e?.source)) add(`${at}.evidence[${i}]`, "evidence needs its document's name and link");
      });
    }
  },
  "interconnection-queue.json": (root, add) => {
    for (const p of (((root as Obj)?.projects as Obj[]) ?? [])) {
      const at = `projects[${String(p?.id)}]`;
      if (needsLink(p?.sources)) add(`${at}.sources`, "a row needs at least one linked source");
      if (p?.announced !== undefined && !isHttpsUrl(p?.announcedSource)) add(`${at}.announcedSource`, "an announcement date needs the page it was read from");
      if ((p?.firmness !== undefined || p?.reviewed !== undefined) && !isHttpsUrl(p?.firmnessSource)) {
        add(`${at}.firmnessSource`, "a status or review date needs the document that establishes it");
      }
    }
  },
  "catalysts.json": (root, add) => {
    for (const c of (Array.isArray(root) ? (root as Obj[]) : [])) {
      const at = `[${String(c?.id)}]`;
      const done = c?.status === "completed";
      if (!isHttpsUrl(c?.sourceUrl) && !(done && isHttpsUrl(c?.outcomeSource))) add(`${at}.sourceUrl`, "a dated event needs the page its date is from");
      if (text(c?.outcome) && !isHttpsUrl(c?.outcomeSource)) add(`${at}.outcomeSource`, "an outcome needs the page it was read from");
    }
  },
  "hyperscaler-capex.json": (root, add) => {
    if (!isObj(root)) return;
    for (const y of Object.keys(root).filter((k) => /^fy\d{4}$/.test(k))) {
      for (const c of (((root[y] as Obj)?.components as Obj[]) ?? [])) {
        if (!isHttpsUrl(c?.sourceUrl)) add(`${y}.components[${String(c?.ticker)}].sourceUrl`, "a capex figure needs the company document it is from");
      }
    }
  },
  "gpu-rental-prices.json": (root, add) => {
    for (const m of (((root as Obj)?.models as Obj[]) ?? [])) {
      if (needsLink(m?.sources)) add(`models[${String(m?.model)}].sources`, "a price needs at least one linked source");
    }
  },
};

// ─── future-date ───────────────────────────────────────────────────────────

/**
 * Dates that are meant to be ahead of today: an event on the calendar, a
 * state's next hearing, when a project expects to come online. Every other
 * date in a curated file records something that has already happened.
 */
function mayBeFuture(file: string, where: string, key: string): boolean {
  if (key === "onlineDate" || key === "expectedOnline") return true;
  if (file === "catalysts.json" && key === "date") return true;
  if (file === "state-pages.json" && /\.nextDates\[[^\]]*\]\.(date|through)$/.test(where)) return true;
  return false;
}

/** True when a YYYY-MM, YYYY-MM-DD or timestamp value is after `today`. */
export function isAfter(value: string, today: string): boolean {
  if (/^\d{4}-\d{2}$/.test(value)) return value > today.slice(0, 7);
  return value.slice(0, 10) > today;
}

// ─── backwards ─────────────────────────────────────────────────────────────

function envelopeFields(strategy: ReadStrategy | undefined): string[] {
  return strategy && strategy.kind === "envelope" ? strategy.fields : [];
}

function latestBy(rows: unknown, groupKey: string, dateKey: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of Array.isArray(rows) ? (rows as Obj[]) : []) {
    const g = r?.[groupKey];
    const d = r?.[dateKey];
    if (typeof g !== "string" || typeof d !== "string") continue;
    if (d > (out.get(g) ?? "")) out.set(g, d);
  }
  return out;
}

function backwards(files: Record<string, unknown>, base: Record<string, unknown>, add: (file: string, where: string, message: string) => void): void {
  // Every stamp the freshness registry reads, on every file it reads it from.
  for (const spec of DATASET_REGISTRY) {
    if (spec.source === "live") continue;
    const head = files[spec.file];
    const before = base[spec.file];
    if (head === undefined || before === undefined) continue;
    for (const field of Array.from(new Set([...envelopeFields(spec.read), ...envelopeFields(spec.dataRead)]))) {
      const was = readStamp(before, { kind: "envelope", fields: [field] });
      if (was == null) continue;
      const now = readStamp(head, { kind: "envelope", fields: [field] });
      const wasMs = parseStamp(was);
      const nowMs = parseStamp(now);
      if (now == null) add(spec.file, field, `was ${was} on the base branch and is gone`);
      else if (wasMs != null && (nowMs == null || nowMs < wasMs)) add(spec.file, field, `went backwards: ${was} on the base branch, ${now} here`);
    }
  }
  // A state's review date.
  const stateWas = latestBy((base["state-pages.json"] as Obj)?.states, "code", "reviewed");
  const stateNow = latestBy((files["state-pages.json"] as Obj)?.states, "code", "reviewed");
  stateWas.forEach((was, code) => {
    const now = stateNow.get(code);
    if (now !== undefined && now < was) add("state-pages.json", `states[${code}].reviewed`, `went backwards: ${was} on the base branch, ${now} here`);
  });
  // The newest recorded review of each dataset.
  const reviewWas = latestBy((base["dataset-reviews.json"] as Obj)?.reviews, "dataset", "reviewed");
  const reviewNow = latestBy((files["dataset-reviews.json"] as Obj)?.reviews, "dataset", "reviewed");
  reviewWas.forEach((was, dataset) => {
    const now = reviewNow.get(dataset);
    if (now === undefined) add("dataset-reviews.json", `reviews[${dataset}]`, `the base branch records a review on ${was} and this branch records none`);
    else if (now < was) add("dataset-reviews.json", `reviews[${dataset}]`, `newest review went backwards: ${was} on the base branch, ${now} here`);
  });
}

// ─── the run ───────────────────────────────────────────────────────────────

export function verifyRefresh(input: VerifyInput, curated: string[] = CURATED_FILES): VerifyResult {
  const all: Finding[] = [];
  const skipped: VerifyResult["skipped"] = [];
  const { files, base, today } = input;

  for (const file of curated) {
    const root = files[file];
    if (root === undefined) {
      all.push({ check: "schema", file, where: "", message: "the file is missing or is not valid JSON" });
      continue;
    }
    const adder = (check: CheckName) => (where: string, message: string) => all.push({ check, file, where, message });

    SCHEMA[file]?.(root, adder("schema"), today);
    if (!SCHEMA[file]) all.push({ check: "schema", file, where: "", message: "no schema is declared for this file in server/refresh-verify.ts" });

    SOURCE_ROWS[file]?.(root, adder("source"));
    walkStrings(root, (s, where, key) => {
      if (LINK_KEY.test(key) && !isHttpsUrl(s)) all.push({ check: "source", file, where, message: `"${s.slice(0, 80)}" is not a well-formed https link` });
      else if (key === "sources" && /^https?:/i.test(s) && !isHttpsUrl(s)) {
        all.push({ check: "source", file, where, message: `"${s.slice(0, 80)}" is not a well-formed https link` });
      }
      if (DATE_LIKE.test(s) && !mayBeFuture(file, where, key) && isAfter(s, today)) {
        all.push({ check: "future-date", file, where, message: `${s} is after today (${today})` });
      }
      if (s.includes(EM_DASH)) all.push({ check: "em-dash", file, where, message: "contains an em dash" });
    });

    if (file === "change-log.json") {
      for (const c of (Array.isArray((root as Obj)?.changes) ? ((root as Obj).changes as Obj[]) : [])) {
        if (c?.kind === "correction") {
          all.push({ check: "correction", file, where: `changes[${String(c.id)}]`, message: 'kind "correction" is not added any more; record a documented change as "update"' });
        }
      }
    }
  }

  if (base) backwards(files, base, (file, where, message) => all.push({ check: "backwards", file, where, message }));
  else skipped.push({ check: "backwards", reason: "no base branch to compare with" });

  const allowed = new Set(LEGACY_EXCEPTIONS.map((e) => `${e.check}|${e.file}|${e.where}`));
  const findings: Finding[] = [];
  const legacy: Finding[] = [];
  for (const f of all) (allowed.has(`${f.check}|${f.file}|${f.where}`) ? legacy : findings).push(f);
  return { findings, legacy, skipped };
}

/** The report the script prints. */
export function formatVerify(result: VerifyResult, header: string): string {
  const lines = [header, ""];
  const skippedChecks = new Set(result.skipped.map((s) => s.check));
  for (const check of CHECKS) {
    const found = result.findings.filter((f) => f.check === check);
    const skip = result.skipped.find((s) => s.check === check);
    if (skip) lines.push(`SKIP  ${check}: ${skip.reason}`);
    else lines.push(`${found.length === 0 ? "ok  " : "FAIL"}  ${check}${found.length ? `: ${found.length}` : ""}`);
    for (const f of found) lines.push(`      ${f.file}${f.where ? ` ${f.where}` : ""}: ${f.message}`);
  }
  if (result.legacy.length > 0) {
    lines.push("", `Already on main before this check existed (${result.legacy.length}, reported, not failed):`);
    for (const check of CHECKS) {
      const n = result.legacy.filter((f) => f.check === check).length;
      if (n > 0) lines.push(`      ${check}: ${n}`);
    }
  }
  const ran = CHECKS.length - skippedChecks.size;
  lines.push("", result.findings.length === 0 ? `PASS  ${ran} of ${CHECKS.length} checks ran, 0 problems` : `FAIL  ${result.findings.length} problem(s)`);
  return lines.join("\n");
}
