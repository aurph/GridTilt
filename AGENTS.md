# GridTilt - Working reference for agents

Working reference for agents, derived from the code on main (2026-07-02). When this
file and the code disagree, the code wins; fix this file in the same commit.

## 1. Project

Research dashboard tracking the financial and physical buildout of AI infrastructure:
compute, data centers, generation, transmission, and the public companies positioned
around them. Tagline: "Equities, infrastructure, and power data for the AI power
economy." Live at gridtilt.com. Built and directed by Jack Schwartz (aurph). Audience:
the citizen-investor researching the AI power economy, not fund analysts or day traders.

Site map (2026-11): three sections in the top bar, each holding several features ("chips" in the code
and the address; on the page, the tabs under the section heading). The one
source is client/src/lib/sections.ts (SECTIONS, LEGACY_ROUTES); the top bar, phone menu, footer, 404,
search palette, client redirects, server 301s (seo.ts ALIAS_REDIRECTS) and page metadata all read it.
It is the one client module the server imports.

| Section | Route | Chips (`?tab=`, default first) |
|---|---|---|
| Grid | /grid | map, queue, deals, live, timeline |
| Compute | /compute | clusters, supply-chain, gpu-prices |
| Markets | /markets | overview, equities, analyze, catalysts |

A feature with views of its own (Analyze, GPU Prices) keeps them in `?sub=`. Every old page address
(/overview, /stack, /power-map, /compute-frontier, /timeline and the rest, plus the seven older
aliases) forwards to its section and chip with the rest of the query string; /compute-frontier/:id,
/methodology and /compare keep their paths. A feature that rewrites the address bar must keep the
chip (withSectionParams). Page metadata is filed by chip address (seo.ts pageKey), so each chip has
its own title and canonical. Research and the Brief sit behind Get the Brief, the footer and the
phone menu. The module table below is the pre-2026-11 map, kept for the old names.

The States section was retired 2026-11-18 (owner's call: three states is not a section). /states is
a 301 to /grid (a LEGACY_ROUTES row, so the client forwards it too) and is out of the sitemap. The
published state pages keep /state/:slug, their prerender and their sitemap rows, and still feed the
timeline, the brief and the OG cards; nothing in the navigation links them (search does). Smoke
expects the 301 (`retired /states forwards to /grid`).

Section header (client/src/pages/section-page.tsx SectionStatement): one left-aligned line, the dek
beside it from 640px up, the feature tabs right under it. Keep it short: the feature should start
near the top of the screen (the map's top edge is about 190px down at 1440x900).

Feature tabs (components/feature-tabs.tsx, 2026-11-19; they replaced the pill row, which hid
features behind "+N more" on a phone): every feature of the section shows on every screen, each
with an icon, its name and one line saying what it holds (`blurb` in lib/sections.ts: 30 characters
at most, never a figure). The open feature has a filled orange icon and an orange rule. Layout is
CSS only (index.css, .gt-tabs): equal columns, and each tab arranges itself by its own width with
container queries (icon over name under 150px, beside it from 150px, the line from 232px). A new
feature needs a `blurb` and an icon in FEATURE_ICONS; sections.test.tsx fails without either. A
feature whose chip already names it keeps its heading for the outline only (`sr-only`: the map,
Live grid); a feature strip that carries stats or controls (PageHeader) stays.

14 sidebar modules, 29 routes (wouter, client/src/App.tsx; the table below predates the top nav):

| Module | Route | Key |
|---|---|---|
| Tilt Overview | /overview | G+1 |
| The Stack | /stack | G+2 |
| Power Map | /power-map | G+3 |
| Supply Chain | /supply-chain | G+4 |
| Portfolio Overlay | /portfolio | G+5 |
| Scenario Calculator | /trade | G+6 |
| Catalyst Tracker | /catalysts | G+7 |
| Analysis (blog) | /blog | G+8 |
| Backlog | /queue | G+9 |
| Compute Frontier | /compute-frontier (+ /:id, /compare, /methodology) | G+0 |
| GPU Prices (Prices, Economics, Frontier tabs) | /neocloud-intel | G+N |
| AI Power Deals | /power-deals | G+D |
| The Buildout Brief | /brief | G+B |
| GPU Economics | /gpu-economics | G+E |

Timeline (/timeline, top nav, 2026-10): one newest-first feed of dated events built per request
by server/timeline.ts (/api/timeline) from stored files only; filters live in the query string
(client/src/lib/timeline-filters.ts). An event exists only where its record carries a real
YYYY-MM-DD: deal and cluster rows with a sourced `announced` (see section 4), frontier model
release dates, research post dates, state-page documents and next dates, token price points,
change-log entries (kind "update" is an Update event, kind "correction" a Correction; an update
is never titled or typed as a correction), and Yahoo earnings dates Yahoo marks confirmed (estimates are listed
apart, never as events). GPU price milestones read the RunPod/Vast history, so they stay off
unless GPU_LIVE_SWEEP_ENABLED records written permission. Titles are templates; never generate
them. Reverse links: deals tab ?deal=<id>, cluster pages and the catalyst detail link to
/timeline?record=<kind>:<id>.

The Grid map (/grid, Map chip; client/src/pages/PowerMap.tsx) draws five layers together, all on
by default (2026-11): tracked campuses (every /api/datacenters row, glow markers), mapped data
center sites (/api/map/sites, location only), AI clusters (every /api/clusters row with
coordinates, rings), power plants (/api/map/plants, diamonds by fuel, nuclear ringed) and the nine
grid regions. A compact Layers control turns each off. State lives in the address bar: `?layers=`
(absent when all are on), `?stress=1` (regions colored by NERC's 2026 risk) and `?region=<id>`;
links with the old `?view=dc|clusters|stress` or `?rtos=` still land on the nearest layer set
(client/src/lib/map-layers.ts, tested).

- Megawatts: the map draws all 55 campuses, but megawatts keep the site's standing floor (400 MW
  and up, operational or under construction). trackedHeadline and regionStats apply it; the
  overlay's TWh covers the same campuses. Mapped sites are counted and never summed. A layer that
  has not loaded is null, never zero (regionStats), and an open region panel or the tour loads
  every layer. The floor guard (facility-filter-consistency.test.ts) lets one file,
  lib/region-data.ts, hand every row to regionStats, and runs that function.
- Grid regions: seven market operators (PJM, ERCOT, MISO, SPP, CAISO, NYISO, ISO-NE) plus the
  Southeast and the West outside CAISO, so the map has no holes; Florida sits in the Southeast.
  The list is client/src/data/grid-regions.ts (descriptions checked against each organization's
  own page, REGIONS_CHECKED; which of the three interconnections each is on; the live feed key;
  the NERC areas behind its stress reading). Shapes: client/public/geo/grid-regions.json, written
  by scripts/build-grid-regions.mjs from the HIFLD Independent System Operators layer (2020, via
  PNNL's public copy), never by hand. They are approximate and predate SPP's April 2026 expansion
  into the West; BOUNDARY_NOTE and BOUNDARY_SOURCE say so wherever they are drawn. After a rebuild,
  bump the `?v=` on the fetch in lib/region-data.ts (static files are immutable for a year).
- Placing a record in a region is ONE function, lib/grid-regions.ts regionOf, used by the map, the
  panel, the table and the region page. In order: a power plant goes where the balancing authority
  it reports to EIA says (an operator's own code, or the Southeast or West lists in
  data/grid-regions.ts REGION_AUTHORITIES, from EIA's EIA-930 reference table); otherwise the region
  whose drawn line holds it; otherwise, just off a clipped coast or lakeshore, the region that runs
  its state. A tracked campus first consults data/campus-regions.ts: campuses a person checked
  against the utility that serves them, each with a source (regionOfCampus). Megawatts by region
  follow it. Tests place every lower-48 campus, site and plant, fail on a balancing authority code
  no list knows, and fail when a campus lands in a different region than the operator its registry
  row names until someone adds a reviewed row. Never place by the lines alone.
- Region descriptions carry the day their own sources were read (`checked`) and, for a claim that
  is not on the organization's page, the page it is on (`also`). Say only what a cited page says.
- A region opens a panel over the map (components/map/region-panel.tsx: a drawer on a desktop, a
  bottom sheet on a phone), and the same content is its page, /region/<id> (RegionContent is
  shared, so the two never disagree). The two lists under the map follow the selected region.
- "How the grid works" is a six-stop tour (lib/grid-tour.ts, tested). A stop states only what the
  site already sources, and every figure comes in from loaded data; never type a number into a
  caption.
- Rendering: sites, plants and regions draw on one shared Leaflet canvas (components/map/
  points-layer.tsx, region-layer.tsx); campuses and clusters are DOM markers above it. The dense
  layers load after first paint, and /api/clusters is gzipped like the map's own layers. The
  attribution line must credit OpenStreetMap while sites are drawn (ODbL). On a phone the Layers
  and Filters sheets are portaled to the body, because the app shell isolates the page under the
  phone's floating bar; the region sheet stays in the map frame and its handle folds it to its
  title. All motion is off under prefers-reduced-motion.
- Clicks: regions cover the lower 48 and do not pass clicks up to the map. A region click with a
  card pinned only closes the card; a single click waits 200 ms so a double-click can zoom; the
  tour takes no map clicks. A count that has not loaded is a placeholder and a failed layer says
  so with a retry: never render an unknown as zero.
- The live feed asks EIA for fuel rows in groups of 14 authorities (server/eia-grid.ts
  FUEL_RESPONDENTS_PER_CALL): more per call shortens the window below the day and a half it takes
  to find one complete hour.

Off-nav: "/" (marketing landing, bare layout, lazy Home.tsx), /subscribe, /admin/datacenters,
/admin/social, /stock/:ticker, /sector/:slug, /region/:slug, /operator/:slug, /blog/:slug,
/state/:slug (published states only, from server/data/state-pages.json: maryland, virginia, texas;
any other slug is a real 404). /region/:slug is one page per grid region (the nine ids above, in
the sitemap and the search palette); /region/serc and /region/wecc 301 to /region/southeast and
/region/west (seo.ts REGION_SLUG_REDIRECTS, mirrored by the client's REGION_SLUG_ALIASES), and
/region/npcc is a short noindex note pointing at NYISO and ISO-NE.
/state/:slug is the one indexable address for a state. My Grid was retired
(2026-10); /my-grid 301s to /power-map. server/state-page.ts composes the page once for
the JSON (/api/state-pages/:slug), the metadata and the facts written into the HTML.
Every route except "/" gets the dashboard shell (AppSidebar + header + NewsTicker).
The aliases (/gpu-economics, /power-deals, /brief, /trade, /portfolio, /queue, /my-grid, /states)
are client <Redirect>s and server 301s to the same final address (seo.ts ALIAS_REDIRECTS).
/supply-chain is a page again (2026-10-15, Jack's call): the standalone graph in the top nav after
Equities; Equities keeps its Flow tab (the same component, embedded).
The G-chord list is maintained twice in App.tsx (SHORTCUTS for display, `routes` in the key
handler); keep in sync. G+1 Grid, G+2 Compute, G+3 Markets, G+4 Research.

## 2. Stack

- React 18.3.1, TypeScript 5.6.3 (exact pin), Vite ^7.3.0, wouter ^3.3.5. NOT Next.js.
- Express ^5.0.1, one process: Vite middleware in dev, static from dist/public in prod. Port 5000.
- @tanstack/react-query ^5.60.5 is the only client data layer. No redux/zustand/app context.
- Tailwind ^3.4.17 via PostCSS + shadcn/ui (new-york). The 12 files in client/src/components/ui
  are a house-modified fork (Replit elevate classes, custom tokens); do not regenerate from upstream.
- Charts: recharts ^2.15.2 (9 pages), react-leaflet ^4.2.1 (Power Map, Compute Frontier),
  d3 ^7.9.0 (Supply Chain force graph only).
- Server libs: yahoo-finance2 ^3.13.1, rss-parser, satori + @resvg/resvg-js (OG cards),
  helmet, express-rate-limit.
- Tests: Node's built-in runner. `npm test` = server/__tests__ + client/src/lib/__tests__ (about 1,150 tests). No component/DOM tests.
- Scripts: `dev` (tsx), `build` (script/build.ts: vite client + esbuild server to dist/index.cjs),
  `start`, `check` (tsc), `test`, `backtest:indices`, `refresh:status`, `refresh:verify`.
- Persistence: JSON in server/data/ plus content/blog/articles.json, except subscribers: Postgres
  via DATABASE_URL (server/subscriber-store.ts, raw `pg`, no ORM). Production without DATABASE_URL
  answers signups 503; the JSON file is development/test only. NO Drizzle, NO shared/ dir, NO
  server/storage.ts.

## 3. Conventions

Derived from the code; starred rules confirmed by Jack 2026-07-02.

- Aliases: `@/` = client/src (vite + tsconfig); `@assets` = attached_assets (vite only).
- *New files: kebab-case (power-deals.tsx style). Existing PascalCase files stay; no renames.
- *Reads: `useQuery({ queryKey: ["/api/x"] })`; the default queryFn (client/src/lib/queryClient.ts)
  turns the key into the URL. Inline queryFn only to build query strings. Writes: the `apiRequest()`
  helper, not raw fetch. Query defaults: staleTime Infinity, no refetch, no retry.
- Types: each page re-declares the API payload shapes it consumes (local interfaces at top of
  file). Nothing is shared with server/. Changing a response shape means updating consumers by
  hand; grep first.
- Pages keep small private subcomponents at the bottom of the same file; no per-page component
  folders. data-testid on interactive elements.
- Styling: dark mode only, forced (html class="dark", :root vars in index.css, no .dark block).
  Warm charcoal + orange terminal theme. *Brand orange is the literal hex #F07800; keep using
  the raw hex (211 existing uses; no Tailwind token). Amber #F0A500 is the secondary accent.
  Fonts: Inter body, JetBrains Mono for data/branding (often inline style), Source Serif 4 on
  marketing only. The landing has its own scoped tokens (.gt-marketing, client/src/styles/anchor.css).
- Server layout: every route lives in server/routes.ts; math and fetching live in small pure
  modules routes call (indices.ts, clusters.ts, deals.ts, gpu-index.ts, gpu-economics.ts,
  gpu-history.ts, brief.ts, physical.ts, social-format.ts, social-data.ts, state-page.ts, og-card.ts). New module = pure module + thin
  route + test. server/physical.ts is the house template: constant URL, in-memory TTL cache,
  typed honest degradation ({configured:false} when keyless, 502 on failure), never fabricate.
- Frontier model data is public at `/api/frontier-models`. Benchmark records require a cited
  source, native unit, evaluation setting, and exact comparability key. Never connect or rank
  results that only share a benchmark name.
- Env: process.env direct. Required: UNSUB_TOKEN_SECRET (boot throws), ADMIN_API_KEY (admin 503s
  without). Optional: DATABASE_URL (subscribers and the newsletter ledger; required in production
  for signups), RESEND_API_KEY, RESEND_WEBHOOK_SECRET, NEWSLETTER_FROM, NEWSLETTER_REPLY_TO,
  NEWSLETTER_POSTAL_ADDRESS, NEWSLETTER_PRIVACY_URL, NEWSLETTER_CONTACT_EMAIL (sending is
  blocked, with reasons, until the provider key, webhook secret, sender, privacy notice and mailing address are
  set; see docs/runbooks/newsletter-sending.md), EIA_API_KEY, NEWSDATA_API_KEY, CARTO_API, X_API_KEY,
  X_API_SECRET, X_ACCESS_TOKEN, X_ACCESS_TOKEN_SECRET, X_POSTING_ENABLED,
  DISABLE_DATACENTER_INGESTER (last two missing from .env.example).
- CARTO_API is the one env var that reaches the browser. server/runtime-config.ts injects it into
  index.html as a meta tag on every request; client/src/lib/basemap.ts reads it back. NOT a VITE_
  build var (rotating would need a rebuild) and NOT an inline script (prod CSP is script-src
  'self', which drops it silently while curl still shows correct HTML). Every map takes its tiles
  from components/basemap-tiles.tsx; never hand-write a cartocdn URL.
- Admin auth: x-admin-key header, timingSafeEqual; covers /api/admin/*, /api/newsletter/*,
  /api/export/daily. Sending is two admin steps (server/newsletter-routes.ts): POST
  /api/admin/newsletter/issues freezes an issue revision, then .../:id/:revision/send with
  {"confirm": "<id>/<revision>"}. The old one-shot /api/newsletter/send answers 410.
  /api/webhooks/resend is gated by its Svix signature (RESEND_WEBHOOK_SECRET), not the key.
- Site media lives in client/public/media and is served with a one-year immutable cache
  (server/static.ts), so a changed file needs a new name, never an overwrite. Video opens through
  components/video-trigger.tsx: a page adds one small line and nothing downloads until it is opened.
  The home page ends with the one large still (components/home/home-film.tsx, "Why GridTilt exists",
  2026-11-19): a light webp of its own, lazy-loaded, never the poster. The site does not call that
  video a film, and the hero carries no video link (owner's call).
  Video files stay under 60 MB in total (client/src/lib/__tests__/explainer-files.test.ts).
- Commits: imperative subject prefixed by area ("Social: ...", "docs: ..."). NO Co-Authored-By
  lines, ever. Product copy and commits: plain voice, no em dashes, no marketing language.

## 4. Data sources

| Source | Key | Provides | Cache | Stale/keyless behavior |
|---|---|---|---|---|
| Yahoo Finance (yahoo-finance2) | none | quotes + sparklines (~100 tickers), earnings dates | 10 min stack, 4 h earnings | per-ticker fallback to STATIC_MARKET_DATA with stale:true, null change (UI shows "--"); indices fall back to static deltas labeled source:"static"; recorders refuse static values |
| FRED CSV | none | monthly US electric output | 24 h | 502, never faked |
| EIA v2 | EIA_API_KEY | US48 hourly demand (168 h) | 30 min | 503 + {configured:false, howTo} |
| NewsData.io | NEWSDATA_API_KEY | news ticker tier 1 | 1 h | falls back to the 8 built-in RSS feeds |
| RSS (8 news + 4 ingester feeds) | none | news fallback; datacenter discovery | ingester 6 h | items just absent |
| Carto basemaps | CARTO_API | raster tiles for all three Leaflet maps | browser/CDN, 180 d | tiles still load, watermarked "API KEY REQUIRED" (HTTP 200, never an error) |
| LBNL Queued Up page | none | new-edition flag only | 24 h throttle | manual XLSX ingest regardless |
| Resend | RESEND_API_KEY (+ RESEND_WEBHOOK_SECRET) | newsletter send only, one email per call with an idempotency key; webhooks for delivery, bounces and complaints. No contact copies at the provider | on demand | sending answers 409 with the missing configuration; signups are still stored |
| X API (OAuth 1.0a) | 4 creds + X_POSTING_ENABLED=true | weekday 8:30 ET post | external cron | dry-run, logged to social-log.json |
| PNNL IM3 Open Source Data Center Atlas (OpenStreetMap, ODbL 1.0) | none | mapped data center sites for the map: location, name and operator only (/api/map/sites) | committed file, refreshed by script | served as committed; a load error answers 500 |
| EIA-860M (public domain) | none | power plants of 250 MW and up plus all nuclear (/api/map/plants) | committed file, refreshed by script | served as committed; a load error answers 500 |

Map layer data (2026-11): two files written by scripts from one named source each, never by hand.
- datacenter-sites.json: `npx tsx scripts/ingest-dc-sites.ts` reads the IM3 atlas version pinned in
  the script (PNNL's public app repository at a pinned commit; the dataset's own record cannot be
  fetched by a script) and folds its features into one site per place (server/dc-sites.ts). A site
  is a location, with a name and operator where OpenStreetMap has them. It has NO megawatts, status
  or date and never enters a MW or TWh total; validateSitesFile rejects any other field. The file
  is derived from OpenStreetMap, so it stays under the ODbL: keep datacenter-sites.LICENSE.md
  beside it and show the file's `attribution` ("© OpenStreetMap contributors") wherever the dots
  are drawn. Sites that are a tracked campus are left out when the file is served, against
  datacenters.json as it is at that moment (it changes at runtime), so a tracked campus is never
  drawn twice; tracked coordinates are city-level, so the rule is proximity plus operator
  (dropTrackedCampusSites).
- power-plants.json: `npx tsx scripts/ingest-power-plants.ts` finds the current EIA-860M release
  on EIA's page, reads its "Operating" sheet with server/xlsx-lite.ts (a small reader, because the
  spreadsheet libraries carry advisories and CI fails on a new high one) and rolls generators up to
  plants (server/power-plants.ts). Fuel codes are the live grid card's. A technology name the
  mapping does not know is filed as Other and printed by the script; add it to TECHNOLOGY_FUEL.
- Both are in the freshness registry (quarterly) and on /data-status, and smoke checks both.

Schedulers (no node-cron anywhere):
- In-process: datacenter ingester setInterval every 6 h (off in tests; DISABLE_DATACENTER_INGESTER=1).
- GitHub Actions .github/workflows/data-freshness.yml: news scan daily, recorder ping weekdays,
  freshness deadman twice daily. Scheduled runs are OFF until the repository variable
  FRESHNESS_SCHEDULES_ENABLED is "true" (secret GRIDTILT_ADMIN_KEY). The repo is public, so its
  logs print status codes and dataset ids only. ops/freshness-monitor.md explains the statuses,
  the review sidecar and which writes land on the instance (lost on redeploy).
- External cron-job.org: POST /api/admin/cron/daily-tweet weekdays 8:30 ET. Rotation (Eastern
  day): Mon buildout (clusters by status), Tue gpu_rental (observed medians), Wed
  cluster_spotlight (one project, weekly by id), Thu grid_backlog (LBNL national total), Fri
  documented_change (newest change-log entry with a `short` form, reviewed in the last 7 days).
  A day is skipped, with the reason logged (`skipped` in social-log.json), when its data is
  older than the freshness registry's expected age in whole days (GPU: the page's 2-day
  serving rule), carries no valid or a future date, or cannot support its total; a project
  without a recent review posts only from a fresh list. An unchanged post is not repeated.
  Kill switch X_POSTING_ENABLED defaults OFF.
- Power agreements (interconnection-queue.json agreement rows), weekly since 2026-11-19: a scheduled
  cloud research run on Mondays at 11:00 UTC (the routine "GridTilt weekly power agreements check" on
  Jack's account) opens one draft PR from `deals/refresh-<date>` against main and never merges;
  nothing reaches the site until Jack merges and redeploys. Its procedure is
  ops/refresh/power-agreements.md, the one copy; see "Refresh pipeline" below.
- Curated GPU prices (gpu-rental-prices.json) are refreshed by hand: a research pass against
  provider and aggregator pages, then an adversarial check of every number, then a PR. The
  retired n8n model-API flows (2026-10-27) are gone; ops/n8n keeps only the history backup. No scheduled
  agent refreshes GPU prices: ops/refresh/gpu-prices.md says paused.
- Request-piggybacked daily recorders: /api/kpis appends index-history.json (live data, weekdays,
  after 10 AM ET only); /api/gpu-prices/metrics appends gpu-price-history.json.

Refresh pipeline (ops/refresh/, 2026-12): scheduled agents refresh the hand-curated data and open
draft PRs; Jack reviews, merges and redeploys. Nothing an agent does reaches the site on its own.
- ops/refresh/README.md indexes one runbook per dataset, each a complete prompt for an agent with a
  fresh clone, web access and `gh`. ops/refresh/DISPATCH.md is the one prompt for a scheduled agent
  that works through whatever is overdue, one draft PR per dataset.
- `npm run refresh:status` prints each registered dataset, its cadence, days overdue and its
  runbook, from the registry /api/data-status reads. server/refresh-plan.ts maps registry ids to
  runbooks and holds the seven rules every runbook carries word for word.
- `npm run refresh:verify` is the gate (server/refresh-verify.ts), run by CI on every PR against the
  PR's base branch: schema, a source and a well-formed https link on every dated row, no future
  dates, no stamp or review date older than the base's, no new change-log "correction", no em dash.
  What main already carried when it landed is named in LEGACY_EXCEPTIONS and reported, not failed;
  never add to that list to get a refresh through.
- A new dataset needs a registry entry, a refresh-plan entry, a runbook, a README row and a schema
  in refresh-verify.ts; refresh-plan.test.ts and refresh-verify.test.ts name whichever is missing.

server/data custody (the fragility map):
- Announcement dates (deal rows in interconnection-queue.json, rows in clusters.json): optional
  `announced` (YYYY-MM-DD) + `announcedSource`, hand-entered from a source the row cites (the
  announcing party's dated release or filing, or a source that states the day). A primary
  release found for the purpose is added to the row's `sources` first. Never a year, month,
  URL-implied, expansion, earnings-recap of an earlier deal, groundbreaking after an earlier
  announcement, regulatory filing or inferred date. 91 rows carry one (52 deals, 39 clusters,
  2026-10-15); timeline.test.ts fails on any row whose date is not a real day or whose source
  the row does not cite. Deal titles: PPAs name buyer and seller; other rows read
  "<sponsor> announced <project>". Aggregate, regulatory and not-ai-offtake rows never become
  deal events.
- Supply chain (2026-10-18 accuracy pass): every figure on /supply-chain is either live from
  GridTilt's own data (end-use cluster counts) or a sourced, dated fact (node `fact` in
  client/src/data/supply-chain-config.ts; stage `evidence` in supply-chain-stages.json, validated
  by server/supply-chain.ts). Node descriptions state roles only, no figures. A stage status
  follows the stated method (Bottlenecked: key equipment lead time two years or more; Tightening:
  lead times past six months or backlogs growing over 25% a year); review every 90 days.
  supply-chain.test.ts enforces sources, dates, stage-ticker parity with the graph, registry
  membership for every graph ticker, and that retired tickers (ABB, SWN, WIRE, X, SIEGY, AYI,
  AOS) never return. Before adding a ticker anywhere, confirm it trades (Yahoo quote with a
  recent regularMarketTime) and names the right company.
- Hand-curated, code never writes: catalysts.json, clusters.json, supply-chain-stages.json,
  frontier-models.json, dataset-reviews.json (one entry per completed review; the freshness
  report's claim-last-reviewed date), change-log.json (one entry per shipped correction, added in the same
  change; validated by server/change-log.ts, served at /api/changes), state-pages.json (per
  state: dated public documents and next dates with links, reviewed every 30 days by Jack;
  validated by server/state-page.ts), hyperscaler-capex.json, content/blog/articles.json (admin blog CRUD can also write it; see debt).
- Machine-written, never hand-edit: datacenters.json, datacenters-pending.json, index-history.json,
  gpu-price-history.json, market-constants.json, social-log.json, backlog-auto-updates.json.
  subscribers.json is the development store only (ignored by version control; personal data);
  production subscribers live in Postgres, and a legacy list is imported only with
  scripts/subscribers.ts.
- Script-written from a named source, never hand-edit: datacenter-sites.json, power-plants.json
  (see "Map layer data" above), and client/public/geo/grid-regions.json (the nine region shapes,
  scripts/build-grid-regions.mjs). Refresh by rerunning the script and reviewing its printed report.
- Shared custody, be careful: interconnection-queue.json (curated projects; news scanner and
  admin routes write into it). gpu-rental-prices.json is refreshed by hand (see Schedulers);
  keep its schema stable because the page, the index math and the tests read it.

## 4b. Social / OG cards

server/og-card.ts owns the layout, fonts and map for every card (/api/og and the
daily X post). server/social-data.ts decides what each card and post says from the
data files; routes.ts reads the files. ogCardForTemplate returns an OgCard, or null
for an unknown template or id (a 404, never a stand-in card). Share cards:
`/api/og?template=state_fact&state=MD`, `template=project_status&id=<cluster id>`,
`template=correction&id=<change-log id>`. The state card reads server/state-facts.ts,
a copy of the client's state and NERC tables kept equal by a parity test.
Page cards (2026-11-19): `/grid` (`?page=power-map`) is gridMapCard, the map's four
point layers by count exactly as /api/map/sites and /api/map/plants serve them
(counts only, never summed megawatts). `/region/<id>` (`?page=region&name=<short
name>`) is regionCard: the region's kind, grid and NERC 2026 reading from
GRID_REGION_FACTS (state-facts.ts, parity-tested against client grid-regions.ts).
It carries no per-region counts, because placing a record in a region belongs to
the client's regionOf alone. The home card's line is the home page's tagline.

- Every card MUST carry `asOf` and `source`. They are required fields, not
  optional decoration: the product claim is "tracked with sourced numbers", so a
  card showing a number without a date and a provenance line contradicts it.
  Missing asOf prints "AS OF —"; never substitute today's date.
- Fonts: Inter-Regular.ttf (400), Inter-Bold.woff (700), JetBrainsMono-Bold.woff
  (700), all in server/fonts/, all registered in og-card.ts. satori CANNOT
  synthesize weights. Asking for a weight or family that is not registered
  renders regular silently, which is how the pre-2026-08 card shipped flat for
  months. server/__tests__/og-card.test.ts fails if a face goes missing.
- satori silently TRUNCATES large inline SVG markup. The US outline must stay a
  single concatenated path; per-state <path> elements exceeded the limit and
  rendered a country missing most of its states with no error. Guarded by
  assertMapPathIntact().
- server/us-map.ts is GENERATED by scripts/generate-map-path.mjs. It carries the
  outline path plus closed-form Albers constants, so the server projects
  coordinates with plain arithmetic and never imports d3-geo, which is ESM-only
  and would throw ERR_REQUIRE_ESM from the CJS bundle on older Node. d3-geo is a
  devDependency used only by that script and the parity test.
- `npx tsx scripts/preview-cards.ts` renders every template, share variant and a few
  page cards to .card-preview/ for eyeballing. It posts nothing.
- client/src/data/us-states.geo.json is the source geometry. The copy that
  shipped on the elevate branch had Virginia's outer ring wound backwards, which
  d3 reads as "the whole sphere minus Virginia". geoAlbersUsa's clipping hid it;
  any non-composite projection does not. The committed copy is rewound, and the
  generator rewinds + warns if a bad ring ever reappears. Client-side map work
  should use this file, not the elevate copy.

## 5. Do not touch

- server/indices.ts constants (baselines, gains, clamps, NPI_BASE anchors, weights): published
  methodology. Tests, scripts/backtest-indices.ts, and the committed index-history.json seed
  assume exact values; changing them splices two methodologies into one public series.
- index-history.ts recording guards and npiEquityLegsFrom: mirror the backtest exactly.
- deriveSmrPolicyScore (routes.ts ~397): hand-anchored to preserve NPI continuity.
- Security middleware block (server/index.ts ~15-112): trust proxy, helmet CSP with per-directive
  rationale, limiters, 100 kb body cap. Security-reviewed; do not casually edit.
- Unsub token + admin auth crypto (routes.ts ~2143-2171): unsub links in already-sent emails
  depend on the exact HMAC derivation.
- seo.ts: hand-written per-page meta, regex head surgery, buildSitemap. Fragile by design. An
  address that names nothing (unknown ticker, sector, region, operator, cluster, article or path)
  gets notFoundMeta: HTTP 404, noindex, no canonical; never the home page's meta on a 200.
  Tickers are judged by server/company-registry.ts (the list the stock API answers from).
  ALIAS_REDIRECTS mirrors App.tsx's <Redirect> routes and the server answers each with one 301.
  server/__tests__/seo-truth.test.ts holds the client parity checks (sectors, regions,
  operators, redirects); change both sides together. REGION_SLUGS mirrors the client's region
  list (data/grid-regions.ts), not a table in RegionPage.tsx. A read-only endpoint a public page
  fetches must be on CRAWLABLE_API_PREFIXES, or robots.test.ts fails.
- social-format.ts: public tweet copy locked character-for-character by tests; change copy and
  test in the same commit, on purpose.
- News scanner regexes + sanity ranges (routes.ts ~659-741, ~866-871): they auto-write curated
  data files; widening a range turns headline noise into data corruption.
- Deal firmness (server/deals.ts): every agreement row was reviewed against primary documents on
  2026-09-28 (signed / framework / option / preliminary / portfolio / not-ai-offtake). A status
  counts only with firmnessSource (https) and a reviewed date; the admin route rejects firmness
  without both, and a changed fact voids the review unless the same request carries the row's
  first review or a newer one. Subtotals are per status and never added
  across statuses. Do not invent classifications or infer one from a headline.
- attached_assets/previews/*.svg: live code assets imported via @assets. The rest of
  attached_assets is design-source archive.

## 6. Known debt

Documented, not to fix casually or silently:

- Fake-data debt CLOSED on feat/live-gpu-prices (2026-07-04): the CCJ/CEG scatter now computes
  from real SRUUF/CCJ/CEG weekly closes (server/uranium-correlation.ts, tested); fetch failure
  serves empty + null r, never invented dots. PR #2's removal approach is obsolete.
- PRs #1 and #2 CLOSED 2026-08-18. Their code was already in main (SEC-1..5 and the
  auth-boundary test via feat/live-gpu-prices; the indices retirement via feat/real-gauges).
  Their audit docs were salvaged to docs/ARCHITECTURE.md and docs/audit/, marked historical.
  The automated news scan is in .github/workflows/data-freshness.yml, off until the owner sets
  FRESHNESS_SCHEDULES_ENABLED (see ops/freshness-monitor.md).
- GPU live sweep PAUSED 2026-10-12: Vast.ai's terms (2026-09-01) and RunPod's (2026-03-24) need
  written permission for automated price collection and index use. The RunPod/Vast sweep in
  server/gpu-live.ts runs only when GPU_LIVE_SWEEP_ENABLED is "true"; leave it unset until a
  written yes is on file. While off, no new live points are recorded; once the newest recorded
  point is more than 2 Eastern days old, GPU prices serve the curated values with the est. flag.
  Already recorded days in gpu-price-history.json are kept and still chart.
- Indices RESOLVED 2026-08-18: retired from the surface, kept as a recorded series. The Overview
  shows the measured gauges; no client fetches /api/kpis. The route still computes and appends to
  index-history.json on purpose, because the series is public, has a backtest and a committed
  seed, and the indices.ts constants are do-not-touch. Rationale sits at the route.
- CI runs on every push and PR (.github/workflows/ci.yml, Node 22): typecheck, tests, the data
  refresh gate (`npm run refresh:verify`), build, a
  reporting-only slop scan, and `npm audit` which DOES fail the build on a new high advisory.
- Durability (audit M2): subscribers moved to Postgres (T17: one row per address with a state,
  suppressions kept as email hashes, explicit one-time imports, backup/restore in
  scripts/subscribers.ts, runbook docs/runbooks/subscriber-storage.md). With DATABASE_URL set,
  the append-only logs (index-history.json, gpu-price-history.json, social-log.json,
  backlog-auto-updates.json) are mirrored in Postgres table gt_documents (server/durable-docs.ts):
  merged with the database at boot (union by date/timestamp, 20 s cap, failure logged and the
  site runs on local files), and every write calls notifyDocWritten(name). A new append-only
  writer must call it too. Still on ephemeral disk: datacenters.json, datacenters-pending.json,
  market-constants.json, admin edits to interconnection-queue.json, and admin blog CRUD in
  content/. Mirroring those needs deletion tombstones and a rule for repo edits; not done.
- Production detection: the deployment runs `node dist/index.cjs` with NO NODE_ENV at runtime.
  Only the literal `process.env.NODE_ENV` is replaced at build time (script/build.ts define), so
  code that must know it is in production reads that literal (server/index.ts, chooseStore's
  caller, siteReferer), never NODE_ENV off a passed-in env object.
- `npm run dev` on macOS works: reusePort is guarded by `process.platform === "linux"`.
  Note port 5000 is taken by AirPlay Receiver on macOS; use PORT=5199 or turn AirPlay off.
- routes.ts is a 3,913-line monolith (70 routes + OAuth client + OG renderer + 3 scanners +
  static data tables).
- README + replit.md rewritten from code truth (2026-07-04, feat/live-gpu-prices). HANDOFF.md and
  HOMEPAGE_HANDOFF.md were removed 2026-11 (historical, long out of date).
- Dead weight (mostly cleared 2026-07-04): date-fns, @tailwindcss/vite, @radix-ui/react-toggle,
  dates.ts, ui/dialog.tsx, ui/toggle.tsx removed; package renamed "gridtilt". Still open:
  EmailCapture's unused marketing branch (~200 lines), .replit's postgresql-16 and python-3.11
  modules.

## 7. Deploy (the gotcha that keeps biting)

- Replit autoscale. A push to GitHub does NOT deploy, and autoscale does not auto-pull. Merge,
  then Replit -> Deployments -> Redeploy, manually. Never say "shipped" after a push.
- Build: npm run build (vite client to dist/public, esbuild server to dist/index.cjs); the
  .replit postMerge hook runs npm install.
- After redeploy, run `npm run smoke -- https://gridtilt.com` (server/smoke.ts; add
  SMOKE_ADMIN_KEY for the admin freshness report). FAIL = the deploy is wrong (broken page or
  API, soft 404, GPU sweep on without permission); WARN = stale data, missing EIA key, slow
  response. Exit code 1 on any FAIL.
