import type { CellValue, ColumnDef, ColumnType } from './types';

export function formatNumber(
  value: number | null | undefined,
  options?: { maximumFractionDigits?: number; compact?: boolean },
): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const abs = Math.abs(value);
  const maxFrac =
    options?.maximumFractionDigits ?? (Number.isInteger(value) ? 0 : abs < 10 ? 2 : 1);
  if (options?.compact && abs >= 10_000) {
    return new Intl.NumberFormat('en-US', {
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(value);
  }
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: maxFrac }).format(value);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatTime(iso: string | Date | null | undefined): string {
  if (!iso) return '—';
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function formatDateTime(iso: string | Date | null | undefined): string {
  if (!iso) return '—';
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(date.getTime())) return '—';
  return `${formatDate(date.toISOString())}, ${formatTime(date)}`;
}

export function formatCell(value: CellValue | undefined, columnType?: ColumnType): string {
  if (value === null || value === undefined || value === '') return '—';
  if (columnType === 'number' || typeof value === 'number') {
    return typeof value === 'number' ? formatNumber(value, { maximumFractionDigits: 2 }) : String(value);
  }
  if (columnType === 'boolean' || typeof value === 'boolean') {
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    return value === 'true' ? 'Yes' : value === 'false' ? 'No' : String(value);
  }
  return String(value);
}

export function isNumericColumn(column: ColumnDef | undefined): boolean {
  return column?.type === 'number';
}

export function sourceLabel(sourceType: string): string {
  switch (sourceType) {
    case 'SAMPLE':
      return 'Synthetic sample';
    case 'UPLOAD_CSV':
      return 'CSV upload';
    case 'UPLOAD_JSON':
      return 'JSON upload';
    default:
      return sourceType;
  }
}

export function chartTypeLabel(chartType: string): string {
  switch (chartType) {
    case 'BAR':
      return 'Bar';
    case 'LINE':
      return 'Line';
    case 'AREA':
      return 'Area';
    case 'PIE':
      return 'Pie';
    case 'KPI':
      return 'KPI';
    case 'TABLE':
      return 'Table';
    default:
      return chartType;
  }
}

export function pluralize(count: number, singular: string, plural?: string): string {
  return `${count} ${count === 1 ? singular : plural || `${singular}s`}`;
}
