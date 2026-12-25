import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { WidgetCard } from '../components/WidgetCard';
import type { Widget, WidgetData } from '../types';
import { barWidget, kpiWidget, makeDataset, tableWidget, widgetData } from './utils';

describe('WidgetCard', () => {
  it('renders a KPI value, label and dataset name', () => {
    render(<WidgetCard widget={kpiWidget} data={widgetData.w1} dataset={makeDataset()} />);
    expect(screen.getByRole('heading', { name: 'Total revenue' })).toBeInTheDocument();
    expect(screen.getByTestId('kpi-value')).toHaveTextContent('675');
    expect(screen.getByText('Aggregate')).toBeInTheDocument();
    expect(screen.getByText('Regional Sales (synthetic)')).toBeInTheDocument();
  });

  it('compacts very large KPI values and shows a null state', () => {
    const large: WidgetData = { widgetId: 'w1', chartType: 'KPI', kpi: { value: 1234567, label: 'Revenue' } };
    const { rerender } = render(<WidgetCard widget={kpiWidget} data={large} dataset={makeDataset()} />);
    expect(screen.getByTestId('kpi-value')).toHaveTextContent('1.2M');

    const empty: WidgetData = { widgetId: 'w1', chartType: 'KPI', kpi: { value: null, label: 'Revenue' } };
    rerender(<WidgetCard widget={kpiWidget} data={empty} dataset={makeDataset()} />);
    expect(screen.getByTestId('kpi-value')).toHaveTextContent('—');
    expect(screen.getByText('No rows')).toBeInTheDocument();
  });

  it('renders a table widget with formatted cells and row count', () => {
    render(<WidgetCard widget={tableWidget} data={widgetData.w3} dataset={makeDataset()} />);
    expect(screen.getByRole('columnheader', { name: 'region' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'revenue' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Este' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '300' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'Yes' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'No' })).toBeInTheDocument();
    expect(screen.getByText('Showing 2 of 5 rows')).toBeInTheDocument();
  });

  it('renders a chart with an accessible data-table toggle', async () => {
    const user = userEvent.setup();
    render(<WidgetCard widget={barWidget} data={widgetData.w2} dataset={makeDataset()} />);
    const toggle = screen.getByRole('button', { name: 'View as table' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');

    await user.click(toggle);
    expect(screen.getByRole('button', { name: 'View as chart' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('columnheader', { name: 'Revenue' })).toBeInTheDocument();
    expect(screen.getByRole('rowheader', { name: 'Este' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '300' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'View as chart' }));
    expect(screen.getByRole('button', { name: 'View as table' })).toBeInTheDocument();
  });

  it('shows loading, empty, fetch-error and widget-error states', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    const onEdit = vi.fn();

    const { rerender } = render(<WidgetCard widget={barWidget} data={null} loading onRetry={onRetry} onEdit={onEdit} />);
    expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true');

    rerender(
      <WidgetCard
        widget={barWidget}
        data={{ widgetId: 'w2', chartType: 'BAR', labels: [], series: [] }}
        onEdit={onEdit}
      />,
    );
    expect(screen.getByText('No data for this selection.')).toBeInTheDocument();

    rerender(<WidgetCard widget={barWidget} data={null} fetchError="Data temporarily unavailable" onRetry={onRetry} />);
    expect(screen.getByText('Data temporarily unavailable')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    rerender(
      <WidgetCard
        widget={barWidget}
        data={{ widgetId: 'w2', chartType: 'BAR', error: 'This widget could not be computed.' }}
        onEdit={onEdit}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('This widget could not be computed.');
    await user.click(screen.getByRole('button', { name: 'Edit widget' }));
    expect(onEdit).toHaveBeenCalledTimes(1);

    rerender(
      <WidgetCard
        widget={tableWidget}
        data={{ widgetId: 'w3', chartType: 'TABLE', columns: ['region'], rows: [], totalRows: 0 }}
        onEdit={onEdit}
      />,
    );
    expect(screen.getByText("No rows match this widget's filters.")).toBeInTheDocument();
  });

  it('exposes edit-mode drag, resize and keyboard layout controls', async () => {
    const user = userEvent.setup();
    const onMove = vi.fn();
    const onResize = vi.fn();
    const onEdit = vi.fn();
    const onDuplicate = vi.fn();
    const onRemove = vi.fn();
    const onDragPointerDown = vi.fn();
    const onResizePointerDown = vi.fn();

    const { rerender } = render(<WidgetCard widget={kpiWidget} data={widgetData.w1} dataset={makeDataset()} />);
    expect(screen.queryByLabelText('Drag Total revenue to move')).not.toBeInTheDocument();

    rerender(
      <WidgetCard
        widget={kpiWidget}
        data={widgetData.w1}
        dataset={makeDataset()}
        editMode
        onMove={onMove}
        onResize={onResize}
        onEdit={onEdit}
        onDuplicate={onDuplicate}
        onRemove={onRemove}
        onDragPointerDown={onDragPointerDown}
        onResizePointerDown={onResizePointerDown}
      />,
    );

    expect(screen.getByRole('button', { name: 'Drag Total revenue to move' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Drag to resize Total revenue' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Layout options for Total revenue' }));
    const menu = screen.getByRole('menu', { name: 'Layout options for Total revenue' });
    await user.click(within(menu).getByRole('menuitem', { name: 'Move down' }));
    expect(onMove).toHaveBeenCalledWith(0, 1);

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Layout options for Total revenue' }));
    await user.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Widen' }));
    expect(onResize).toHaveBeenCalledWith(1, 0);

    await user.click(screen.getByRole('button', { name: 'Layout options for Total revenue' }));
    await user.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Shorter' }));
    expect(onResize).toHaveBeenCalledWith(0, -1);

    await user.click(screen.getByRole('button', { name: 'Widget actions for Total revenue' }));
    let actionsMenu = screen.getByRole('menu', { name: 'Widget actions for Total revenue' });
    await user.click(within(actionsMenu).getByRole('menuitem', { name: 'Edit widget' }));
    expect(onEdit).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Widget actions for Total revenue' }));
    actionsMenu = screen.getByRole('menu', { name: 'Widget actions for Total revenue' });
    await user.click(within(actionsMenu).getByRole('menuitem', { name: 'Duplicate widget' }));
    expect(onDuplicate).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Widget actions for Total revenue' }));
    actionsMenu = screen.getByRole('menu', { name: 'Widget actions for Total revenue' });
    await user.click(within(actionsMenu).getByRole('menuitem', { name: 'Remove widget' }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it('renders pie legend values from series data', () => {
    const widget: Widget = {
      ...barWidget,
      id: 'w4',
      title: 'Deals by product',
      chartType: 'PIE',
      config: { dimension: 'product', metrics: [{ key: 'deals', label: 'Deals', column: 'revenue', aggregation: 'sum' }] },
    };
    render(
      <WidgetCard
        widget={widget}
        data={{
          widgetId: 'w4',
          chartType: 'PIE',
          labels: ['ERP', 'Data Hub'],
          series: [{ key: 'deals', name: 'Deals', values: [3, 1] }],
        }}
        dataset={makeDataset()}
      />,
    );
    const legend = screen.getByLabelText('Deals legend');
    expect(within(legend).getByText('ERP')).toBeInTheDocument();
    expect(within(legend).getByText('3 (75%)')).toBeInTheDocument();
    expect(within(legend).getByText('1 (25%)')).toBeInTheDocument();
  });
});
