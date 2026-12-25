# Data Canvas — Build Brief

Product: **Data Canvas** — a customizable BI dashboard app. Users manage datasets (upload CSV/JSON, seeded samples), connect widgets to a dataset, build charts/KPIs/tables, and arrange dashboards on a drag-and-resize grid.

Read `../ARCHITECTURE.md` and `../DESIGN_SYSTEM.md` first.

## Stack & structure

- `backend/`: Spring Boot 3.5.16 (Maven), Java 21, `spring-boot-starter-jdbc` + JdbcClient/JdbcTemplate, Flyway, PostgreSQL 16, validation, actuator. (No auth for demo — single shared demo workspace; state this clearly.)
- `frontend/`: Vite + React 19 + TypeScript, React Router, Recharts, drag/resize grid (`react-grid-layout` if compatible with React 19/Vite build; otherwise implement a reliable 12-column CSS grid layout with edit-mode drag and resize controls), Vitest + Testing Library.
- `samples/`: committed sample CSVs + seed logic. `Dockerfile`, `docker-compose.yml`, `render.yaml`, `.env.example`, `README.md`.

## Data model (Flyway)

- `datasets`: `id uuid PK`, `name`, `description`, `source_type` (`SAMPLE` | `UPLOAD_CSV` | `UPLOAD_JSON`), `original_filename`, `row_count`, `columns_json` (ordered list: `{ "name": "region", "type": "string|number|boolean|date", "nullable": true }`), `created_at`, `updated_at`.
- `dataset_rows`: `dataset_id uuid FK cascade`, `row_index int`, `data jsonb`; PK (`dataset_id`, `row_index`); index on dataset_id. Insert in batches (500–1000) inside a transaction.
- `dashboards`: `id uuid PK`, `name`, `description`, `created_at`, `updated_at`.
- `widgets`: `id uuid PK`, `dashboard_id uuid FK cascade`, `title`, `dataset_id uuid FK` (RESTRICT or keep integrity — prefer prevent dataset delete when used, 409 with message), `chart_type` (`BAR` | `LINE` | `AREA` | `PIE` | `KPI` | `TABLE`), `config jsonb`, `layout jsonb` (`{x,y,w,h}` in a 12-col grid; sane defaults if omitted), `created_at`, `updated_at`.
- `widget.config` shape (validate server-side): `{ dimension?: string, metrics: [{ key: string, label: string, column?: string, aggregation: "count"|"sum"|"avg"|"min"|"max" }], filters?: [{ column: string, operator: "eq"|"neq"|"gt"|"gte"|"lt"|"lte"|"contains", value: string|number|boolean }], sort?: { by: "dimension"|metricKey, direction: "asc"|"desc" }, limit?: number, tableColumns?: string[] }`. Rules:
  - count needs no column; sum/avg/min/max require a numeric column; chart types other than KPI require a dimension column (TABLE may omit dimension and use `tableColumns`).
  - Column names must exist in the dataset schema; validate types (numeric ops only on number columns; eq/gt/etc. on appropriate types; contains on string).
  - Widget title required 1–80 chars; limit 1–50 for charts, 1–100 for tables; reject unknown fields safely. Clear 400 `fieldErrors`.
- Seed sample datasets only if datasets table empty (idempotent). Seed 3 CSV samples (synthetic, clearly labeled, deterministic ~40–120 rows each):
  1. `territory-sample.csv` — `province,municipality,population,companies,fuel_stations,avg_diesel,avg_petrol,opportunity_score` (Spanish provinces/towns; demo sample values, labeled synthetic/sample, not claimed real).
  2. `regional-sales-2025.csv` — `quarter,region,rep,product,revenue,deals,target` (several reps/regions/quarters).
  3. `support-operations.csv` — `week,channel,priority,tickets,resolved,avg_response_hours,csat`.
- Seed 2 demo dashboards with widgets when empty (using seeded dataset ids):
  - **Sales Performance**: KPI total revenue, BAR revenue by region, LINE revenue by quarter, PIE deals by product, TABLE top reps.
  - **Support Operations**: KPI total tickets, LINE tickets by week, BAR avg response by channel, KPI avg CSAT, TABLE channel summary.
  - **Territory Opportunities** (optional if budget allows; can reuse sample dataset).
- Row limit per dataset default 50,000; upload max 10MB (configurable); reject empty/no-column/invalid files with clear messages; stream/parse CSV (Apache Commons CSV) and JSON arrays of objects; infer types by sampling values (numbers including decimals, booleans, ISO dates `yyyy-MM-dd`, else string); trim headers/strings; normalize JSON values; support UTF-8 BOM.

## REST API

- `GET /api/datasets` — list metadata (+ usedByWidgetCount).
- `POST /api/datasets/upload` — multipart `file` + optional `name`/`description`; CSV or JSON array; returns dataset metadata (201). Errors 400 `{error,message,fieldErrors?}`, 413/400 for too large.
- `GET /api/datasets/{id}` — metadata + schema + `preview` (first 25 rows) + `usedByWidgetCount`.
- `GET /api/datasets/{id}/rows?page=0&size=25&search=` — paged rows with columns; search across text values (server-side, case-insensitive).
- `DELETE /api/datasets/{id}` — 204, or 409 `{error:"dataset_in_use", message, widgetCount}` if used.
- `GET /api/dashboards` — list with widget counts; `POST /api/dashboards` `{name,description}`.
- `GET /api/dashboards/{id}` — dashboard + widgets + datasets metadata needed to edit.
- `PUT /api/dashboards/{id}` — rename/description; `DELETE /api/dashboards/{id}` cascade widgets.
- `POST /api/dashboards/{id}/widgets` — create widget (generate default layout at bottom if omitted); `PUT /api/widgets/{id}` — update title/config/dataset/layout; `DELETE /api/widgets/{id}`.
- `PUT /api/dashboards/{id}/layout` — bulk update `[{id,x,y,w,h}]` (validate 12-col bounds, unique ids belonging to dashboard).
- `GET /api/dashboards/{id}/data` — compute current data for every widget in one call (or per-widget endpoint if cleaner + batch endpoint): returns `{ widgets: [{ widgetId, columns/rows for table, labels, series:[{name, values}], kpi:{value,label?}, error? }] }`. Compute aggregations in SQL over `dataset_rows.data` JSONB:
  - Use safe dynamic SQL with column identifiers validated against `columns_json` and cast expressions: numeric columns `NULLIF(data->>'col','')::numeric`, date/string as text; filters parameterized (no SQL injection); boolean handling as text.
  - Count = count(*), sum/avg/min/max numeric; group by dimension; sort/limit; TABLE returns selected columns and rows (limit <=100) plus total rows; KPI returns single metric (first metric) over filtered rows (no dimension) — support optional filters.
  - Invalid widget config should never 500; return widget-level error or 400 on create/update.
- `GET /actuator/health`.

## Frontend

Use `DESIGN_SYSTEM.md`. Dark Obsidian sidebar with prism mark + "Data Canvas" and "Ready-to-use datasets · Lucas Arvelo"; light Stone workspace; footer "Built by Lucas Arvelo · Solution Architect". Nav: Dashboards, Datasets. Routes: `/` → dashboards list, `/dashboards/:id`, `/datasets`, `/datasets/:id` (or detail panel).

- **Dashboards list:** cards/table with name, description, widget count, updated; create dashboard modal/form; delete confirm; empty state.
- **Dashboard view:**
  - Header with back, title (inline edit optional), widget count, Refresh, Edit mode toggle, Add widget.
  - Responsive grid (12 columns desktop, 6 tablet, 1 mobile); widgets as white cards with title, chart/table/KPI, edit/delete menu; charts use Recharts (bar/line/area/pie) and accessible palette; KPI big number; table with sticky header; loading/empty/error states per widget.
  - Edit mode: drag/resize widgets (react-grid-layout or custom) and save layout via `PUT /layout`; show save/undo or auto-save with status. Widget modal: choose dataset, title, chart type, dimension, one or more metrics (label/aggregation/column), optional filters, sort, limit, table columns; validate against dataset schema client-side; preview not required.
  - Refresh re-fetches dashboard data and shows last refreshed time.
- **Datasets page:** table/cards with name, source type, rows, columns count, used-by; upload panel/modal (file input, drag/drop optional, optional name/description; show accepted formats/limits; upload states + success/error messages); sample badges; delete with conflict handling; clicking opens dataset detail.
- **Dataset detail:** schema chips (name + type), row count, sample source, preview table paginated with server search; download not needed.
- **Quality:** accessible forms/modals (labels, errors, focus), keyboard-operable buttons, responsive at 360–1440, no horizontal overflow, `aria-live` feedback.

## Tests & verification

- Backend: CSV/JSON parsing + type inference + BOM/quotes/malformed rejection; upload limits; dataset preview/search/delete-in-use; widget config validation (bad column/aggregation/type); aggregation queries for count/sum/avg/min/max, filters (eq/gt/contains), sort/limit, table/kpi; layout update validation; dashboard CRUD; seed idempotence. Testcontainers PostgreSQL; MockMvc for API.
- Frontend: dataset upload form states, dashboard list/create, widget modal validation, chart/KPI/table rendering with mock fetch, empty/error states. Vitest + Testing Library.
- `mvn test`, `npm test`, `npm run build`; run `docker compose up --build -d`, verify `/actuator/health`, seeded dashboards + data API + upload via curl, screenshot/key flows; write README with architecture diagram, tradeoffs (JSONB/safe query boundary, limits), demo usage, deployment, attribution. Commit on `main`.
