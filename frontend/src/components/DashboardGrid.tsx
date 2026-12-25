import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { DatasetSummary, Widget, WidgetData, WidgetLayout } from '../types';
import { WidgetCard } from './WidgetCard';

export const GRID_COLUMNS = 12;
export const GRID_ROW_HEIGHT = 56;
export const GRID_GAP = 16;
export const MIN_WIDGET_WIDTH = 3;
export const MAX_WIDGET_HEIGHT = 12;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function canPlace(candidate: WidgetLayout, others: WidgetLayout[]): boolean {
  if (candidate.x < 0 || candidate.y < 0) return false;
  if (candidate.w < MIN_WIDGET_WIDTH || candidate.w > GRID_COLUMNS) return false;
  if (candidate.h < 1 || candidate.h > MAX_WIDGET_HEIGHT) return false;
  if (candidate.x + candidate.w > GRID_COLUMNS) return false;
  for (const other of others) {
    const separate =
      candidate.x + candidate.w <= other.x ||
      other.x + other.w <= candidate.x ||
      candidate.y + candidate.h <= other.y ||
      other.y + other.h <= candidate.y;
    if (!separate) return false;
  }
  return true;
}

export interface DashboardGridProps {
  widgets: Widget[];
  layout: Record<string, WidgetLayout>;
  dataById: Record<string, WidgetData>;
  datasetsById: Record<string, DatasetSummary>;
  dataLoading: boolean;
  dataError: string | null;
  editMode: boolean;
  onRetryData: () => void;
  onEditWidget: (widget: Widget) => void;
  onDuplicateWidget: (widget: Widget) => void;
  onRemoveWidget: (widget: Widget) => void;
  onMoveWidget: (id: string, dx: number, dy: number) => void;
  onResizeWidget: (id: string, dx: number, dy: number) => void;
  onLayoutChange: (id: string, next: WidgetLayout) => void;
}

export function DashboardGrid({
  widgets,
  layout,
  dataById,
  datasetsById,
  dataLoading,
  dataError,
  editMode,
  onRetryData,
  onEditWidget,
  onDuplicateWidget,
  onRemoveWidget,
  onMoveWidget,
  onResizeWidget,
  onLayoutChange,
}: DashboardGridProps) {
  const gridRef = useRef<HTMLDivElement>(null);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const widgetsRef = useRef(widgets);
  widgetsRef.current = widgets;
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
    };
  }, []);

  const othersFor = (id: string): WidgetLayout[] => {
    const currentLayout = layoutRef.current;
    return widgetsRef.current
      .filter((widget) => widget.id !== id)
      .map((widget) => currentLayout[widget.id])
      .filter((item): item is WidgetLayout => Boolean(item));
  };

  const startInteraction = (
    event: ReactPointerEvent<HTMLButtonElement>,
    widgetId: string,
    mode: 'move' | 'resize',
  ) => {
    if (!editMode) return;
    event.preventDefault();
    event.stopPropagation();
    const grid = gridRef.current;
    const startLayout = layoutRef.current[widgetId];
    if (!grid || !startLayout) return;

    const rect = grid.getBoundingClientRect();
    const columnWidth = rect.width > 0 ? (rect.width - GRID_GAP * (GRID_COLUMNS - 1)) / GRID_COLUMNS : 72;
    const colStep = Math.max(columnWidth + GRID_GAP, 8);
    const rowStep = GRID_ROW_HEIGHT + GRID_GAP;

    const startX = event.clientX;
    const startY = event.clientY;
    setDraggingId(widgetId);

    const handleMove = (moveEvent: PointerEvent) => {
      const deltaCols = Math.round((moveEvent.clientX - startX) / colStep);
      const deltaRows = Math.round((moveEvent.clientY - startY) / rowStep);
      let candidate: WidgetLayout;
      if (mode === 'move') {
        candidate = {
          x: clamp(startLayout.x + deltaCols, 0, GRID_COLUMNS - startLayout.w),
          y: Math.max(0, startLayout.y + deltaRows),
          w: startLayout.w,
          h: startLayout.h,
        };
      } else {
        candidate = {
          x: startLayout.x,
          y: startLayout.y,
          w: clamp(startLayout.w + deltaCols, MIN_WIDGET_WIDTH, GRID_COLUMNS - startLayout.x),
          h: clamp(startLayout.h + deltaRows, 2, MAX_WIDGET_HEIGHT),
        };
      }
      if (!canPlace(candidate, othersFor(widgetId))) return;
      const current = layoutRef.current[widgetId];
      if (
        !current ||
        current.x !== candidate.x ||
        current.y !== candidate.y ||
        current.w !== candidate.w ||
        current.h !== candidate.h
      ) {
        layoutRef.current = { ...layoutRef.current, [widgetId]: candidate };
        onLayoutChange(widgetId, candidate);
      }
    };

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      cleanupRef.current = null;
      setDraggingId(null);
    };

    cleanupRef.current?.();
    cleanupRef.current = handleUp;
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
  };

  const ordered = [...widgets].sort((a, b) => {
    const la = layout[a.id] || a.layout;
    const lb = layout[b.id] || b.layout;
    return la.y - lb.y || la.x - lb.x || a.title.localeCompare(b.title);
  });

  return (
    <div className="widget-grid" ref={gridRef} data-testid="widget-grid">
      {ordered.map((widget) => {
        const itemLayout = layout[widget.id] || widget.layout;
        const data = dataById[widget.id];
        return (
          <div
            key={widget.id}
            className={`widget-shell ${editMode ? 'edit-mode' : ''} ${draggingId === widget.id ? 'is-dragging' : ''}`}
            data-chart-type={widget.chartType}
            data-widget-id={widget.id}
            style={{
              gridColumn: `${itemLayout.x + 1} / span ${itemLayout.w}`,
              gridRow: `${itemLayout.y + 1} / span ${itemLayout.h}`,
            }}
          >
            <WidgetCard
              widget={widget}
              data={data}
              dataset={datasetsById[widget.datasetId]}
              loading={dataLoading && !data}
              fetchError={dataError && !data ? dataError : null}
              onRetry={onRetryData}
              editMode={editMode}
              dragging={draggingId === widget.id}
              onEdit={() => onEditWidget(widget)}
              onDuplicate={() => onDuplicateWidget(widget)}
              onRemove={() => onRemoveWidget(widget)}
              onMove={(dx, dy) => onMoveWidget(widget.id, dx, dy)}
              onResize={(dx, dy) => onResizeWidget(widget.id, dx, dy)}
              onDragPointerDown={(event) => startInteraction(event, widget.id, 'move')}
              onResizePointerDown={(event) => startInteraction(event, widget.id, 'resize')}
            />
          </div>
        );
      })}
    </div>
  );
}
