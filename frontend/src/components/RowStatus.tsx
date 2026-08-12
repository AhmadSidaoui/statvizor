export type RowStatus = 'idle' | 'saving' | 'saved' | 'error';

// A per-row async indicator: spinner while in flight, a pop-in checkmark on
// success, a warning glyph on failure — nothing for idle.
export function RowStatusIcon({ status }: { status: RowStatus }) {
  if (status === 'saving') return <span className="row-status-icon icon-spin">⏳</span>;
  if (status === 'saved') return <span className="row-status-icon icon-pop">✓</span>;
  if (status === 'error') return <span className="row-status-icon" style={{ color: 'var(--color-danger)' }}>⚠</span>;
  return null;
}

// Class name for the <tr> itself, so its background tints alongside the icon.
export function rowFlashClass(status: RowStatus): string {
  return status === 'idle' ? 'row-flash' : `row-flash row-flash-${status}`;
}
