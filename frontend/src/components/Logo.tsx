// Three ascending bars (rising insight from raw data) topped by a small
// lens/aperture dot (the "vizor" — a clear view over it). Renders as
// currentColor so it drops straight into the existing gradient badge/mark
// wherever it's placed, no color prop needed.
export function LogoMark({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect x="3.5" y="14" width="4" height="7" rx="1" fill="currentColor" />
      <rect x="10" y="10" width="4" height="11" rx="1" fill="currentColor" />
      <rect x="16.5" y="5.2" width="4" height="15.8" rx="1" fill="currentColor" />
      <circle cx="18.5" cy="2.6" r="1.9" fill="currentColor" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <span className="brand-wordmark">
      Stat
      <span className="brand-accent">Vizor</span>
    </span>
  );
}
