# Refresh runbooks

Every hand-curated dataset on GridTilt is refreshed by an agent that follows one of these
runbooks and opens a draft PR. The owner reviews, merges and redeploys; nothing an agent
does reaches the site on its own.

Each runbook is a complete prompt for an agent that starts with a fresh clone, web access
and `gh`, and no memory of earlier runs. To schedule the whole pipeline, give one scheduled
agent this prompt:

> Clone aurph/GridTilt, read ops/refresh/DISPATCH.md and follow it exactly.

## Runbooks

| Dataset id | File under server/data/ | Cadence | Runbook | Branch |
|---|---|---|---|---|
| interconnection-queue | interconnection-queue.json | check weekly (7 days), firmness review every 90 days | power-agreements.md | deals/refresh-<date> |
| clusters | clusters.json | monthly (45 days) | clusters.md | refresh/clusters-<date> |
| catalysts | catalysts.json | review every 14 days | catalysts.md | refresh/catalysts-<date> |
| inference-prices | inference-prices.json | review every 30 days | inference-prices.md | refresh/inference-prices-<date> |
| frontier-models | frontier-models.json | review every 30 days | frontier-models.md | refresh/frontier-models-<date> |
| state-pages | state-pages.json | review every 30 days | state-pages.md | refresh/state-pages-<date> |
| supply-chain | supply-chain-stages.json | review every 90 days | supply-chain.md | refresh/supply-chain-<date> |
| hyperscaler-capex | hyperscaler-capex.json | review every 100 days, with earnings | hyperscaler-capex.md | refresh/hyperscaler-capex-<date> |
| power-plants | power-plants.json (script-written) | quarterly (135 days) | power-plants.md | refresh/power-plants-<date> |
| datacenter-sites | datacenter-sites.json (script-written) | quarterly (135 days) | datacenter-sites.md | refresh/datacenter-sites-<date> |
| gpu-rental-prices, gpu-price-history | gpu-rental-prices.json, gpu-price-history.json | paused | gpu-prices.md | none |

DISPATCH.md is the one prompt for a scheduled agent that works through whatever is overdue.

The cadences are the freshness registry's (server/freshness-registry.ts), the same registry
/api/data-status reads. server/refresh-plan.ts maps each registry id to its runbook, and a
test fails if a dataset is registered without one. Three registered datasets have no
runbook because nothing can refresh them from a checkout: the two live EIA feeds and the
data center facility list the running server writes.

## Commands

- `npm run refresh:status`: every dataset, its cadence, days overdue and the runbook to
  follow, from the committed files. Add `-- --json` for a script. Read this first.
- `npm run refresh:verify`: the gate. Checks every curated file for a valid schema, a
  source on every row that carries a date or figure and a well-formed https link wherever
  there is one, no date in the future, no stamp or review date older than origin/main's, no
  new change-log entry of kind "correction", and no em dash. Exits 1 on any problem. CI runs
  it on every PR against the PR's base branch. `-- --legacy` lists what was already on main
  when the check was added (server/refresh-verify.ts, LEGACY_EXCEPTIONS).

## The rules

Every runbook carries the same seven rules word for word (server/refresh-plan.ts,
REFRESH_RULES; a test compares them). Change a rule there and in every runbook together.

## Adding a dataset

Register it in server/freshness-registry.ts, add its entry to server/refresh-plan.ts, write
its runbook here from an existing one, add its row to the table above, and give its file a
schema in server/refresh-verify.ts. The tests name whichever of those is missing.
