import { useCallback, useEffect, useId, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError, api } from '../api';
import { ConfirmDialog, Modal } from '../components/Modal';
import { IconAlert, IconDatabase, IconFile, IconTrash, IconUpload, IconX } from '../components/Icons';
import { useToast } from '../components/Toast';
import { EmptyState, ErrorBanner, InfoBanner, Pill, Skeleton, Spinner } from '../components/Ui';
import { formatDate, sourceLabel } from '../format';
import type { DatasetSummary } from '../types';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function fileValidationError(file: File | null): string | null {
  if (!file) return 'Choose a CSV or JSON file to upload.';
  const lower = file.name.toLowerCase();
  if (!lower.endsWith('.csv') && !lower.endsWith('.json')) {
    return 'Only .csv and .json files are supported.';
  }
  if (file.size === 0) return 'The selected file is empty.';
  if (file.size > MAX_UPLOAD_BYTES) return 'File exceeds the 10 MB upload limit.';
  return null;
}

function UploadModal({
  open,
  onClose,
  onUploaded,
}: {
  open: boolean;
  onClose: () => void;
  onUploaded: (dataset: DatasetSummary) => void;
}) {
  const fieldId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [serverError, setServerError] = useState<string | null>(null);
  const [serverFields, setServerFields] = useState<Record<string, string>>({});

  useEffect(() => {
    if (open) {
      setFile(null);
      setName('');
      setDescription('');
      setDragOver(false);
      setTouched(new Set());
      setUploading(false);
      setProgress(0);
      setServerError(null);
      setServerFields({});
      if (inputRef.current) inputRef.current.value = '';
    }
  }, [open]);

  const fileError = fileValidationError(file);
  const nameError = name.trim().length > 120 ? 'Name must be 120 characters or fewer.' : null;
  const descriptionError = description.trim().length > 500 ? 'Description must be 500 characters or fewer.' : null;
  const hasErrors = Boolean(fileError || nameError || descriptionError);

  const showError = (field: 'file' | 'name' | 'description'): string | undefined => {
    if (serverFields[field]) return serverFields[field];
    if (field === 'file') {
      if (fileError && (file !== null || touched.has('file') || touched.has('all'))) return fileError;
      return undefined;
    }
    if (field === 'name' && nameError && (touched.has('name') || touched.has('all'))) return nameError;
    if (field === 'description' && descriptionError && (touched.has('description') || touched.has('all'))) return descriptionError;
    return undefined;
  };

  const chooseFile = (next: File | null) => {
    setFile(next);
    setServerError(null);
    setServerFields({});
    setTouched((previous) => new Set(previous).add('file'));
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragOver(false);
    const dropped = event.dataTransfer?.files?.[0] || null;
    if (dropped) chooseFile(dropped);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (hasErrors || uploading) {
      setTouched((previous) => new Set(previous).add('all'));
      return;
    }
    if (!file) return;
    setUploading(true);
    setProgress(0);
    setServerError(null);
    setServerFields({});
    try {
      const dataset = await api.uploadDataset({
        file,
        name: name.trim() || undefined,
        description: description.trim() || undefined,
        onProgress: (percent) => setProgress(percent),
      });
      onUploaded(dataset);
      onClose();
    } catch (error) {
      if (error instanceof ApiError) {
        setServerError(error.message);
        setServerFields(error.fieldErrors || {});
      } else {
        setServerError('The upload failed. Please try again.');
      }
      setTouched((previous) => new Set(previous).add('all'));
    } finally {
      setUploading(false);
    }
  };

  const dropClass = `dropzone ${dragOver ? 'drag-over' : ''} ${file ? 'has-file' : ''}`;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Upload dataset"
      subtitle="Upload a CSV file with a header row or a JSON array of flat objects."
      size="md"
      busy={uploading}
      footer={
        <>
          <span className="modal-footer-hint">
            Accepted: .csv, .json · Max 10 MB · Max 50,000 rows
          </span>
          <div className="modal-footer-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={uploading}>
              Cancel
            </button>
            <button
              type="submit"
              form={`${fieldId}-upload`}
              className="btn btn-primary"
              disabled={uploading || hasErrors}
            >
              {uploading ? <Spinner size={14} /> : <IconUpload size={16} />}
              {uploading ? `Uploading ${progress}%` : 'Upload dataset'}
            </button>
          </div>
        </>
      }
    >
      {serverError && (
        <div className="banner banner-error" role="alert">
          <IconAlert size={18} />
          <div className="banner-content">
            <strong>Upload failed</strong>
            <span>{serverError}</span>
          </div>
        </div>
      )}
      <form id={`${fieldId}-upload`} className="form-stack" onSubmit={handleSubmit} noValidate>
        <div className="field">
          <span className="field-label">
            File <span className="required" aria-hidden="true">*</span>
          </span>
          <div
            className={dropClass}
            onDragOver={(event) => {
              event.preventDefault();
              if (!uploading) setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(event) => {
              if (!uploading) handleDrop(event);
            }}
          >
            <input
              ref={inputRef}
              id={`${fieldId}-file`}
              className="sr-only"
              type="file"
              accept=".csv,.json,text/csv,application/json"
              aria-label="Choose a CSV or JSON file"
              disabled={uploading}
              onChange={(event) => chooseFile(event.target.files?.[0] || null)}
            />
            {file ? (
              <div className="file-chip">
                <IconFile size={20} />
                <div className="file-chip-text">
                  <strong>{file.name}</strong>
                  <span className="mono">{formatBytes(file.size)}</span>
                </div>
                <button
                  type="button"
                  className="icon-btn icon-btn-sm"
                  aria-label="Remove selected file"
                  onClick={() => {
                    chooseFile(null);
                    if (inputRef.current) inputRef.current.value = '';
                  }}
                  disabled={uploading}
                >
                  <IconX size={16} />
                </button>
              </div>
            ) : (
              <>
                <div className="dropzone-icon" aria-hidden="true">
                  <IconUpload size={24} />
                </div>
                <p className="dropzone-title">Drag and drop your file here</p>
                <p className="dropzone-help">CSV with header row, or JSON array of objects · max 10 MB</p>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => inputRef.current?.click()}
                  disabled={uploading}
                >
                  Browse files
                </button>
              </>
            )}
            {uploading && (
              <div className="upload-progress">
                <div
                  className="progress-track"
                  role="progressbar"
                  aria-label="Upload progress"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={progress}
                >
                  <span className="progress-fill" style={{ width: `${progress}%` }} />
                </div>
                <span className="mono upload-progress-label">{progress}%</span>
              </div>
            )}
          </div>
          {showError('file') && (
            <p className="field-error" role="alert">
              <IconAlert size={13} /> {showError('file')}
            </p>
          )}
        </div>

        <div className="field">
          <label htmlFor={`${fieldId}-name`}>Dataset name (optional)</label>
          <input
            id={`${fieldId}-name`}
            type="text"
            value={name}
            maxLength={120}
            placeholder="Defaults to the file name"
            aria-invalid={showError('name') ? 'true' : undefined}
            onChange={(event) => setName(event.target.value)}
            onBlur={() => setTouched((previous) => new Set(previous).add('name'))}
            disabled={uploading}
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
            rows={2}
            value={description}
            maxLength={500}
            placeholder="Where does this data come from? Is it synthetic or real?"
            aria-invalid={showError('description') ? 'true' : undefined}
            onChange={(event) => setDescription(event.target.value)}
            onBlur={() => setTouched((previous) => new Set(previous).add('description'))}
            disabled={uploading}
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

export function DatasetsPage() {
  const [datasets, setDatasets] = useState<DatasetSummary[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DatasetSummary | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const { notify } = useToast();
  const navigate = useNavigate();

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setDatasets(await api.listDatasets());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load datasets.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.deleteDataset(deleteTarget.id);
      setDatasets((previous) => (previous || []).filter((item) => item.id !== deleteTarget.id));
      notify('success', 'Dataset deleted', `“${deleteTarget.name}” and its rows were removed.`);
      setDeleteTarget(null);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'dataset_in_use') {
        setDeleteError(err.message);
      } else {
        setDeleteError(err instanceof ApiError ? err.message : 'The dataset could not be deleted. Please try again.');
      }
    } finally {
      setDeleting(false);
    }
  };

  const openDelete = (dataset: DatasetSummary) => {
    setDeleteError(null);
    setDeleteTarget(dataset);
  };

  return (
    <div className="page">
      <header className="page-header">
        <div className="page-header-text">
          <span className="eyebrow">WORKSPACE / DATASET CATALOG</span>
          <h1>Dataset catalog</h1>
          <p>Inspect uploaded CSV/JSON datasets or the synthetic samples that power the seeded demo dashboards.</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-primary" onClick={() => setUploadOpen(true)}>
            <IconUpload size={16} /> Upload dataset
          </button>
        </div>
      </header>

      <InfoBanner>
        Synthetic sample datasets are labeled and contain illustrative values only — not official statistics or client
        data. Uploads accept .csv or .json (array of flat objects): max 10 MB, 50,000 rows and 100 columns.
      </InfoBanner>

      {loading && !datasets && (
        <div className="card-grid" aria-busy="true" aria-label="Loading datasets">
          {[0, 1, 2].map((item) => (
            <div className="entity-card" key={item}>
              <Skeleton width="50%" height={18} />
              <Skeleton width="95%" height={13} />
              <Skeleton width="70%" height={13} />
              <div className="entity-card-footer">
                <Skeleton width="110px" height={30} radius={8} />
              </div>
            </div>
          ))}
        </div>
      )}

      {error && !loading && <ErrorBanner title="Datasets unavailable" message={error} onRetry={() => void load()} />}

      {!loading && !error && datasets && datasets.length === 0 && (
        <EmptyState
          icon={<IconDatabase size={28} />}
          title="No datasets yet"
          message="Upload a CSV or JSON file to start building widgets and dashboards."
          action={
            <button type="button" className="btn btn-primary" onClick={() => setUploadOpen(true)}>
              <IconUpload size={16} /> Upload dataset
            </button>
          }
        />
      )}

      {!error && datasets && datasets.length > 0 && (
        <div className="card-grid">
          {datasets.map((dataset) => (
            <article className="entity-card" key={dataset.id} aria-labelledby={`dataset-${dataset.id}-name`}>
              <div className="entity-card-head">
                <h2 id={`dataset-${dataset.id}-name`} className="entity-card-title">
                  <Link to={`/datasets/${dataset.id}`} className="card-title-link">
                    {dataset.name}
                  </Link>
                </h2>
                <Pill tone={dataset.sourceType === 'SAMPLE' ? 'info' : 'neutral'}>{sourceLabel(dataset.sourceType)}</Pill>
              </div>
              <p className="entity-card-desc">
                {dataset.description || 'No description provided for this dataset.'}
              </p>
              <div className="stat-line mono">
                <span>{dataset.rowCount.toLocaleString('en-US')} rows</span>
                <span aria-hidden="true">·</span>
                <span>{dataset.columnCount} columns</span>
                <span aria-hidden="true">·</span>
                <span>
                  {dataset.usedByWidgetCount === 0
                    ? 'Not used yet'
                    : `Used by ${dataset.usedByWidgetCount} widget${dataset.usedByWidgetCount === 1 ? '' : 's'}`}
                </span>
              </div>
              <p className="entity-card-meta">
                {dataset.originalFilename && <span className="mono">{dataset.originalFilename} · </span>}
                Updated <span title={dataset.updatedAt}>{formatDate(dataset.updatedAt)}</span>
              </p>
              <div className="entity-card-footer">
                <Link to={`/datasets/${dataset.id}`} className="btn btn-secondary btn-sm">
                  Open dataset
                </Link>
                <button
                  type="button"
                  className="icon-btn icon-btn-danger"
                  aria-label={`Delete dataset ${dataset.name}`}
                  title="Delete dataset"
                  onClick={() => openDelete(dataset)}
                >
                  <IconTrash size={17} />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <UploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={(dataset) => {
          notify('success', 'Dataset uploaded', `“${dataset.name}” is ready to preview and use in widgets.`);
          navigate(`/datasets/${dataset.id}`);
        }}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete dataset?"
        message={
          deleteTarget ? (
            <>
              <p>
                <strong>{deleteTarget.name}</strong> and its {deleteTarget.rowCount.toLocaleString('en-US')} rows will
                be permanently removed.
              </p>
              {deleteTarget.usedByWidgetCount > 0 && !deleteError && (
                <p className="confirm-note">
                  This dataset is used by {deleteTarget.usedByWidgetCount} widget
                  {deleteTarget.usedByWidgetCount === 1 ? '' : 's'} — remove those widgets first.
                </p>
              )}
              {deleteError && (
                <p className="field-error confirm-error" role="alert">
                  <IconAlert size={14} /> {deleteError}
                </p>
              )}
            </>
          ) : null
        }
        confirmLabel="Delete dataset"
        danger
        busy={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => {
          setDeleteTarget(null);
          setDeleteError(null);
        }}
      />
    </div>
  );
}
