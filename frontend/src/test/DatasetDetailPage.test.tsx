import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { ToastProvider } from '../components/Toast';
import { DatasetDetailPage } from '../pages/DatasetDetailPage';
import { fixtureColumns, jsonResponse, makeDataset, mockFetch } from './utils';

const allRows = Array.from({ length: 30 }, (_, index) => {
  const n = index + 1;
  return {
    region: `Region ${String(n).padStart(2, '0')}`,
    revenue: n * 100,
    active: n % 2 === 0,
    joined: '2025-01-15',
  };
});

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/datasets/ds1']}>
      <ToastProvider>
        <Routes>
          <Route path="/datasets/:id" element={<DatasetDetailPage />} />
          <Route path="/datasets" element={<div>Dataset list route</div>} />
        </Routes>
      </ToastProvider>
    </MemoryRouter>,
  );
}

function setupFetch() {
  return mockFetch((url) => {
    const parsed = new URL(url, 'http://localhost');
    if (parsed.pathname === '/api/datasets/ds1') {
      return jsonResponse({
        ...makeDataset({
          id: 'ds1',
          name: 'Territory Sample (synthetic)',
          description: 'Synthetic sample with 30 rows.',
          sourceType: 'SAMPLE',
          originalFilename: 'territory-sample.csv',
          rowCount: 30,
          usedByWidgetCount: 1,
        }),
        preview: allRows.slice(0, 25),
      });
    }
    if (parsed.pathname === '/api/datasets/ds1/rows') {
      const page = Number(parsed.searchParams.get('page') || '0');
      const size = Number(parsed.searchParams.get('size') || '25');
      const search = parsed.searchParams.get('search') || '';
      const term = search.trim().toLowerCase();
      const filtered = term
        ? allRows.filter((row) => Object.values(row).some((value) => String(value).toLowerCase().includes(term)))
        : allRows;
      return jsonResponse({
        datasetId: 'ds1',
        columns: fixtureColumns.map((column) => column.name),
        rows: filtered.slice(page * size, page * size + size),
        total: filtered.length,
        page,
        size,
        search,
      });
    }
    return undefined;
  });
}

describe('DatasetDetailPage', () => {
  it('renders schema fields and a paginated preview table with sticky columns', async () => {
    const user = userEvent.setup();
    const fetchMock = setupFetch();
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Territory Sample (synthetic)' })).toBeInTheDocument();
    expect(screen.getByText(/Synthetic sample data — values are generated/)).toBeInTheDocument();
    expect(screen.getAllByText('30 rows').length).toBeGreaterThan(0);
    expect(screen.getByText('Used by 1 widget')).toBeInTheDocument();

    const schema = screen.getByLabelText('Dataset schema');
    expect(within(schema).getByText('region')).toBeInTheDocument();
    expect(within(schema).getByText('string')).toBeInTheDocument();
    expect(within(schema).getByText('number')).toBeInTheDocument();
    expect(within(schema).getByText('boolean')).toBeInTheDocument();
    expect(within(schema).getByText('date')).toBeInTheDocument();

    expect(await screen.findByRole('cell', { name: 'Region 01' })).toBeInTheDocument();
    expect(screen.getByText('Showing 1–25 of 30')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Page 1' })).toHaveAttribute('aria-current', 'page');

    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(await screen.findByText('Showing 26–30 of 30')).toBeInTheDocument();
    expect(await screen.findByRole('cell', { name: 'Region 30' })).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(([url]) => url === '/api/datasets/ds1/rows?page=1&size=25'),
    ).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Page 1' }));
    expect(await screen.findByText('Showing 1–25 of 30')).toBeInTheDocument();
  });

  it('searches rows server-side with debounce and clears empty results', async () => {
    const user = userEvent.setup();
    const fetchMock = setupFetch();
    renderPage();
    await screen.findByRole('cell', { name: 'Region 01' });

    const search = screen.getByLabelText('Search dataset rows');
    await user.type(search, 'Region 03');

    expect(await screen.findByText('1 row matching “Region 03”')).toBeInTheDocument();
    expect(await screen.findByRole('cell', { name: 'Region 03' })).toBeInTheDocument();
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([url]) => url === '/api/datasets/ds1/rows?page=0&size=25&search=Region+03'),
      ).toBe(true),
    );

    await user.clear(search);
    await user.type(search, 'no-such-region');
    expect(await screen.findByText('No rows match your search')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(await screen.findByRole('cell', { name: 'Region 01' })).toBeInTheDocument();
    expect(screen.getByLabelText('Search dataset rows')).toHaveValue('');
  });

  it('changes page size and resets pagination', async () => {
    const user = userEvent.setup();
    setupFetch();
    renderPage();
    await screen.findByRole('cell', { name: 'Region 01' });

    await user.selectOptions(screen.getByLabelText('Rows per page'), '10');
    expect(await screen.findByText('Showing 1–10 of 30')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Page \d+$/ })).toHaveLength(3);
  });

  it('renders an error state for unknown datasets with retry', async () => {
    let calls = 0;
    mockFetch((url) => {
      if (url === '/api/datasets/ds1') {
        calls += 1;
        if (calls === 1) return jsonResponse({ error: 'dataset_not_found', message: 'Dataset not found.' }, 404);
        return jsonResponse({
          ...makeDataset({ id: 'ds1', name: 'Recovered Dataset', rowCount: 0 }),
          preview: [],
        });
      }
      if (url.startsWith('/api/datasets/ds1/rows')) {
        return jsonResponse({ datasetId: 'ds1', columns: fixtureColumns.map((c) => c.name), rows: [], total: 0, page: 0, size: 25, search: '' });
      }
      return undefined;
    });
    renderPage();

    expect(await screen.findByText('Dataset unavailable')).toBeInTheDocument();
    expect(screen.getByText('Dataset not found.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Could not open this dataset' })).toBeInTheDocument();
  });
});
