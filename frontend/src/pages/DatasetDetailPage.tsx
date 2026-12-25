import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiError, api } from '../api';
import { ConfirmDialog } from '../components/Modal';
import {
  IconAlert,
  IconArrowLeft,
  IconChevronLeft,
  IconChevronRight,
  IconDatabase,
  IconSearch,
  IconTrash,
  IconX,
} from '../components/Icons';
import { useToast } from '../components/Toast';
import { EmptyState, ErrorBanner, InfoBanner, Pill, Skeleton } from '../components/Ui';
import { formatCell, formatDate, sourceLabel } from '../format';
import type { DatasetDetail, RowsPage } from '../types';

const PAGE_SIZES = [10, 25, 50];

function pageNumbers(current: number, totalPages: number): Array<number | '…'> {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, index) => index);
  const pages = new Set<number>([0, totalPages - 1, current - 1, current, current + 1]);
  const sorted = Array.from(pages)
    .filter((page) => page >= 0 && page < totalPages)
    .sort((a, b) => a - b);
  const result: Array<number | '…'> = [];
  sorted.forEach((page, index) => {
    if (index > 0 && page - sorted[index - 1] > 1) result.push('…');
    result.push(page);
  });
  return result;
}

export function DatasetDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { notify } = useToast();

  const [detail, setDetail] = useState<DatasetDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(true);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [rowsPage, setRowsPage] = useState<RowsPage | null>(null);
  const [rowsLoading, setRowsLoading] = useState(true);
  const [rowsError, setRowsError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(25);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    setDetailLoading(true);
    setDetailError(null);
    try {
      setDetail(await api.getDataset(id));
    } catch (err) {
      setDetailError(err instanceof ApiError ? err.message : 'Could not load this dataset.');
    } finally {
      setDetailLoading(false);
    }
  }, [id]);

  useEffect(() => {
    setDetail(null);
    setRowsPage(null);
    setSearchInput('');
    setDebouncedSearch('');
    setPage(0);
    setSize(25);
    void loadDetail();
  }, [id, loadDetail]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      setDebouncedSearch(searchInput);
      setPage(0);
    }, 250);
    return () => window.clearTimeout(handle);
  }, [searchInput]);

  const loadRows = useCallback(async () => {
    if (!id) return;
    setRowsLoading(true);
    setRowsError(null);
    try {
      const result = await api.getDatasetRows(id, page, size, debouncedSearch);
      setRowsPage(result);
    } catch (err) {
      setRowsError(err instanceof ApiError ? err.message : 'Could not load rows for this dataset.');
    } finally {
      setRowsLoading(false);
    }
  }, [id, page, size, debouncedSearch]);

  useEffect(() => {
    let cancelled = false;
    setRowsLoading(true);
    setRowsError(null);
    api
      .getDatasetRows(id, page, size, debouncedSearch)
      .then((result) => {
        if (!cancelled) setRowsPage(result);
      })
      .catch((err) => {
        if (!cancelled) setRowsError(err instanceof ApiError ? err.message : 'Could not load rows for this dataset.');
      })
      .finally(() => {
        if (!cancelled) setRowsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, page, size, debouncedSearch]);

  const total = rowsPage?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / size));

  useEffect(() => {
    if (rowsPage && page > totalPages - 1) {
      setPage(Math.max(0, totalPages - 1));
    }
  }, [rowsPage, page, totalPages]);

  const columns = detail?.columns ?? [];
  const rows = rowsPage?.rows ?? [];
  const searchActive = debouncedSearch.trim() !== '';

  const showingFrom = total === 0 ? 0 : page * size + 1;
  const showingTo = Math.min(total, (page + 1) * size);
  const pages = useMemo(() => pageNumbers(page, totalPages), [page, totalPages]);

  const handleDelete = async () => {
    if (!detail) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.deleteDataset(detail.id);
      notify('success', 'Dataset deleted', `“${detail.name}” and its rows were removed.`);
      navigate('/datasets');
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : 'The dataset could not be deleted. Please try again.');
    } finally {
      setDeleting(false);
    }
  };

  const onSearchChange = (event: ChangeEvent<HTMLInputElement>) => {
    setSearchInput(event.target.value);
  };

  const clearSearch = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setPage(0);
  };

  if (detailLoading && !detail) {
    return (
      <div className="page" aria-busy="true" aria-label="Loading dataset">
        <div className="back-link-row">
          <Skeleton width="140px" height={14} />
        </div>
        <div className="page-header">
          <div className="page-header-text">
            <Skeleton width="90px" height={12} />
            <Skeleton width="320px" height={28} />
            <Skeleton width="480px" height={14} />
          </div>
        </div>
        <div className="dataset-layout">
          <div className="card schema-rail">
            {[0, 1, 2, 3, 4, 5].map((item) => (
              <div className="skeleton-row" key={item}>
                <Skeleton width="60%" height={14} />
                <Skeleton width="36px" height={18} />
              </div>
            ))}
          </div>
          <div className="card preview-card">
            <div className="skeleton-row">
              <Skeleton width="220px" height={36} radius={8} />
            </div>
            {[0, 1, 2, 3, 4, 5, 6].map((item) => (
              <div className="skeleton-row" key={item}>
                <Skeleton width="100%" height={18} />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (detailError || !detail) {
    return (
      <div className="page">
        <div className="back-link-row">
          <Link to="/datasets" className="back-link">
            <IconArrowLeft size={16} /> Dataset catalog
          </Link>
        </div>
        <ErrorBanner
          title="Dataset unavailable"
          message={detailError || 'Dataset not found.'}
          onRetry={() => void loadDetail()}
        />
        <EmptyState
          icon={<IconDatabase size={28} />}
          title="Could not open this dataset"
          message="It may have been deleted, or the Data Canvas API is offline."
          action={
            <Link to="/datasets" className="btn btn-secondary">
              Back to datasets
            </Link>
          }
        />
      </div>
    );
  }

  const isSample = detail.sourceType === 'SAMPLE';
  const deleteBlocked = detail.usedByWidgetCount > 0;

  return (
    <div className="page">
      <div className="back-link-row">
        <Link to="/datasets" className="back-link">
          <IconArrowLeft size={16} /> Dataset catalog
        </Link>
      </div>

      <header className="page-header">
        <div className="page-header-text">
          <span className="eyebrow">DATASET / {isSample ? 'SYNTHETIC SAMPLE' : 'UPLOADED'}</span>
          <h1>{detail.name}</h1>
          <p>{detail.description || 'No description provided for this dataset.'}</p>
          <div className="meta-row">
            <Pill tone={isSample ? 'info' : 'neutral'}>{sourceLabel(detail.sourceType)}</Pill>
            <span className="meta-item mono">{detail.rowCount.toLocaleString('en-US')} rows</span>
            <span className="meta-item mono">{detail.columnCount} columns</span>
            <span className="meta-item">
              {detail.usedByWidgetCount === 0
                ? 'Not used by any widget'
                : `Used by ${detail.usedByWidgetCount} widget${detail.usedByWidgetCount === 1 ? '' : 's'}`}
            </span>
            <span className="meta-item" title={detail.updatedAt}>
              Updated {formatDate(detail.updatedAt)}
            </span>
            {detail.originalFilename && <span className="meta-item mono">{detail.originalFilename}</span>}
          </div>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="btn btn-secondary btn-danger-outline"
            onClick={() => {
              setDeleteError(null);
              setDeleteOpen(true);
            }}
            disabled={deleteBlocked}
            title={
              deleteBlocked
                ? `Used by ${detail.usedByWidgetCount} widget(s). Remove those widgets before deleting.`
                : 'Delete dataset'
            }
          >
            <IconTrash size={16} /> Delete dataset
          </button>
        </div>
      </header>

      {isSample && (
        <InfoBanner>
          Synthetic sample data — values are generated for demo purposes and are not official statistics or client data.
        </InfoBanner>
      )}
      {deleteBlocked && (
        <InfoBanner tone="warning">
          This dataset is used by {detail.usedByWidgetCount} widget{detail.usedByWidgetCount === 1 ? '' : 's'}. Remove
          those widgets from their dashboards before deleting the dataset.
        </InfoBanner>
      )}

      <div className="dataset-layout">
        <aside className="card schema-rail" aria-label="Dataset schema">
          <div className="schema-rail-head">
            <h2 className="card-title">Schema</h2>
            <span className="mono micro">{detail.columnCount} fields</span>
          </div>
          <ul className="schema-list">
            {columns.map((column) => (
              <li key={column.name} className="schema-field">
                <div className="schema-field-main">
                  <span className="schema-name" title={column.name}>{column.name}</span>
                  <span className={`type-chip type-${column.type}`}>{column.type}</span>
                </div>
                {column.nullable && <span className="schema-nullable">nullable</span>}
              </li>
            ))}
          </ul>
        </aside>

        <section className="card preview-card" aria-labelledby="preview-heading">
          <div className="preview-toolbar">
            <div>
              <h2 id="preview-heading" className="card-title">Data preview</h2>
              <p className="preview-sub">First rows from dataset_rows, ordered as uploaded.</p>
            </div>
            <div className="search-field">
              <IconSearch size={16} />
              <input
                type="search"
                value={searchInput}
                placeholder="Search values in this dataset…"
                aria-label="Search dataset rows"
                onChange={onSearchChange}
              />
              {searchInput && (
                <button type="button" className="icon-btn icon-btn-sm" aria-label="Clear search text" onClick={clearSearch}>
                  <IconX size={15} />
                </button>
              )}
            </div>
          </div>

          <div className="preview-count-row">
            <span className="mono micro" role="status" aria-live="polite">
              {rowsLoading && !rowsPage
                ? 'Loading rows…'
                : searchActive
                  ? `${total.toLocaleString('en-US')} row${total === 1 ? '' : 's'} matching “${debouncedSearch.trim()}”`
                  : `${total.toLocaleString('en-US')} row${total === 1 ? '' : 's'}`}
            </span>
            {rowsLoading && rowsPage && <span className="mono micro">Refreshing…</span>}
          </div>

          {rowsError && (
            <ErrorBanner
              title="Rows unavailable"
              message={rowsError}
              onRetry={() => void loadRows()}
            />
          )}

          {!rowsPage && rowsLoading && !rowsError && (
            <div className="table-skeleton" aria-busy="true" aria-label="Loading rows">
              {[0, 1, 2, 3, 4, 5, 6, 7].map((row) => (
                <div className="skeleton-row" key={row}>
                  <Skeleton width="100%" height={18} />
                </div>
              ))}
            </div>
          )}

          {rowsPage && !rowsError && rows.length === 0 && (
            <div className="table-empty">
              <EmptyState
                icon={searchActive ? <IconSearch size={24} /> : <IconDatabase size={24} />}
                title={searchActive ? 'No rows match your search' : 'No rows to show'}
                message={
                  searchActive
                    ? 'No values in this dataset contain that text. Try a different term.'
                    : 'This dataset has no rows on this page.'
                }
                action={
                  searchActive ? (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={clearSearch}>
                      Clear search
                    </button>
                  ) : undefined
                }
              />
            </div>
          )}

          {rowsPage && !rowsError && rows.length > 0 && (
            <>
              <div className={`table-scroll preview-table-scroll ${rowsLoading ? 'is-loading' : ''}`} aria-busy={rowsLoading}>
                <table className="data-table">
                  <thead>
                    <tr>
                      {columns.map((column) => (
                        <th key={column.name} scope="col" className={column.type === 'number' ? 'num' : ''}>
                          {column.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, rowIndex) => (
                      <tr key={page * size + rowIndex}>
                        {columns.map((column) => {
                          const value = row[column.name] ?? null;
                          const numeric = column.type === 'number';
                          return (
                            <td key={column.name} className={numeric ? 'num mono' : column.type === 'date' ? 'mono' : ''}>
                              {formatCell(value, column.type)}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="pagination">
                <span className="pagination-info mono">
                  Showing {showingFrom.toLocaleString('en-US')}–{showingTo.toLocaleString('en-US')} of{' '}
                  {total.toLocaleString('en-US')}
                </span>
                <div className="pagination-controls">
                  <label className="page-size-label">
                    <span className="sr-only">Rows per page</span>
                    <select
                      value={size}
                      aria-label="Rows per page"
                      onChange={(event) => {
                        setSize(Number(event.target.value));
                        setPage(0);
                      }}
                    >
                      {PAGE_SIZES.map((option) => (
                        <option key={option} value={option}>
                          {option} / page
                        </option>
                      ))}
                    </select>
                  </label>
                  <nav className="pager" aria-label="Preview pagination">
                    <button
                      type="button"
                      className="pager-btn"
                      aria-label="Previous page"
                      disabled={page === 0 || rowsLoading}
                      onClick={() => setPage((value) => Math.max(0, value - 1))}
                    >
                      <IconChevronLeft size={16} />
                    </button>
                    {pages.map((entry, index) =>
                      entry === '…' ? (
                        <span key={`gap-${index}`} className="pager-gap" aria-hidden="true">
                          …
                        </span>
                      ) : (
                        <button
                          key={entry}
                          type="button"
                          className={`pager-btn ${entry === page ? 'active' : ''}`}
                          aria-label={`Page ${entry + 1}`}
                          aria-current={entry === page ? 'page' : undefined}
                          onClick={() => setPage(entry)}
                        >
                          {entry + 1}
                        </button>
                      ),
                    )}
                    <button
                      type="button"
                      className="pager-btn"
                      aria-label="Next page"
                      disabled={page >= totalPages - 1 || rowsLoading}
                      onClick={() => setPage((value) => Math.min(totalPages - 1, value + 1))}
                    >
                      <IconChevronRight size={16} />
                    </button>
                  </nav>
                </div>
              </div>
            </>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={deleteOpen}
        title="Delete dataset?"
        message={
          <>
            <p>
              <strong>{detail.name}</strong> and its {detail.rowCount.toLocaleString('en-US')} rows will be permanently
              removed. Any dashboard widget using it would block deletion.
            </p>
            {deleteError && (
              <p className="field-error confirm-error" role="alert">
                <IconAlert size={14} /> {deleteError}
              </p>
            )}
          </>
        }
        confirmLabel="Delete dataset"
        danger
        busy={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteOpen(false)}
      />
    </div>
  );
}
