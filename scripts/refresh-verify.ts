// The gate for a data refresh. Read-only.
//
//   npm run refresh:verify                         compare with origin/main when it is there
//   npm run refresh:verify -- --base origin/main   compare with that ref, and fail if it cannot be read
//   npm run refresh:verify -- --no-base            skip the comparison
//
// Exits 1 on any problem. What each check means is at the top of
// server/refresh-verify.ts; ops/refresh/README.md says when to run it.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DATASET_REGISTRY } from "../server/freshness-registry";
import { CURATED_FILES } from "../server/refresh-plan";
import { formatVerify, verifyRefresh } from "../server/refresh-verify";

const args = process.argv.slice(2);
const baseAt = args.indexOf("--base");
const explicitBase = baseAt >= 0 ? args[baseAt + 1] : undefined;
const noBase = args.includes("--no-base");
if (baseAt >= 0 && !explicitBase) {
  console.error("--base needs a git ref, for example --base origin/main");
  process.exit(2);
}

// Every curated file, plus every file the registry reads a stamp from.
const names = Array.from(new Set([...CURATED_FILES, ...DATASET_REGISTRY.filter((d) => d.source !== "live").map((d) => d.file)])).sort();

function parse(textOf: (file: string) => string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const file of names) {
    try {
      out[file] = JSON.parse(textOf(file));
    } catch {
      // Left out: a curated file that is missing or unparseable is a finding.
    }
  }
  return out;
}

function git(gitArgs: string[]): string {
  return execFileSync("git", gitArgs, { encoding: "utf-8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
}

function resolveBase(): { ref: string; sha: string } | null {
  if (noBase) return null;
  const ref = explicitBase ?? "origin/main";
  try {
    return { ref, sha: git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]).trim().slice(0, 7) };
  } catch {
    if (explicitBase) {
      console.error(`Cannot read the base ref "${explicitBase}". Fetch it first, or pass --no-base to skip the comparison.`);
      process.exit(2);
    }
    return null;
  }
}

const files = parse((file) => readFileSync(join(process.cwd(), "server", "data", file), "utf-8"));
const baseRef = resolveBase();
const base = baseRef ? parse((file) => git(["show", `${baseRef.ref}:server/data/${file}`])) : null;
const today = new Date().toISOString().slice(0, 10);

const result = verifyRefresh({ files, base, today });
const header = `GridTilt refresh verify, ${today}, ${CURATED_FILES.length} curated files, base: ${baseRef ? `${baseRef.ref} (${baseRef.sha})` : "none"}`;
console.log(formatVerify(result, header));
if (args.includes("--legacy")) {
  for (const f of result.legacy) console.log(`legacy  ${f.check}  ${f.file} ${f.where}: ${f.message}`);
}
process.exit(result.findings.length === 0 ? 0 : 1);
