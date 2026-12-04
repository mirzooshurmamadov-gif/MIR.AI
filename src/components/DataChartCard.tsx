import React, { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3 } from 'lucide-react';
import type { ChartDataset } from '../types/mirai';

const FALLBACK_COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899'];

interface DataChartCardProps {
  dataset: ChartDataset;
}

export const DataChartCard: React.FC<DataChartCardProps> = ({ dataset }) => {
  const [chartType, setChartType] = useState<'bar' | 'line' | 'pie'>(dataset.chartType);
  const primarySeries = dataset.series[0];

  return (
    <div className="mt-4 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-indigo-500 shrink-0" />
            <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-white truncate">
              {dataset.title}
            </h4>
          </div>
          {dataset.subtitle && (
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {dataset.subtitle}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-white/[0.05] shrink-0">
          {(['bar', 'line', 'pie'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setChartType(t)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                chartType === t
                  ? 'bg-white dark:bg-indigo-600 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {/* Interactive Recharts Canvas */}
      <div className="w-full h-[260px]">
        <ResponsiveContainer width="100%" height="100%">
          {chartType === 'line' ? (
            <LineChart data={dataset.data} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
              <XAxis
                dataKey={dataset.xKey}
                tick={{ fontSize: 11, fill: '#94a3b8' }}
                tickLine={false}
              />
              <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderColor: 'rgba(255,255,255,0.12)',
                  borderRadius: '10px',
                  fontSize: '12px',
                  color: '#f8fafc',
                }}
              />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              {dataset.series.map((s, idx) => (
                <Line
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.label}
                  stroke={s.color || FALLBACK_COLORS[idx % FALLBACK_COLORS.length]}
                  strokeWidth={2}
                  dot={{ r: 3 }}
                />
              ))}
            </LineChart>
          ) : chartType === 'pie' && primarySeries ? (
            <PieChart>
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderColor: 'rgba(255,255,255,0.12)',
                  borderRadius: '10px',
                  fontSize: '12px',
                  color: '#f8fafc',
                }}
              />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              <Pie
                data={dataset.data.slice(0, 10)}
                dataKey={primarySeries.key}
                nameKey={dataset.xKey}
                cx="50%"
                cy="50%"
                outerRadius={88}
                label
              >
                {dataset.data.slice(0, 10).map((_, idx) => (
                  <Cell
                    key={idx}
                    fill={FALLBACK_COLORS[idx % FALLBACK_COLORS.length]}
                  />
                ))}
              </Pie>
            </PieChart>
          ) : (
            <BarChart data={dataset.data} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
              <XAxis
                dataKey={dataset.xKey}
                tick={{ fontSize: 11, fill: '#94a3b8' }}
                tickLine={false}
              />
              <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderColor: 'rgba(255,255,255,0.12)',
                  borderRadius: '10px',
                  fontSize: '12px',
                  color: '#f8fafc',
                }}
              />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              {dataset.series.map((s, idx) => (
                <Bar
                  key={s.key}
                  dataKey={s.key}
                  name={s.label}
                  fill={s.color || FALLBACK_COLORS[idx % FALLBACK_COLORS.length]}
                  radius={[4, 4, 0, 0]}
                />
              ))}
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>

      {/* Exact Server-Computed Column Statistics */}
      {dataset.columnStats && dataset.columnStats.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-white/10">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-slate-100 dark:bg-white/[0.04] text-slate-600 dark:text-slate-300">
              <tr>
                <th className="px-3 py-2 font-semibold">Column</th>
                <th className="px-3 py-2 font-semibold">Type</th>
                <th className="px-3 py-2 font-semibold text-right">Count</th>
                <th className="px-3 py-2 font-semibold text-right">Missing</th>
                <th className="px-3 py-2 font-semibold text-right">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-white/5">
              {dataset.columnStats.slice(0, 10).map((col) => (
                <tr key={col.name} className="hover:bg-slate-100/60 dark:hover:bg-white/[0.02]">
                  <td className="px-3 py-2 font-medium text-slate-800 dark:text-slate-200">
                    {col.name}
                  </td>
                  <td className="px-3 py-2 text-slate-500 dark:text-slate-400 capitalize">
                    {col.type}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">
                    {col.nonNullCount}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">
                    {col.missingCount}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    {col.type === 'numeric'
                      ? `min ${col.min} · mean ${col.mean} · med ${col.median} · max ${col.max}`
                      : `${col.uniqueCount ?? 0} unique`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
