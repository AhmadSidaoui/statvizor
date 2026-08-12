import { CSSProperties, useCallback, useMemo, useState } from 'react';

interface ConfettiPiece {
  id: number;
  tx: number;
  ty: number;
  rot: number;
  color: string;
  delay: number;
}

const CONFETTI_COLORS = ['#2f6fed', '#6f5cf0', '#17915a', '#f5a623', '#ec4899'];

function makeConfettiPieces(count: number): ConfettiPiece[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
    const distance = 44 + Math.random() * 32;
    return {
      id: i,
      tx: Math.cos(angle) * distance,
      ty: Math.sin(angle) * distance - 8,
      rot: Math.round(Math.random() * 480 - 240),
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      delay: Math.round(Math.random() * 70),
    };
  });
}

// A small success flourish for a real success moment — not every save, just
// the ones worth a beat of delight (e.g. "10 rows imported", not "field saved").
export function useCelebrate(durationMs = 900) {
  const [active, setActive] = useState(false);
  const trigger = useCallback(() => {
    setActive(true);
    setTimeout(() => setActive(false), durationMs);
  }, [durationMs]);
  return { active, trigger };
}

// Render inside a `position: relative` wrapper (e.g. around the button that
// triggered it) — bursts outward from center, then unmounts itself.
export function Celebrate({ active, count = 16 }: { active: boolean; count?: number }) {
  const pieces = useMemo(() => makeConfettiPieces(count), [count]);
  if (!active) return null;
  return (
    <span className="confetti-burst" aria-hidden="true">
      {pieces.map((p) => (
        <span
          key={p.id}
          className="confetti-piece"
          style={
            {
              '--tx': `${p.tx}px`,
              '--ty': `${p.ty}px`,
              '--rot': `${p.rot}deg`,
              background: p.color,
              animationDelay: `${p.delay}ms`,
            } as CSSProperties
          }
        />
      ))}
    </span>
  );
}
