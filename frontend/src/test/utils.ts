import { vi } from 'vitest';
import type { ColumnDef, DashboardDetail, DatasetSummary, Widget, WidgetData } from '../types';

export function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => (body === undefined ? '' : JSON.stringify(body)),
  } as unknown as Response;
}

export const fixtureColumns: ColumnDef[] = [
  { name: 'region', type: 'string', nullable: false },
  { name: 'revenue', type: 'number', nullable: false },
  { name: 'active', type: 'boolean', nullable: false },
  { name: 'joined', type: 'date', nullable: false },
];

export function makeDataset(overrides: Partial<DatasetSummary> = {}): DatasetSummary {
  return {
    id: 'ds1',
    name: 'Regional Sales (synthetic)',
    description: 'Synthetic sales sample for tests.',
    sourceType: 'SAMPLE',
    originalFilename: 'regional-sales.csv',
    rowCount: 5,
    columnCount: fixtureColumns.length,
    columns: fixtureColumns,
    usedByWidgetCount: 0,
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-20T10:00:00Z',
    ...overrides,
  };
}

export const kpiWidget: Widget = {
  id: 'w1',
  dashboardId: 'dash1',
  title: 'Total revenue',
  datasetId: 'ds1',
  chartType: 'KPI',
  config: {
    metrics: [{ key: 'total', label: 'Total revenue', column: 'revenue', aggregation: 'sum' }],
  },
  layout: { x: 0, y: 0, w: 3, h: 2 },
  createdAt: '2026-12-20T10:00:00Z',
  updatedAt: '2026-12-20T10:00:00Z',
};

export const barWidget: Widget = {
  id: 'w2',
  dashboardId: 'dash1',
  title: 'Revenue by region',
  datasetId: 'ds1',
  chartType: 'BAR',
  config: {
    dimension: 'region',
    metrics: [{ key: 'revenue', label: 'Revenue', column: 'revenue', aggregation: 'sum' }],
    sort: { by: 'revenue', direction: 'desc' },
    limit: 10,
  },
  layout: { x: 6, y: 0, w: 6, h: 4 },
  createdAt: '2026-12-20T10:00:00Z',
  updatedAt: '2026-12-20T10:00:00Z',
};

export const tableWidget: Widget = {
  id: 'w3',
  dashboardId: 'dash1',
  title: 'Top rows',
  datasetId: 'ds1',
  chartType: 'TABLE',
  config: {
    tableColumns: ['region', 'revenue', 'active'],
    limit: 25,
  },
  layout: { x: 0, y: 4, w: 12, h: 5 },
  createdAt: '2026-12-20T10:00:00Z',
  updatedAt: '2026-12-20T10:00:00Z',
};

export const widgetData: Record<string, WidgetData> = {
  w1: {
    widgetId: 'w1',
    chartType: 'KPI',
    kpi: { value: 675, label: 'Total revenue' },
  },
  w2: {
    widgetId: 'w2',
    chartType: 'BAR',
    labels: ['Este', 'Sur', 'Norte'],
    series: [{ key: 'revenue', name: 'Revenue', values: [300, 225, 150] }],
  },
  w3: {
    widgetId: 'w3',
    chartType: 'TABLE',
    columns: ['region', 'revenue', 'active'],
    rows: [
      { region: 'Este', revenue: 300, active: true },
      { region: 'Sur', revenue: 225, active: false },
    ],
    totalRows: 5,
  },
};

export function makeDashboard(overrides: Partial<DashboardDetail> = {}): DashboardDetail {
  return {
    id: 'dash1',
    name: 'Sales Performance',
    description: 'Synthetic sales demo dashboard.',
    widgets: [kpiWidget, barWidget, tableWidget],
    datasets: [makeDataset({ usedByWidgetCount: 3 })],
    createdAt: '2026-12-20T10:00:00Z',
    updatedAt: '2026-12-20T10:00:00Z',
    ...overrides,
  };
}

export type RouteHandler = (url: string, init?: RequestInit) => Response | Promise<Response> | undefined;

export function mockFetch(handler: RouteHandler) {
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const result = await handler(url, init);
    if (result) return result;
    return jsonResponse({ error: 'not_found', message: `No mock for ${init?.method || 'GET'} ${url}` }, 404);
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}
