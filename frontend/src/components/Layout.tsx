import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Brand, PrismMark } from './Brand';
import { IconDatabase, IconGrid, IconMenu, IconX } from './Icons';

type NavGuard = (nextPath: string) => boolean;

interface GuardContextValue {
  setGuard: (guard: NavGuard | null) => void;
}

const GuardContext = createContext<GuardContextValue>({ setGuard: () => {} });

export function useNavGuard(): GuardContextValue {
  return useContext(GuardContext);
}

function breadcrumbFor(pathname: string): Array<{ label: string; to?: string }> {
  if (pathname === '/') return [{ label: 'Dashboards' }];
  if (pathname.startsWith('/dashboards/')) {
    return [{ label: 'Dashboards', to: '/' }, { label: 'Dashboard' }];
  }
  if (pathname === '/datasets') return [{ label: 'Dataset catalog' }];
  if (pathname.startsWith('/datasets/')) {
    return [{ label: 'Dataset catalog', to: '/datasets' }, { label: 'Dataset detail' }];
  }
  return [{ label: 'Not found' }];
}

const NAV_ITEMS = [
  { to: '/', label: 'Dashboards', icon: <IconGrid />, end: true },
  { to: '/datasets', label: 'Datasets', icon: <IconDatabase />, end: false },
];

function SidebarContent({
  onNavClick,
  onClose,
}: {
  onNavClick: (to: string, event: ReactMouseEvent) => void;
  onClose?: () => void;
}) {
  const { pathname } = useLocation();
  const isItemActive = (to: string) =>
    to === '/' ? pathname === '/' || pathname.startsWith('/dashboards') : pathname === to || pathname.startsWith(`${to}/`);
  return (
    <>
      <div className="sidebar-top">
        <Link to="/" className="sidebar-brand" aria-label="Data Canvas home" onClick={(event) => onNavClick('/', event)}>
          <Brand />
        </Link>
        {onClose && (
          <button type="button" className="icon-btn sidebar-close" aria-label="Close navigation" onClick={onClose}>
            <IconX />
          </button>
        )}
      </div>
      <nav className="sidebar-nav" aria-label="Primary">
        <span className="nav-group-label">Workspace</span>
        <ul className="nav-list">
          {NAV_ITEMS.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                className={() => `nav-item ${isItemActive(item.to) ? 'active' : ''}`}
                aria-current={isItemActive(item.to) ? 'page' : undefined}
                onClick={(event) => onNavClick(item.to, event)}
              >
                <span className="nav-icon" aria-hidden="true">{item.icon}</span>
                <span>{item.label}</span>
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <div className="sidebar-footer">
        <div className="sidebar-attribution">
          <a href="https://lucasarvelo.com" target="_blank" rel="noreferrer">
            Built by Lucas Arvelo · Solution Architect
          </a>
        </div>
        <div className="sidebar-tag">DEMO · SYNTHETIC DATA</div>
      </div>
    </>
  );
}

export function Shell() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const location = useLocation();
  const guardRef = useRef<NavGuard | null>(null);
  const drawerRef = useRef<HTMLDivElement>(null);

  const setGuard = useCallback((guard: NavGuard | null) => {
    guardRef.current = guard;
  }, []);

  const checkGuard = useCallback((path: string): boolean => {
    return guardRef.current ? guardRef.current(path) : true;
  }, []);

  const contextValue = useMemo(() => ({ setGuard }), [setGuard]);

  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    drawerRef.current?.querySelector<HTMLButtonElement>('.sidebar-close')?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDrawerOpen(false);
        return;
      }
      if (event.key === 'Tab' && drawerRef.current) {
        const items = Array.from(
          drawerRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled])'),
        );
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen]);

  const handleNavClick = useCallback(
    (to: string, event: ReactMouseEvent) => {
      if (!checkGuard(to)) event.preventDefault();
    },
    [checkGuard],
  );

  const crumbs = breadcrumbFor(location.pathname);

  return (
    <GuardContext.Provider value={contextValue}>
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      <div className="shell">
        <aside className="sidebar sidebar-desktop" aria-label="Main navigation">
          <SidebarContent onNavClick={handleNavClick} />
        </aside>

        {drawerOpen && (
          <div className="nav-drawer" ref={drawerRef}>
            <button
              type="button"
              className="nav-scrim"
              aria-label="Close navigation"
              onClick={() => setDrawerOpen(false)}
            />
            <aside className="sidebar sidebar-mobile" aria-label="Main navigation">
              <SidebarContent
                onNavClick={(to, event) => {
                  handleNavClick(to, event);
                  if (!event.defaultPrevented) setDrawerOpen(false);
                }}
                onClose={() => setDrawerOpen(false)}
              />
            </aside>
          </div>
        )}

        <div className="workspace">
          <header className="topbar">
            <div className="topbar-left">
              <button
                type="button"
                className="icon-btn topbar-menu"
                aria-label="Open navigation"
                aria-expanded={drawerOpen}
                onClick={() => setDrawerOpen(true)}
              >
                <IconMenu />
              </button>
              <nav className="breadcrumb" aria-label="Breadcrumb">
                {crumbs.map((crumb, index) => (
                  <span key={crumb.label} className="breadcrumb-part">
                    {index > 0 && <span className="breadcrumb-sep" aria-hidden="true">/</span>}
                    {index === crumbs.length - 1 || !crumb.to ? (
                      <span aria-current={index === crumbs.length - 1 ? 'page' : undefined}>{crumb.label}</span>
                    ) : (
                      <Link to={crumb.to} onClick={(event) => handleNavClick(crumb.to || '/', event)}>
                        {crumb.label}
                      </Link>
                    )}
                  </span>
                ))}
              </nav>
            </div>
            <div className="topbar-right">
              <span className="demo-badge">
                <span className="demo-dot" aria-hidden="true" />
                Demo data
              </span>
              <span className="topbar-note">Single shared workspace · no sign-in</span>
            </div>
          </header>

          <main id="main-content" className="main" tabIndex={-1}>
            <Outlet />
            <footer className="app-footer">
              <span>
                <a href="https://lucasarvelo.com" target="_blank" rel="noreferrer">
                  Built by Lucas Arvelo · Solution Architect
                </a>
              </span>
              <span className="footer-note">
                <PrismMark size={14} /> Synthetic sample data only — no client data. Single shared demo workspace.
              </span>
            </footer>
          </main>
        </div>
      </div>
    </GuardContext.Provider>
  );
}
