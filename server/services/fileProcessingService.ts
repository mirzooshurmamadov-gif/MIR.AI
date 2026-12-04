import type { Part } from '@google/genai';
import ExcelJS from 'exceljs';
import mammoth from 'mammoth';
import type { MessageAttachment } from '../../src/types/mirai.ts';

const ALLOWED_IMAGE_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

export async function extractXlsxText(base64Data: string, fileName: string): Promise<string> {
  try {
    const workbook = new ExcelJS.Workbook();
    const buffer = Buffer.from(base64Data, 'base64');
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    const sections: string[] = [];

    for (const sheet of workbook.worksheets.slice(0, 6)) {
      const lines: string[] = [`### Worksheet: ${sheet.name}`];
      let rowCount = 0;
      sheet.eachRow({ includeEmpty: false }, (row) => {
        if (rowCount >= 250) return;
        rowCount += 1;
        const vals = Array.isArray(row.values) ? row.values.slice(1) : [];
        const formatted = vals.map((cell) => {
          if (cell && typeof cell === 'object' && 'result' in cell) {
            return String((cell as { result?: unknown }).result ?? '');
          }
          if (cell && typeof cell === 'object' && 'text' in cell) {
            return String((cell as { text?: string }).text ?? '');
          }
          if (cell instanceof Date) {
            return cell.toISOString().slice(0, 10);
          }
          return cell === null || cell === undefined ? '' : String(cell);
        });
        lines.push(formatted.join(' | '));
      });
      sections.push(lines.join('\n'));
    }

    const body = sections.join('\n\n').slice(0, 100_000);
    return `[Attached Excel Workbook: ${fileName}]\n${body || '(Workbook appears empty)'}`;
  } catch {
    return `[Attached Excel Workbook: ${fileName} — Unable to parse spreadsheet cleanly]`;
  }
}

export async function attachmentToParts(attachment: MessageAttachment): Promise<Part[]> {
  const mime = attachment.mimeType.toLowerCase();
  const lowerName = attachment.name.toLowerCase();

  if (attachment.kind === 'image' && attachment.dataBase64 && ALLOWED_IMAGE_MIME.has(mime)) {
    const normalizedMime = mime === 'image/jpg' ? 'image/jpeg' : mime;
    return [
      {
        inlineData: {
          mimeType: normalizedMime,
          data: attachment.dataBase64,
        },
      },
    ];
  }

  if (attachment.kind === 'pdf' && attachment.dataBase64 && mime === 'application/pdf') {
    return [
      {
        inlineData: {
          mimeType: 'application/pdf',
          data: attachment.dataBase64,
        },
      },
    ];
  }

  if (
    attachment.dataBase64 &&
    (attachment.kind === 'spreadsheet' ||
      lowerName.endsWith('.xlsx') ||
      mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  ) {
    const extracted = await extractXlsxText(attachment.dataBase64, attachment.name);
    return [{ text: extracted }];
  }

  if (
    attachment.kind === 'document' &&
    attachment.dataBase64 &&
    (mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      lowerName.endsWith('.docx'))
  ) {
    try {
      const buffer = Buffer.from(attachment.dataBase64, 'base64');
      const result = await mammoth.extractRawText({ buffer });
      const extracted = result.value.trim().slice(0, 120_000);
      return [
        {
          text: `[Attached DOCX Document: ${attachment.name}]\n${extracted || '(Document appears empty)'}`,
        },
      ];
    } catch {
      return [
        {
          text: `[Attached DOCX Document: ${attachment.name} — Unable to extract text cleanly]`,
        },
      ];
    }
  }

  if (attachment.kind === 'text' && attachment.dataBase64) {
    try {
      const text = Buffer.from(attachment.dataBase64, 'base64').toString('utf8').slice(0, 120_000);
      return [
        {
          text: `[Attached File: ${attachment.name}]\n\`\`\`\n${text}\n\`\`\``,
        },
      ];
    } catch {
      return [{ text: `[Attached File: ${attachment.name}]` }];
    }
  }

  if (attachment.extractedSummary) {
    return [{ text: `[Previously Attached File: ${attachment.name}]\n${attachment.extractedSummary}` }];
  }

  return [{ text: `[Attached File: ${attachment.name} (${attachment.mimeType})]` }];
}
