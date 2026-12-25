import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { DashboardsPage } from '../pages/DashboardsPage';
import { ToastProvider } from '../components/Toast';
import { jsonResponse, mockFetch } from './utils';

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <ToastProvider>
        <Routes>
          <Route path="/" element={<DashboardsPage />} />
          <Route path="/dashboards/:id" element={<div>Dashboard route</div>} />
        </Routes>
      </ToastProvider>
    </MemoryRouter>,
  );
}

const sampleDashboards = [
  {
    id: 'd1',
    name: 'Sales Performance',
    description: 'Synthetic regional sales demo.',
    widgetCount: 5,
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-20T10:00:00Z',
  },
  {
    id: 'd2',
    name: 'Support Operations',
    description: null,
    widgetCount: 0,
    createdAt: '2026-12-02T10:00:00Z',
    updatedAt: '2026-12-21T10:00:00Z',
  },
];

describe('DashboardsPage', () => {
  it('lists dashboards and creates a new dashboard from the modal', async () => {
    const user = userEvent.setup();
    const fetchMock = mockFetch((url, init) => {
      const method = init?.method || 'GET';
      if (url === '/api/dashboards' && method === 'GET') return jsonResponse(sampleDashboards);
      if (url === '/api/dashboards' && method === 'POST') {
        return jsonResponse(
          {
            id: 'd-new',
            name: 'Q4 Review',
            description: null,
            widgets: [],
            datasets: [],
            createdAt: '2026-12-25T10:00:00Z',
            updatedAt: '2026-12-25T10:00:00Z',
          },
          201,
        );
      }
      return undefined;
    });
    renderPage();

    expect(await screen.findByText('Sales Performance')).toBeInTheDocument();
    expect(screen.getByText('Support Operations')).toBeInTheDocument();
    expect(screen.getByText('5 widgets')).toBeInTheDocument();
    expect(screen.getByText('0 widgets')).toBeInTheDocument();
    expect(screen.getByText('Synthetic regional sales demo.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'New dashboard' }));
    const dialog = screen.getByRole('dialog', { name: 'New dashboard' });

    await user.click(within(dialog).getByRole('button', { name: 'Create dashboard' }));
    expect(within(dialog).getByText('Dashboard name is required.')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith('/api/dashboards', expect.objectContaining({ method: 'POST' }));

    await user.type(within(dialog).getByLabelText(/Dashboard name/), 'Q4 Review');
    await user.click(within(dialog).getByRole('button', { name: 'Create dashboard' }));

    expect(await screen.findByText('Dashboard route')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/dashboards',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ name: 'Q4 Review' }) }),
    );
  });

  it('shows server field errors inside the create modal without losing input', async () => {
    const user = userEvent.setup();
    mockFetch((url, init) => {
      const method = init?.method || 'GET';
      if (url === '/api/dashboards' && method === 'GET') return jsonResponse(sampleDashboards);
      if (url === '/api/dashboards' && method === 'POST') {
        return jsonResponse(
          { error: 'validation_error', message: 'Validation failed.', fieldErrors: { name: 'Name is already taken.' } },
          400,
        );
      }
      return undefined;
    });
    renderPage();
    await screen.findByText('Sales Performance');

    await user.click(screen.getByRole('button', { name: 'New dashboard' }));
    const dialog = screen.getByRole('dialog', { name: 'New dashboard' });
    await user.type(within(dialog).getByLabelText(/Dashboard name/), 'Duplicate name');
    await user.click(within(dialog).getByRole('button', { name: 'Create dashboard' }));

    expect(await within(dialog).findByText('Name is already taken.')).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Dashboard name/)).toHaveValue('Duplicate name');
    expect(screen.queryByText('Dashboard route')).not.toBeInTheDocument();
  });

  it('deletes a dashboard after confirmation', async () => {
    const user = userEvent.setup();
    let dashboards = [...sampleDashboards];
    const fetchMock = mockFetch((url, init) => {
      const method = init?.method || 'GET';
      if (url === '/api/dashboards' && method === 'GET') return jsonResponse(dashboards);
      if (url === '/api/dashboards/d1' && method === 'DELETE') {
        dashboards = dashboards.filter((item) => item.id !== 'd1');
        return jsonResponse(undefined, 204);
      }
      return undefined;
    });
    renderPage();
    await screen.findByText('Sales Performance');

    await user.click(screen.getByRole('button', { name: 'Delete dashboard Sales Performance' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete dashboard?' });
    expect(within(dialog).getByText(/5 widgets/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Delete dashboard' }));
    await waitFor(() => expect(screen.queryByText('Sales Performance')).not.toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith('/api/dashboards/d1', expect.objectContaining({ method: 'DELETE' }));
    expect(await screen.findByText('Dashboard deleted')).toBeInTheDocument();
    expect(screen.getByText('Support Operations')).toBeInTheDocument();
  });

  it('shows the empty state when there are no dashboards', async () => {
    mockFetch((url) => (url === '/api/dashboards' ? jsonResponse([]) : undefined));
    renderPage();
    expect(await screen.findByText('No dashboards yet')).toBeInTheDocument();
  });

  it('shows an error banner with retry when loading fails', async () => {
    const user = userEvent.setup();
    let calls = 0;
    mockFetch((url) => {
      if (url !== '/api/dashboards') return undefined;
      calls += 1;
      if (calls === 1) {
        return jsonResponse({ error: 'internal_error', message: 'Database is warming up.' }, 500);
      }
      return jsonResponse(sampleDashboards);
    });
    renderPage();

    expect(await screen.findByText('Dashboards unavailable')).toBeInTheDocument();
    expect(screen.getByText('Database is warming up.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Sales Performance')).toBeInTheDocument();
    expect(calls).toBe(2);
  });
});
