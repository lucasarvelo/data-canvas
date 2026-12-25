import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { ToastProvider } from '../components/Toast';
import { DashboardPage } from '../pages/DashboardPage';
import type { DashboardData, Widget, WidgetData } from '../types';
import {
  barWidget,
  jsonResponse,
  kpiWidget,
  makeDashboard,
  makeDataset,
  mockFetch,
  tableWidget,
  widgetData,
} from './utils';

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/dashboards/dash1']}>
      <ToastProvider>
        <Routes>
          <Route path="/dashboards/:id" element={<DashboardPage />} />
          <Route path="/" element={<div>Dashboards home</div>} />
        </Routes>
      </ToastProvider>
    </MemoryRouter>,
  );
}

function dataForWidgets(widgets: Widget[]): DashboardData {
  const widgetsData: WidgetData[] = widgets.map((widget) => {
    const known = widgetData[widget.id];
    if (known) return known;
    if (widget.chartType === 'KPI') {
      return { widgetId: widget.id, chartType: 'KPI', kpi: { value: 3, label: widget.title } };
    }
    if (widget.chartType === 'TABLE') {
      return {
        widgetId: widget.id,
        chartType: 'TABLE',
        columns: ['region'],
        rows: [{ region: 'Norte' }],
        totalRows: 1,
      };
    }
    return {
      widgetId: widget.id,
      chartType: widget.chartType,
      labels: ['Norte', 'Sur'],
      series: [{ key: 'metric', name: 'Count', values: [2, 1] }],
    };
  });
  return { dashboardId: 'dash1', widgets: widgetsData };
}

function setupStatefulMock(options?: { failFirstData?: boolean }) {
  let widgets: Widget[] = [kpiWidget, barWidget, tableWidget].map((widget) => ({
    ...widget,
    config: JSON.parse(JSON.stringify(widget.config)),
    layout: { ...widget.layout },
  }));
  let dataCalls = 0;

  const fetchMock = mockFetch((url, init) => {
    const method = init?.method || 'GET';
    if (url === '/api/dashboards/dash1' && method === 'GET') {
      return jsonResponse(makeDashboard({ widgets }));
    }
    if (url === '/api/dashboards/dash1/data' && method === 'GET') {
      dataCalls += 1;
      if (options?.failFirstData && dataCalls === 1) {
        return jsonResponse({ error: 'internal_error', message: 'Data compute failed.' }, 500);
      }
      return jsonResponse(dataForWidgets(widgets));
    }
    if (url === '/api/dashboards/dash1/layout' && method === 'PUT') {
      const items = JSON.parse(String(init?.body)) as Array<{ id: string; x: number; y: number; w: number; h: number }>;
      widgets = widgets.map((widget) => {
        const item = items.find((entry) => entry.id === widget.id);
        return item
          ? { ...widget, layout: { x: item.x, y: item.y, w: item.w, h: item.h } }
          : widget;
      });
      return jsonResponse(makeDashboard({ widgets }));
    }
    if (url === '/api/dashboards/dash1/widgets' && method === 'POST') {
      const body = JSON.parse(String(init?.body));
      const created: Widget = {
        id: `w-new-${widgets.length + 1}`,
        dashboardId: 'dash1',
        title: body.title,
        datasetId: body.datasetId,
        chartType: body.chartType,
        config: body.config,
        layout: { x: 0, y: 9, w: 6, h: 4 },
        createdAt: '2026-12-25T10:00:00Z',
        updatedAt: '2026-12-25T10:00:00Z',
      };
      widgets = [...widgets, created];
      return jsonResponse(created, 201);
    }
    if (url.startsWith('/api/widgets/') && method === 'DELETE') {
      const id = url.split('/').pop() as string;
      widgets = widgets.filter((widget) => widget.id !== id);
      return jsonResponse(undefined, 204);
    }
    return undefined;
  });
  return { fetchMock, getWidgets: () => widgets, getDataCalls: () => dataCalls };
}

describe('DashboardPage', () => {
  it('renders seeded-style widgets immediately and refreshes data on demand', async () => {
    const user = userEvent.setup();
    const { fetchMock, getDataCalls } = setupStatefulMock();
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Sales Performance' })).toBeInTheDocument();
    expect(await screen.findByTestId('kpi-value')).toHaveTextContent('675');
    expect(screen.getByRole('heading', { name: 'Total revenue' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Revenue by region' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Top rows' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Este' })).toBeInTheDocument();
    expect(screen.getByText(/Saved ·/)).toBeInTheDocument();
    expect(screen.getByText('Includes synthetic sample data')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'View as table' }));
    expect(screen.getByRole('button', { name: 'View as chart' })).toBeInTheDocument();
    expect(screen.getByRole('rowheader', { name: 'Este' })).toBeInTheDocument();

    const before = getDataCalls();
    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(getDataCalls()).toBe(before + 1));
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/dashboards/dash1/data')).toBe(true);
  });

  it('edits layout with keyboard controls, saves it, and discards further changes', async () => {
    const user = userEvent.setup();
    const { fetchMock } = setupStatefulMock();
    renderPage();
    await screen.findByTestId('kpi-value');

    expect(screen.queryByRole('button', { name: 'Layout options for Total revenue' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Edit' }));

    const saveButton = screen.getByRole('button', { name: 'Save dashboard' });
    expect(saveButton).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Drag Total revenue to move' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Drag to resize Total revenue' })).toBeInTheDocument();
    expect(screen.getByText(/Saved ·/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Layout options for Total revenue' }));
    await user.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Move down' }));
    expect(screen.getByText('Unsaved layout changes')).toBeInTheDocument();
    expect(saveButton).toBeEnabled();

    await user.click(saveButton);
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/dashboards/dash1/layout',
        expect.objectContaining({ method: 'PUT' }),
      ),
    );
    const layoutCall = fetchMock.mock.calls.find(
      ([url, init]) => url === '/api/dashboards/dash1/layout' && init?.method === 'PUT',
    );
    const body = JSON.parse(String(layoutCall?.[1]?.body)) as Array<{
      id: string;
      x: number;
      y: number;
      w: number;
      h: number;
    }>;
    expect(body.find((item) => item.id === 'w1')).toEqual({ id: 'w1', x: 0, y: 1, w: 3, h: 2 });
    expect(body.find((item) => item.id === 'w2')).toEqual({ id: 'w2', x: 6, y: 0, w: 6, h: 4 });

    expect(await screen.findByText('Layout saved')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Unsaved layout changes')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Save dashboard' })).toBeDisabled();

    // Widen is valid now that the KPI moved down a row, then discard it.
    await user.click(screen.getByRole('button', { name: 'Layout options for Total revenue' }));
    await user.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Widen' }));
    expect(screen.getByText('Unsaved layout changes')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(screen.queryByText('Unsaved layout changes')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save dashboard' })).toBeDisabled();
  });

  it('confirms before leaving edit mode with unsaved layout changes', async () => {
    const user = userEvent.setup();
    setupStatefulMock();
    renderPage();
    await screen.findByTestId('kpi-value');

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.click(screen.getByRole('button', { name: 'Layout options for Total revenue' }));
    await user.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Widen' }));
    expect(screen.getByText('Unsaved layout changes')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'View' }));
    let dialog = screen.getByRole('dialog', { name: 'Discard unsaved layout changes?' });
    await user.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByRole('button', { name: 'Save dashboard' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'View' }));
    dialog = screen.getByRole('dialog', { name: 'Discard unsaved layout changes?' });
    await user.click(within(dialog).getByRole('button', { name: 'Discard changes' }));
    expect(await screen.findByRole('button', { name: 'Add widget' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save dashboard' })).not.toBeInTheDocument();
  });

  it('adds a widget through the builder modal', async () => {
    const user = userEvent.setup();
    const { fetchMock, getWidgets } = setupStatefulMock();
    renderPage();
    await screen.findByTestId('kpi-value');

    await user.click(screen.getByRole('button', { name: 'Add widget' }));
    const dialog = screen.getByRole('dialog', { name: 'Add widget' });
    await user.type(within(dialog).getByLabelText(/Widget title/), 'Deals by region');
    await user.selectOptions(within(dialog).getByLabelText(/Dimension/), 'region');
    await user.click(within(dialog).getByRole('button', { name: 'Add to dashboard' }));

    expect(await screen.findByRole('heading', { name: 'Deals by region' })).toBeInTheDocument();
    const postCall = fetchMock.mock.calls.find(
      ([url, init]) => url === '/api/dashboards/dash1/widgets' && init?.method === 'POST',
    );
    expect(postCall).toBeTruthy();
    const body = JSON.parse(String(postCall?.[1]?.body));
    expect(body.title).toBe('Deals by region');
    expect(body.datasetId).toBe('ds1');
    expect(body.chartType).toBe('BAR');
    expect(body.config.dimension).toBe('region');
    expect(body.config.metrics[0].aggregation).toBe('count');
    expect(body.layout).toBeUndefined();
    expect(getWidgets()).toHaveLength(4);
  });

  it('removes a widget after confirmation', async () => {
    const user = userEvent.setup();
    const { fetchMock } = setupStatefulMock();
    renderPage();
    await screen.findByTestId('kpi-value');

    await user.click(screen.getByRole('button', { name: 'Widget actions for Total revenue' }));
    await user.click(
      within(screen.getByRole('menu', { name: 'Widget actions for Total revenue' })).getByRole('menuitem', {
        name: 'Remove widget',
      }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Remove widget?' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove widget' }));

    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Total revenue' })).not.toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith('/api/widgets/w1', expect.objectContaining({ method: 'DELETE' }));
    expect(await screen.findByText('Widget removed')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Revenue by region' })).toBeInTheDocument();
  });

  it('shows a data error banner and per-widget retry, then recovers', async () => {
    const user = userEvent.setup();
    const { getDataCalls } = setupStatefulMock({ failFirstData: true });
    renderPage();
    await screen.findByRole('heading', { name: 'Sales Performance' });

    expect(await screen.findByText('Widget data unavailable')).toBeInTheDocument();
    expect(screen.getAllByText('Data compute failed.').length).toBeGreaterThan(0);
    const retryButtons = screen.getAllByRole('button', { name: 'Retry' });
    await user.click(retryButtons[0]);

    expect(await screen.findByTestId('kpi-value')).toHaveTextContent('675');
    expect(getDataCalls()).toBe(2);
  });

  it('shows an empty canvas state when a dashboard has no widgets', async () => {
    mockFetch((url) => {
      if (url === '/api/dashboards/dash1') {
        return jsonResponse(makeDashboard({ widgets: [], datasets: [makeDataset()] }));
      }
      if (url === '/api/dashboards/dash1/data') return jsonResponse({ dashboardId: 'dash1', widgets: [] });
      return undefined;
    });
    renderPage();
    expect(await screen.findByText('No widgets yet')).toBeInTheDocument();
  });
});
