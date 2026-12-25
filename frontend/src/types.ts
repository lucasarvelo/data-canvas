export type ColumnType = 'string' | 'number' | 'boolean' | 'date';

export interface ColumnDef {
  name: string;
  type: ColumnType;
  nullable: boolean;
}

export type SourceType = 'SAMPLE' | 'UPLOAD_CSV' | 'UPLOAD_JSON';

export interface DatasetSummary {
  id: string;
  name: string;
  description: string | null;
  sourceType: SourceType;
  originalFilename: string | null;
  rowCount: number;
  columnCount: number;
  columns: ColumnDef[];
  usedByWidgetCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface DatasetDetail extends DatasetSummary {
  preview: Row[];
}

export type CellValue = string | number | boolean | null;
export type Row = Record<string, CellValue>;

export interface RowsPage {
  datasetId: string;
  columns: string[];
  rows: Row[];
  total: number;
  page: number;
  size: number;
  search: string;
}

export type ChartType = 'BAR' | 'LINE' | 'AREA' | 'PIE' | 'KPI' | 'TABLE';
export type Aggregation = 'count' | 'sum' | 'avg' | 'min' | 'max';
export type FilterOperator = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains';

export interface WidgetMetric {
  key: string;
  label: string;
  column?: string;
  aggregation: Aggregation;
}

export interface WidgetFilter {
  column: string;
  operator: FilterOperator;
  value: string | number | boolean;
}

export interface WidgetConfig {
  dimension?: string;
  metrics?: WidgetMetric[];
  filters?: WidgetFilter[];
  sort?: { by: string; direction: 'asc' | 'desc' };
  limit?: number;
  tableColumns?: string[];
}

export interface WidgetLayout {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Widget {
  id: string;
  dashboardId: string;
  title: string;
  datasetId: string;
  chartType: ChartType;
  config: WidgetConfig;
  layout: WidgetLayout;
  createdAt: string;
  updatedAt: string;
}

export interface DashboardSummary {
  id: string;
  name: string;
  description: string | null;
  widgetCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface DashboardDetail {
  id: string;
  name: string;
  description: string | null;
  widgets: Widget[];
  datasets: DatasetSummary[];
  createdAt: string;
  updatedAt: string;
}

export interface WidgetSeries {
  key: string;
  name: string;
  values: (number | null)[];
}

export interface WidgetData {
  widgetId: string;
  chartType: ChartType;
  labels?: string[];
  series?: WidgetSeries[];
  kpi?: { value: number | null; label?: string };
  columns?: string[];
  rows?: Row[];
  totalRows?: number;
  error?: string;
}

export interface DashboardData {
  dashboardId: string;
  widgets: WidgetData[];
}

export interface WidgetInput {
  title: string;
  datasetId: string;
  chartType: ChartType;
  config: WidgetConfig;
  layout?: WidgetLayout;
}

export interface ApiErrorBody {
  error: string;
  message: string;
  fieldErrors?: Record<string, string>;
  widgetCount?: number;
}
