import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError, api } from '../api';
import { ConfirmDialog, Modal } from '../components/Modal';
import { IconAlert, IconGrid, IconPlus, IconTrash } from '../components/Icons';
import { useToast } from '../components/Toast';
import { EmptyState, ErrorBanner, InfoBanner, Pill, Skeleton, Spinner } from '../components/Ui';
import { formatDate, pluralize } from '../format';
import type { DashboardDetail, DashboardSummary } from '../types';

function CreateDashboardModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (dashboard: DashboardDetail) => void;
}) {
  const fieldId = useId();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [serverError, setServerError] = useState<string | null>(null);
  const [serverFields, setServerFields] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setName('');
      setDescription('');
      setTouched(new Set());
      setServerError(null);
      setServerFields({});
      setSubmitting(false);
    }
  }, [open]);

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
    setServerFields({});
    try {
      const created = await api.createDashboard({
        name: name.trim(),
        description: description.trim() || undefined,
      });
      onCreated(created);
      onClose();
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.fieldErrors.name) {
          setServerFields(error.fieldErrors);
        } else {
          setServerError(error.message);
        }
      } else {
        setServerError('Could not create the dashboard. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New dashboard"
      subtitle="Give the dashboard a name. You can add widgets after it is created."
      size="sm"
      busy={submitting}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </button>
          <button type="submit" form={`${fieldId}-form`} className="btn btn-primary" disabled={submitting}>
            {submitting && <Spinner size={14} />}
            Create dashboard
          </button>
        </>
      }
    >
      {serverError && (
        <div className="banner banner-error" role="alert">
          <IconAlert size={18} />
          <div className="banner-content">
            <strong>Could not create dashboard</strong>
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
            placeholder="e.g. Q4 Pipeline Review"
            aria-required="true"
            aria-invalid={showError('name') ? 'true' : undefined}
            onChange={(event) => setName(event.target.value)}
            onBlur={() => setTouched((previous) => new Set(previous).add('name'))}
          />
          {showError('name') ? (
            <p className="field-error" role="alert">
              <IconAlert size={13} /> {showError('name')}
            </p>
          ) : (
            <p className="field-help">{name.length}/80 characters</p>
          )}
        </div>
        <div className="field">
          <label htmlFor={`${fieldId}-description`}>Description (optional)</label>
          <textarea
            id={`${fieldId}-description`}
            rows={3}
            value={description}
            maxLength={400}
            placeholder="What should reviewers learn from this dashboard?"
            aria-invalid={showError('description') ? 'true' : undefined}
            onChange={(event) => setDescription(event.target.value)}
            onBlur={() => setTouched((previous) => new Set(previous).add('description'))}
          />
          {showError('description') ? (
            <p className="field-error" role="alert">
              <IconAlert size={13} /> {showError('description')}
            </p>
          ) : (
            <p className="field-help">{description.length}/400 characters</p>
          )}
        </div>
      </form>
    </Modal>
  );
}

export function DashboardsPage() {
  const [dashboards, setDashboards] = useState<DashboardSummary[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DashboardSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  const { notify } = useToast();
  const navigate = useNavigate();

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setDashboards(await api.listDashboards());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load dashboards.');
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
    try {
      await api.deleteDashboard(deleteTarget.id);
      setDashboards((previous) => (previous || []).filter((item) => item.id !== deleteTarget.id));
      notify('success', 'Dashboard deleted', `“${deleteTarget.name}” and its widgets were removed.`);
      setDeleteTarget(null);
    } catch (err) {
      notify('error', 'Could not delete dashboard', err instanceof ApiError ? err.message : 'Please try again.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="page">
      <header className="page-header">
        <div className="page-header-text">
          <span className="eyebrow">WORKSPACE / DASHBOARDS</span>
          <h1>Dashboards</h1>
          <p>Compose live widgets over uploaded CSV/JSON data or the bundled synthetic sample datasets.</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-primary" onClick={() => setCreateOpen(true)}>
            <IconPlus size={16} /> New dashboard
          </button>
        </div>
      </header>

      <InfoBanner>
        This is a single shared demo workspace (no sign-in). Seeded dashboards use synthetic sample data; anything you
        create is stored in this demo database only.
      </InfoBanner>

      {loading && !dashboards && (
        <div className="card-grid" aria-busy="true" aria-label="Loading dashboards">
          {[0, 1, 2].map((item) => (
            <div className="entity-card" key={item}>
              <Skeleton width="55%" height={18} />
              <Skeleton width="90%" height={13} />
              <Skeleton width="40%" height={13} />
              <div className="entity-card-footer">
                <Skeleton width="110px" height={30} radius={8} />
              </div>
            </div>
          ))}
        </div>
      )}

      {error && !loading && <ErrorBanner title="Dashboards unavailable" message={error} onRetry={() => void load()} />}

      {!loading && !error && dashboards && dashboards.length === 0 && (
        <EmptyState
          icon={<IconGrid size={28} />}
          title="No dashboards yet"
          message="Create your first dashboard, then add widgets that aggregate a dataset."
          action={
            <button type="button" className="btn btn-primary" onClick={() => setCreateOpen(true)}>
              <IconPlus size={16} /> New dashboard
            </button>
          }
        />
      )}

      {!error && dashboards && dashboards.length > 0 && (
        <div className="card-grid">
          {dashboards.map((dashboard) => (
            <article className="entity-card" key={dashboard.id} aria-labelledby={`dashboard-${dashboard.id}-name`}>
              <div className="entity-card-head">
                <h2 id={`dashboard-${dashboard.id}-name`} className="entity-card-title">
                  {dashboard.name}
                </h2>
                <Pill tone="neutral">{pluralize(dashboard.widgetCount, 'widget')}</Pill>
              </div>
              <p className="entity-card-desc">
                {dashboard.description || 'No description provided for this dashboard.'}
              </p>
              <p className="entity-card-meta">
                Updated <span title={dashboard.updatedAt}>{formatDate(dashboard.updatedAt)}</span>
              </p>
              <div className="entity-card-footer">
                <Link to={`/dashboards/${dashboard.id}`} className="btn btn-secondary btn-sm">
                  Open dashboard
                </Link>
                <button
                  type="button"
                  className="icon-btn icon-btn-danger"
                  aria-label={`Delete dashboard ${dashboard.name}`}
                  title="Delete dashboard"
                  onClick={() => setDeleteTarget(dashboard)}
                >
                  <IconTrash size={17} />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <CreateDashboardModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(created) => {
          notify('success', 'Dashboard created', `“${created.name}” is ready for widgets.`);
          navigate(`/dashboards/${created.id}`);
        }}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete dashboard?"
        message={
          deleteTarget ? (
            <>
              <strong>{deleteTarget.name}</strong> and its {pluralize(deleteTarget.widgetCount, 'widget')} will be
              permanently removed. Datasets and their rows are kept.
            </>
          ) : null
        }
        confirmLabel="Delete dashboard"
        danger
        busy={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
