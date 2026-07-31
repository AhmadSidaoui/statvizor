import { useEffect, useState } from 'react';
import { DataSource } from '../api/client';
import '../components/ConnectionFormModal.css';
import './WorkflowPipelineModal.css';

const STAGE_KEYS = ['connecting', 'fetching', 'mapping', 'writing'] as const;
const STAGE_LABELS = ['Connect', 'Fetch', 'Map', 'Write'];

type NodeStatus = 'pending' | 'active' | 'done' | 'failed';

function stageStatus(source: DataSource, index: number): NodeStatus {
  const stageIdx = STAGE_KEYS.indexOf((source.runStage ?? '') as (typeof STAGE_KEYS)[number]);

  if (source.lastRunStatus === 'running') {
    if (stageIdx === -1) return index === 0 ? 'active' : 'pending';
    if (index < stageIdx) return 'done';
    return index === stageIdx ? 'active' : 'pending';
  }
  if (source.lastRunStatus === 'failed') {
    if (stageIdx === -1) return 'pending'; // failed before any stage was ever recorded
    if (index < stageIdx) return 'done';
    return index === stageIdx ? 'failed' : 'pending';
  }
  if (source.lastRunStatus === 'success') return 'done';
  return 'pending'; // never run
}

function useElapsedSeconds(startedAt: string | null, isRunning: boolean) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!isRunning || !startedAt) return;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [isRunning, startedAt]);
  if (!isRunning || !startedAt) return 0;
  return Math.max(0, Math.floor((Date.now() - new Date(startedAt).getTime()) / 1000));
}

const NODE_W = 108;
const NODE_H = 48;
const GAP = 56;
const HEIGHT = 100;

interface Props {
  source: DataSource;
  onClose: () => void;
}

export function WorkflowPipelineModal({ source, onClose }: Props) {
  const isRunning = source.lastRunStatus === 'running';
  const elapsed = useElapsedSeconds(source.runStartedAt, isRunning);

  const nodes = STAGE_LABELS.map((label, i) => ({
    label,
    status: stageStatus(source, i),
    x: 24 + i * (NODE_W + GAP),
  }));
  const width = nodes.length * NODE_W + (nodes.length - 1) * GAP + 48;
  const midY = HEIGHT / 2;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal card workflow-pipeline-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>{source.name}</h2>
          <button className="modal-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="workflow-graph-wrap">
          <svg viewBox={`0 0 ${width} ${HEIGHT}`} width="100%" height={HEIGHT} role="img" aria-label="Ingestion pipeline stages">
            <defs>
              <marker id="workflow-arrowhead" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
                <path d="M0,0 L8,4 L0,8 Z" className="workflow-arrow-head" />
              </marker>
            </defs>
            {nodes.slice(0, -1).map((n, i) => (
              <line
                key={`arrow-${n.label}`}
                x1={n.x + NODE_W}
                y1={midY}
                x2={nodes[i + 1].x - 8}
                y2={midY}
                className="workflow-arrow-line"
                markerEnd="url(#workflow-arrowhead)"
              />
            ))}
            {nodes.map((n) => (
              <g key={n.label} className={`workflow-node workflow-node-${n.status}`}>
                <rect x={n.x} y={midY - NODE_H / 2} width={NODE_W} height={NODE_H} rx={9} className="workflow-node-rect" />
                <text x={n.x + NODE_W / 2} y={midY} textAnchor="middle" dominantBaseline="middle" className="workflow-node-text">
                  {n.label}
                </text>
              </g>
            ))}
          </svg>
        </div>

        <div className="workflow-graph-status">
          {isRunning ? (
            <span className="workflow-status-line workflow-status-running">
              <span className="btn-spinner" /> Running — {elapsed}s elapsed
            </span>
          ) : source.lastRunStatus === 'success' ? (
            <span className="workflow-status-line workflow-status-success">✓ {source.lastRunMessage}</span>
          ) : source.lastRunStatus === 'failed' ? (
            <span className="workflow-status-line workflow-status-failed">✕ {source.lastRunMessage}</span>
          ) : (
            <span className="workflow-status-line">Never run yet.</span>
          )}
        </div>
      </div>
    </div>
  );
}
