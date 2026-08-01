import { DragEvent, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, ApiError, DataSource, UploadedFile } from '../api/client';
import { InteractiveMappingModal } from './InteractiveMappingModal';
import { useToast } from './ToastContext';
import './DashboardImportDropzone.css';

const ACCEPTED = ['.xlsx', '.xls'];

function isExcelFile(file: File): boolean {
  return ACCEPTED.some((ext) => file.name.toLowerCase().endsWith(ext));
}

interface Props {
  workspaceId: string;
  sources: DataSource[];
  onImported: () => void;
  compact?: boolean;
}

export function DashboardImportDropzone({ workspaceId, sources, onImported, compact }: Props) {
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [readyFile, setReadyFile] = useState<UploadedFile | null>(null);
  // null = still choosing; true = user picked "new mapping" (or there was
  // nothing to reuse); the chooser only ever shows while this is null.
  const [wantsNewMapping, setWantsNewMapping] = useState<boolean | null>(null);
  const [runningSourceId, setRunningSourceId] = useState<string | null>(null);
  const dragCounter = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const fileSources = sources.filter((s) => s.type === 'file');

  async function ingest(file: File) {
    if (!isExcelFile(file)) {
      setError('Only .xlsx or .xls files are supported.');
      return;
    }
    setError(null);
    setUploading(true);
    try {
      const uploaded = await api.uploadFile(workspaceId, file);
      setReadyFile(uploaded);
      // Nothing to reuse — skip straight past the chooser to a new mapping.
      setWantsNewMapping(fileSources.length === 0 ? true : null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not read that file');
    } finally {
      setUploading(false);
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    dragCounter.current = 0;
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) ingest(file);
  }

  function handleDragEnter(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    dragCounter.current += 1;
    setDragActive(true);
  }

  function handleDragLeave(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    dragCounter.current -= 1;
    if (dragCounter.current <= 0) {
      dragCounter.current = 0;
      setDragActive(false);
    }
  }

  // "Reuse mapping" — repoint the existing source at the new file and run it
  // full, no mapping UI involved. The freshly-dropped file is a full
  // replacement batch for that source, same as the rest of this workflow.
  async function handleUseMapping(source: DataSource) {
    if (!readyFile) return;
    setRunningSourceId(source.id);
    try {
      await api.updateSource(workspaceId, source.id, { fileId: readyFile.id });
      await api.runSource(workspaceId, source.id, 'full');
      queryClient.invalidateQueries({ queryKey: ['sources', workspaceId] });
      showToast(`Ingesting "${readyFile.filename}" with "${source.name}"'s mapping…`, 'success');
      setReadyFile(null);
      onImported();
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'Could not start ingestion';
      showToast(`Could not use "${source.name}"'s mapping: ${message}`, 'error');
    } finally {
      setRunningSourceId(null);
    }
  }

  return (
    <>
      <div
        className={`import-dropzone${dragActive ? ' drag-active' : ''}${compact ? ' compact' : ''}`}
        onDragEnter={handleDragEnter}
        onDragOver={(e) => e.preventDefault()}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click();
        }}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,.xls"
          className="import-dropzone-input"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) ingest(file);
            e.target.value = '';
          }}
        />
        <div className="import-dropzone-icon">{uploading ? '⏳' : '📊'}</div>
        <div className="import-dropzone-text">
          <div className="import-dropzone-title">
            {uploading ? 'Reading file…' : dragActive ? 'Drop to import' : 'Drag an Excel file here'}
          </div>
          {!compact && !uploading && <div className="import-dropzone-sub">or click to browse — .xlsx / .xls</div>}
        </div>
      </div>

      {error && <div className="banner banner-error import-dropzone-error">{error}</div>}

      {readyFile && wantsNewMapping === null && (
        <div className="modal-backdrop" onClick={() => setReadyFile(null)}>
          <div className="modal card" style={{ width: 460 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Uploaded "{readyFile.filename}"</h2>
              <button className="modal-close" onClick={() => setReadyFile(null)} aria-label="Close">
                ✕
              </button>
            </div>
            <p style={{ fontSize: 13.5, color: 'var(--color-text-muted)', marginTop: 0 }}>
              Use an existing mapping to ingest this file right away, or set up a new one.
            </p>

            <div className="import-mapping-list">
              {fileSources.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className="import-mapping-item"
                  onClick={() => handleUseMapping(s)}
                  disabled={runningSourceId !== null || s.lastRunStatus === 'running'}
                >
                  <div className="import-mapping-item-name">
                    {s.name}
                    {runningSourceId === s.id && <span className="btn-spinner" style={{ marginLeft: 8 }} />}
                  </div>
                  <div className="import-mapping-item-detail">
                    {s.sheetName} · {s.entityType}
                  </div>
                </button>
              ))}
            </div>

            <div className="modal-actions">
              <div />
              <div className="modal-actions-right">
                <button type="button" className="btn btn-secondary" onClick={() => setWantsNewMapping(true)}>
                  Set up a new mapping
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {readyFile && wantsNewMapping && (
        <InteractiveMappingModal
          workspaceId={workspaceId}
          file={readyFile}
          onClose={() => setReadyFile(null)}
          onCreated={() => {
            setReadyFile(null);
            onImported();
          }}
        />
      )}
    </>
  );
}
