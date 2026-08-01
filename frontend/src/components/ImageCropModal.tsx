import { PointerEvent as ReactPointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import './ImageCropModal.css';

interface Props {
  file: File;
  onClose: () => void;
  onSave: (dataUrl: string) => void;
  /** CSS px size of the crop viewport — its ratio is the crop's aspect ratio. */
  viewportWidth?: number;
  viewportHeight?: number;
  /** Multiplier applied to the viewport size for the saved output resolution. */
  outputScale?: number;
}

// Below 1 the image shrinks past "cover" fit, leaving transparent margins —
// lets a logo that doesn't match the crop's aspect ratio sit fully in frame
// instead of always being cropped down to fill it.
const MIN_ZOOM = 0.3;
const MAX_ZOOM = 3;

export function ImageCropModal({
  file,
  onClose,
  onSave,
  viewportWidth = 260,
  viewportHeight = 260,
  outputScale = 2,
}: Props) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ startX: number; startY: number; startOffset: { x: number; y: number } } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function handleImageLoad(e: React.SyntheticEvent<HTMLImageElement>) {
    const img = e.currentTarget;
    setNaturalSize({ width: img.naturalWidth, height: img.naturalHeight });
  }

  // "Cover" scale — the smallest zoom (1x) at which the image fully fills the
  // viewport with no gaps, same idea as CSS object-fit: cover.
  const baseScale = naturalSize
    ? Math.max(viewportWidth / naturalSize.width, viewportHeight / naturalSize.height)
    : 1;
  const scale = baseScale * zoom;
  const dispW = (naturalSize?.width ?? 0) * scale;
  const dispH = (naturalSize?.height ?? 0) * scale;

  function clampOffset(o: { x: number; y: number }, w: number, h: number) {
    const maxX = Math.max(0, (w - viewportWidth) / 2);
    const maxY = Math.max(0, (h - viewportHeight) / 2);
    return { x: Math.min(maxX, Math.max(-maxX, o.x)), y: Math.min(maxY, Math.max(-maxY, o.y)) };
  }

  // Re-clamp whenever zoom changes — a pan that was valid at a lower zoom can
  // overshoot once the image shrinks back toward the viewport size.
  useEffect(() => {
    setOffset((prev) => clampOffset(prev, dispW, dispH));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, naturalSize]);

  function handlePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { startX: e.clientX, startY: e.clientY, startOffset: offset };
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    const next = { x: dragRef.current.startOffset.x + dx, y: dragRef.current.startOffset.y + dy };
    setOffset(clampOffset(next, dispW, dispH));
  }

  function handlePointerUp() {
    dragRef.current = null;
  }

  const dispX = (viewportWidth - dispW) / 2 + offset.x;
  const dispY = (viewportHeight - dispH) / 2 + offset.y;

  const previewStyle = useMemo(
    () => ({
      width: dispW,
      height: dispH,
      transform: `translate(${dispX}px, ${dispY}px)`,
    }),
    [dispW, dispH, dispX, dispY],
  );

  function handleSave() {
    const img = new Image();
    img.onload = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const outW = Math.round(viewportWidth * outputScale);
      const outH = Math.round(viewportHeight * outputScale);
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, outW, outH);
      ctx.drawImage(img, dispX * outputScale, dispY * outputScale, dispW * outputScale, dispH * outputScale);
      onSave(canvas.toDataURL('image/png'));
    };
    img.src = imageUrl!;
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal card" style={{ width: Math.max(380, viewportWidth + 40) }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Crop logo</h2>
          <button className="modal-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <p className="crop-hint">Drag to reposition, use the slider to zoom.</p>

        <div
          className="crop-viewport"
          style={{ width: viewportWidth, height: viewportHeight }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
        >
          {imageUrl && naturalSize && (
            <img src={imageUrl} alt="" className="crop-image" style={previewStyle} onLoad={handleImageLoad} draggable={false} />
          )}
          {imageUrl && !naturalSize && <img src={imageUrl} alt="" style={{ display: 'none' }} onLoad={handleImageLoad} />}
        </div>

        <div className="crop-zoom-row">
          <span className="crop-zoom-icon">−</span>
          <input
            type="range"
            min={MIN_ZOOM}
            max={MAX_ZOOM}
            step={0.01}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="crop-zoom-slider"
          />
          <span className="crop-zoom-icon">+</span>
        </div>

        <canvas ref={canvasRef} style={{ display: 'none' }} />

        <div className="modal-actions">
          <div />
          <div className="modal-actions-right">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={handleSave} disabled={!naturalSize}>
              Save logo
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
