import ExcelJS from 'exceljs';
import type {
  AIProviderId,
  ConcreteProviderId,
  GeminiModelId,
  GeneratedFileArtifact,
  TokenUsageStats,
  UILanguage,
} from '../../src/types/mirai.ts';
import { saveGeneratedFile } from '../db.ts';
import { parseAiJsonResponse, slugifyFilename } from './jsonHelper.ts';
import { generateMultiProviderText } from './providerManager.ts';

type CellPrimitive = string | number | boolean | null;

interface WorksheetBlueprint {
  name: string;
  columns: string[];
  rows: CellPrimitive[][];
  numberFormats?: Record<string, string>;
}

interface WorkbookBlueprint {
  title: string;
  summary?: string;
  sheets: WorksheetBlueprint[];
}

function sanitizeSheetName(name: string, index: number): string {
  const cleaned = name.replace(/[*?:\\/[\]]/g, '').trim().slice(0, 31);
  return cleaned || `Sheet${index + 1}`;
}

function normalizeWorkbookBlueprint(
  raw: Partial<WorkbookBlueprint>,
  fallbackTitle: string
): WorkbookBlueprint {
  const title =
    typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : fallbackTitle;
  const rawSheets = Array.isArray(raw.sheets) ? raw.sheets : [];

  const sheets: WorksheetBlueprint[] = rawSheets
    .filter((s) => s && Array.isArray(s.columns) && s.columns.length > 0)
    .map((s, idx) => ({
      name: sanitizeSheetName(String(s.name || `Sheet${idx + 1}`), idx),
      columns: s.columns.map((c) => String(c)),
      rows: Array.isArray(s.rows)
        ? s.rows.map((r) => (Array.isArray(r) ? r : [r]))
        : [],
      numberFormats: s.numberFormats,
    }));

  if (sheets.length === 0) {
    sheets.push({
      name: 'Summary',
      columns: ['Category', 'Value', 'Notes'],
      rows: [
        ['Item 1', 100, 'Generated baseline'],
        ['Item 2', 250, 'Generated baseline'],
        ['Total', '=SUM(B2:B3)', 'Calculated via Excel formula'],
      ],
    });
  }

  return {
    title,
    summary: typeof raw.summary === 'string' ? raw.summary.trim() : undefined,
    sheets,
  };
}

export async function generateExcelWorkbook(params: {
  ownerKey: string;
  conversationId?: string | null;
  prompt: string;
  contextText?: string;
  language: UILanguage;
  preferredProvider?: AIProviderId;
  groqModel?: string;
  geminiModel?: GeminiModelId;
  signal?: AbortSignal;
}): Promise<{
  artifact: GeneratedFileArtifact;
  explanationMarkdown: string;
  provider: ConcreteProviderId;
  model: string;
  usage?: TokenUsageStats;
}> {
  const systemInstruction = `You are MIR.AI Spreadsheet & Financial Modeling Engineer. Build a multi-sheet Microsoft Excel (.xlsx) workbook specification in strict JSON format.
Match the language of the user's prompt (Tajik, Russian, English, etc.).
IMPORTANT FORMULA RULES:
- Row 1 in Excel is the column header row. Data rows start at Excel Row 2!
- Any calculated cell (totals, averages, net profit, margins, growth) MUST use valid Excel formulas starting with "=", such as "=B2-C2", "=SUM(B2:B13)", "=AVERAGE(D2:D13)", or cross-sheet formulas like "='Monthly Data'!B14".
- Numbers must be JSON numbers (not currency strings like "$1,200"), and formula strings must start with "=".
Return ONLY valid JSON:
{
  "title": "Workbook Title",
  "summary": "Brief description of the workbook",
  "sheets": [
    {
      "name": "SheetName",
      "columns": ["Month", "Revenue", "Expenses", "Net Profit"],
      "rows": [
        ["Jan", 10000, 6500, "=B2-C2"],
        ["Total", "=SUM(B2:B2)", "=SUM(C2:C2)", "=SUM(D2:D2)"]
      ],
      "numberFormats": { "Revenue": "$#,##0.00", "Expenses": "$#,##0.00", "Net Profit": "$#,##0.00" }
    }
  ]
}`;

  const fullPrompt = params.contextText
    ? `User Request:\n${params.prompt}\n\nVerified Data Context:\n${params.contextText.slice(0, 24_000)}`
    : params.prompt;

  const aiRes = await generateMultiProviderText({
    ownerKey: params.ownerKey,
    prompt: fullPrompt,
    systemInstruction,
    preferredProvider: params.preferredProvider,
    groqModel: params.groqModel,
    geminiModel: params.geminiModel,
    responseFormatJson: true,
    signal: params.signal,
  });

  let blueprint: WorkbookBlueprint;
  try {
    const parsed = parseAiJsonResponse<Partial<WorkbookBlueprint>>(aiRes.text);
    blueprint = normalizeWorkbookBlueprint(parsed, 'MIR.AI Workbook');
  } catch {
    blueprint = normalizeWorkbookBlueprint({}, 'MIR.AI Workbook');
  }

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'MIR.AI';
  workbook.created = new Date();

  const usedNames = new Set<string>();
  for (let sIdx = 0; sIdx < blueprint.sheets.length; sIdx += 1) {
    const spec = blueprint.sheets[sIdx];
    let sheetName = sanitizeSheetName(spec.name, sIdx);
    while (usedNames.has(sheetName)) {
      sheetName = `${sheetName.slice(0, 27)}_${sIdx + 1}`;
    }
    usedNames.add(sheetName);

    const ws = workbook.addWorksheet(sheetName, {
      views: [{ state: 'frozen', ySplit: 1 }],
    });

    const headerRow = ws.addRow(spec.columns);
    headerRow.height = 24;
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF4F46E5' },
      };
      cell.alignment = { vertical: 'middle', horizontal: 'left' };
      cell.border = {
        bottom: { style: 'thin', color: { argb: 'FF312E81' } },
      };
    });

    spec.rows.forEach((rawRow, rIdx) => {
      const normalizedCells = spec.columns.map((_, cIdx) => {
        const val = rawRow[cIdx];
        if (typeof val === 'string' && val.trim().startsWith('=')) {
          return { formula: val.trim().slice(1) };
        }
        return val ?? '';
      });

      const row = ws.addRow(normalizedCells);
      const isTotalRow =
        typeof rawRow[0] === 'string' &&
        /^(total|sum|average|итого|жами|ҷамъ)/i.test(rawRow[0].trim());

      row.eachCell((cell, colNumber) => {
        const colName = spec.columns[colNumber - 1];
        const fmt = colName ? spec.numberFormats?.[colName] : undefined;
        if (fmt && (typeof cell.value === 'number' || (typeof cell.value === 'object' && cell.value !== null && 'formula' in cell.value))) {
          cell.numFmt = fmt;
        }
        if (isTotalRow) {
          cell.font = { bold: true, color: { argb: 'FF0F172A' } };
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FFE0E7FF' },
          };
        } else if (rIdx % 2 === 1) {
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FFF8FAFC' },
          };
        }
        cell.border = {
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };
      });
    });

    // Auto column sizing
    ws.columns.forEach((col, cIdx) => {
      let maxLen = String(spec.columns[cIdx] ?? '').length + 4;
      for (const r of spec.rows) {
        const v = r[cIdx];
        const strLen = typeof v === 'string' && v.startsWith('=') ? 14 : String(v ?? '').length;
        if (strLen + 3 > maxLen) maxLen = strLen + 3;
      }
      col.width = Math.min(44, Math.max(12, maxLen));
    });
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const fileName = `${slugifyFilename(blueprint.title, 'mirai-spreadsheet')}.xlsx`;
  const sheetOutline = blueprint.sheets.map(
    (s) => `${s.name} (${s.columns.length} cols, ${s.rows.length} rows)`
  );

  const artifact = saveGeneratedFile({
    ownerKey: params.ownerKey,
    conversationId: params.conversationId,
    fileName,
    format: 'xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    title: blueprint.title,
    summary: blueprint.summary || `${blueprint.sheets.length} worksheet(s)`,
    previewOutline: sheetOutline,
    buffer,
  });

  const explanationMarkdown = [
    `I have generated your Excel workbook **${blueprint.title}** (\`${artifact.fileName}\`).`,
    blueprint.summary ? `\n${blueprint.summary}` : '',
    `\n### Worksheets Included\n${sheetOutline.map((s, i) => `${i + 1}. ${s}`).join('\n')}`,
  ]
    .filter(Boolean)
    .join('\n');

  return {
    artifact,
    explanationMarkdown,
    provider: aiRes.provider,
    model: aiRes.model,
    usage: aiRes.usage,
  };
}
