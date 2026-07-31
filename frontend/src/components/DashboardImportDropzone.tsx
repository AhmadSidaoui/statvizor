import { DragEvent, useRef, useState } from 'react';
import { api, ApiError, UploadedFile } from '../api/client';
import { InteractiveMappingModal } from './InteractiveMappingModal';
import './DashboardImportDropzone.css';

const ACCEPTED = ['.xlsx', '.xls'];

function isExcelFile(file: File): boolean {
  return ACCEPTED.some((ext) => file.name.toLowerCase().endsWith(ext));
}

interface Props {
  workspaceId: string;
  onImported: () => void;
  compact?: boolean;
}

export function DashboardImportDropzone({ workspaceId, onImported, compact }: Props) {
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [readyFile, setReadyFile] = useState<UploadedFile | null>(null);
  const dragCounter = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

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

      {readyFile && (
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
