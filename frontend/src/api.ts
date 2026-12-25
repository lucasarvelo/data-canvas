import type {
  ApiErrorBody,
  DashboardData,
  DashboardDetail,
  DashboardSummary,
  DatasetDetail,
  DatasetSummary,
  RowsPage,
  Widget,
  WidgetInput,
  WidgetLayout,
} from './types';

export class ApiError extends Error {
  status: number;
  code: string;
  fieldErrors: Record<string, string>;
  widgetCount?: number;

  constructor(status: number, body: Partial<ApiErrorBody> | null) {
    super(body?.message || 'The request could not be completed.');
    this.name = 'ApiError';
    this.status = status;
    this.code = body?.error || 'request_failed';
    this.fieldErrors = body?.fieldErrors || {};
    this.widgetCount = body?.widgetCount;
  }
}

async function parseError(response: Response): Promise<ApiError> {
  let body: Partial<ApiErrorBody> | null = null;
  try {
    body = (await response.json()) as Partial<ApiErrorBody>;
  } catch {
    body = null;
  }
  return new ApiError(response.status, body);
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiError(0, {
      error: 'network_error',
      message: 'Could not reach the Data Canvas API. Check the connection and try again.',
    });
  }
  if (!response.ok) {
    throw await parseError(response);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

function jsonInit(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

export interface UploadArgs {
  file: File;
  name?: string;
  description?: string;
  onProgress?: (percent: number) => void;
}

function uploadDataset({ file, name, description, onProgress }: UploadArgs): Promise<DatasetSummary> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/datasets/upload');
    xhr.responseType = 'text';
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };
    xhr.onload = () => {
      let body: unknown = null;
      try {
        body = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        body = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && body) {
        if (onProgress) onProgress(100);
        resolve(body as DatasetSummary);
      } else {
        reject(new ApiError(xhr.status, (body as Partial<ApiErrorBody> | null) || {
          error: 'upload_failed',
          message: 'The upload failed. Please try again.',
        }));
      }
    };
    xhr.onerror = () => {
      reject(new ApiError(0, {
        error: 'network_error',
        message: 'Could not reach the Data Canvas API. Check the connection and try again.',
      }));
    };
    const form = new FormData();
    form.append('file', file);
    if (name && name.trim()) form.append('name', name.trim());
    if (description && description.trim()) form.append('description', description.trim());
    xhr.send(form);
  });
}

export const api = {
  listDatasets: () => request<DatasetSummary[]>('/api/datasets'),
  getDataset: (id: string) => request<DatasetDetail>(`/api/datasets/${encodeURIComponent(id)}`),
  getDatasetRows: (id: string, page: number, size: number, search: string) => {
    const params = new URLSearchParams({ page: String(page), size: String(size) });
    if (search.trim()) params.set('search', search.trim());
    return request<RowsPage>(`/api/datasets/${encodeURIComponent(id)}/rows?${params.toString()}`);
  },
  uploadDataset,
  deleteDataset: (id: string) => request<void>(`/api/datasets/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  listDashboards: () => request<DashboardSummary[]>('/api/dashboards'),
  createDashboard: (input: { name: string; description?: string }) =>
    request<DashboardDetail>('/api/dashboards', jsonInit('POST', input)),
  getDashboard: (id: string) => request<DashboardDetail>(`/api/dashboards/${encodeURIComponent(id)}`),
  updateDashboard: (id: string, input: { name: string; description?: string }) =>
    request<DashboardDetail>(`/api/dashboards/${encodeURIComponent(id)}`, jsonInit('PUT', input)),
  deleteDashboard: (id: string) =>
    request<void>(`/api/dashboards/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getDashboardData: (id: string) =>
    request<DashboardData>(`/api/dashboards/${encodeURIComponent(id)}/data`),
  createWidget: (dashboardId: string, input: WidgetInput) =>
    request<Widget>(`/api/dashboards/${encodeURIComponent(dashboardId)}/widgets`, jsonInit('POST', input)),
  updateWidget: (widgetId: string, input: WidgetInput) =>
    request<Widget>(`/api/widgets/${encodeURIComponent(widgetId)}`, jsonInit('PUT', input)),
  deleteWidget: (widgetId: string) =>
    request<void>(`/api/widgets/${encodeURIComponent(widgetId)}`, { method: 'DELETE' }),
  updateLayout: (dashboardId: string, items: Array<WidgetLayout & { id: string }>) =>
    request<DashboardDetail>(
      `/api/dashboards/${encodeURIComponent(dashboardId)}/layout`,
      jsonInit('PUT', items),
    ),
};
