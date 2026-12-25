# Synthetic sample datasets

These CSV files are bundled with Data Canvas as **clearly labeled synthetic sample data**. They are
deterministic, generated values for demo purposes only. They are **not** official statistics, real client data,
or production reference data.

| File | Rows | Columns | Notes |
| --- | --- | --- | --- |
| `territory-sample.csv` | 63 | `province`, `municipality`, `population`, `companies`, `fuel_stations`, `avg_diesel`, `avg_petrol`, `opportunity_score` | Spanish provinces and towns with illustrative indicators. |
| `regional-sales-2025.csv` | 60 | `quarter`, `region`, `rep`, `product`, `revenue`, `deals`, `target` | Synthetic 2025 regional sales across five regions, four quarters and three products. |
| `support-operations.csv` | 96 | `week`, `channel`, `priority`, `tickets`, `resolved`, `avg_response_hours`, `csat` | Synthetic weekly support queue metrics by channel and priority. |

The backend packages these files on the classpath under `samples/` (see `backend/pom.xml`) and
`SampleDataSeeder` parses them through the same ingestion pipeline as user uploads (type inference,
trimming, null handling) when the datasets table is empty. Seeding is idempotent and can be disabled with
`SEED_ENABLED=false`.

When you upload your own CSV/JSON in the demo, it is stored in the same shared demo database and labeled as
an upload (`CSV upload` / `JSON upload`), separate from these `Synthetic sample` datasets.
