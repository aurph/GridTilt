// What is due for a refresh, from the committed files. Read-only.
//
//   npm run refresh:status            a table, then the overdue datasets and their runbooks
//   npm run refresh:status -- --json  the same rows as JSON, for a script
//
// The registry and the arithmetic are the ones /api/data-status uses
// (server/freshness-registry.ts, server/freshness.ts). Always exits 0: being
// overdue is the report, not a failure. See ops/refresh/DISPATCH.md.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DATASET_REGISTRY } from "../server/freshness-registry";
import type { FileContents, ReviewRecord } from "../server/freshness";
import { dueNow, formatRefreshStatus, refreshStatus } from "../server/refresh-status";

const dataDir = join(process.cwd(), "server", "data");

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(join(dataDir, file), "utf-8"));
  } catch {
    return undefined;
  }
}

const contents: FileContents = {};
for (const spec of DATASET_REGISTRY) {
  if (spec.source === "live") continue;
  const parsed = readJson(spec.file);
  if (parsed !== undefined) contents[spec.id] = parsed;
}
const reviewRoot = readJson("dataset-reviews.json") as { reviews?: ReviewRecord[] } | undefined;
const reviews = Array.isArray(reviewRoot?.reviews) ? reviewRoot.reviews : [];

const now = new Date();
const rows = refreshStatus(contents, now.getTime(), reviews);

if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ generatedAt: now.toISOString(), due: dueNow(rows).map((r) => r.id), datasets: rows }, null, 2));
} else {
  console.log(formatRefreshStatus(rows, now.toISOString().slice(0, 10)));
}
