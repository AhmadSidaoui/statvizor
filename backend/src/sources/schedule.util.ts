export type ScheduleFrequency = 'daily' | 'weekly' | 'monthly';

// All computation is in UTC so it's independent of server/browser timezone —
// the hour the user picks is treated as a UTC hour.
export function computeNextRun(
  frequency: ScheduleFrequency,
  hour: number,
  dayOfWeek: number | null,
  dayOfMonth: number | null,
  from: Date,
): Date {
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
