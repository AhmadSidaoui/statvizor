import { MouseEvent, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useWorkspace } from '../workspace/WorkspaceContext';
import { useTheme } from '../theme/ThemeContext';
import { useSavedViews } from '../savedViews/SavedViewsContext';
import { WorkspaceSwitcher } from './WorkspaceSwitcher';
import { CommandPalette } from './CommandPalette';
import { LogoMark, Wordmark } from './Logo';
import './Layout.css';

const BASE_NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: '📊', enabled: true },
  { to: '/connections', label: 'Connections', icon: '🔌', enabled: true },
  { to: '/sources', label: 'Sources', icon: '📥', enabled: true },
  { to: '/manual-entry', label: 'Manual Entry', icon: '✍️', enabled: true },
  { to: '/signals', label: 'Signals', icon: '📶', enabled: true },
  { to: '/entities', label: 'Entities', icon: '🏷️', enabled: true },
  { to: '/units', label: 'Units', icon: '💱', enabled: true },
  { to: '/data', label: 'Data', icon: '🗄️', enabled: true },
  { to: '/workflows', label: 'Workflows', icon: '⚙️', enabled: true },
];

// Bottom tab bar only has room for a handful of slots — Manual Entry gets one
// (it's a primary input method now, on par with Sources) by swapping out
// Workflows, which is lower-frequency admin/scheduling and still one tap away
// behind "More".
const MOBILE_PRIMARY_TABS = ['/dashboard', '/sources', '/manual-entry', '/data'];

export function Layout() {
  const { user, logout } = useAuth();
  const { currentWorkspace } = useWorkspace();
  const { theme, toggleTheme } = useTheme();
  const { savedViews, deleteView } = useSavedViews();
  const location = useLocation();
  const navigate = useNavigate();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    setMoreOpen(false);
  }, [location.pathname]);

  async function handleDeleteView(e: MouseEvent, viewId: string, name: string) {
    e.preventDefault();
    e.stopPropagation();
    if (!confirm(`Delete saved view "${name}"?`)) return;
    await deleteView(viewId);
    if (location.pathname === `/data/${viewId}`) {
      navigate('/data');
    }
  }

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);
  // Settings only has meaningful (owner-only) content, so only surface it for
  // workspace owners. Users is platform-level admin territory — it's gated on
  // the account's own isAdmin flag, not the current workspace's role, and
  // must not even render for anyone else.
  const NAV_ITEMS = [
    ...BASE_NAV_ITEMS,
    ...(currentWorkspace?.role === 'owner' ? [{ to: '/settings', label: 'Settings', icon: '🛠️', enabled: true }] : []),
    ...(user?.isAdmin ? [{ to: '/users', label: 'Users', icon: '👥', enabled: true }] : []),
  ];
  const activeLabel =
    NAV_ITEMS.find((item) => item.to === location.pathname)?.label ??
    (location.pathname.startsWith('/data/') ? 'Data' : 'StatVizor');

  const primaryTabs = NAV_ITEMS.filter((item) => MOBILE_PRIMARY_TABS.includes(item.to));
  const moreTabs = NAV_ITEMS.filter((item) => !MOBILE_PRIMARY_TABS.includes(item.to));
  const isMoreActive = moreTabs.some((item) => item.to === location.pathname);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          {currentWorkspace?.logoDataUrl ? (
            <span className="sidebar-brand-logo-wrap">
              <img src={currentWorkspace.logoDataUrl} alt={currentWorkspace.name} className="sidebar-brand-logo-img" />
            </span>
          ) : (
            <>
              <span className="sidebar-brand-mark">
                <LogoMark />
              </span>
              <span className="sidebar-brand-name">
                <Wordmark />
              </span>
            </>
          )}
        </div>
        <WorkspaceSwitcher />
        <nav className="sidebar-nav">
          {NAV_ITEMS.map((item) =>
            item.enabled ? (
              <div key={item.to}>
                <NavLink to={item.to} className={({ isActive }) => `sidebar-link${isActive ? ' active' : ''}`}>
                  <span className="sidebar-link-icon">{item.icon}</span>
                  {item.label}
                </NavLink>
                {item.to === '/data' && savedViews.length > 0 && (
                  <div className="sidebar-subnav">
                    {savedViews.map((view) => (
                      <NavLink
                        key={view.id}
                        to={`/data/${view.id}`}
                        className={({ isActive }) => `sidebar-sublink${isActive ? ' active' : ''}`}
                      >
                        <span className="sidebar-sublink-name">{view.name}</span>
                        <button
                          type="button"
                          className="sidebar-sublink-delete"
                          onClick={(e) => handleDeleteView(e, view.id, view.name)}
                          aria-label={`Delete view ${view.name}`}
                        >
                          ✕
                        </button>
                      </NavLink>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div key={item.to} className="sidebar-link disabled">
                <span className="sidebar-link-icon">{item.icon}</span>
                {item.label}
                <span className="sidebar-soon">Soon</span>
              </div>
            ),
          )}
        </nav>
      </aside>
      <div className="app-main">
        <header className="topbar">
          <div className="topbar-title">{activeLabel}</div>
          <div className="topbar-user">
            <button className="btn btn-ghost command-palette-trigger" onClick={() => setPaletteOpen(true)}>
              <span aria-hidden="true">🔍</span>
              <span className="command-palette-trigger-label">Search</span>
              <kbd>Ctrl K</kbd>
            </button>
            <button
              className="btn btn-ghost theme-toggle"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {theme === 'dark' ? '☀️' : '🌙'}
            </button>
            <span className="topbar-user-email">{user?.email}</span>
            <button className="btn btn-ghost topbar-signout" onClick={logout}>
              Sign out
            </button>
          </div>
        </header>
        <main className="content">
          <div key={location.pathname} className="page-transition">
            <Outlet />
          </div>
        </main>
      </div>

      <nav className="mobile-tabbar" aria-label="Primary">
        {primaryTabs.map((item) => (
          <NavLink key={item.to} to={item.to} className={({ isActive }) => `mobile-tab${isActive ? ' active' : ''}`}>
            <span className="mobile-tab-icon">{item.icon}</span>
            <span className="mobile-tab-label">{item.label}</span>
          </NavLink>
        ))}
        <button
          type="button"
          className={`mobile-tab mobile-tab-more${isMoreActive || moreOpen ? ' active' : ''}`}
          onClick={() => setMoreOpen(true)}
        >
          <span className="mobile-tab-icon">☰</span>
          <span className="mobile-tab-label">More</span>
        </button>
      </nav>

      {moreOpen && (
        <div className="mobile-sheet-backdrop" onClick={() => setMoreOpen(false)}>
          <div className="mobile-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="mobile-sheet-handle" />
            <div className="mobile-sheet-workspace">
              <WorkspaceSwitcher />
            </div>
            <div className="mobile-sheet-grid">
              {moreTabs.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) => `mobile-sheet-link${isActive ? ' active' : ''}`}
                  onClick={() => setMoreOpen(false)}
                >
                  <span className="mobile-sheet-link-icon">{item.icon}</span>
                  {item.label}
                </NavLink>
              ))}
            </div>
            <div className="mobile-sheet-divider" />
            <button
              type="button"
              className="mobile-sheet-row"
              onClick={() => {
                setMoreOpen(false);
                setPaletteOpen(true);
              }}
            >
              <span className="mobile-sheet-link-icon">🔍</span> Search
            </button>
            <button type="button" className="mobile-sheet-row" onClick={toggleTheme}>
              <span className="mobile-sheet-link-icon">{theme === 'dark' ? '☀️' : '🌙'}</span>
              {theme === 'dark' ? 'Light mode' : 'Dark mode'}
            </button>
            <div className="mobile-sheet-user">{user?.email}</div>
            <button type="button" className="btn btn-secondary mobile-sheet-signout" onClick={logout}>
              Sign out
            </button>
          </div>
        </div>
      )}

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}
