import { ReactNode } from 'react';

// A pill that lights up (and its dot starts pulsing) once some pending
// action has something to act on — e.g. "3 rows ready" vs "Fill in a row".
export function ReadyPill({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <span className={`ready-pill ${active ? 'ready-pill-active' : ''}`}>
      <span className="ready-dot" />
      {children}
    </span>
  );
}
