import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { ApiError } from '../api';
import type {
  Aggregation,
  ChartType,
  ColumnDef,
  ColumnType,
  DatasetSummary,
  FilterOperator,
  Widget,
  WidgetConfig,
  WidgetInput,
} from '../types';
import {
  IconAlert,
  IconAreaChart,
  IconBarChart,
  IconHash,
  IconLineChart,
  IconPieChart,
  IconPlus,
  IconTable,
  IconTrash,
} from './Icons';
import { Modal } from './Modal';
import { InfoBanner, Spinner } from './Ui';

interface MetricDraft {
  id: string;
  key: string;
  label: string;
  column: string;
  aggregation: Aggregation;
}

interface FilterDraft {
  id: string;
  column: string;
  operator: FilterOperator;
  value: string;
}

export interface WidgetBuilderModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (input: WidgetInput) => Promise<void>;
  datasets: DatasetSummary[];
  widget?: Widget | null;
  defaultChartType?: ChartType;
}

const CHART_OPTIONS: { value: ChartType; label: string; icon: ReactNode }[] = [
  { value: 'KPI', label: 'KPI', icon: <IconHash size={16} /> },
  { value: 'LINE', label: 'Line', icon: <IconLineChart size={16} /> },
  { value: 'BAR', label: 'Bar', icon: <IconBarChart size={16} /> },
  { value: 'AREA', label: 'Area', icon: <IconAreaChart size={16} /> },
  { value: 'PIE', label: 'Pie', icon: <IconPieChart size={16} /> },
  { value: 'TABLE', label: 'Table', icon: <IconTable size={16} /> },
];

const AGGREGATIONS: { value: Aggregation; label: string }[] = [
  { value: 'count', label: 'Count rows' },
  { value: 'sum', label: 'Sum' },
  { value: 'avg', label: 'Average' },
  { value: 'min', label: 'Minimum' },
  { value: 'max', label: 'Maximum' },
];

const OPERATOR_LABELS: Record<FilterOperator, string> = {
  eq: '=',
  neq: '≠',
  gt: '>',
  gte: '≥',
  lt: '<',
  lte: '≤',
  contains: 'contains',
};

function operatorsFor(type: ColumnType | undefined): FilterOperator[] {
  if (type === 'number' || type === 'date') return ['eq', 'neq', 'gt', 'gte', 'lt', 'lte'];
  if (type === 'boolean') return ['eq', 'neq'];
  return ['eq', 'neq', 'contains'];
}

function autoLabel(aggregation: Aggregation, column: string): string {
  if (aggregation === 'count') return 'Row count';
  const name = column || 'value';
  switch (aggregation) {
    case 'sum':
      return `Sum of ${name}`;
    case 'avg':
      return `Average of ${name}`;
    case 'min':
      return `Min of ${name}`;
    case 'max':
      return `Max of ${name}`;
    default:
      return name;
  }
}

function isNumericType(type: ColumnType | undefined): boolean {
  return type === 'number';
}

function parseFilterValue(filter: FilterDraft, type: ColumnType | undefined): string | number | boolean {
  if (type === 'number') return Number(filter.value);
  if (type === 'boolean') return filter.value === 'true';
  return filter.value.trim();
}

export function WidgetBuilderModal({
  open,
  onClose,
  onSubmit,
  datasets,
  widget = null,
  defaultChartType = 'BAR',
}: WidgetBuilderModalProps) {
  const formId = useId();
  const fieldPrefix = useId();
  const counter = useRef(0);
  const nextId = (prefix: string) => `${prefix}_${++counter.current}`;

  const [title, setTitle] = useState('');
  const [datasetId, setDatasetId] = useState('');
  const [chartType, setChartType] = useState<ChartType>('BAR');
  const [dimension, setDimension] = useState('');
  const [metrics, setMetrics] = useState<MetricDraft[]>([]);
  const [filters, setFilters] = useState<FilterDraft[]>([]);
  const [sortBy, setSortBy] = useState('');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [limit, setLimit] = useState('');
  const [tableColumns, setTableColumns] = useState<string[]>([]);
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [serverError, setServerError] = useState<string | null>(null);
  const [serverFieldErrors, setServerFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const isEdit = Boolean(widget);
  const isTable = chartType === 'TABLE';
  const isKpi = chartType === 'KPI';
  const dataset = datasets.find((item) => item.id === datasetId);
  const columns: ColumnDef[] = dataset?.columns || [];
  const numericColumns = columns.filter((column) => isNumericType(column.type));

  const freshMetric = (aggregation: Aggregation = 'count', existing: MetricDraft[] = []): MetricDraft => {
    const usedKeys = new Set([...metrics, ...existing].map((metric) => metric.key));
    let n = ++counter.current;
    while (usedKeys.has(`metric_${n}`)) n = ++counter.current;
    const firstNumeric = numericColumns[0]?.name || '';
    const column = aggregation === 'count' ? '' : firstNumeric;
    return {
      id: `metric_${++counter.current}`,
      key: `metric_${n}`,
      label: autoLabel(aggregation, column),
      column,
      aggregation,
    };
  };

  useEffect(() => {
    if (!open) return;
    setTouched(new Set());
    setServerError(null);
    setServerFieldErrors({});
    setSubmitting(false);
    if (widget) {
      setTitle(widget.title);
      setDatasetId(widget.datasetId);
      setChartType(widget.chartType);
      setDimension(widget.config.dimension || '');
      const configMetrics = widget.config.metrics || [];
      setMetrics(
        configMetrics.length > 0
          ? configMetrics.map((metric) => ({
              id: nextId('metric'),
              key: metric.key,
              label: metric.label,
              column: metric.column || '',
              aggregation: metric.aggregation,
            }))
          : [],
      );
      setFilters(
        (widget.config.filters || []).map((filter) => ({
          id: nextId('filter'),
          column: filter.column,
          operator: filter.operator,
          value: String(filter.value),
        })),
      );
      setSortBy(widget.config.sort?.by || '');
      setSortDir(widget.config.sort?.direction || 'desc');
      setLimit(widget.config.limit !== undefined && widget.config.limit !== null ? String(widget.config.limit) : '');
      setTableColumns(widget.config.tableColumns || []);
    } else {
      const firstDataset = datasets[0];
      setTitle('');
      setDatasetId(firstDataset?.id || '');
      setChartType(defaultChartType);
      setDimension('');
      setFilters([]);
      setSortBy('');
      setSortDir('desc');
      setLimit('');
      setTableColumns([]);
      if (defaultChartType === 'TABLE') {
        setMetrics([]);
      } else {
        const n = ++counter.current;
        setMetrics([
          {
            id: `metric_${n}`,
            key: `metric_${n}`,
            label: 'Row count',
            column: '',
            aggregation: 'count',
          },
        ]);
      }
    }
    // Only re-initialise when the modal is opened or the edited widget changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, widget]);

  const markTouched = (field: string) => {
    setTouched((previous) => {
      if (previous.has(field)) return previous;
      const next = new Set(previous);
      next.add(field);
      return next;
    });
  };

  const resetForDataset = (nextDatasetId: string) => {
    setDatasetId(nextDatasetId);
    setDimension('');
    setFilters([]);
    setSortBy('');
    setLimit('');
    setTableColumns([]);
    if (chartType !== 'TABLE') {
      const n = ++counter.current;
      setMetrics([
        {
          id: `metric_${n}`,
          key: `metric_${n}`,
          label: 'Row count',
          column: '',
          aggregation: 'count',
        },
      ]);
    }
  };

  const changeChartType = (nextType: ChartType) => {
    setChartType(nextType);
    setServerFieldErrors({});
    if (nextType === 'TABLE') {
      setDimension('');
      setMetrics([]);
      setSortBy('');
      setLimit('');
    } else if (nextType === 'KPI') {
      setDimension('');
      setLimit('');
      setSortBy('');
      setTableColumns([]);
      if (metrics.length === 0) {
        setMetrics([freshMetric('count')]);
      } else if (metrics.length > 1) {
        setMetrics(metrics.slice(0, 1));
      }
    } else {
      if (metrics.length === 0) {
        setMetrics([freshMetric('count')]);
      }
      if (sortBy && sortBy !== 'dimension' && !metrics.some((metric) => metric.key === sortBy)) {
        setSortBy('');
      }
    }
  };

  const updateMetric = (id: string, patch: Partial<MetricDraft>) => {
    setMetrics((previous) =>
      previous.map((metric) => {
        if (metric.id !== id) return metric;
        const updated = { ...metric, ...patch };
        if (patch.aggregation && patch.aggregation !== metric.aggregation) {
          if (patch.aggregation === 'count') {
            updated.column = '';
            if (metric.label === autoLabel(metric.aggregation, metric.column) || !metric.label.trim()) {
              updated.label = 'Row count';
            }
          } else {
            const validColumn = numericColumns.find((column) => column.name === updated.column)?.name
              || numericColumns[0]?.name
              || '';
            updated.column = validColumn;
            if (metric.label === autoLabel(metric.aggregation, metric.column) || !metric.label.trim()) {
              updated.label = autoLabel(patch.aggregation, validColumn);
            }
          }
        }
        if (patch.column !== undefined && patch.column !== metric.column) {
          if (metric.label === autoLabel(metric.aggregation, metric.column) || !metric.label.trim()) {
            updated.label = autoLabel(updated.aggregation, patch.column);
          }
        }
        return updated;
      }),
    );
  };

  const addMetric = () => {
    if (metrics.length >= 5 || isKpi) return;
    setMetrics((previous) => [...previous, freshMetric(numericColumns.length > 0 ? 'sum' : 'count')]);
  };

  const removeMetric = (id: string) => {
    setMetrics((previous) => (previous.length > 1 ? previous.filter((metric) => metric.id !== id) : previous));
  };

  const addFilter = () => {
    if (filters.length >= 10 || columns.length === 0) return;
    const column = columns[0];
    setFilters((previous) => [
      ...previous,
      { id: nextId('filter'), column: column.name, operator: operatorsFor(column.type)[0], value: '' },
    ]);
  };

  const updateFilterColumn = (id: string, columnName: string) => {
    const column = columns.find((item) => item.name === columnName);
    setFilters((previous) =>
      previous.map((filter) =>
        filter.id === id
          ? { ...filter, column: columnName, operator: operatorsFor(column?.type)[0], value: '' }
          : filter,
      ),
    );
  };

  const updateFilter = (id: string, patch: Partial<FilterDraft>) => {
    setFilters((previous) => previous.map((filter) => (filter.id === id ? { ...filter, ...patch } : filter)));
  };

  const removeFilter = (id: string) => {
    setFilters((previous) => previous.filter((filter) => filter.id !== id));
  };

  const toggleTableColumn = (name: string) => {
    setTableColumns((previous) =>
      previous.includes(name) ? previous.filter((item) => item !== name) : [...previous, name],
    );
  };

  const errors = useMemo(() => {
    const result: Record<string, string> = {};
    if (!datasetId) {
      result.datasetId = 'Choose a dataset.';
    } else if (!dataset) {
      result.datasetId = 'This dataset is no longer available.';
    }
    const trimmedTitle = title.trim();
    if (!trimmedTitle) result.title = 'Widget title is required.';
    else if (trimmedTitle.length > 80) result.title = 'Widget title must be 80 characters or fewer.';
    else if (title.length > 80) result.title = 'Widget title must be 80 characters or fewer.';

    if (!dataset) return result;

    if (!isTable) {
      if (metrics.length === 0) result.metrics = 'Add at least one metric.';
      if (isKpi && metrics.length > 1) result.metrics = 'KPI widgets support a single metric.';
      metrics.forEach((metric, index) => {
        if (!metric.label.trim()) {
          result[`metric.${metric.id}.label`] = `Metric ${index + 1}: label is required.`;
        } else if (metric.label.trim().length > 80) {
          result[`metric.${metric.id}.label`] = `Metric ${index + 1}: label must be 80 characters or fewer.`;
        }
        if (metric.aggregation !== 'count') {
          if (!metric.column) {
            result[`metric.${metric.id}.column`] = `Metric ${index + 1}: choose a numeric column for ${metric.aggregation}.`;
          } else if (!dataset.columns.some((column) => column.name === metric.column && column.type === 'number')) {
            result[`metric.${metric.id}.column`] = `Metric ${index + 1}: ${metric.column} is not a numeric column.`;
          }
        }
      });
    }

    if (!isTable && !isKpi) {
      if (!dimension) result.dimension = 'Choose a dimension column.';
      else if (!dataset.columns.some((column) => column.name === dimension)) {
        result.dimension = 'Dimension column no longer exists in this dataset.';
      }
    }

    filters.forEach((filter, index) => {
      const column = dataset.columns.find((item) => item.name === filter.column);
      const label = `Filter ${index + 1}`;
      if (!column) {
        result[`filter.${filter.id}.column`] = `${label}: choose a column.`;
        return;
      }
      if (!operatorsFor(column.type).includes(filter.operator)) {
        result[`filter.${filter.id}.operator`] = `${label}: operator is not valid for ${column.type} columns.`;
      }
      if (column.type === 'number') {
        if (filter.value.trim() === '' || !Number.isFinite(Number(filter.value))) {
          result[`filter.${filter.id}.value`] = `${label}: enter a number.`;
        }
      } else if (column.type === 'date') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(filter.value) || Number.isNaN(Date.parse(filter.value))) {
          result[`filter.${filter.id}.value`] = `${label}: enter a date (yyyy-mm-dd).`;
        }
      } else if (column.type === 'boolean') {
        if (filter.value !== 'true' && filter.value !== 'false') {
          result[`filter.${filter.id}.value`] = `${label}: choose true or false.`;
        }
      } else if (!filter.value.trim()) {
        result[`filter.${filter.id}.value`] = `${label}: enter a value.`;
      }
    });

    if (!isKpi && sortBy) {
      if (isTable) {
        const selectable = tableColumns.length > 0 ? tableColumns : dataset.columns.map((column) => column.name);
        if (!selectable.includes(sortBy)) {
          result.sortBy = 'Sort column must be one of the displayed table columns.';
        }
      } else if (sortBy === 'dimension') {
        if (!dimension) result.sortBy = 'Choose a dimension before sorting by it.';
      } else if (!metrics.some((metric) => metric.key === sortBy)) {
        result.sortBy = 'Sort metric no longer exists.';
      }
    }

    if (!isKpi && limit.trim() !== '') {
      const value = Number(limit);
      const max = isTable ? 100 : 50;
      if (!Number.isInteger(value) || value < 1 || value > max) {
        result.limit = `Limit must be a whole number between 1 and ${max}.`;
      }
    }
    return result;
  }, [datasetId, dataset, title, isTable, isKpi, metrics, dimension, filters, sortBy, tableColumns, limit]);

  const errorList = Object.values(errors);
  const firstError = errorList[0] || null;

  const errorFor = (field: string): string | undefined => {
    const server = serverFieldErrors[field];
    if (server) return server;
    if (errors[field] && (touched.has(field) || touched.has('__all'))) return errors[field];
    return undefined;
  };

  const buildConfig = (): WidgetConfig => {
    const config: WidgetConfig = {};
    if (!isTable && !isKpi && dimension) {
      config.dimension = dimension;
    }
    if (!isTable) {
      config.metrics = metrics.map((metric) => ({
        key: metric.key,
        label: metric.label.trim(),
        ...(metric.aggregation === 'count'
          ? metric.column
            ? { column: metric.column }
            : {}
          : { column: metric.column }),
        aggregation: metric.aggregation,
      }));
    }
    if (filters.length > 0) {
      config.filters = filters.map((filter) => {
        const column = dataset?.columns.find((item) => item.name === filter.column);
        return {
          column: filter.column,
          operator: filter.operator,
          value: parseFilterValue(filter, column?.type),
        };
      });
    }
    if (!isKpi && sortBy) {
      config.sort = { by: sortBy, direction: sortDir };
    }
    if (!isKpi && limit.trim() !== '') {
      config.limit = Number(limit);
    }
    if (isTable && tableColumns.length > 0) {
      config.tableColumns = tableColumns;
    }
    return config;
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (errorList.length > 0 || submitting) {
      setTouched((previous) => {
        const next = new Set(previous);
        next.add('__all');
        return next;
      });
      return;
    }
    setSubmitting(true);
    setServerError(null);
    setServerFieldErrors({});
    try {
      await onSubmit({
        title: title.trim(),
        datasetId,
        chartType,
        config: buildConfig(),
      });
    } catch (error) {
      if (error instanceof ApiError) {
        const details = Object.entries(error.fieldErrors || {})
          .map(([field, message]) => `${field}: ${message}`)
          .join(' · ');
        setServerError(details ? `${error.message} ${details}` : error.message);
        setServerFieldErrors(error.fieldErrors || {});
      } else {
        setServerError('The widget could not be saved. Please try again.');
      }
      setTouched((previous) => new Set(previous).add('__all'));
    } finally {
      setSubmitting(false);
    }
  };

  const sortOptions: Array<{ value: string; label: string }> = [];
  if (!isKpi) {
    sortOptions.push({ value: '', label: 'Default' });
    if (isTable) {
      const selectable = tableColumns.length > 0 ? tableColumns : columns.map((column) => column.name);
      selectable.forEach((name) => sortOptions.push({ value: name, label: name }));
    } else {
      sortOptions.push({ value: 'dimension', label: `Dimension (${dimension || 'not set'})` });
      metrics.forEach((metric) =>
        sortOptions.push({ value: metric.key, label: `${metric.label.trim() || metric.key} (${metric.aggregation})` }),
      );
    }
  }

  const fid = (name: string) => `${fieldPrefix}-${name}`;
  const describedBy = (field: string, errorId: string) => (errorFor(field) ? errorId : undefined);
  const errorIdFor = (field: string) => `${fieldPrefix}-${field}-error`;

  const footer = (
    <>
      <span className="modal-footer-hint" role="status">
        {firstError
          ? `Complete the form to ${isEdit ? 'save changes' : 'add this widget'}: ${firstError}`
          : isTable
            ? 'Table widgets return raw rows from the dataset.'
            : 'Aggregations run server-side in PostgreSQL.'}
      </span>
      <div className="modal-footer-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
          Cancel
        </button>
        <button
          type="submit"
          form={formId}
          className="btn btn-primary"
          disabled={submitting || errorList.length > 0 || !dataset}
        >
          {submitting && <Spinner size={14} />}
          {isEdit ? 'Save changes' : 'Add to dashboard'}
        </button>
      </div>
    </>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? 'Edit widget' : 'Add widget'}
      subtitle={
        isEdit
          ? 'Update the title, dataset, chart type or aggregation. Layout stays as arranged on the dashboard.'
          : 'Connect a widget to a dataset, choose a visual and pick the fields to aggregate.'
      }
      size="lg"
      busy={submitting}
      footer={footer}
    >
      {serverError && (
        <div className="banner banner-error" role="alert">
          <IconAlert size={18} />
          <div className="banner-content">
            <strong>Could not save widget</strong>
            <span>{serverError}</span>
          </div>
        </div>
      )}
      {datasets.length === 0 && (
        <InfoBanner tone="warning">
          No datasets are available. Close this dialog and upload a CSV or JSON dataset first.
        </InfoBanner>
      )}
      <form id={formId} className="form-stack" onSubmit={handleSubmit} noValidate>
        <div className="form-row-2">
          <div className="field">
            <label htmlFor={fid('title')}>
              Widget title <span className="required" aria-hidden="true">*</span>
            </label>
            <input
              id={fid('title')}
              type="text"
              value={title}
              maxLength={80}
              placeholder="e.g. Revenue by region"
              aria-required="true"
              aria-invalid={errorFor('title') ? 'true' : undefined}
              aria-describedby={describedBy('title', errorIdFor('title'))}
              onChange={(event) => setTitle(event.target.value)}
              onBlur={() => markTouched('title')}
            />
            {errorFor('title') && (
              <p className="field-error" id={errorIdFor('title')} role="alert">
                <IconAlert size={13} /> {errorFor('title')}
              </p>
            )}
            {!errorFor('title') && (
              <p className="field-help">{title.length}/80 characters</p>
            )}
          </div>
          <div className="field">
            <label htmlFor={fid('dataset')}>
              Dataset <span className="required" aria-hidden="true">*</span>
            </label>
            <select
              id={fid('dataset')}
              value={datasetId}
              aria-required="true"
              aria-invalid={errorFor('datasetId') ? 'true' : undefined}
              aria-describedby={describedBy('datasetId', errorIdFor('datasetId'))}
              onChange={(event) => resetForDataset(event.target.value)}
              onBlur={() => markTouched('datasetId')}
            >
              {datasets.length === 0 && <option value="">No datasets available</option>}
              {datasets.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} · {item.rowCount.toLocaleString('en-US')} rows
                </option>
              ))}
            </select>
            {errorFor('datasetId') && (
              <p className="field-error" id={errorIdFor('datasetId')} role="alert">
                <IconAlert size={13} /> {errorFor('datasetId')}
              </p>
            )}
            {!errorFor('datasetId') && dataset && (
              <p className="field-help">
                {dataset.columnCount} columns · {dataset.sourceType === 'SAMPLE' ? 'Synthetic sample' : 'Uploaded'}
              </p>
            )}
          </div>
        </div>

        <div className="field">
          <span className="field-label" id={fid('charttype-label')}>Widget type</span>
          <div className="segmented" role="group" aria-labelledby={fid('charttype-label')}>
            {CHART_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`segment ${chartType === option.value ? 'active' : ''}`}
                aria-pressed={chartType === option.value}
                onClick={() => changeChartType(option.value)}
              >
                {option.icon}
                <span>{option.label}</span>
              </button>
            ))}
          </div>
        </div>

        {!isKpi && !isTable && (
          <div className="field">
            <label htmlFor={fid('dimension')}>
              Dimension (X axis / category) <span className="required" aria-hidden="true">*</span>
            </label>
            <select
              id={fid('dimension')}
              value={dimension}
              aria-required="true"
              aria-invalid={errorFor('dimension') ? 'true' : undefined}
              aria-describedby={describedBy('dimension', errorIdFor('dimension'))}
              onChange={(event) => setDimension(event.target.value)}
              onBlur={() => markTouched('dimension')}
            >
              <option value="">Select a column…</option>
              {columns.map((column) => (
                <option key={column.name} value={column.name}>
                  {column.name} ({column.type})
                </option>
              ))}
            </select>
            {errorFor('dimension') && (
              <p className="field-error" id={errorIdFor('dimension')} role="alert">
                <IconAlert size={13} /> {errorFor('dimension')}
              </p>
            )}
          </div>
        )}

        {!isTable && (
          <div className="field">
            <div className="field-header">
              <span className="field-label">
                Metrics <span className="required" aria-hidden="true">*</span>
              </span>
              {!isKpi && (
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={addMetric}
                  disabled={metrics.length >= 5}
                >
                  <IconPlus size={14} /> Add metric
                </button>
              )}
            </div>
            {errorFor('metrics') && (
              <p className="field-error" role="alert">
                <IconAlert size={13} /> {errorFor('metrics')}
              </p>
            )}
            <div className="metric-list">
              {metrics.map((metric, index) => {
                const columnError = errorFor(`metric.${metric.id}.column`);
                const labelError = errorFor(`metric.${metric.id}.label`);
                const columnSelectId = fid(`metric-${metric.id}-column`);
                const labelInputId = fid(`metric-${metric.id}-label`);
                const aggSelectId = fid(`metric-${metric.id}-agg`);
                return (
                  <div className="metric-row" key={metric.id}>
                    <div className="field metric-label-field">
                      <label htmlFor={labelInputId}>
                        Label <span className="required" aria-hidden="true">*</span>
                      </label>
                      <input
                        id={labelInputId}
                        type="text"
                        value={metric.label}
                        maxLength={80}
                        aria-label={`Metric ${index + 1} label`}
                        aria-invalid={labelError ? 'true' : undefined}
                        aria-describedby={labelError ? `${labelInputId}-error` : undefined}
                        onChange={(event) => updateMetric(metric.id, { label: event.target.value })}
                        onBlur={() => {
                          markTouched(`metric.${metric.id}.label`);
                        }}
                      />
                      {labelError && (
                        <p className="field-error" id={`${labelInputId}-error`} role="alert">
                          <IconAlert size={13} /> {labelError}
                        </p>
                      )}
                    </div>
                    <div className="field">
                      <label htmlFor={aggSelectId}>Aggregation</label>
                      <select
                        id={aggSelectId}
                        value={metric.aggregation}
                        aria-label={`Metric ${index + 1} aggregation`}
                        onChange={(event) =>
                          updateMetric(metric.id, { aggregation: event.target.value as Aggregation })
                        }
                      >
                        {AGGREGATIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor={columnSelectId}>Column</label>
                      <select
                        id={columnSelectId}
                        value={metric.aggregation === 'count' ? '' : metric.column}
                        disabled={metric.aggregation === 'count'}
                        aria-label={`Metric ${index + 1} column`}
                        aria-invalid={columnError ? 'true' : undefined}
                        aria-describedby={columnError ? `${columnSelectId}-error` : undefined}
                        onChange={(event) => updateMetric(metric.id, { column: event.target.value })}
                        onBlur={() => markTouched(`metric.${metric.id}.column`)}
                      >
                        {metric.aggregation === 'count' ? (
                          <option value="">All rows</option>
                        ) : (
                          <>
                            <option value="">Select numeric column…</option>
                            {numericColumns.map((column) => (
                              <option key={column.name} value={column.name}>
                                {column.name}
                              </option>
                            ))}
                          </>
                        )}
                      </select>
                      {columnError && (
                        <p className="field-error" id={`${columnSelectId}-error`} role="alert">
                          <IconAlert size={13} /> {columnError}
                        </p>
                      )}
                      {!columnError && metric.aggregation !== 'count' && numericColumns.length === 0 && (
                        <p className="field-help">This dataset has no numeric columns; use Count rows.</p>
                      )}
                    </div>
                    {!isKpi && (
                      <button
                        type="button"
                        className="icon-btn icon-btn-sm metric-remove"
                        aria-label={`Remove metric ${index + 1}`}
                        onClick={() => removeMetric(metric.id)}
                        disabled={metrics.length <= 1}
                        title={metrics.length <= 1 ? 'At least one metric is required' : 'Remove metric'}
                      >
                        <IconTrash size={16} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {isTable && (
          <fieldset className="field fieldset">
            <legend className="field-label">Columns to display</legend>
            <p className="field-help">
              Leave all unchecked to show every column. Tables return raw rows up to the row limit.
            </p>
            <div className="checkbox-grid">
              {columns.map((column) => (
                <label className="checkbox-row" key={column.name}>
                  <input
                    type="checkbox"
                    checked={tableColumns.includes(column.name)}
                    onChange={() => toggleTableColumn(column.name)}
                  />
                  <span className="checkbox-label">
                    {column.name} <span className="type-chip">{column.type}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        )}

        <div className="field">
          <div className="field-header">
            <span className="field-label">Filters (optional)</span>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={addFilter}
              disabled={filters.length >= 10 || columns.length === 0}
            >
              <IconPlus size={14} /> Add filter
            </button>
          </div>
          {filters.length === 0 ? (
            <p className="field-help">No filters applied — all rows are included.</p>
          ) : (
            <div className="filter-list">
              {filters.map((filter, index) => {
                const column = columns.find((item) => item.name === filter.column);
                const valueError = errorFor(`filter.${filter.id}.value`);
                const valueId = fid(`filter-${filter.id}-value`);
                const valueErrorId = `${valueId}-error`;
                return (
                  <div className="filter-row" key={filter.id}>
                    <div className="field">
                      <label htmlFor={fid(`filter-${filter.id}-column`)}>Column</label>
                      <select
                        id={fid(`filter-${filter.id}-column`)}
                        value={filter.column}
                        aria-label={`Filter ${index + 1} column`}
                        onChange={(event) => updateFilterColumn(filter.id, event.target.value)}
                      >
                        {columns.map((item) => (
                          <option key={item.name} value={item.name}>
                            {item.name} ({item.type})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="field filter-operator">
                      <label htmlFor={fid(`filter-${filter.id}-operator`)}>Operator</label>
                      <select
                        id={fid(`filter-${filter.id}-operator`)}
                        value={filter.operator}
                        aria-label={`Filter ${index + 1} operator`}
                        onChange={(event) =>
                          updateFilter(filter.id, {
                            operator: event.target.value as FilterOperator,
                            value: '',
                          })
                        }
                      >
                        {operatorsFor(column?.type).map((operator) => (
                          <option key={operator} value={operator}>
                            {OPERATOR_LABELS[operator]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="field filter-value">
                      <label htmlFor={valueId}>Value</label>
                      {column?.type === 'boolean' ? (
                        <select
                          id={valueId}
                          value={filter.value}
                          aria-label={`Filter ${index + 1} value`}
                          onChange={(event) => updateFilter(filter.id, { value: event.target.value })}
                        >
                          <option value="">Select…</option>
                          <option value="true">true</option>
                          <option value="false">false</option>
                        </select>
                      ) : (
                        <input
                          id={valueId}
                          type={column?.type === 'number' ? 'number' : column?.type === 'date' ? 'date' : 'text'}
                          step={column?.type === 'number' ? 'any' : undefined}
                          value={filter.value}
                          aria-label={`Filter ${index + 1} value`}
                          placeholder={column?.type === 'string' ? 'Text to match' : undefined}
                          aria-invalid={valueError ? 'true' : undefined}
                          aria-describedby={valueError ? valueErrorId : undefined}
                          onChange={(event) => updateFilter(filter.id, { value: event.target.value })}
                          onBlur={() => markTouched(`filter.${filter.id}.value`)}
                        />
                      )}
                      {valueError && (
                        <p className="field-error" id={valueErrorId} role="alert">
                          <IconAlert size={13} /> {valueError}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      className="icon-btn icon-btn-sm filter-remove"
                      aria-label={`Remove filter ${index + 1}`}
                      onClick={() => removeFilter(filter.id)}
                    >
                      <IconTrash size={16} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {!isKpi && (
          <div className="form-row-3">
            <div className="field">
              <label htmlFor={fid('sort-by')}>Sort by</label>
              <select
                id={fid('sort-by')}
                value={sortBy}
                aria-invalid={errorFor('sortBy') ? 'true' : undefined}
                aria-describedby={describedBy('sortBy', errorIdFor('sortBy'))}
                onChange={(event) => setSortBy(event.target.value)}
                onBlur={() => markTouched('sortBy')}
              >
                {sortOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              {errorFor('sortBy') && (
                <p className="field-error" id={errorIdFor('sortBy')} role="alert">
                  <IconAlert size={13} /> {errorFor('sortBy')}
                </p>
              )}
            </div>
            <div className="field">
              <label htmlFor={fid('sort-dir')}>Direction</label>
              <select
                id={fid('sort-dir')}
                value={sortDir}
                disabled={!sortBy}
                onChange={(event) => setSortDir(event.target.value as 'asc' | 'desc')}
              >
                <option value="desc">Descending</option>
                <option value="asc">Ascending</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor={fid('limit')}>Row limit</label>
              <input
                id={fid('limit')}
                type="number"
                min={1}
                max={isTable ? 100 : 50}
                step={1}
                value={limit}
                placeholder={isTable ? 'Default 25' : 'Default 10'}
                aria-invalid={errorFor('limit') ? 'true' : undefined}
                aria-describedby={describedBy('limit', errorIdFor('limit'))}
                onChange={(event) => setLimit(event.target.value)}
                onBlur={() => markTouched('limit')}
              />
              {errorFor('limit') && (
                <p className="field-error" id={errorIdFor('limit')} role="alert">
                  <IconAlert size={13} /> {errorFor('limit')}
                </p>
              )}
              {!errorFor('limit') && (
                <p className="field-help">{isTable ? '1–100 rows' : '1–50 groups'}</p>
              )}
            </div>
          </div>
        )}
      </form>
    </Modal>
  );
}
