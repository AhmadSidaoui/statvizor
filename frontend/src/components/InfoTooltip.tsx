import { ReactNode, useEffect, useRef, useState } from 'react';
import './InfoTooltip.css';

interface Props {
  title: string;
  children: ReactNode;
}

// A small "what am I looking at" popover anchored to a panel's corner.
// Opens on hover for desktop, toggles on click for touch — same
// click-outside-to-close pattern as the run-mode dropdown in SourcesPage.tsx.
export function InfoTooltip({ title, children }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  return (
    <div
      className="info-tooltip"
      ref={ref}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        className="info-tooltip-trigger"
        aria-label={`About ${title}`}
        aria-expanded={open}
        onClick={(e) => {
          // Some panels this sits in are wrapped in a <Link> (the locked
          // upsell panels) — stop both the click bubbling to it and the
          // anchor's own default navigation.
          e.preventDefault();
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        !
      </button>
      {open && (
        <div className="info-popover" role="tooltip">
          <div className="info-popover-title">{title}</div>
          <div className="info-popover-body">{children}</div>
        </div>
      )}
    </div>
  );
}
