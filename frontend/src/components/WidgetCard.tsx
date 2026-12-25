import {
  useEffect,
  useId,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DatasetSummary, Row, Widget, WidgetData, WidgetSeries } from '../types';
import { formatCell, formatNumber } from '../format';
import {
  IconAlert,
  IconArrowDown,
  IconArrowLeft,
  IconArrowRight,
  IconArrowUp,
  IconCopy,
  IconGrip,
  IconInfo,
  IconMaximize,
  IconMinus,
  IconMore,
  IconMove,
  IconPencil,
  IconPlus,
  IconTrash,
} from './Icons';
import { Skeleton } from './Ui';

export const CHART_PALETTE = ['#6A1B9A', '#F5C400', '#8429D1', '#1B0B38', '#B678F0', '#CFC7BC'];

const TOOLTIP_STYLE = {
  backgroundColor: '#FFFFFF',
  border: '1px solid #CFC7BC',
  borderRadius: 8,
  fontSize: 12,
  color: '#1B0B38',
  boxShadow: '0 8px 24px rgba(27,11,56,0.12)',
};

const AXIS_TICK = { fontSize: 11, fill: '#4B3668' };

function formatAxisTick(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (abs >= 10_000) return `${(value / 1_000).toFixed(0)}k`;
  if (Number.isInteger(value)) return value.toLocaleString('en-US');
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function tooltipFormatter(value: unknown, name: unknown): [string, string] {
  return [typeof value === 'number' ? formatNumber(value, { maximumFractionDigits: 2 }) : String(value ?? '—'), String(name ?? '')];
}

export interface WidgetCardProps {
  widget: Widget;
  data?: WidgetData | null;
  dataset?: DatasetSummary;
  loading?: boolean;
  fetchError?: string | null;
  onRetry?: () => void;
  editMode?: boolean;
  dragging?: boolean;
  onEdit?: () => void;
  onDuplicate?: () => void;
  onRemove?: () => void;
  onMove?: (dx: number, dy: number) => void;
  onResize?: (dw: number, dh: number) => void;
  onDragPointerDown?: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onResizePointerDown?: (event: ReactPointerEvent<HTMLButtonElement>) => void;
}

export function WidgetCard({
  widget,
  data,
  dataset,
  loading = false,
  fetchError = null,
  onRetry,
  editMode = false,
  dragging = false,
  onEdit,
  onDuplicate,
  onRemove,
  onMove,
  onResize,
  onDragPointerDown,
  onResizePointerDown,
}: WidgetCardProps) {
  const idBase = useId();
  const titleId = `${idBase}-title`;
  const [showTable, setShowTable] = useState(false);

  const controls = editMode && onMove && onResize;

  return (
    <article
      className={`widget-card ${dragging ? 'is-dragging' : ''} ${editMode ? 'edit-mode' : ''}`}
      aria-labelledby={titleId}
      data-widget-id={widget.id}
      data-chart-type={widget.chartType}
    >
      <header className="widget-header">
        {editMode && (
          <button
            type="button"
            className="drag-handle"
            aria-label={`Drag ${widget.title} to move`}
            title="Drag to move"
            onPointerDown={onDragPointerDown}
          >
            <IconGrip />
          </button>
        )}
        <h3 id={titleId} className="widget-title">
          {widget.title}
        </h3>
        <div className="widget-actions">
          {controls && <LayoutMenu title={widget.title} onMove={onMove} onResize={onResize} />}
          {(onEdit || onDuplicate || onRemove) && (
            <WidgetMenu title={widget.title} onEdit={onEdit} onDuplicate={onDuplicate} onRemove={onRemove} />
          )}
        </div>
      </header>

      <div className="widget-body">
        {loading ? (
          <WidgetSkeleton chartType={widget.chartType} />
        ) : fetchError ? (
          <div className="widget-error" role="alert">
            <IconAlert size={18} />
            <span>{fetchError}</span>
            {onRetry && (
              <button type="button" className="btn btn-secondary btn-xs" onClick={onRetry}>
                Retry
              </button>
            )}
          </div>
        ) : !data ? (
          <div className="widget-empty">
            <IconInfo size={18} />
            <span>No data returned for this widget.</span>
          </div>
        ) : data.error ? (
          <div className="widget-error" role="alert">
            <IconAlert size={18} />
            <span>{data.error}</span>
            {onEdit && (
              <button type="button" className="btn btn-secondary btn-xs" onClick={onEdit}>
                Edit widget
              </button>
            )}
          </div>
        ) : (
          <WidgetContent
            widget={widget}
            data={data}
            dataset={dataset}
            showTable={showTable}
            onToggleTable={() => setShowTable((value) => !value)}
            onEdit={onEdit}
          />
        )}
      </div>

      {editMode && onResizePointerDown && (
        <button
          type="button"
          className="resize-handle"
          aria-label={`Drag to resize ${widget.title}`}
          title="Drag to resize"
          onPointerDown={onResizePointerDown}
        >
          <IconMaximize size={14} />
        </button>
      )}
    </article>
  );
}

function useMenuDismiss(
  open: boolean,
  setOpen: (open: boolean) => void,
  wrapRef: RefObject<HTMLDivElement | null>,
  triggerRef: RefObject<HTMLButtonElement | null>,
  menuRef: RefObject<HTMLDivElement | null>,
) {
  useEffect(() => {
    if (!open) return;
    const onDocMouseDown = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onKeyDown);
    menuRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, setOpen, wrapRef, triggerRef, menuRef]);
}

function WidgetMenu({
  title,
  onEdit,
  onDuplicate,
  onRemove,
}: {
  title: string;
  onEdit?: () => void;
  onDuplicate?: () => void;
  onRemove?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useMenuDismiss(open, setOpen, wrapRef, triggerRef, menuRef);

  const act = (action: () => void) => {
    setOpen(false);
    triggerRef.current?.focus();
    action();
  };

  return (
    <div className="layout-menu-wrap" ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        className="icon-btn icon-btn-sm"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Widget actions for ${title}`}
        title="Widget actions"
        onClick={() => setOpen((value) => !value)}
      >
        <IconMore size={18} />
      </button>
      {open && (
        <div className="layout-menu" role="menu" ref={menuRef} aria-label={`Widget actions for ${title}`}>
          {onEdit && (
            <button type="button" role="menuitem" onClick={() => act(onEdit)}>
              <IconPencil size={15} /> Edit widget
            </button>
          )}
          {onDuplicate && (
            <button type="button" role="menuitem" onClick={() => act(onDuplicate)}>
              <IconCopy size={15} /> Duplicate widget
            </button>
          )}
          {onRemove && (
            <button type="button" role="menuitem" className="menu-danger" onClick={() => act(onRemove)}>
              <IconTrash size={15} /> Remove widget
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function LayoutMenu({
  title,
  onMove,
  onResize,
}: {
  title: string;
  onMove: (dx: number, dy: number) => void;
  onResize: (dw: number, dh: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useMenuDismiss(open, setOpen, wrapRef, buttonRef, menuRef);

  const act = (action: () => void) => {
    setOpen(false);
    buttonRef.current?.focus();
    action();
  };

  return (
    <div className="layout-menu-wrap" ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        className="icon-btn icon-btn-sm"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Layout options for ${title}`}
        title="Layout options"
        onClick={() => setOpen((value) => !value)}
      >
        <IconMove size={16} />
      </button>
      {open && (
        <div className="layout-menu" role="menu" ref={menuRef} aria-label={`Layout options for ${title}`}>
          <button type="button" role="menuitem" onClick={() => act(() => onMove(-1, 0))}>
            <IconArrowLeft size={15} /> Move left
          </button>
          <button type="button" role="menuitem" onClick={() => act(() => onMove(1, 0))}>
            <IconArrowRight size={15} /> Move right
          </button>
          <button type="button" role="menuitem" onClick={() => act(() => onMove(0, -1))}>
            <IconArrowUp size={15} /> Move up
          </button>
          <button type="button" role="menuitem" onClick={() => act(() => onMove(0, 1))}>
            <IconArrowDown size={15} /> Move down
          </button>
          <div className="layout-menu-sep" role="separator" />
          <button type="button" role="menuitem" onClick={() => act(() => onResize(1, 0))}>
            <IconPlus size={15} /> Widen
          </button>
          <button type="button" role="menuitem" onClick={() => act(() => onResize(-1, 0))}>
            <IconMinus size={15} /> Narrower
          </button>
          <button type="button" role="menuitem" onClick={() => act(() => onResize(0, 1))}>
            <IconPlus size={15} /> Taller
          </button>
          <button type="button" role="menuitem" onClick={() => act(() => onResize(0, -1))}>
            <IconMinus size={15} /> Shorter
          </button>
        </div>
      )}
    </div>
  );
}

function WidgetSkeleton({ chartType }: { chartType: string }) {
  if (chartType === 'KPI') {
    return (
      <div className="widget-skeleton" role="status" aria-busy="true" aria-label="Loading widget data">
        <Skeleton width="45%" height={12} />
        <Skeleton width="65%" height={34} />
        <Skeleton width="35%" height={12} />
      </div>
    );
  }
  if (chartType === 'TABLE') {
    return (
      <div className="widget-skeleton" role="status" aria-busy="true" aria-label="Loading widget data">
        {[0, 1, 2, 3, 4].map((row) => (
          <Skeleton key={row} height={20} />
        ))}
      </div>
    );
  }
  return (
    <div className="widget-skeleton" role="status" aria-busy="true" aria-label="Loading widget data">
      <div className="skeleton-chart-bars">
        {[38, 62, 48, 80, 56, 70].map((height, index) => (
          <Skeleton key={index} height={height} width="12%" />
        ))}
      </div>
    </div>
  );
}

function WidgetEmpty({ message, onEdit }: { message: string; onEdit?: () => void }) {
  return (
    <div className="widget-empty">
      <IconInfo size={20} />
      <span>{message}</span>
      {onEdit && (
        <button type="button" className="btn btn-secondary btn-xs" onClick={onEdit}>
          Edit widget
        </button>
      )}
    </div>
  );
}

function WidgetContent({
  widget,
  data,
  dataset,
  showTable,
  onToggleTable,
  onEdit,
}: {
  widget: Widget;
  data: WidgetData;
  dataset?: DatasetSummary;
  showTable: boolean;
  onToggleTable: () => void;
  onEdit?: () => void;
}) {
  if (widget.chartType === 'KPI') {
    return <KpiContent widget={widget} data={data} dataset={dataset} />;
  }
  if (widget.chartType === 'TABLE') {
    return <TableContent data={data} dataset={dataset} onEdit={onEdit} />;
  }
  return (
    <ChartContent
      widget={widget}
      data={data}
      dataset={dataset}
      showTable={showTable}
      onToggleTable={onToggleTable}
      onEdit={onEdit}
    />
  );
}

function KpiContent({ widget, data, dataset }: { widget: Widget; data: WidgetData; dataset?: DatasetSummary }) {
  const value = data.kpi?.value ?? null;
  const label = data.kpi?.label || widget.config.metrics?.[0]?.label || 'Value';
  const isEmpty = value === null || value === undefined;
  return (
    <div className="kpi-widget">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value" data-testid="kpi-value">
        {formatNumber(value, { compact: Math.abs(value ?? 0) >= 1_000_000 })}
      </div>
      <div className="kpi-footer">
        <span className="kpi-chip">{isEmpty ? 'No rows' : 'Aggregate'}</span>
        {dataset && <span className="kpi-dataset" title={dataset.name}>{dataset.name}</span>}
      </div>
    </div>
  );
}

function TableContent({ data, dataset, onEdit }: { data: WidgetData; dataset?: DatasetSummary; onEdit?: () => void }) {
  const columns = data.columns || [];
  const rows = data.rows || [];
  if (rows.length === 0 || columns.length === 0) {
    return <WidgetEmpty message="No rows match this widget's filters." onEdit={onEdit} />;
  }
  const typeFor = (column: string) => dataset?.columns.find((item) => item.name === column)?.type;
  return (
    <div className="table-widget">
      <div className="table-scroll">
        <table className="data-table compact">
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column} scope="col" className={typeFor(column) === 'number' ? 'num' : ''}>
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row: Row, rowIndex) => (
              <tr key={rowIndex}>
                {columns.map((column) => {
                  const value = row[column] ?? null;
                  const numeric = typeof value === 'number' || typeFor(column) === 'number';
                  return (
                    <td key={column} className={numeric ? 'num mono' : ''}>
                      {formatCell(value, typeFor(column))}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="table-widget-footer">
        Showing {formatNumber(rows.length)} of {formatNumber(data.totalRows ?? rows.length)} rows
      </div>
    </div>
  );
}

function ChartContent({
  widget,
  data,
  dataset,
  showTable,
  onToggleTable,
  onEdit,
}: {
  widget: Widget;
  data: WidgetData;
  dataset?: DatasetSummary;
  showTable: boolean;
  onToggleTable: () => void;
  onEdit?: () => void;
}) {
  const labels = data.labels || [];
  const series = data.series || [];
  const hasData = labels.length > 0 && series.length > 0 && series.some((item) => item.values.length > 0);

  if (!hasData) {
    return <WidgetEmpty message="No data for this selection." onEdit={onEdit} />;
  }

  const chartRows = labels.map((label, index) => {
    const row: Record<string, string | number | null> = { label };
    series.forEach((item) => {
      row[item.key] = item.values[index] ?? null;
    });
    return row;
  });

  return (
    <div className="chart-widget">
      <div className="chart-toolbar">
        <span className="chart-meta">{dataset ? dataset.name : widget.chartType}</span>
        <button
          type="button"
          className="btn btn-ghost btn-xs"
          onClick={onToggleTable}
          aria-pressed={showTable}
        >
          {showTable ? 'View as chart' : 'View as table'}
        </button>
      </div>
      <div className="chart-area">
        {showTable ? (
          <ChartDataTable labels={labels} series={series} />
        ) : widget.chartType === 'PIE' ? (
          <PieVisual labels={labels} series={series} />
        ) : widget.chartType === 'BAR' ? (
          <BarVisual rows={chartRows} series={series} />
        ) : widget.chartType === 'AREA' ? (
          <AreaVisual rows={chartRows} series={series} />
        ) : (
          <LineVisual rows={chartRows} series={series} />
        )}
      </div>
    </div>
  );
}

function BarVisual({ rows, series }: { rows: Record<string, string | number | null>[]; series: WidgetSeries[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 18, bottom: 4, left: 4 }} barCategoryGap="22%">
        <CartesianGrid stroke="#E4DFD4" strokeDasharray="3 3" horizontal={false} />
        <XAxis type="number" tick={AXIS_TICK} axisLine={false} tickLine={false} tickFormatter={(value) => formatAxisTick(Number(value))} />
        <YAxis type="category" dataKey="label" width={92} tick={AXIS_TICK} axisLine={false} tickLine={false} />
        <Tooltip contentStyle={TOOLTIP_STYLE} formatter={tooltipFormatter} cursor={{ fill: 'rgba(106,27,154,0.06)' }} />
        {series.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
        {series.map((item, index) => (
          <Bar
            key={item.key}
            dataKey={item.key}
            name={item.name}
            fill={CHART_PALETTE[index % CHART_PALETTE.length]}
            radius={[0, 4, 4, 0]}
            maxBarSize={28}
            isAnimationActive={false}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

function LineVisual({ rows, series }: { rows: Record<string, string | number | null>[]; series: WidgetSeries[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={rows} margin={{ top: 8, right: 18, bottom: 4, left: 0 }}>
        <CartesianGrid stroke="#E4DFD4" strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="label" tick={AXIS_TICK} axisLine={{ stroke: '#E4DFD4' }} tickLine={false} interval="preserveStartEnd" />
        <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} width={46} tickFormatter={(value) => formatAxisTick(Number(value))} />
        <Tooltip contentStyle={TOOLTIP_STYLE} formatter={tooltipFormatter} />
        {series.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
        {series.map((item, index) => (
          <Line
            key={item.key}
            type="monotone"
            dataKey={item.key}
            name={item.name}
            stroke={CHART_PALETTE[index % CHART_PALETTE.length]}
            strokeWidth={2.5}
            dot={{ r: 3, strokeWidth: 0, fill: CHART_PALETTE[index % CHART_PALETTE.length] }}
            activeDot={{ r: 5 }}
            connectNulls
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

function AreaVisual({ rows, series }: { rows: Record<string, string | number | null>[]; series: WidgetSeries[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={rows} margin={{ top: 8, right: 18, bottom: 4, left: 0 }}>
        <CartesianGrid stroke="#E4DFD4" strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="label" tick={AXIS_TICK} axisLine={{ stroke: '#E4DFD4' }} tickLine={false} interval="preserveStartEnd" />
        <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} width={46} tickFormatter={(value) => formatAxisTick(Number(value))} />
        <Tooltip contentStyle={TOOLTIP_STYLE} formatter={tooltipFormatter} />
        {series.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
        {series.map((item, index) => {
          const color = CHART_PALETTE[index % CHART_PALETTE.length];
          return (
            <Area
              key={item.key}
              type="monotone"
              dataKey={item.key}
              name={item.name}
              stroke={color}
              fill={color}
              fillOpacity={0.16}
              strokeWidth={2.5}
              connectNulls
              isAnimationActive={false}
            />
          );
        })}
      </AreaChart>
    </ResponsiveContainer>
  );
}

function PieVisual({ labels, series }: { labels: string[]; series: WidgetSeries[] }) {
  const first = series[0];
  const slices = labels.map((label, index) => ({
    name: label,
    value: Math.max(0, first.values[index] ?? 0),
    raw: first.values[index] ?? 0,
  }));
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  return (
    <div className="pie-widget">
      <div className="pie-chart">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Tooltip contentStyle={TOOLTIP_STYLE} formatter={tooltipFormatter} />
            <Pie
              data={slices}
              dataKey="value"
              nameKey="name"
              innerRadius="46%"
              outerRadius="78%"
              paddingAngle={2}
              stroke="#FFFFFF"
              strokeWidth={1}
              isAnimationActive={false}
            >
              {slices.map((slice, index) => (
                <Cell key={slice.name} fill={CHART_PALETTE[index % CHART_PALETTE.length]} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="pie-legend" aria-label={`${first.name} legend`}>
        {slices.slice(0, 6).map((slice, index) => (
          <li key={slice.name}>
            <span
              className="legend-dot"
              style={{ background: CHART_PALETTE[index % CHART_PALETTE.length] }}
              aria-hidden="true"
            />
            <span className="legend-name">{slice.name}</span>
            <span className="legend-value mono">
              {formatNumber(slice.raw)} ({total > 0 ? Math.round((slice.value / total) * 100) : 0}%)
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ChartDataTable({ labels, series }: { labels: string[]; series: WidgetSeries[] }) {
  return (
    <div className="table-scroll chart-data-table">
      <table className="data-table compact">
        <caption className="sr-only">Chart data values</caption>
        <thead>
          <tr>
            <th scope="col">Label</th>
            {series.map((item) => (
              <th key={item.key} scope="col" className="num">
                {item.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {labels.map((label, index) => (
            <tr key={`${label}-${index}`}>
              <th scope="row">{label}</th>
              {series.map((item) => (
                <td key={item.key} className="num mono">
                  {formatNumber(item.values[index] ?? null, { maximumFractionDigits: 2 })}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
