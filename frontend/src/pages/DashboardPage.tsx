import { useCallback, useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiError, api } from '../api';
import { DashboardGrid, canPlace } from '../components/DashboardGrid';
import {
  IconAlert,
  IconArrowLeft,
  IconBarChart,
  IconCheck,
  IconPencil,
  IconPlus,
  IconRefresh,
} from '../components/Icons';
import { ConfirmDialog, Modal } from '../components/Modal';
import { useNavGuard } from '../components/Layout';
import { useToast } from '../components/Toast';
import { EmptyState, ErrorBanner, Pill, Skeleton, Spinner } from '../components/Ui';
import { WidgetBuilderModal } from '../components/WidgetBuilderModal';
import { formatDate, formatTime, pluralize } from '../format';
import type {
  DashboardDetail,
  DatasetSummary,
  Widget,
  WidgetData,
  WidgetInput,
  WidgetLayout,
} from '../types';

function layoutsFrom(dashboard: DashboardDetail): Record<string, WidgetLayout> {
  const map: Record<string, WidgetLayout> = {};
  dashboard.widgets.forEach((widget) => {
    map[widget.id] = { ...widget.layout };
  });
  return map;
}

function RenameDashboardModal({
  open,
  dashboard,
  onClose,
  onUpdated,
}: {
  open: boolean;
  dashboard: DashboardDetail;
  onClose: () => void;
  onUpdated: (detail: DashboardDetail) => void;
}) {
  const fieldId = useId();
  const [name, setName] = useState(dashboard.name);
  const [description, setDescription] = useState(dashboard.description || '');
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [serverError, setServerError] = useState<string | null>(null);
  const [serverFields, setServerFields] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setName(dashboard.name);
      setDescription(dashboard.description || '');
      setTouched(new Set());
      setServerError(null);
      setServerFields({});
      setSubmitting(false);
    }
  }, [open, dashboard]);

  const nameError = !name.trim()
    ? 'Dashboard name is required.'
    : name.trim().length > 80
      ? 'Name must be 80 characters or fewer.'
      : '';
  const descriptionError = description.trim().length > 400 ? 'Description must be 400 characters or fewer.' : '';
  const errors: Record<string, string> = {};
  if (nameError) errors.name = serverFields.name || nameError;
  if (descriptionError) errors.description = descriptionError;

  const showError = (field: string): string | undefined => {
    if (serverFields[field]) return serverFields[field];
    if (errors[field] && (touched.has(field) || touched.has('all'))) return errors[field];
    return undefined;
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (errors.name || errors.description || submitting) {
      setTouched(new Set(['name', 'description', 'all']));
      return;
    }
    setSubmitting(true);
    setServerError(null);
    try {
      const updated = await api.updateDashboard(dashboard.id, {
        name: name.trim(),
        description: description.trim() || undefined,
      });
      onUpdated(updated);
      onClose();
    } catch (error) {
      if (error instanceof ApiError) {
        if (Object.keys(error.fieldErrors).length > 0) setServerFields(error.fieldErrors);
        else setServerError(error.message);
      } else {
        setServerError('Could not save the dashboard. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Rename dashboard"
      size="sm"
      busy={submitting}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </button>
          <button type="submit" form={`${fieldId}-form`} className="btn btn-primary" disabled={submitting}>
            {submitting && <Spinner size={14} />}
            Save changes
          </button>
        </>
      }
    >
      {serverError && (
        <div className="banner banner-error" role="alert">
          <IconAlert size={18} />
          <div className="banner-content">
            <strong>Could not update dashboard</strong>
            <span>{serverError}</span>
          </div>
        </div>
      )}
      <form id={`${fieldId}-form`} className="form-stack" onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label htmlFor={`${fieldId}-name`}>
            Dashboard name <span className="required" aria-hidden="true">*</span>
          </label>
          <input
            id={`${fieldId}-name`}
            type="text"
            value={name}
            maxLength={80}
            aria-required="true"
            aria-invalid={showError('name') ? 'true' : undefined}
            onChange={(event) => setName(event.target.value)}
            onBlur={() => setTouched((previous) => new Set(previous).add('name'))}
          />
          {showError('name') && (
            <p className="field-error" role="alert">
              <IconAlert size={13} /> {showError('name')}
            </p>
          )}
        </div>
        <div className="field">
          <label htmlFor={`${fieldId}-description`}>Description (optional)</label>
          <textarea
            id={`${fieldId}-description`}
            rows={3}
            value={description}
            maxLength={400}
            aria-invalid={showError('description') ? 'true' : undefined}
            onChange={(event) => setDescription(event.target.value)}
            onBlur={() => setTouched((previous) => new Set(previous).add('description'))}
          />
          {showError('description') && (
            <p className="field-error" role="alert">
              <IconAlert size={13} /> {showError('description')}
            </p>
          )}
        </div>
      </form>
    </Modal>
  );
}

export function DashboardPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { notify } = useToast();
  const { setGuard } = useNavGuard();

  const [dashboard, setDashboard] = useState<DashboardDetail | null>(null);
  const [dashLoading, setDashLoading] = useState(true);
  const [dashError, setDashError] = useState<string | null>(null);

  const [dataById, setDataById] = useState<Record<string, WidgetData>>({});
  const [dataLoading, setDataLoading] = useState(true);
  const [dataError, setDataError] = useState<string | null>(null);
  const [lastRefreshed, setLastRefreshed] = useState<Date | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [editMode, setEditMode] = useState(false);
  const [draft, setDraft] = useState<Record<string, WidgetLayout>>({});
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);

  const [builderOpen, setBuilderOpen] = useState(false);
  const [editingWidget, setEditingWidget] = useState<Widget | null>(null);
  const [removeTarget, setRemoveTarget] = useState<Widget | null>(null);
  const [removing, setRemoving] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [pendingPath, setPendingPath] = useState<string | null>(null);

  const fetchDashboard = useCallback(
    async (options?: { soft?: boolean }) => {
      const soft = Boolean(options?.soft);
      if (!soft) setDashLoading(true);
      setDashError(null);
      try {
        const detail = await api.getDashboard(id);
        setDashboard(detail);
        setDraft((previous) => {
          if (!soft) return layoutsFrom(detail);
          const merged: Record<string, WidgetLayout> = {};
          detail.widgets.forEach((widget) => {
            merged[widget.id] = previous[widget.id] ?? { ...widget.layout };
          });
          return merged;
        });
        if (!soft) {
          setSavedAt(new Date(detail.updatedAt));
        }
      } catch (err) {
        setDashError(err instanceof ApiError ? err.message : 'Could not load this dashboard.');
      } finally {
        if (!soft) setDashLoading(false);
      }
    },
    [id],
  );

  const fetchData = useCallback(
    async (options?: { silent?: boolean }) => {
      const silent = Boolean(options?.silent);
      if (!silent) setDataLoading(true);
      setDataError(null);
      try {
        const result = await api.getDashboardData(id);
        const map: Record<string, WidgetData> = {};
        result.widgets.forEach((widgetData) => {
          map[widgetData.widgetId] = widgetData;
        });
        setDataById(map);
        setLastRefreshed(new Date());
      } catch (err) {
        setDataError(err instanceof ApiError ? err.message : 'Could not compute widget data.');
      } finally {
        if (!silent) setDataLoading(false);
      }
    },
    [id],
  );

  useEffect(() => {
    setDashboard(null);
    setDataById({});
    setDashError(null);
    setDataError(null);
    setEditMode(false);
    setDraft({});
    setSavedAt(null);
    setLastRefreshed(null);
    setBuilderOpen(false);
    setEditingWidget(null);
    setRemoveTarget(null);
    setRenameOpen(false);
    setLeaveOpen(false);
    setPendingPath(null);
    void fetchDashboard();
    void fetchData();
  }, [id, fetchDashboard, fetchData]);

  const effectiveLayout = useMemo(() => {
    const map: Record<string, WidgetLayout> = {};
    if (!dashboard) return map;
    dashboard.widgets.forEach((widget) => {
      map[widget.id] = editMode ? draft[widget.id] ?? widget.layout : widget.layout;
    });
    return map;
  }, [dashboard, draft, editMode]);

  const isDirty = useMemo(() => {
    if (!dashboard || !editMode) return false;
    return dashboard.widgets.some((widget) => {
      const current = draft[widget.id];
      if (!current) return false;
      return (
        current.x !== widget.layout.x ||
        current.y !== widget.layout.y ||
        current.w !== widget.layout.w ||
        current.h !== widget.layout.h
      );
    });
  }, [dashboard, draft, editMode]);

  useEffect(() => {
    setGuard((nextPath: string) => {
      if (!isDirty || saving) return true;
      setPendingPath(nextPath);
      setLeaveOpen(true);
      return false;
    });
    return () => setGuard(null);
  }, [isDirty, saving, setGuard]);

  useEffect(() => {
    if (!isDirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isDirty]);

  const resetDraft = useCallback(() => {
    if (!dashboard) return;
    setDraft(layoutsFrom(dashboard));
  }, [dashboard]);

  const toggleEditMode = () => {
    if (editMode) {
      if (isDirty) {
        setPendingPath(null);
        setLeaveOpen(true);
        return;
      }
      resetDraft();
      setEditMode(false);
    } else {
      resetDraft();
      setEditMode(true);
    }
  };

  const handleLeaveConfirm = () => {
    setLeaveOpen(false);
    const target = pendingPath;
    setPendingPath(null);
    resetDraft();
    if (target) {
      navigate(target);
    } else {
      setEditMode(false);
    }
  };

  const refreshAll = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        fetchData(),
        fetchDashboard({ soft: editMode && isDirty }),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  const saveLayout = async () => {
    if (!dashboard || saving) return;
    setSaving(true);
    try {
      const items = dashboard.widgets.map((widget) => ({
        id: widget.id,
        ...(draft[widget.id] ?? widget.layout),
      }));
      const updated = await api.updateLayout(dashboard.id, items);
      setDashboard(updated);
      setDraft(layoutsFrom(updated));
      setSavedAt(new Date());
      notify('success', 'Layout saved', 'Widget positions and sizes are stored on the server.');
    } catch (err) {
      notify('error', 'Could not save layout', err instanceof ApiError ? err.message : 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const attemptLayout = (widgetId: string, next: WidgetLayout) => {
    if (!dashboard) return;
    const others = dashboard.widgets
      .filter((widget) => widget.id !== widgetId)
      .map((widget) => effectiveLayout[widget.id] ?? widget.layout);
    if (!canPlace(next, others)) return;
    setDraft((previous) => ({ ...previous, [widgetId]: next }));
  };

  const moveWidget = (widgetId: string, dx: number, dy: number) => {
    const widget = dashboard?.widgets.find((item) => item.id === widgetId);
    if (!widget) return;
    const current = effectiveLayout[widgetId] ?? widget.layout;
    const candidate: WidgetLayout = {
      ...current,
      x: Math.min(12 - current.w, Math.max(0, current.x + dx)),
      y: Math.max(0, current.y + dy),
    };
    if (candidate.x === current.x && candidate.y === current.y) return;
    attemptLayout(widgetId, candidate);
  };

  const resizeWidget = (widgetId: string, dw: number, dh: number) => {
    const widget = dashboard?.widgets.find((item) => item.id === widgetId);
    if (!widget) return;
    const current = effectiveLayout[widgetId] ?? widget.layout;
    const candidate: WidgetLayout = {
      ...current,
      w: Math.min(12 - current.x, Math.max(3, current.w + dw)),
      h: Math.min(12, Math.max(2, current.h + dh)),
    };
    if (candidate.w === current.w && candidate.h === current.h) return;
    attemptLayout(widgetId, candidate);
  };

  const openAddWidget = () => {
    setEditingWidget(null);
    setBuilderOpen(true);
  };

  const openEditWidget = (widget: Widget) => {
    setEditingWidget(widget);
    setBuilderOpen(true);
  };

  const handleBuilderSubmit = async (input: WidgetInput) => {
    if (!dashboard) return;
    if (editingWidget) {
      const updated = await api.updateWidget(editingWidget.id, input);
      setDashboard((previous) =>
        previous
          ? { ...previous, widgets: previous.widgets.map((widget) => (widget.id === updated.id ? updated : widget)) }
          : previous,
      );
      setBuilderOpen(false);
      setEditingWidget(null);
      notify('success', 'Widget updated', `“${updated.title}” was saved.`);
      void fetchData({ silent: true });
    } else {
      const created = await api.createWidget(dashboard.id, input);
      setDashboard((previous) => (previous ? { ...previous, widgets: [...previous.widgets, created] } : previous));
      setDraft((previous) => ({ ...previous, [created.id]: created.layout }));
      setBuilderOpen(false);
      notify('success', 'Widget added', `“${created.title}” was added to the dashboard.`);
      void fetchDashboard({ soft: true });
      void fetchData({ silent: true });
    }
  };

  const handleDuplicateWidget = async (widget: Widget) => {
    if (!dashboard) return;
    try {
      const created = await api.createWidget(dashboard.id, {
        title: `${widget.title} copy`.slice(0, 80),
        datasetId: widget.datasetId,
        chartType: widget.chartType,
        config: widget.config,
      });
      setDashboard((previous) => (previous ? { ...previous, widgets: [...previous.widgets, created] } : previous));
      setDraft((previous) => ({ ...previous, [created.id]: created.layout }));
      notify('success', 'Widget duplicated', `“${created.title}” was added at the bottom of the grid.`);
      void fetchDashboard({ soft: true });
      void fetchData({ silent: true });
    } catch (err) {
      notify('error', 'Could not duplicate widget', err instanceof ApiError ? err.message : 'Please try again.');
    }
  };

  const handleRemoveWidget = async () => {
    if (!removeTarget) return;
    setRemoving(true);
    try {
      const target = removeTarget;
      await api.deleteWidget(target.id);
      setDashboard((previous) =>
        previous ? { ...previous, widgets: previous.widgets.filter((widget) => widget.id !== target.id) } : previous,
      );
      setDraft((previous) => {
        const next = { ...previous };
        delete next[target.id];
        return next;
      });
      setDataById((previous) => {
        const next = { ...previous };
        delete next[target.id];
        return next;
      });
      notify('success', 'Widget removed', `“${target.title}” was removed from the dashboard.`);
      setRemoveTarget(null);
    } catch (err) {
      notify('error', 'Could not remove widget', err instanceof ApiError ? err.message : 'Please try again.');
    } finally {
      setRemoving(false);
    }
  };

  const datasetsById = useMemo(() => {
    const map: Record<string, DatasetSummary> = {};
    dashboard?.datasets.forEach((dataset) => {
      map[dataset.id] = dataset;
    });
    return map;
  }, [dashboard]);

  if (dashLoading && !dashboard) {
    return (
      <div className="page dashboard-page" aria-busy="true" aria-label="Loading dashboard">
        <div className="back-link-row">
          <Skeleton width="110px" height={14} />
        </div>
        <div className="page-header">
          <div className="page-header-text">
            <Skeleton width="80px" height={12} />
            <Skeleton width="300px" height={28} />
            <Skeleton width="440px" height={14} />
          </div>
        </div>
        <div className="widget-grid">
          <div className="widget-shell" style={{ gridColumn: '1 / span 3', gridRow: '1 / span 2' }}>
            <div className="widget-card skeleton-card">
              <Skeleton width="55%" height={14} />
              <Skeleton width="70%" height={32} />
            </div>
          </div>
          <div className="widget-shell" style={{ gridColumn: '4 / span 9', gridRow: '1 / span 4' }}>
            <div className="widget-card skeleton-card">
              <Skeleton width="40%" height={14} />
              <Skeleton width="100%" height={150} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (dashError && !dashboard) {
    return (
      <div className="page dashboard-page">
        <div className="back-link-row">
          <Link to="/" className="back-link">
            <IconArrowLeft size={16} /> Dashboards
          </Link>
        </div>
        <ErrorBanner title="Dashboard unavailable" message={dashError} onRetry={() => void fetchDashboard()} />
        <EmptyState
          icon={<IconBarChart size={28} />}
          title="Could not open this dashboard"
          message="It may have been deleted, or the Data Canvas API is offline."
          action={
            <Link to="/" className="btn btn-secondary">
              Back to dashboards
            </Link>
          }
        />
      </div>
    );
  }

  if (!dashboard) {
    return null;
  }

  const hasSampleData = dashboard.widgets.some((widget) => datasetsById[widget.datasetId]?.sourceType === 'SAMPLE');
  const savedLabel = formatTime(savedAt ?? dashboard.updatedAt);
  const widgets = dashboard.widgets;

  return (
    <div className="page dashboard-page">
      <div className="back-link-row">
        <Link
          to="/"
          className="back-link"
          onClick={(event) => {
            if (isDirty && !saving) {
              event.preventDefault();
              setPendingPath('/');
              setLeaveOpen(true);
            }
          }}
        >
          <IconArrowLeft size={16} /> Dashboards
        </Link>
      </div>

      <header className="page-header dashboard-header">
        <div className="page-header-text">
          <span className="eyebrow">DASHBOARD</span>
          <h1>{dashboard.name}</h1>
          <p>{dashboard.description || 'No description provided for this dashboard.'}</p>
          <div className="meta-row">
            <span className="meta-item mono">{pluralize(widgets.length, 'widget')}</span>
            <span className="meta-item" title={dashboard.updatedAt}>
              Updated {formatDate(dashboard.updatedAt)}
            </span>
            {hasSampleData ? (
              <Pill tone="info">Includes synthetic sample data</Pill>
            ) : (
              <Pill tone="neutral">Uploaded data</Pill>
            )}
          </div>
        </div>
        <div className="page-actions dashboard-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void refreshAll()}
            disabled={refreshing || dataLoading}
          >
            {refreshing ? <Spinner size={15} /> : <IconRefresh size={16} />}
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setRenameOpen(true)}>
            <IconPencil size={16} /> Rename
          </button>
          <div className="mode-toggle" role="group" aria-label="Dashboard mode">
            <button
              type="button"
              className={`mode-btn ${!editMode ? 'active' : ''}`}
              aria-pressed={!editMode}
              disabled={saving}
              onClick={() => {
                if (editMode) toggleEditMode();
              }}
            >
              View
            </button>
            <button
              type="button"
              className={`mode-btn ${editMode ? 'active' : ''}`}
              aria-pressed={editMode}
              disabled={saving}
              onClick={() => {
                if (!editMode) toggleEditMode();
              }}
            >
              Edit
            </button>
          </div>
          {editMode ? (
            <>
              <button type="button" className="btn btn-secondary" onClick={openAddWidget}>
                <IconPlus size={16} /> Add widget
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void saveLayout()}
                disabled={!isDirty || saving}
              >
                {saving ? <Spinner size={15} /> : <IconCheck size={16} />}
                {saving ? 'Saving…' : 'Save dashboard'}
              </button>
            </>
          ) : (
            <button type="button" className="btn btn-primary" onClick={openAddWidget}>
              <IconPlus size={16} /> Add widget
            </button>
          )}
        </div>
      </header>

      <div className="canvas-toolbar">
        <div className="canvas-status">
          <span className={`save-state ${editMode && isDirty ? 'unsaved' : 'saved'}`} role="status" aria-live="polite">
            {editMode && isDirty ? (
              <>
                <IconAlert size={14} /> Unsaved layout changes
              </>
            ) : (
              <>
                <IconCheck size={14} /> Saved · {savedLabel}
              </>
            )}
          </span>
          <span className="mono micro last-refreshed">
            Last refreshed · {lastRefreshed ? formatTime(lastRefreshed) : '—'}
          </span>
        </div>
        {editMode && (
          <div className="canvas-edit-hint">
            <span>
              Drag the grip handle or use the arrow controls on each card. Resize from the card corner. Changes stay
              local until you click Save dashboard.
            </span>
            {isDirty && (
              <button type="button" className="btn btn-ghost btn-xs" onClick={resetDraft} disabled={saving}>
                Discard changes
              </button>
            )}
          </div>
        )}
      </div>

      {dataError && (
        <ErrorBanner
          title="Widget data unavailable"
          message={dataError}
          onRetry={() => void fetchData()}
        />
      )}

      {widgets.length === 0 ? (
        <div className="canvas-surface">
          <EmptyState
            icon={<IconBarChart size={28} />}
            title="No widgets yet"
            message="Add a widget to connect this dashboard to a dataset and pick a chart, KPI or table."
            action={
              <button type="button" className="btn btn-primary" onClick={openAddWidget}>
                <IconPlus size={16} /> Add widget
              </button>
            }
          />
        </div>
      ) : (
        <DashboardGrid
          widgets={widgets}
          layout={effectiveLayout}
          dataById={dataById}
          datasetsById={datasetsById}
          dataLoading={dataLoading}
          dataError={dataError}
          editMode={editMode}
          onRetryData={() => void fetchData()}
          onEditWidget={openEditWidget}
          onDuplicateWidget={(widget) => void handleDuplicateWidget(widget)}
          onRemoveWidget={(widget) => setRemoveTarget(widget)}
          onMoveWidget={moveWidget}
          onResizeWidget={resizeWidget}
          onLayoutChange={(widgetId, next) => setDraft((previous) => ({ ...previous, [widgetId]: next }))}
        />
      )}

      <WidgetBuilderModal
        open={builderOpen}
        onClose={() => {
          setBuilderOpen(false);
          setEditingWidget(null);
        }}
        onSubmit={handleBuilderSubmit}
        datasets={dashboard.datasets}
        widget={editingWidget}
      />

      <RenameDashboardModal
        open={renameOpen}
        dashboard={dashboard}
        onClose={() => setRenameOpen(false)}
        onUpdated={(updated) => {
          setDashboard((previous) =>
            previous
              ? { ...previous, name: updated.name, description: updated.description, updatedAt: updated.updatedAt }
              : previous,
          );
          notify('success', 'Dashboard updated', 'Name and description were saved.');
        }}
      />

      <ConfirmDialog
        open={removeTarget !== null}
        title="Remove widget?"
        message={
          removeTarget ? (
            <>
              <strong>{removeTarget.title}</strong> will be removed from this dashboard. The dataset it uses is not
              affected.
            </>
          ) : null
        }
        confirmLabel="Remove widget"
        danger
        busy={removing}
        onConfirm={() => void handleRemoveWidget()}
        onCancel={() => setRemoveTarget(null)}
      />

      <ConfirmDialog
        open={leaveOpen}
        title="Discard unsaved layout changes?"
        message="You have unsaved layout changes. If you leave edit mode or this page now, those changes will be lost."
        confirmLabel={pendingPath ? 'Discard and leave' : 'Discard changes'}
        cancelLabel="Keep editing"
        danger
        onConfirm={handleLeaveConfirm}
        onCancel={() => {
          setLeaveOpen(false);
          setPendingPath(null);
        }}
      />
    </div>
  );
}
