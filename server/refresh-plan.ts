// ─── Refresh plan (pure) ─────────────────────────────────────────────────
//
// Which runbook refreshes which registered dataset. The freshness registry
// (freshness-registry.ts) says how old a dataset may get; this says what a
// scheduled agent does about it. Every registry id has exactly one entry here
// (refresh-plan.test.ts fails otherwise), so a new dataset cannot be added
// without deciding how it is refreshed.
//
// Nothing here is served. `npm run refresh:status` and `npm run refresh:verify`
// read it, and the runbooks under ops/refresh/ are the prompts it points at.

export type RefreshMode =
  /** Research against primary documents, by an agent following the runbook. */
  | "research"
  /** Rebuilt by a committed script from one named source. */
  | "script"
  /** Deliberately not refreshed. The runbook says why and says to do nothing. */
  | "paused"
  /** Written by the running server or fetched live. No runbook applies. */
  | "machine";

export interface RefreshPlan {
  mode: RefreshMode;
  /** Path from the repository root, or null when no runbook applies. */
  runbook: string | null;
  /** Files under server/data/ a refresh of this dataset may edit. */
  files: string[];
}

const RUNBOOKS = "ops/refresh";

export const REFRESH_PLAN: Record<string, RefreshPlan> = {
  "eia-grid-live": { mode: "machine", runbook: null, files: [] },
  "eia-electricity-use": { mode: "machine", runbook: null, files: [] },
  datacenters: { mode: "machine", runbook: null, files: [] },
  clusters: { mode: "research", runbook: `${RUNBOOKS}/clusters.md`, files: ["clusters.json"] },
  "interconnection-queue": { mode: "research", runbook: `${RUNBOOKS}/power-agreements.md`, files: ["interconnection-queue.json"] },
  "hyperscaler-capex": { mode: "research", runbook: `${RUNBOOKS}/hyperscaler-capex.md`, files: ["hyperscaler-capex.json"] },
  "inference-prices": { mode: "research", runbook: `${RUNBOOKS}/inference-prices.md`, files: ["inference-prices.json"] },
  "frontier-models": { mode: "research", runbook: `${RUNBOOKS}/frontier-models.md`, files: ["frontier-models.json"] },
  catalysts: { mode: "research", runbook: `${RUNBOOKS}/catalysts.md`, files: ["catalysts.json"] },
  "state-pages": { mode: "research", runbook: `${RUNBOOKS}/state-pages.md`, files: ["state-pages.json"] },
  "supply-chain": { mode: "research", runbook: `${RUNBOOKS}/supply-chain.md`, files: ["supply-chain-stages.json"] },
  "datacenter-sites": { mode: "script", runbook: `${RUNBOOKS}/datacenter-sites.md`, files: ["datacenter-sites.json"] },
  "power-plants": { mode: "script", runbook: `${RUNBOOKS}/power-plants.md`, files: ["power-plants.json"] },
  "gpu-rental-prices": { mode: "paused", runbook: `${RUNBOOKS}/gpu-prices.md`, files: ["gpu-rental-prices.json"] },
  "gpu-price-history": { mode: "paused", runbook: `${RUNBOOKS}/gpu-prices.md`, files: [] },
};

/**
 * The two ledgers every refresh may add to. Neither is a dataset in the
 * registry: one records completed reviews, the other documented changes.
 */
export const LEDGER_FILES = ["dataset-reviews.json", "change-log.json"];

/**
 * The hand-curated files the verifier reads in full: every file a research
 * runbook edits, the curated GPU prices (paused, but still served), and the
 * two ledgers. Script-written files are validated by their own tests.
 */
export const CURATED_FILES: string[] = Array.from(
  new Set([
    ...Object.values(REFRESH_PLAN)
      .filter((p) => p.mode === "research" || p.mode === "paused")
      .flatMap((p) => p.files),
    ...LEDGER_FILES,
  ]),
).sort();

/**
 * The rules every runbook carries, word for word (refresh-plan.test.ts checks
 * each runbook for each line). Change a rule here and in the runbooks together.
 */
export const REFRESH_RULES: string[] = [
  "Cite primary documents only: filings, the parties' own releases, regulator and ISO documents. News may lead you to a primary document but is never the source.",
  "Never invent, estimate or derive a figure the source does not state. No derived consumer statistics.",
  'Never add a change-log entry of kind "correction".',
  "Plain copy, no em dashes anywhere.",
  "Surgical data edits only, no UI changes.",
  "Commits carry no Co-Authored-By line and no Claude-Session line.",
  "Open one draft PR against main. Never merge, never push to main, never deploy.",
];
