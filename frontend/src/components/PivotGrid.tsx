import { useMemo } from 'react';
import { ValueRecord } from '../api/client';
import { AggregationMethod, aggregateRecords, Period } from '../utils/timeBuckets';
import { formatValue } from '../utils/format';
import './TimeSeriesChart.css';
import './PivotGrid.css';

interface Props {
  records: ValueRecord[];
  selectedEntities: string[];
  period: Period;
  method: AggregationMethod;
  cumulative: boolean;
  groupByEntity: boolean;
}

export function PivotGrid({ records, selectedEntities, period, method, cumulative, groupByEntity }: Props) {
  const data = useMemo(
    () => aggregateRecords(records, selectedEntities, period, method, cumulative, groupByEntity),
    [records, selectedEntities, period, method, cumulative, groupByEntity],
  );

  if (records.length === 0 || selectedEntities.length === 0 || data.buckets.length === 0) {
    return (
      <div className="viz-root">
        <div className="viz-empty">No data to show — try widening the date range or selecting a product.</div>
      </div>
    );
  }

  return (
    <div className="viz-root">
      <div className="pivot-scroll">
        <table className="pivot-table">
          <thead>
            <tr>
              <th className="pivot-corner">{groupByEntity ? 'Product' : ''}</th>
              {data.buckets.map((b) => (
                <th key={b.key}>{b.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.seriesNames.map((series) => (
              <tr key={series}>
                <td className="pivot-row-label">{series}</td>
                {data.buckets.map((b) => {
                  const v = data.matrix.get(series)?.get(b.key);
                  return (
                    <td key={b.key} className="pivot-cell">
                      {v === undefined ? '–' : formatValue(v)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
