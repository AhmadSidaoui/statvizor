import { useWorkspace } from '../workspace/WorkspaceContext';
import { LogoMark } from './Logo';

// Covers the topbar + content area (everything except the sidebar, which
// stays visible/navigable) and dims what's behind it while data loads.
export function LogoLoader({ label = 'Loading…' }: { label?: string }) {
  const { currentWorkspace } = useWorkspace();

  return (
    <div className="logo-loader-overlay">
      <div className="logo-loader">
        <div className="logo-loader-mark">
          {currentWorkspace?.logoDataUrl ? (
            <img src={currentWorkspace.logoDataUrl} alt={currentWorkspace.name} />
          ) : (
            <LogoMark size={84} />
          )}
        </div>
        {label && <div className="logo-loader-label">{label}</div>}
      </div>
    </div>
  );
}
