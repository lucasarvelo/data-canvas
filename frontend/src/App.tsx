import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { Shell } from './components/Layout';
import { IconBarChart } from './components/Icons';
import { ToastProvider } from './components/Toast';
import { EmptyState } from './components/Ui';
import { DashboardPage } from './pages/DashboardPage';
import { DashboardsPage } from './pages/DashboardsPage';
import { DatasetDetailPage } from './pages/DatasetDetailPage';
import { DatasetsPage } from './pages/DatasetsPage';

function NotFoundPage() {
  return (
    <div className="page">
      <div className="canvas-surface">
        <EmptyState
          icon={<IconBarChart size={28} />}
          title="Page not found"
          message="The page you were looking for does not exist. Head back to the dashboards list."
          action={
            <Link to="/" className="btn btn-primary">
              Back to dashboards
            </Link>
          }
        />
      </div>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <Routes>
          <Route element={<Shell />}>
            <Route path="/" element={<DashboardsPage />} />
            <Route path="/dashboards/:id" element={<DashboardPage />} />
            <Route path="/datasets" element={<DatasetsPage />} />
            <Route path="/datasets/:id" element={<DatasetDetailPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </ToastProvider>
    </BrowserRouter>
  );
}
