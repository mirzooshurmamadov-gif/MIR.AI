import ExcelJS from 'exceljs';
import type {
  ChartDataset,
  DataAnalysisColumnStat,
  MessageAttachment,
} from '../../src/types/mirai.ts';

const CHART_COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899'];

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i];
    if (inQuotes) {
      if (ch === '"') {
        if (normalized[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) {
        rows.push(row);
      }
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((cell) => cell !== '')) {
      rows.push(row);
    }
  }

  return rows;
}

function toNumeric(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val !== 'string') return null;
  const cleaned = val.replace(/[$,%\s,]/g, '');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function computeMedian(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

function roundStat(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function analyzeTableRecords(
  datasetName: string,
  headers: string[],
  records: Array<Record<string, string | number | null>>
): {
  chartDatasets: ChartDataset[];
  columnStats: DataAnalysisColumnStat[];
  markdownContext: string;
} {
  const totalRows = records.length;
  const cleanHeaders = headers.map((h, idx) => (h && h.trim() ? h.trim() : `Column_${idx + 1}`));
  const columnStats: DataAnalysisColumnStat[] = [];

  for (const col of cleanHeaders) {
    let missingCount = 0;
    const nums: number[] = [];
    const strValues: string[] = [];

    for (const row of records) {
      const raw = row[col];
      if (raw === null || raw === undefined || String(raw).trim() === '') {
        missingCount += 1;
        continue;
      }
      const num = toNumeric(raw);
      if (num !== null) {
        nums.push(num);
      }
      strValues.push(String(raw).trim());
    }

    const nonNullCount = totalRows - missingCount;
    const isNumeric = nonNullCount > 0 && nums.length / nonNullCount >= 0.7;

    if (isNumeric && nums.length > 0) {
      const sorted = [...nums].sort((a, b) => a - b);
      const sum = nums.reduce((acc, v) => acc + v, 0);
      columnStats.push({
        name: col,
        type: 'numeric',
        nonNullCount,
        missingCount,
        min: roundStat(sorted[0]),
        max: roundStat(sorted[sorted.length - 1]),
        mean: roundStat(sum / nums.length),
        median: roundStat(computeMedian(sorted)),
      });
    } else {
      const freq = new Map<string, number>();
      for (const s of strValues) {
        freq.set(s, (freq.get(s) ?? 0) + 1);
      }
      const topValues = [...freq.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([value, count]) => ({ value, count }));

      const looksLikeDate =
        strValues.length > 0 &&
        strValues.slice(0, 10).every((v) => /^\d{4}-\d{2}|^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|q[1-4])/i.test(v));

      columnStats.push({
        name: col,
        type: looksLikeDate ? 'date' : 'categorical',
        nonNullCount,
        missingCount,
        uniqueCount: freq.size,
        topValues,
      });
    }
  }

  const chartDatasets: ChartDataset[] = [];
  const labelCol =
    columnStats.find((c) => c.type === 'date') ??
    columnStats.find((c) => c.type === 'categorical');
  const numericCols = columnStats.filter((c) => c.type === 'numeric').slice(0, 3);

  if (labelCol && numericCols.length > 0 && records.length > 0) {
    const chartRows = records.slice(0, 24).map((row, idx) => {
      const entry: Record<string, string | number> = {
        [labelCol.name]: String(row[labelCol.name] ?? `Row ${idx + 1}`).slice(0, 28),
      };
      for (const nc of numericCols) {
        const val = toNumeric(row[nc.name]);
        entry[nc.name] = val ?? 0;
      }
      return entry;
    });

    chartDatasets.push({
      id: `chart-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: `${datasetName} — ${numericCols.map((c) => c.name).join(' vs ')}`,
      subtitle: `${totalRows} rows analyzed · ${cleanHeaders.length} columns`,
      chartType: labelCol.type === 'date' ? 'line' : 'bar',
      xKey: labelCol.name,
      series: numericCols.map((nc, idx) => ({
        key: nc.name,
        label: nc.name,
        color: CHART_COLORS[idx % CHART_COLORS.length],
      })),
      data: chartRows,
      rowCount: totalRows,
      columnStats,
    });
  } else if (numericCols.length > 0) {
    const chartRows = records.slice(0, 24).map((row, idx) => {
      const entry: Record<string, string | number> = { Row: `#${idx + 1}` };
      for (const nc of numericCols) {
        entry[nc.name] = toNumeric(row[nc.name]) ?? 0;
      }
      return entry;
    });

    chartDatasets.push({
      id: `chart-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: `${datasetName} — Numeric Series`,
      subtitle: `${totalRows} rows analyzed`,
      chartType: 'line',
      xKey: 'Row',
      series: numericCols.map((nc, idx) => ({
        key: nc.name,
        label: nc.name,
        color: CHART_COLORS[idx % CHART_COLORS.length],
      })),
      data: chartRows,
      rowCount: totalRows,
      columnStats,
    });
  } else if (labelCol && labelCol.topValues && labelCol.topValues.length > 0) {
    chartDatasets.push({
      id: `chart-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: `${datasetName} — Distribution of ${labelCol.name}`,
      subtitle: `${totalRows} rows analyzed`,
      chartType: 'bar',
      xKey: 'Category',
      series: [{ key: 'Count', label: 'Count', color: CHART_COLORS[0] }],
      data: labelCol.topValues.map((tv) => ({ Category: tv.value, Count: tv.count })),
      rowCount: totalRows,
      columnStats,
    });
  }

  const statLines = columnStats.map((st) => {
    if (st.type === 'numeric') {
      return `- **${st.name}** (numeric): count=${st.nonNullCount}, missing=${st.missingCount}, min=${st.min}, max=${st.max}, mean=${st.mean}, median=${st.median}`;
    }
    const tops = (st.topValues ?? []).map((t) => `${t.value} (${t.count})`).join(', ');
    return `- **${st.name}** (${st.type}): count=${st.nonNullCount}, missing=${st.missingCount}, unique=${st.uniqueCount}${tops ? `, top=[${tops}]` : ''}`;
  });

  const sampleRows = records
    .slice(0, 12)
    .map((r) => cleanHeaders.map((h) => String(r[h] ?? '')).join(' | '))
    .join('\n');

  const markdownContext = [
    `[VERIFIED SERVER-COMPUTED DATASET ANALYSIS: ${datasetName}]`,
    `Total Rows: ${totalRows} | Total Columns: ${cleanHeaders.length}`,
    `Columns: ${cleanHeaders.join(', ')}`,
    `Exact Column Statistics:\n${statLines.join('\n')}`,
    `Sample Rows (first ${Math.min(12, records.length)}):\n${cleanHeaders.join(' | ')}\n${sampleRows}`,
  ].join('\n\n');

  return { chartDatasets, columnStats, markdownContext };
}

export async function analyzeStructuredAttachments(attachments: MessageAttachment[]): Promise<{
  charts: ChartDataset[];
  analysisContextText: string;
}> {
  const charts: ChartDataset[] = [];
  const contextParts: string[] = [];

  for (const att of attachments) {
    if (!att.dataBase64) continue;
    const lowerName = att.name.toLowerCase();

    if (lowerName.endsWith('.csv')) {
      try {
        const csvText = Buffer.from(att.dataBase64, 'base64').toString('utf8');
        const rows = parseCsvRows(csvText);
        if (rows.length >= 2) {
          const headers = rows[0];
          const records = rows.slice(1).map((r) => {
            const obj: Record<string, string | number | null> = {};
            headers.forEach((h, idx) => {
              obj[h || `Column_${idx + 1}`] = r[idx] ?? null;
            });
            return obj;
          });
          const analyzed = analyzeTableRecords(att.name, headers, records);
          charts.push(...analyzed.chartDatasets);
          contextParts.push(analyzed.markdownContext);
        }
      } catch {
        // Ignore malformed CSV; standard text processor handles raw text
      }
    } else if (lowerName.endsWith('.xlsx')) {
      try {
        const workbook = new ExcelJS.Workbook();
        const buf = Buffer.from(att.dataBase64, 'base64');
        await workbook.xlsx.load(buf as unknown as ArrayBuffer);

        for (const sheet of workbook.worksheets.slice(0, 3)) {
          const sheetRows: Array<Array<string | number | null>> = [];
          sheet.eachRow({ includeEmpty: false }, (row) => {
            const vals = row.values;
            if (Array.isArray(vals)) {
              const cells = vals.slice(1).map((cell) => {
                if (cell && typeof cell === 'object' && 'result' in cell) {
                  return (cell as { result?: string | number }).result ?? null;
                }
                if (cell && typeof cell === 'object' && 'text' in cell) {
                  return String((cell as { text?: string }).text ?? '');
                }
                if (cell instanceof Date) {
                  return cell.toISOString().slice(0, 10);
                }
                return cell === undefined ? null : (cell as string | number);
              });
              sheetRows.push(cells);
            }
          });

          if (sheetRows.length >= 2) {
            const headers = sheetRows[0].map((v, idx) =>
              v !== null && String(v).trim() ? String(v).trim() : `Column_${idx + 1}`
            );
            const records = sheetRows.slice(1).map((r) => {
              const obj: Record<string, string | number | null> = {};
              headers.forEach((h, idx) => {
                obj[h] = r[idx] ?? null;
              });
              return obj;
            });
            const analyzed = analyzeTableRecords(`${att.name} (${sheet.name})`, headers, records);
            charts.push(...analyzed.chartDatasets);
            contextParts.push(analyzed.markdownContext);
          }
        }
      } catch {
        // Ignore malformed xlsx
      }
    } else if (lowerName.endsWith('.json')) {
      try {
        const raw = Buffer.from(att.dataBase64, 'base64').toString('utf8');
        const parsed = JSON.parse(raw) as unknown;
        const arr = Array.isArray(parsed)
          ? parsed
          : parsed && typeof parsed === 'object'
            ? (Object.values(parsed as Record<string, unknown>).find((v) => Array.isArray(v)) as
                | unknown[]
                | undefined)
            : undefined;

        if (arr && arr.length > 0 && typeof arr[0] === 'object' && arr[0] !== null) {
          const headerSet = new Set<string>();
          for (const item of arr.slice(0, 200)) {
            if (item && typeof item === 'object') {
              Object.keys(item as Record<string, unknown>).forEach((k) => headerSet.add(k));
            }
          }
          const headers = [...headerSet];
          const records = arr.slice(0, 500).map((item) => {
            const obj: Record<string, string | number | null> = {};
            const rec = (item ?? {}) as Record<string, unknown>;
            for (const h of headers) {
              const val = rec[h];
              obj[h] =
                typeof val === 'string' || typeof val === 'number'
                  ? val
                  : val === null || val === undefined
                    ? null
                    : JSON.stringify(val);
            }
            return obj;
          });
          const analyzed = analyzeTableRecords(att.name, headers, records);
          charts.push(...analyzed.chartDatasets);
          contextParts.push(analyzed.markdownContext);
        }
      } catch {
        // Ignore non-tabular JSON
      }
    }
  }

  return {
    charts,
    analysisContextText: contextParts.join('\n\n'),
  };
}
