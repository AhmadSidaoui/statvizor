export type ScheduleFrequency = 'every_10_minutes' | 'every_30_minutes' | 'hourly' | 'daily' | 'weekly' | 'monthly';

const INTERVAL_MS: Partial<Record<ScheduleFrequency, number>> = {
  every_10_minutes: 10 * 60 * 1000,
  every_30_minutes: 30 * 60 * 1000,
  hourly: 60 * 60 * 1000,
};

// All computation is in UTC so it's independent of server/browser timezone —
// the hour the user picks is treated as a UTC hour.
export function computeNextRun(
  frequency: ScheduleFrequency,
  hour: number,
  dayOfWeek: number | null,
  dayOfMonth: number | null,
  from: Date,
): Date {
  const stepMs = INTERVAL_MS[frequency];
  if (stepMs) {
    // Aligned to clean clock boundaries (e.g. :00/:10/:20/:30/:40/:50, on
    // the hour for "hourly") rather than "from + interval" — the schedule
    // reads predictably no matter when it was set up or last edited, and
    // matches how a user reasons about "every 10 minutes".
    return new Date((Math.floor(from.getTime() / stepMs) + 1) * stepMs);
  }

  const next = new Date(from);
  next.setUTCHours(hour, 0, 0, 0);

  if (frequency === 'daily') {
    if (next <= from) next.setUTCDate(next.getUTCDate() + 1);
    return next;
  }

  if (frequency === 'weekly') {
    const targetDow = dayOfWeek ?? 0;
    const diff = (targetDow - next.getUTCDay() + 7) % 7;
    next.setUTCDate(next.getUTCDate() + diff);
    if (next <= from) next.setUTCDate(next.getUTCDate() + 7);
    return next;
  }

  // monthly — capped at 28 by the caller/DTO so it's valid in every month.
  const targetDom = dayOfMonth ?? 1;
  next.setUTCDate(targetDom);
  if (next <= from) {
    next.setUTCMonth(next.getUTCMonth() + 1);
    next.setUTCDate(targetDom);
  }
  return next;
}
