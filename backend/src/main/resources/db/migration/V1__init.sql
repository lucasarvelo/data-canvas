-- Data Canvas schema
-- Synthetic/demo data lives in the same tables as uploaded datasets; the app labels
-- SAMPLE datasets clearly and never stores real client data in the seeded rows.

CREATE TABLE datasets (
    id                UUID PRIMARY KEY,
    name              VARCHAR(120) NOT NULL,
    description       TEXT,
    source_type       VARCHAR(20) NOT NULL CHECK (source_type IN ('SAMPLE', 'UPLOAD_CSV', 'UPLOAD_JSON')),
    original_filename VARCHAR(255),
    row_count         INTEGER NOT NULL DEFAULT 0,
    columns_json      JSONB NOT NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE dataset_rows (
    dataset_id UUID NOT NULL REFERENCES datasets (id) ON DELETE CASCADE,
    row_index  INTEGER NOT NULL,
    data       JSONB NOT NULL,
    PRIMARY KEY (dataset_id, row_index)
);

-- The composite primary key already indexes (dataset_id, row_index), which serves
-- both paged reads and search scoped to a single dataset.

CREATE TABLE dashboards (
    id          UUID PRIMARY KEY,
    name        VARCHAR(120) NOT NULL,
    description TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE widgets (
    id           UUID PRIMARY KEY,
    dashboard_id UUID NOT NULL REFERENCES dashboards (id) ON DELETE CASCADE,
    title        VARCHAR(80) NOT NULL,
    dataset_id   UUID NOT NULL REFERENCES datasets (id) ON DELETE RESTRICT,
    chart_type   VARCHAR(10) NOT NULL CHECK (chart_type IN ('BAR', 'LINE', 'AREA', 'PIE', 'KPI', 'TABLE')),
    config       JSONB NOT NULL,
    layout       JSONB NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_widgets_dashboard_id ON widgets (dashboard_id);
CREATE INDEX idx_widgets_dataset_id ON widgets (dataset_id);
