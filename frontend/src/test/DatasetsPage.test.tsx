import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, api } from '../api';
import { ToastProvider } from '../components/Toast';
import { DatasetsPage } from '../pages/DatasetsPage';
import { jsonResponse, makeDataset, mockFetch } from './utils';

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/datasets']}>
      <ToastProvider>
        <Routes>
          <Route path="/datasets" element={<DatasetsPage />} />
          <Route path="/datasets/:id" element={<div>Dataset detail route</div>} />
        </Routes>
      </ToastProvider>
    </MemoryRouter>,
  );
}

describe('DatasetsPage', () => {
  it('lists datasets, handles delete conflicts and deletes unused datasets', async () => {
    const user = userEvent.setup();
    const datasets = [
      makeDataset({
        id: 'ds-sample',
        name: 'Territory Sample (synthetic)',
        sourceType: 'SAMPLE',
        rowCount: 63,
        usedByWidgetCount: 2,
      }),
      makeDataset({
        id: 'ds-upload',
        name: 'My Upload',
        sourceType: 'UPLOAD_CSV',
        originalFilename: 'my.csv',
        rowCount: 12,
        usedByWidgetCount: 0,
      }),
    ];
    const fetchMock = mockFetch((url, init) => {
      const method = init?.method || 'GET';
      if (url === '/api/datasets' && method === 'GET') return jsonResponse(datasets);
      if (url === '/api/datasets/ds-sample' && method === 'DELETE') {
        return jsonResponse(
          {
            error: 'dataset_in_use',
            message: 'This dataset is used by 2 widgets. Remove those widgets before deleting the dataset.',
            widgetCount: 2,
          },
          409,
        );
      }
      if (url === '/api/datasets/ds-upload' && method === 'DELETE') {
        return jsonResponse(undefined, 204);
      }
      return undefined;
    });
    renderPage();

    expect(await screen.findByText('Territory Sample (synthetic)')).toBeInTheDocument();
    expect(screen.getByText('Synthetic sample')).toBeInTheDocument();
    expect(screen.getByText('CSV upload')).toBeInTheDocument();
    expect(screen.getByText('63 rows')).toBeInTheDocument();
    expect(screen.getByText('Used by 2 widgets')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete dataset Territory Sample (synthetic)' }));
    let dialog = screen.getByRole('dialog', { name: 'Delete dataset?' });
    expect(within(dialog).getByText(/used by 2 widgets/i)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Delete dataset' }));
    expect(
      await within(dialog).findByText(
        'This dataset is used by 2 widgets. Remove those widgets before deleting the dataset.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Territory Sample (synthetic)' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete dataset My Upload' }));
    dialog = screen.getByRole('dialog', { name: 'Delete dataset?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete dataset' }));
    await waitFor(() => expect(screen.queryByText('My Upload')).not.toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith('/api/datasets/ds-upload', expect.objectContaining({ method: 'DELETE' }));
    expect(await screen.findByText('Dataset deleted')).toBeInTheDocument();
  });

  it('validates file type and size in the upload modal', async () => {
    const user = userEvent.setup();
    mockFetch((url) => (url === '/api/datasets' ? jsonResponse([makeDataset()]) : undefined));
    renderPage();
    await screen.findByText('Regional Sales (synthetic)');

    await user.click(screen.getByRole('button', { name: 'Upload dataset' }));
    const dialog = screen.getByRole('dialog', { name: 'Upload dataset' });
    const submit = within(dialog).getByRole('button', { name: 'Upload dataset' });
    expect(submit).toBeDisabled();
    expect(within(dialog).getByText(/Accepted: \.csv, \.json · Max 10 MB · Max 50,000 rows/)).toBeInTheDocument();

    const input = within(dialog).getByLabelText('Choose a CSV or JSON file');

    const textFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    fireEvent.change(input, { target: { files: [textFile] } });
    expect(within(dialog).getByText('Only .csv and .json files are supported.')).toBeInTheDocument();
    expect(submit).toBeDisabled();

    const bigFile = new File(['x'], 'huge.csv', { type: 'text/csv' });
    Object.defineProperty(bigFile, 'size', { value: 10 * 1024 * 1024 + 1 });
    fireEvent.change(input, { target: { files: [bigFile] } });
    expect(within(dialog).getByText('File exceeds the 10 MB upload limit.')).toBeInTheDocument();
    expect(submit).toBeDisabled();

    fireEvent.change(input, { target: { files: [new File(['a,b\n1,2\n'], 'sales.csv', { type: 'text/csv' })] } });
    expect(within(dialog).getByText('sales.csv')).toBeInTheDocument();
    expect(submit).toBeEnabled();
  });

  it('uploads a valid file and navigates to the dataset detail page', async () => {
    const user = userEvent.setup();
    mockFetch((url) => (url === '/api/datasets' ? jsonResponse([makeDataset()]) : undefined));
    const uploadSpy = vi.spyOn(api, 'uploadDataset').mockResolvedValue(
      makeDataset({ id: 'ds-new', name: 'Q4 Upload', sourceType: 'UPLOAD_CSV', originalFilename: 'q4.csv' }),
    );
    renderPage();
    await screen.findByText('Regional Sales (synthetic)');

    await user.click(screen.getByRole('button', { name: 'Upload dataset' }));
    const dialog = screen.getByRole('dialog', { name: 'Upload dataset' });
    const input = within(dialog).getByLabelText('Choose a CSV or JSON file');
    await user.upload(input, new File(['a,b\n1,2\n'], 'q4.csv', { type: 'text/csv' }));
    await user.type(within(dialog).getByLabelText(/Dataset name/), 'Q4 Upload');
    await user.type(within(dialog).getByLabelText(/Description/), 'Synthetic test upload');
    await user.click(within(dialog).getByRole('button', { name: 'Upload dataset' }));

    expect(await screen.findByText('Dataset detail route')).toBeInTheDocument();
    expect(uploadSpy).toHaveBeenCalledTimes(1);
    const args = uploadSpy.mock.calls[0][0];
    expect(args.file).toBeInstanceOf(File);
    expect(args.file.name).toBe('q4.csv');
    expect(args.name).toBe('Q4 Upload');
    expect(args.description).toBe('Synthetic test upload');
  });

  it('shows API upload errors inline and keeps the modal open', async () => {
    const user = userEvent.setup();
    mockFetch((url) => (url === '/api/datasets' ? jsonResponse([makeDataset()]) : undefined));
    vi.spyOn(api, 'uploadDataset').mockRejectedValue(
      new ApiError(400, { error: 'invalid_csv', message: 'Malformed CSV: unexpected quote on row 2.' }),
    );
    renderPage();
    await screen.findByText('Regional Sales (synthetic)');

    await user.click(screen.getByRole('button', { name: 'Upload dataset' }));
    const dialog = screen.getByRole('dialog', { name: 'Upload dataset' });
    await user.upload(within(dialog).getByLabelText('Choose a CSV or JSON file'), new File(['"bad'], 'bad.csv', { type: 'text/csv' }));
    await user.click(within(dialog).getByRole('button', { name: 'Upload dataset' }));

    expect(await within(dialog).findByText('Upload failed')).toBeInTheDocument();
    expect(within(dialog).getByText('Malformed CSV: unexpected quote on row 2.')).toBeInTheDocument();
    expect(within(dialog).getByText('bad.csv')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Upload dataset' })).toBeInTheDocument();
  });

  it('shows an empty state when there are no datasets', async () => {
    mockFetch((url) => (url === '/api/datasets' ? jsonResponse([]) : undefined));
    renderPage();
    expect(await screen.findByText('No datasets yet')).toBeInTheDocument();
  });
});
