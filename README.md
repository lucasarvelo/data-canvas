# Data Canvas

**Customizable BI dashboards over uploaded CSV/JSON data and clearly labeled synthetic sample datasets.**

Data Canvas is a portfolio demo by **Lucas Arvelo · Solution Architect**. It shows a complete, honest BI slice:
dataset ingestion with type inference, a small validated aggregation engine over PostgreSQL JSONB, and a
drag/resize dashboard canvas built with React 19, TypeScript and Recharts.

> **Demo data notice:** everything in this repository is a demo. The three bundled sample datasets are
> synthetic and deterministic (see [`samples/`](samples/README.md)); nothing here is official statistics,
> real client data, or production-ready. There is **no authentication** — Data Canvas is a single shared demo
> workspace, so do not upload sensitive data to a public deployment.

![Data Canvas — Sales Performance dashboard](docs/screenshots/dashboard-sales.jpg)

## Problem

Teams that live in spreadsheets often need a lightweight way to answer questions over a few thousand rows
without standing up a warehouse: upload a CSV, check the inferred schema, pick a few aggregations, arrange
widgets and save a dashboard. Data Canvas is a deliberately scoped version of that workflow, built to make
the architecture and tradeoffs visible:

- datasets are immutable uploads stored as typed rows in JSONB;
- widgets are declarative configs validated against the schema before any SQL is built;
- the query engine computes charts, KPIs and tables in SQL with a strict identifier/parameter boundary;
- the dashboard layout is stored per widget in a 12-column grid and saved explicitly.

## What the demo shows

- **Dataset catalog** with source labels (`Synthetic sample`, `CSV upload`, `JSON upload`), row/column counts,
  widget usage counts, upload panel (drag/drop or browse, progress bar, inline validation), and delete with
  conflict handling (`409 dataset_in_use` with `widgetCount`).
- **Dataset detail**: schema rail with inferred types (`string`, `number`, `boolean`, `date`, `nullable`),
  paginated preview table with sticky header, and debounced server-side search across cell values.
- **CSV/JSON ingestion**: streaming-friendly CSV parsing with Apache Commons CSV (header row, quoted fields,
  trimmed values, UTF-8 BOM handling) and JSON arrays of flat objects; deterministic type inference; clear
  `400`/`413` errors for malformed, empty, non-UTF-8, oversized or too-long files.
- **Seeded demo content** (idempotent, only when tables are empty): three synthetic sample datasets and three
  dashboards — **Sales Performance**, **Support Operations**, **Territory Opportunities** — that render
  immediately with real computed widgets.
- **Widget builder**: dataset + title + chart type (`KPI`, `Line`, `Bar`, `Area`, `Pie`, `Table`), dimension,
  one or more metrics (`count`/`sum`/`avg`/`min`/`max`), optional filters, sort, row limit and table columns.
  Client-side validation mirrors the server rules; the submit button stays disabled with an inline hint until
  the config is valid.
- **Customizable dashboard canvas**: 12-column CSS grid on desktop/tablet (gap 16px, 56px row unit) that
  stacks single-column on phones. View mode is clean cards; **Edit mode** exposes a drag handle, corner resize handle and a
  keyboard-accessible layout/actions menu (`Move left/right/up/down`, `Widen/Narrower/Taller/Shorter`,
  `Duplicate`, `Remove`). Layout edits stay local until **Save dashboard**; unsaved changes are flagged and
  guarded on navigation/leave.
- **Widget states**: loading skeleton, per-widget error with edit shortcut, empty state, fetch error with
  retry, and an accessible "View as table" toggle for every chart (so data is never locked inside SVG).
- **Charts / KPIs / tables** with the shared Solution Demos palette, Recharts, responsive sizing, tabular
  numbers and status/pill/banner/toast components from `DESIGN_SYSTEM.md`.

| Dashboards | Edit mode |
| --- | --- |
| ![Dashboards list](docs/screenshots/dashboards.jpg) | ![Edit mode with layout controls](docs/screenshots/edit-mode.jpg) |

| Dataset detail | Widget builder |
| --- | --- |
| ![Dataset schema and preview](docs/screenshots/dataset-detail.jpg) | ![Widget builder modal](docs/screenshots/widget-builder.jpg) |

| Upload dataset | Mobile canvas |
| --- | --- |
| ![Upload dataset modal](docs/screenshots/upload-modal.jpg) | ![Mobile dashboard](docs/screenshots/mobile-dashboard.jpg) |

## Architecture

```mermaid
flowchart LR
    subgraph Browser
        UI[React 19 SPA<br/>Vite, React Router, Recharts]
    end

    subgraph "Spring Boot 3.5 / Java 21"
        API[REST controllers<br/>validation + error contract]
        ING[DatasetParser<br/>CSV / JSON + type inference]
        QE[WidgetQueryService<br/>safe dynamic SQL]
        SEED[SampleDataSeeder<br/>idempotent boot seed]
        SPA[Static SPA fallback]
    end

    PG[(PostgreSQL 16<br/>Flyway schema)]

    UI -->|/api JSON, multipart| API
    API --> ING
    ING -->|batched inserts in txn| PG
    API --> QE
    QE -->|JdbcClient, bound params| PG
    SEED --> ING
    SEED --> PG
    UI --> SPA
```

**Stack:** Spring Boot 3.5.16 (Java 21 target, built locally on JDK 25), Spring Web, Spring JDBC
(`JdbcClient`/`JdbcTemplate`), Bean Validation, Actuator, Flyway, PostgreSQL 16, Apache Commons CSV 1.14.1;
Vite 7, React 19, TypeScript 5.9, React Router 7, Recharts 3, Vitest 3 + Testing Library + jsdom.
Single container: Vite builds `frontend/dist`, the Docker build copies it into the backend's
`src/main/resources/static`, and the Spring Boot jar serves the SPA with history-API fallback.

### Repository layout

```text
data-canvas/
├── backend/                  Spring Boot 3.5 app (Maven)
│   └── src/main/java/com/lucasarvelo/datacanvas/
│       ├── config/           AppProperties, ApiException, GlobalExceptionHandler, SPA fallback
│       ├── dataset/          parser, repository, service, controller, DTO records
│       ├── dashboard/        config validator, query engine, dashboard/widget CRUD, layout
│       └── seed/             SampleDataSeeder
│   └── src/main/resources/
│       ├── application.yml
│       └── db/migration/V1__init.sql
├── frontend/                 Vite + React 19 + TS app (Vitest tests colocated in src/test)
├── samples/                  Bundled synthetic CSVs + provenance note
├── docs/screenshots/         Screenshots of the running demo
├── Dockerfile                node:22-alpine → maven:3.9-eclipse-temurin-21 → eclipse-temurin:21-jre
├── docker-compose.yml        postgres:16-alpine (healthcheck + named volume) + app
├── render.yaml               Render blueprint using managed Postgres (fromDatabase)
└── .env.example
```

## Data model

Flyway migration [`V1__init.sql`](backend/src/main/resources/db/migration/V1__init.sql):

| Table | Key columns | Notes |
| --- | --- | --- |
| `datasets` | `id uuid PK`, `name`, `description`, `source_type` (`SAMPLE`/`UPLOAD_CSV`/`UPLOAD_JSON`), `original_filename`, `row_count`, `columns_json jsonb`, timestamps | `columns_json` is the ordered schema: `[{ "name", "type", "nullable" }]`, `type ∈ string/number/boolean/date`. |
| `dataset_rows` | `(dataset_id, row_index) PK`, `data jsonb` | `dataset_id → datasets ON DELETE CASCADE`. Rows are inserted in batches of 500 inside the upload transaction. The composite PK indexes `dataset_id`. |
| `dashboards` | `id uuid PK`, `name`, `description`, timestamps | |
| `widgets` | `id uuid PK`, `dashboard_id → dashboards ON DELETE CASCADE`, `title`, `dataset_id → datasets ON DELETE RESTRICT`, `chart_type`, `config jsonb`, `layout jsonb`, timestamps | `layout = { "x", "y", "w", "h" }` in a 12-column grid. `RESTRICT` plus an explicit usage check keeps dataset integrity. |

Dataset schema is effectively immutable once uploaded (there is no column-editing endpoint), which keeps
widget configs valid over time.

### Widget config

```json
{
  "dimension": "region",
  "metrics": [{ "key": "revenue", "label": "Revenue", "column": "revenue", "aggregation": "sum" }],
  "filters": [{ "column": "active", "operator": "eq", "value": true }],
  "sort": { "by": "revenue", "direction": "desc" },
  "limit": 10,
  "tableColumns": ["rep", "region", "revenue"]
}
```

Server-side validation (`WidgetConfigValidator`, mirrored in the builder UI):

- Widget title: trimmed, 1–80 characters. Chart type ∈ `BAR | LINE | AREA | PIE | KPI | TABLE`.
- Unknown config, metric, filter or sort fields are rejected with `fieldErrors` keyed like
  `config.metrics[0].column`.
- `dimension` is required for `BAR/LINE/AREA/PIE`, must exist in the schema, and is rejected for `KPI`;
  `TABLE` may omit it and use `tableColumns`.
- Non-table widgets need 1–5 metrics with unique keys (`[A-Za-z][A-Za-z0-9_]{0,39}`) and labels (≤80 chars).
  `sum/avg/min/max` require an existing **numeric** column; `count` needs no column and counts rows.
  Table widgets must not send metrics.
- Filters (max 10): `contains` only on string columns; `eq/neq` require a value matching the column type
  (number, boolean, text or ISO `yyyy-MM-dd` date); ordering operators (`gt/gte/lt/lte`) are allowed for
  numeric and date columns only.
- Sort target: `"dimension"` or a metric key for charts; a selected table column (or `"dimension"`) for tables.
  `KPI` rejects sort/limit. Limit: 1–50 for charts, 1–100 for tables (defaults: charts 10, tables 25).
- Layout: `x,y ≥ 0`, `3 ≤ w ≤ 12`, `1 ≤ h ≤ 12`, `x + w ≤ 12` (the UI enforces minimum height 2 for
  usable cards and minimum width 3).

## Query engine & SQL safety boundary

`WidgetQueryService` computes all widgets for a dashboard in one call (`GET /api/dashboards/{id}/data`):

- **Chart** (`BAR/LINE/AREA/PIE`): `GROUP BY` the dimension text expression, one aggregate alias per metric,
  ordered by the requested metric/dimension, capped by `LIMIT`. Missing dimension values become `(blank)`.
  Default order: dimension ascending for `LINE/AREA`, first metric descending for `BAR/PIE`.
- **KPI**: the first metric over the filtered rows with no grouping (optional filters supported).
- **Table**: selected columns (or every column) as typed values, optional filters/sort, `LIMIT ≤ 100`, plus
  `totalRows` for the filtered dataset so the UI can show "Showing N of M rows".

Every column referenced in SQL is first resolved against the dataset's `columns_json` schema; unknown columns
fail validation or return a widget-level error. Column names are escaped as SQL string literals
(`data ->> 'col'`) or quoted identifiers for output aliases, and numeric values are read through
`NULLIF(data ->> 'col','')::numeric`. Filter values, limits and dataset ids are always bound parameters
(`:p0`, `:limit`, `:datasetId`). Multiple metrics become multiple aggregate expressions (`AS m0`, `AS m1`, …)
in the same grouped query; `count` uses `COUNT(*)`, and `sum/avg/min/max` wrap the numeric expression.

A widget that cannot be computed (for example, a config corrupted directly in the database) returns
`{ "widgetId", "chartType", "error": "..." }` instead of failing the whole dashboard request. Bad create/update
payloads return `400 { "error": "validation_error", "message": "...", "fieldErrors": { ... } }`.

## REST API

| Method & path | Purpose |
| --- | --- |
| `GET /api/datasets` | List dataset metadata with `usedByWidgetCount`. |
| `POST /api/datasets/upload` | Multipart `file` (+ optional `name`, `description`). CSV or JSON array. `201` with metadata; `400`/`413` errors. |
| `GET /api/datasets/{id}` | Metadata + schema (`columns`) + `preview` (first 25 rows) + `usedByWidgetCount`. |
| `GET /api/datasets/{id}/rows?page=0&size=25&search=` | Paged rows, `size` 1–100, case-insensitive search over cell values (`%`, `_`, `\` escaped). |
| `DELETE /api/datasets/{id}` | `204`, or `409 { "error": "dataset_in_use", "message", "widgetCount" }`. |
| `GET /api/dashboards` | Dashboards with `widgetCount`. |
| `POST /api/dashboards` | `{ name, description? }` → `201` dashboard detail (with widgets + datasets metadata). |
| `GET /api/dashboards/{id}` | Dashboard + widgets + dataset metadata for the builder. |
| `PUT /api/dashboards/{id}` | Rename / update description. |
| `DELETE /api/dashboards/{id}` | `204`; widgets cascade. |
| `POST /api/dashboards/{id}/widgets` | Create widget; default layout placed with a first-fit pass when `layout` is omitted. |
| `PUT /api/widgets/{id}` | Update title/dataset/chart type/config; layout kept unless provided. |
| `DELETE /api/widgets/{id}` | `204`. |
| `PUT /api/dashboards/{id}/layout` | Bulk update `[{ id, x, y, w, h }]`; validates bounds, unique ids and dashboard membership; returns updated detail. |
| `GET /api/dashboards/{id}/data` | Computed data for every widget in one response. |
| `GET /actuator/health` | Platform health check (`{"status":"UP"}`). |

Non-API paths serve the SPA (`index.html` fallback); unknown `/api/*` paths return a JSON `404`. Errors use
`{ "error": "code", "message": "human message", "fieldErrors": { ... } }` (plus `widgetCount` on dataset
conflicts).

## Frontend

Routes: `/` dashboards list, `/dashboards/:id` canvas, `/datasets` catalog, `/datasets/:id` schema + preview.
The shell is a dark Obsidian sidebar (collapsing to an icon rail at 1024–1199px, drawer below 1024px) with a
light Stone workspace, top bar, breadcrumb, "Demo data" badge and the
"Built by Lucas Arvelo · Solution Architect" attribution.

### Grid implementation (deviation note)

The brief preferred `react-grid-layout` if it built cleanly; at build time the current major (`3.x`) had just
been released with a rewritten API and a `useContainerWidth`/`mountBeforeMount` requirement, which is fragile
in jsdom tests and harder to verify reliably. Data Canvas therefore uses the **approved fallback**: a custom
12-column CSS grid (`56px` row unit, `16px` gap) with:

- **Pointer drag & resize** in Edit mode: drag the grip handle (top-left) or the corner resize handle
  (bottom-right). Moves snap to cells, clamp to grid bounds, and reject positions that would overlap another
  widget (the last valid position wins).
- **Keyboard-accessible controls** (always available in Edit mode): every card has a `Layout options` menu
  (`Move left/right/up/down`, `Widen/Narrower/Taller/Shorter`) and a `Widget actions` menu
  (`Edit`, `Duplicate`, `Remove`) with `aria-haspopup`, `role="menu"`, Escape-to-close and focus return.
- **Unsaved-changes handling**: draft positions live in local state; `Save dashboard` is enabled only when
  dirty; leaving edit mode or navigating away prompts for confirmation; `beforeunload` warns on refresh;
  `Discard changes` resets the draft.
- **Mobile**: below 768px widgets stack one per row in layout order (drag/resize hidden, layout menu still
  available), with chart heights of ~320px and tables ~380px.

Other frontend details: XHR upload for progress reporting, 250ms debounced dataset search, modal focus
trap + focus restore, route-level error banners with retry, toasts (`role="status"` / `role="alert"`),
skip-to-content link, `prefers-reduced-motion` handling (Recharts animations are disabled), and
"View as table" on every chart.

## Local run

### Docker Compose (single command)

```bash
cp .env.example .env      # optional; sensible defaults are baked in
docker compose up --build -d
curl http://localhost:8080/actuator/health     # {"status":"UP"}
```

Open <http://localhost:8080>. The `app` container waits for PostgreSQL's healthcheck; Flyway migrates the
schema and `SampleDataSeeder` inserts the synthetic samples and three dashboards on first start. Postgres data
lives in the named volume `pgdata`; reset with `docker compose down -v`.

If port 8080 or 5432 is already taken on your machine, override the published ports:
`APP_PORT=8081 DB_PORT=5433 docker compose up --build -d`.

### Development mode

```bash
# database only
docker compose up -d db

# backend on :8080
cd backend && mvn spring-boot:run

# frontend on :5173 with /api proxy to :8080
cd frontend && npm install && npm run dev
```

Backend defaults: `DB_HOST=localhost`, `DB_PORT=5432`, `DB_NAME=data_canvas`, `DB_USER=data_canvas`,
`DB_PASSWORD=data_canvas`, `PORT=8080`. Upload limits: `UPLOAD_MAX_BYTES=10485760` (10 MB),
`UPLOAD_MAX_ROWS=50000`, `UPLOAD_MAX_COLUMNS=100`, `SEED_ENABLED=true`. `application.yml` also reads the
standard `SPRING_DATASOURCE_URL`/`USERNAME`/`PASSWORD` overrides via Spring Boot.

## Tests & verification

```bash
cd backend && mvn test          # 41 tests: parser, validator unit tests + Testcontainers/MockMvc integration
cd frontend && npm test         # 35 Vitest tests (Testing Library + jsdom)
cd frontend && npm run build    # tsc --noEmit && vite build
```

Backend coverage highlights:

- `DatasetParserTest` — CSV type inference, BOM, quoted commas/quotes, malformed CSV, duplicate/blank headers,
  row/column limits, invalid UTF-8/binary rejection, JSON array/union-of-columns/nested rejection.
- `WidgetConfigValidatorTest` — field allow-listing, dimension/aggregation/type rules, filter typing, sort and
  limit bounds, table columns.
- `DatasetApiIntegrationTest` — upload CSV + JSON, inferred schema, preview, paging, LIKE-wildcard escaping in
  search, 400/413 errors, missing/unknown datasets, delete.
- `DashboardApiIntegrationTest` — dashboard/widget CRUD, default layouts, layout validation and persistence,
  count/sum/avg/min/max + filters + sort + limit + table + KPI computations against a controlled fixture,
  widget-level error isolation, 409 dataset-in-use, cascade deletes.
- `SeedIntegrationTest` — isolated database asserting 3 synthetic datasets, 3 dashboards with expected widget
  counts, every widget computes without errors, and re-running the seeder is idempotent.

Frontend tests cover KPI/chart/table rendering and error/empty/loading states, chart data-table toggle,
widget layout/actions menus, upload form validation/success/error states, delete conflict handling, dashboard
create/delete/error states, widget builder validation/submission/edit mode, dataset detail schema, paging and
debounced search, and dashboard edit-mode save/discard/confirm flows with mocked fetch.

Verified end-to-end with the Docker image: `/actuator/health`, seeded dashboards/data, SPA root + deep-link
fallback, CSV/JSON upload via `curl`, invalid-config `400`s, layout `PUT`, `409 dataset_in_use`, and browser
passes at 1440px and 390px (no console errors, no horizontal overflow).

## Deployment

The repository builds a single container that listens on `$PORT` (default `8080`) and needs one PostgreSQL 16
database.

### Render (blueprint included)

[`render.yaml`](render.yaml) defines a free PostgreSQL database (`data-canvas-db`) and a Docker web service:

```bash
# push the repo to GitHub, then in Render: New → Blueprint → select the repo
```

`DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` are wired with `fromDatabase`; `/actuator/health` is
the health check path. Migrations and seeding run automatically on boot.

### Railway

1. Create a PostgreSQL service and a service from this GitHub repo (Railway detects the `Dockerfile`).
2. Set app variables from the Postgres service: `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`
   (Railway's `PGHOST`/`PGPORT`/`PGDATABASE`/`PGUSER`/`PGPASSWORD` map to these names), plus
   `SEED_ENABLED=true`.
3. Deploy; set the health check path to `/actuator/health`.

### Fly.io

```bash
fly launch --no-deploy          # uses the Dockerfile
fly postgres create --name data-canvas-db
fly postgres attach data-canvas-db   # injects DATABASE_URL; map it or set DB_* secrets manually
fly secrets set DB_HOST=... DB_PORT=5432 DB_NAME=... DB_USER=... DB_PASSWORD=...
fly deploy
```

Any platform that runs a Dockerfile and provides PostgreSQL can host it. Because there is no auth, treat
public deployments as write-anyone demo sandboxes.

## Design decisions & tradeoffs

- **JDBC (`JdbcClient`/`JdbcTemplate`) instead of JPA.** The schema is four tables and the interesting work is
  set-based aggregation over JSONB. Explicit SQL keeps the query boundary obvious, avoids entity lifecycle
  surprises, and makes batched inserts trivial.
- **JSONB rows instead of dynamic tables per upload.** One row per record gives schema flexibility, atomic
  batched inserts, simple row paging and a single parameterized aggregation path. The cost is that every
  aggregate casts from JSONB text (`NULLIF(...)::numeric`) and paging/search over very large datasets would
  eventually need generated columns or a columnar store. That is an intentional scope limit for a demo.
- **Type inference scans all values (not just a sample).** At the 50k-row limit a full scan is cheap and
  deterministic; "number" means every non-null value parses as a decimal, "boolean" means only
  `true`/`false`, "date" requires strict `yyyy-MM-dd`, otherwise the column is `string`. Mixed columns never
  silently coerce values away.
- **Validated identifiers + bound values.** Widgets store only config; SQL is generated from schema-checked
  column names and parameterized values. Accepting user-defined expressions would be an injection risk and a
  much larger product surface, so the builder exposes a constrained config instead.
- **Widget data computed in one request.** A dashboard returns all widget results together; per-widget
  failures are isolated in `error` fields. This is simple for a demo with ≤ dozens of widgets. At larger
  scale, per-widget endpoints, caching and materialized aggregates would be the next step.
- **Immutable datasets, explicit delete conflict.** Dataset rows are never edited; deleting a dataset used by
  widgets returns `409` with the widget count (backed by `ON DELETE RESTRICT`), so dashboards cannot silently
  break. Dataset changes require a fresh upload (a real product would need replacement/migration flows).
- **Custom 12-column grid instead of react-grid-layout** (see above). Benefit: deterministic snapping,
  collision rejection, keyboard menus and straightforward Vitest coverage without layout-measurement mocks.
  Tradeoff: no free-form drag preview/compaction animation, drag is blocked rather than pushing neighbors,
  and the grid is desktop/tablet-first. `react-grid-layout` 3.x remains a viable follow-up if richer
  collision/compaction behavior is needed.
- **No auth, no multi-tenancy.** One shared workspace makes the demo instantly explorable. Uploads are
  persisted in the shared database, so limits (10 MB, 50k rows, 100 columns) and clear labels matter; a real
  deployment would add authentication, per-user ownership and quotas.
- **Single container serving.** The Dockerfile compiles the SPA into Spring's static resources and serves it
  with history fallback; this matches the shared Solution Demos deployment contract (one container +
  PostgreSQL) and keeps CORS out of the picture.
- **XHR for uploads.** `fetch` has no upload progress events in browsers; a small XHR wrapper keeps a real
  progress bar without another dependency.

## Limitations & demo notes

- Single shared workspace with no login/roles; anyone with the URL can upload, edit or delete data.
- Sample datasets are synthetic and labeled `Synthetic sample`; KPI cards read `Aggregate` / `No rows` rather
  than inventing deltas or benchmarks.
- CSV/JSON uploads must be flat and UTF-8 encoded; nested JSON values and more than 100 columns are rejected.
- Widths below 3 columns and heights above 12 rows are rejected; the UI does not implement free-form
  canvas placement, pixel-precision drag previews or auto-compaction.
- Charts aggregate with SQL semantics: `neq` filters exclude null values, `contains` is case-insensitive
  (`ILIKE`) and only for string columns, and date comparisons rely on ISO `yyyy-MM-dd` text ordering.
- No scheduled refresh, sharing/export, or dataset replacement yet.
- Browser support targets current evergreen browsers (uses `:focus-visible`, `100dvh`, `ResizeObserver` from
  Recharts).

## Attribution & license

- Built by **Lucas Arvelo · Solution Architect** — <https://lucasarvelo.com>.
- Sample data in `samples/` is synthetic and created for this demo; it is not sourced from INE, MITECO or any
  other statistical agency and carries no official status.
- Fonts: Plus Jakarta Sans, Inter and JetBrains Mono via Google Fonts (SIL Open Font License).
- Open-source dependencies retain their own licenses (Spring Boot, Flyway, PostgreSQL JDBC, Apache Commons CSV,
  React, React Router, Recharts, Vite, Vitest, Testing Library).
- Code in this repository is source-available under the **PolyForm Noncommercial License 1.0.0** (see `LICENSE` and `COMMERCIAL.md`); commercial use requires a separate written license.
