export type Period = 'day' | 'week' | 'month' | 'quarter' | 'year';
export type AggregationMethod = 'sum' | 'avg' | 'min' | 'max';

export const TOTAL_SERIES_NAME = 'Total';

export interface Bucket {
  key: string;
  date: Date;
  label: string;
}

export interface AggregatedData {
  buckets: Bucket[];
  // The series to render — either the selected entity names, or a single
  // TOTAL_SERIES_NAME entry when groupByEntity is false.
  seriesNames: string[];
  // seriesName -> bucketKey -> value. A missing entry means no data for that
  // cell (distinct from a real zero), so consumers can render "–" vs 0.
  matrix: Map<string, Map<string, number>>;
}

interface CellAccumulator {
  sum: number;
  count: number;
  min: number;
  max: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function bucketKey(date: Date, period: Period): { key: string; bucketDate: Date } {
  if (period === 'year') {
    const d = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
    return { key: String(d.getUTCFullYear()), bucketDate: d };
  }
  if (period === 'quarter') {
    const q = Math.floor(date.getUTCMonth() / 3);
    const d = new Date(Date.UTC(date.getUTCFullYear(), q * 3, 1));
    return { key: `${d.getUTCFullYear()}-Q${q + 1}`, bucketDate: d };
  }
  if (period === 'month') {
    const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
    return { key: d.toISOString().slice(0, 7), bucketDate: d };
  }
  if (period === 'week') {
    const d = new Date(date);
    const day = d.getUTCDay();
    const diff = (day + 6) % 7; // Monday-start week
    d.setUTCDate(d.getUTCDate() - diff);
    d.setUTCHours(0, 0, 0, 0);
    return { key: d.toISOString().slice(0, 10), bucketDate: d };
  }
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  return { key: d.toISOString().slice(0, 10), bucketDate: d };
}

function formatBucketLabel(date: Date, period: Period): string {
  if (period === 'year') return String(date.getUTCFullYear());
  if (period === 'quarter') {
    const q = Math.floor(date.getUTCMonth() / 3) + 1;
    return `Q${q} '${String(date.getUTCFullYear()).slice(2)}`;
  }
  if (period === 'month') {
    return date.toLocaleDateString(undefined, { month: 'short', year: '2-digit', timeZone: 'UTC' });
  }
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export function pickDefaultPeriod(minDate: Date, maxDate: Date): Period {
  const spanDays = (maxDate.getTime() - minDate.getTime()) / DAY_MS;
  if (spanDays <= 60) return 'day';
  if (spanDays <= 400) return 'week';
  if (spanDays <= 365 * 3) return 'month';
  return 'quarter';
}

export function aggregateRecords(
  records: { entityName: string; timestamp: string; value: number }[],
  selectedEntities: string[],
  period: Period,
  method: AggregationMethod,
  cumulative = false,
  groupByEntity = true,
): AggregatedData {
  const accumulators = new Map<string, Map<string, CellAccumulator>>();
  const bucketMeta = new Map<string, Bucket>();

  for (const record of records) {
    if (!selectedEntities.includes(record.entityName)) continue;
    const seriesKey = groupByEntity ? record.entityName : TOTAL_SERIES_NAME;
    const { key, bucketDate } = bucketKey(new Date(record.timestamp), period);
    if (!bucketMeta.has(key)) {
      bucketMeta.set(key, { key, date: bucketDate, label: formatBucketLabel(bucketDate, period) });
    }
    let seriesMap = accumulators.get(seriesKey);
    if (!seriesMap) {
      seriesMap = new Map();
      accumulators.set(seriesKey, seriesMap);
    }
    let acc = seriesMap.get(key);
    if (!acc) {
      acc = { sum: 0, count: 0, min: Infinity, max: -Infinity };
      seriesMap.set(key, acc);
    }
    acc.sum += record.value;
    acc.count += 1;
    acc.min = Math.min(acc.min, record.value);
    acc.max = Math.max(acc.max, record.value);
  }

  const buckets = Array.from(bucketMeta.values()).sort((a, b) => a.date.getTime() - b.date.getTime());
  const seriesNames = groupByEntity ? selectedEntities : [TOTAL_SERIES_NAME];

  const matrix = new Map<string, Map<string, number>>();
  for (const [seriesKey, seriesMap] of accumulators) {
    const row = new Map<string, number>();
    for (const [key, acc] of seriesMap) {
      const value = method === 'sum' ? acc.sum : method === 'avg' ? acc.sum / acc.count : method === 'min' ? acc.min : acc.max;
      row.set(key, value);
    }
    matrix.set(seriesKey, row);
  }

  if (cumulative) {
    for (const seriesKey of seriesNames) {
      const row = matrix.get(seriesKey) ?? new Map<string, number>();
      let running = 0;
      for (const b of buckets) {
        running += row.get(b.key) ?? 0;
        row.set(b.key, running);
      }
      matrix.set(seriesKey, row);
    }
  }

  return { buckets, seriesNames, matrix };
}

export interface HighlightBand {
  key: string;
  // Shown above the band when present (the year, for a month-window band).
  // Omitted for weekday bands — one per matching day is too dense to label.
  label?: string;
  startIdx: number;
  endIdx: number;
}

// A bucket's `date` is only its *start* (e.g. a quarter bucket is stamped
// with the quarter's first day) — coarser periods need the bucket's actual
// covered span to test for overlap correctly (an Aug-Sep window should still
// match the Jul-Sep quarter bucket, even though Jul 1 itself isn't in Aug-Sep).
function bucketSpanEnd(bucketStart: Date, period: Period): Date {
  const d = new Date(bucketStart);
  if (period === 'year') d.setUTCFullYear(d.getUTCFullYear() + 1);
  else if (period === 'quarter') d.setUTCMonth(d.getUTCMonth() + 3);
  else if (period === 'month') d.setUTCMonth(d.getUTCMonth() + 1);
  else if (period === 'week') d.setUTCDate(d.getUTCDate() + 7);
  else d.setUTCDate(d.getUTCDate() + 1);
  return d;
}

// Finds, for every year touched by `buckets`, the contiguous run of bucket
// indices that overlaps [startMonth, endMonth] (inclusive, 0 = Jan) of that
// year — so a single month-pair selection (e.g. Aug-Sep) highlights the
// matching window in every year the chart covers, not just one. Handles a
// window that wraps the year boundary (endMonth < startMonth, e.g. Nov-Feb).
export function computeMonthWindowBands(
  buckets: Bucket[],
  startMonth: number,
  endMonth: number,
  period: Period,
): HighlightBand[] {
  if (buckets.length === 0) return [];
  const minYear = buckets[0].date.getUTCFullYear();
  const maxYear = buckets[buckets.length - 1].date.getUTCFullYear();

  const bands: HighlightBand[] = [];
  // Widen by one year on each side so a window can still be found when it
  // wraps into a year just outside the buckets' own year span.
  for (let y = minYear - 1; y <= maxYear + 1; y++) {
    const start = new Date(Date.UTC(y, startMonth, 1));
    const endYear = endMonth < startMonth ? y + 1 : y;
    const end = new Date(Date.UTC(endYear, endMonth + 1, 0, 23, 59, 59, 999));

    let startIdx = -1;
    let endIdx = -1;
    for (let i = 0; i < buckets.length; i++) {
      const bStart = buckets[i].date;
      const bEnd = bucketSpanEnd(bStart, period);
      const overlaps = bStart <= end && bEnd > start;
      if (overlaps) {
        if (startIdx === -1) startIdx = i;
        endIdx = i;
      }
    }
    if (startIdx !== -1) {
      bands.push({ key: String(y), label: String(y), startIdx, endIdx });
    }
  }
  return bands;
}

// Highlights every bucket whose date falls on one of the selected weekdays
// (0 = Sunday ... 6 = Saturday). Only meaningful at day granularity — a
// week/month/quarter/year bucket spans every weekday at once, so there's
// nothing sensible to highlight; callers should gate this on period === 'day'.
export function computeWeekdayBands(buckets: Bucket[], weekdays: number[], period: Period): HighlightBand[] {
  if (period !== 'day' || weekdays.length === 0) return [];
  const wanted = new Set(weekdays);
  const bands: HighlightBand[] = [];
  buckets.forEach((b, i) => {
    if (wanted.has(b.date.getUTCDay())) {
      bands.push({ key: b.key, startIdx: i, endIdx: i });
    }
  });
  return bands;
}
