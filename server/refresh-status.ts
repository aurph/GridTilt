// ─── Refresh status (pure) ───────────────────────────────────────────────
//
// What a scheduler reads first: for every dataset in the freshness registry,
// how often it is due, how far past due it is today, and which runbook
// refreshes it. Built on the same report /api/data-status is built on
// (computeFreshness), so the two cannot disagree about what is behind.
//
// Pure: the script (scripts/refresh-status.ts) reads the files and the clock.

import { DATASET_REGISTRY, type DatasetSpec } from "./freshness-registry";
import { computeFreshness, parseStamp, type FileContents, type ReviewRecord } from "./freshness";
import { REFRESH_PLAN, type RefreshMode } from "./refresh-plan";

export type RefreshAction =
  /** Past due and an agent can refresh it: follow the runbook. */
  | "run"
  /** Within its schedule. */
  | "current"
  /** Not refreshed on purpose; the runbook says to do nothing. */
  | "paused"
  /** Written by the running server or a live feed; nothing to do from a checkout. */
  | "machine";

export interface RefreshStatusRow {
  id: string;
  label: string;
  mode: RefreshMode;
  /** "run every 45d", "review every 30d", or both. */
  cadence: string;
  /** Newest run stamp the committed file carries (YYYY-MM-DD), or null. */
  lastRun: string | null;
  /** Newest recorded review (YYYY-MM-DD), or null. */
  lastReviewed: string | null;
  /** True when the run stamp or the review is past its deadline. */
  overdue: boolean;
  /** Whole days past the deadline that is furthest gone; 0 when not overdue. */
  daysOverdue: number;
  /** Which deadline is behind, in words. */
  why: string;
  action: RefreshAction;
  runbook: string | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const day = (v: string | null) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

function cadenceText(spec: DatasetSpec): string {
  const parts: string[] = [];
  if (spec.expectedMaxAgeHours != null) {
    const hours = spec.expectedMaxAgeHours;
    parts.push(hours < 48 ? `run every ${hours}h` : `run every ${Math.round(hours / 24)}d`);
  }
  if (spec.review) parts.push(`review every ${spec.review.everyDays}d`);
  return parts.join(", ") || "none";
}

export function refreshStatus(
  contentsById: FileContents,
  nowMs: number,
  reviews: ReviewRecord[],
  registry: DatasetSpec[] = DATASET_REGISTRY,
): RefreshStatusRow[] {
  const report = computeFreshness(contentsById, nowMs, registry, reviews);
  return registry.map((spec, i): RefreshStatusRow => {
    const fresh = report.datasets[i];
    const plan = REFRESH_PLAN[spec.id] ?? { mode: "machine" as const, runbook: null, files: [] };
    const reasons: Array<{ days: number; text: string }> = [];

    // The run stamp against its cadence. A live feed has no committed stamp.
    if (spec.source !== "live" && spec.expectedMaxAgeHours != null) {
      const stampMs = parseStamp(fresh.jobLastSuccess);
      if (stampMs == null) reasons.push({ days: 0, text: "no run stamp in the committed file" });
      else {
        const overMs = nowMs - stampMs - spec.expectedMaxAgeHours * 60 * 60 * 1000;
        if (overMs > 0) reasons.push({ days: Math.floor(overMs / DAY_MS), text: `last run ${day(fresh.jobLastSuccess)}` });
      }
    }
    // The review against its schedule.
    if (spec.review) {
      if (!fresh.claimLastReviewed) reasons.push({ days: 0, text: "never reviewed" });
      else {
        const dueMs = (parseStamp(fresh.claimLastReviewed) as number) + spec.review.everyDays * DAY_MS;
        if (nowMs > dueMs) reasons.push({ days: Math.floor((nowMs - dueMs) / DAY_MS), text: `review was due ${fresh.reviewDue}` });
      }
    }

    const overdue = reasons.length > 0;
    const action: RefreshAction =
      plan.mode === "machine" ? "machine" : plan.mode === "paused" ? "paused" : overdue ? "run" : "current";
    return {
      id: spec.id,
      label: spec.label,
      mode: plan.mode,
      cadence: cadenceText(spec),
      lastRun: day(fresh.jobLastSuccess),
      lastReviewed: day(fresh.claimLastReviewed),
      overdue,
      daysOverdue: reasons.reduce((m, r) => Math.max(m, r.days), 0),
      why: reasons.map((r) => r.text).join("; "),
      action,
      runbook: plan.runbook,
    };
  });
}

/** The rows an agent should act on now, most overdue first. */
export function dueNow(rows: RefreshStatusRow[]): RefreshStatusRow[] {
  return rows.filter((r) => r.action === "run").sort((a, b) => b.daysOverdue - a.daysOverdue);
}

function table(rows: string[][]): string[] {
  const widths = rows[0].map((_, c) => Math.max(...rows.map((r) => r[c].length)));
  return rows.map((r) => r.map((cell, c) => cell.padEnd(widths[c])).join("  ").trimEnd());
}

/** The plain-text report `npm run refresh:status` prints. */
export function formatRefreshStatus(rows: RefreshStatusRow[], today: string): string {
  const body = rows.map((r) => [
    r.id,
    r.cadence,
    r.lastRun ?? "-",
    r.lastReviewed ?? "-",
    r.action === "machine" ? "-" : r.overdue ? String(r.daysOverdue) : "0",
    r.action,
    r.runbook ?? "-",
  ]);
  const lines = [
    `GridTilt refresh status, ${today} (committed files; the live site can differ between deploys)`,
    "",
    ...table([["dataset", "cadence", "last run", "last review", "days overdue", "action", "runbook"], ...body]),
    "",
  ];
  const due = dueNow(rows);
  if (due.length === 0) lines.push("Nothing is overdue.");
  else {
    lines.push(`Overdue, most overdue first (${due.length}):`);
    for (const r of due) lines.push(`- ${r.id}: ${r.why}. Follow ${r.runbook}`);
  }
  const paused = rows.filter((r) => r.action === "paused" && r.overdue);
  if (paused.length > 0) lines.push("", `Paused on purpose, do nothing: ${paused.map((r) => r.id).join(", ")} (${paused[0].runbook})`);
  return lines.join("\n");
}
