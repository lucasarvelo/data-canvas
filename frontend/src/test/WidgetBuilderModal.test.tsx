import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api';
import { WidgetBuilderModal } from '../components/WidgetBuilderModal';
import type { WidgetInput } from '../types';
import { kpiWidget, makeDataset } from './utils';

const datasets = [makeDataset()];

describe('WidgetBuilderModal', () => {
  it('disables submission until required config is valid and submits a bar widget', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(input: WidgetInput) => Promise<void>>().mockResolvedValue(undefined);
    render(<WidgetBuilderModal open onClose={vi.fn()} onSubmit={onSubmit} datasets={datasets} />);

    const dialog = screen.getByRole('dialog');
    const submit = within(dialog).getByRole('button', { name: 'Add to dashboard' });
    expect(submit).toBeDisabled();
    expect(within(dialog).getByText(/Complete the form to add this widget/i)).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText(/Widget title/), 'Revenue by region');
    expect(submit).toBeDisabled();
    expect(within(dialog).getByText(/Choose a dimension column/i)).toBeInTheDocument();

    await user.selectOptions(within(dialog).getByLabelText(/Dimension/), 'region');
    expect(submit).toBeEnabled();

    await user.click(submit);
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    const input = onSubmit.mock.calls[0][0];
    expect(input.title).toBe('Revenue by region');
    expect(input.datasetId).toBe('ds1');
    expect(input.chartType).toBe('BAR');
    expect(input.layout).toBeUndefined();
    expect(input.config.dimension).toBe('region');
    expect(input.config.metrics).toHaveLength(1);
    expect(input.config.metrics?.[0]).toMatchObject({ label: 'Row count', aggregation: 'count' });
    expect(input.config.metrics?.[0].column).toBeUndefined();
    expect(input.config.limit).toBeUndefined();
    expect(input.config.sort).toBeUndefined();
  });

  it('requires a label for metrics and a numeric column for sum', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(input: WidgetInput) => Promise<void>>().mockResolvedValue(undefined);
    render(<WidgetBuilderModal open onClose={vi.fn()} onSubmit={onSubmit} datasets={datasets} />);

    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Widget title/), 'Total revenue');
    await user.selectOptions(within(dialog).getByLabelText(/Dimension/), 'region');

    await user.selectOptions(within(dialog).getByLabelText('Metric 1 aggregation'), 'sum');
    const labelInput = within(dialog).getByLabelText('Metric 1 label');
    const columnSelect = within(dialog).getByLabelText('Metric 1 column');
    expect(columnSelect).toHaveValue('revenue');
    expect(labelInput).toHaveValue('Sum of revenue');

    await user.clear(labelInput);
    await user.tab();
    expect(await within(dialog).findByText('Metric 1: label is required.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Add to dashboard' })).toBeDisabled();

    await user.type(labelInput, 'Revenue');
    const submit = within(dialog).getByRole('button', { name: 'Add to dashboard' });
    expect(submit).toBeEnabled();
    await user.click(submit);
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    const metric = onSubmit.mock.calls[0][0].config.metrics?.[0];
    expect(metric).toMatchObject({ label: 'Revenue', column: 'revenue', aggregation: 'sum' });
  });

  it('removes metric config from table widgets and collects selected table columns', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(input: WidgetInput) => Promise<void>>().mockResolvedValue(undefined);
    render(<WidgetBuilderModal open onClose={vi.fn()} onSubmit={onSubmit} datasets={datasets} />);

    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Table' }));
    expect(within(dialog).queryByLabelText('Metric 1 aggregation')).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/Dimension/)).not.toBeInTheDocument();

    await user.type(within(dialog).getByLabelText(/Widget title/), 'Raw rows');
    await user.click(within(dialog).getByRole('checkbox', { name: /region/ }));
    await user.click(within(dialog).getByRole('checkbox', { name: /revenue/ }));

    const submit = within(dialog).getByRole('button', { name: 'Add to dashboard' });
    expect(submit).toBeEnabled();
    await user.click(submit);
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    const input = onSubmit.mock.calls[0][0];
    expect(input.chartType).toBe('TABLE');
    expect(input.config.metrics).toBeUndefined();
    expect(input.config.dimension).toBeUndefined();
    expect(input.config.tableColumns).toEqual(['region', 'revenue']);
  });

  it('restricts KPI widgets to a single metric without a dimension', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(input: WidgetInput) => Promise<void>>().mockResolvedValue(undefined);
    render(<WidgetBuilderModal open onClose={vi.fn()} onSubmit={onSubmit} datasets={datasets} />);

    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'KPI' }));
    expect(within(dialog).queryByLabelText(/Dimension/)).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Add metric' })).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Sort by')).not.toBeInTheDocument();

    await user.type(within(dialog).getByLabelText(/Widget title/), 'Row count');
    await user.click(within(dialog).getByRole('button', { name: 'Add to dashboard' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    const input = onSubmit.mock.calls[0][0];
    expect(input.chartType).toBe('KPI');
    expect(input.config.dimension).toBeUndefined();
    expect(input.config.metrics).toHaveLength(1);
  });

  it('validates filter values and sends typed filter values', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn<(input: WidgetInput) => Promise<void>>().mockResolvedValue(undefined);
    render(<WidgetBuilderModal open onClose={vi.fn()} onSubmit={onSubmit} datasets={datasets} />);

    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Widget title/), 'Big deals');
    await user.selectOptions(within(dialog).getByLabelText(/Dimension/), 'region');
    await user.click(within(dialog).getByRole('button', { name: 'Add filter' }));

    expect(within(dialog).getByRole('button', { name: 'Add to dashboard' })).toBeDisabled();
    expect(within(dialog).getByText(/Filter 1: enter a text value|Filter 1: enter a number|Filter 1: enter a value/i)).toBeInTheDocument();

    await user.selectOptions(within(dialog).getByLabelText('Filter 1 column'), 'revenue');
    const valueInput = within(dialog).getByLabelText('Filter 1 value');
    expect(valueInput).toHaveAttribute('type', 'number');
    await user.type(valueInput, '100');

    expect(within(dialog).getByRole('button', { name: 'Add to dashboard' })).toBeEnabled();
    await user.click(within(dialog).getByRole('button', { name: 'Add to dashboard' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0].config.filters).toEqual([{ column: 'revenue', operator: 'eq', value: 100 }]);
  });

  it('prefills edit mode and surfaces server validation errors', async () => {
    const user = userEvent.setup();
    const onSubmit = vi
      .fn<(input: WidgetInput) => Promise<void>>()
      .mockRejectedValue(new ApiError(400, { error: 'validation_error', message: 'Validation failed.', fieldErrors: { title: 'Title rejected' } }));
    const onClose = vi.fn();
    render(<WidgetBuilderModal open onClose={onClose} onSubmit={onSubmit} datasets={datasets} widget={kpiWidget} />);

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Edit widget')).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Widget title/)).toHaveValue('Total revenue');
    const submit = within(dialog).getByRole('button', { name: 'Save changes' });
    expect(submit).toBeEnabled();

    await user.click(submit);
    await waitFor(() => expect(within(dialog).getByText('Could not save widget')).toBeInTheDocument());
    expect(within(dialog).getByText(/Validation failed\./)).toBeInTheDocument();
    expect(within(dialog).getByText('Title rejected')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('closes from the close button without submitting', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<WidgetBuilderModal open onClose={onClose} onSubmit={vi.fn()} datasets={datasets} />);
    await user.click(screen.getByRole('button', { name: 'Close dialog' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
