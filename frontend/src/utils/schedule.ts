import { DataSource } from '../api/client';

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

type ScheduleFields = Pick<DataSource, 'scheduleFrequency' | 'scheduleHour' | 'scheduleDayOfWeek' | 'scheduleDayOfMonth'>;

export function formatSchedule(source: ScheduleFields): string {
  if (!source.scheduleFrequency) return 'Not scheduled';
  const time = `${String(source.scheduleHour ?? 0).padStart(2, '0')}:00 UTC`;
  if (source.scheduleFrequency === 'daily') return `Daily at ${time}`;
  if (source.scheduleFrequency === 'weekly') {
    return `Weekly on ${WEEKDAY_NAMES[source.scheduleDayOfWeek ?? 0]} at ${time}`;
  }
  return `Monthly on day ${source.scheduleDayOfMonth ?? 1} at ${time}`;
}

// Coarse "in 3h" / "in 2d" / "5m ago" — good enough for a glanceable dashboard
// widget; the full local timestamp is available as a title/tooltip if needed.
export function formatRelativeTime(iso: string): string {
  const diffMs = new Date(iso).getTime() - Date.now();
  const abs = Math.abs(diffMs);
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;
  const suffix = diffMs >= 0 ? '' : ' ago';
  const prefix = diffMs >= 0 ? 'in ' : '';
  if (abs < minute) return diffMs >= 0 ? 'in under a minute' : 'just now';
  if (abs < hour) return `${prefix}${Math.round(abs / minute)}m${suffix}`;
  if (abs < day) return `${prefix}${Math.round(abs / hour)}h${suffix}`;
  return `${prefix}${Math.round(abs / day)}d${suffix}`;
}
