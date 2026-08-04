import { FormEvent, useState } from 'react';
import { api, ApiError, DataSource } from '../api/client';
import './ConnectionFormModal.css';

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const HOUR_OPTIONS = Array.from({ length: 24 }, (_, h) => h);

type UiFrequency = 'none' | 'every_10_minutes' | 'every_30_minutes' | 'hourly' | 'daily' | 'weekly' | 'monthly';

// These three fire on a fixed clock interval (e.g. every 10 minutes) — no
// time-of-day or day-of-week/month to pick, unlike daily/weekly/monthly.
const INTERVAL_FREQUENCIES: UiFrequency[] = ['every_10_minutes', 'every_30_minutes', 'hourly'];

interface Props {
  workspaceId: string;
  source: DataSource;
  onClose: () => void;
  onSaved: (updated: DataSource) => void;
}

export function ScheduleModal({ workspaceId, source, onClose, onSaved }: Props) {
  const [frequency, setFrequency] = useState<UiFrequency>(source.scheduleFrequency ?? 'none');
  const [hour, setHour] = useState(source.scheduleHour ?? 9);
  const [dayOfWeek, setDayOfWeek] = useState(source.scheduleDayOfWeek ?? 1);
  const [dayOfMonth, setDayOfMonth] = useState(source.scheduleDayOfMonth ?? 1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const updated = await api.updateSourceSchedule(workspaceId, source.id, {
        frequency: frequency === 'none' ? null : frequency,
        hour,
        dayOfWeek,
        dayOfMonth,
      });
      onSaved(updated);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save schedule');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal card" style={{ width: 420 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Schedule — {source.name}</h2>
          <button className="modal-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {error && <div className="banner banner-error">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="schedule-frequency">Run automatically</label>
            <select
              id="schedule-frequency"
              className="data-select"
              style={{ width: '100%' }}
              value={frequency}
              onChange={(e) => setFrequency(e.target.value as UiFrequency)}
            >
              <option value="none">Not scheduled</option>
              <option value="every_10_minutes">Every 10 minutes</option>
              <option value="every_30_minutes">Every 30 minutes</option>
              <option value="hourly">Hourly</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </select>
          </div>

          {frequency !== 'none' && !INTERVAL_FREQUENCIES.includes(frequency) && (
            <div className="modal-grid" style={{ marginTop: 12 }}>
              {frequency === 'weekly' && (
                <div className="field">
                  <label htmlFor="schedule-dow">Day of week</label>
                  <select
                    id="schedule-dow"
                    className="data-select"
                    style={{ width: '100%' }}
                    value={dayOfWeek}
                    onChange={(e) => setDayOfWeek(Number(e.target.value))}
                  >
                    {WEEKDAY_NAMES.map((name, i) => (
                      <option key={name} value={i}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {frequency === 'monthly' && (
                <div className="field">
                  <label htmlFor="schedule-dom">Day of month</label>
                  <select
                    id="schedule-dom"
                    className="data-select"
                    style={{ width: '100%' }}
                    value={dayOfMonth}
                    onChange={(e) => setDayOfMonth(Number(e.target.value))}
                  >
                    {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="field">
                <label htmlFor="schedule-hour">Time (UTC)</label>
                <select
                  id="schedule-hour"
                  className="data-select"
                  style={{ width: '100%' }}
                  value={hour}
                  onChange={(e) => setHour(Number(e.target.value))}
                >
                  {HOUR_OPTIONS.map((h) => (
                    <option key={h} value={h}>
                      {String(h).padStart(2, '0')}:00
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {frequency === 'monthly' && (
            <p style={{ marginTop: 8, fontSize: 12, color: 'var(--color-text-muted)' }}>
              Capped at day 28 so it lands every month, including February.
            </p>
          )}

          {INTERVAL_FREQUENCIES.includes(frequency) && (
            <p style={{ marginTop: 8, fontSize: 12, color: 'var(--color-text-muted)' }}>
              Runs on the clock, not from when you save this — e.g. every 10 minutes fires at :00, :10, :20, and so on.
            </p>
          )}

          <div className="modal-actions">
            <div />
            <div className="modal-actions-right">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving…' : 'Save Schedule'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
