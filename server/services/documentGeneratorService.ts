import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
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

interface DocxSectionSpec {
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
  table?: {
    headers: string[];
    rows: string[][];
  };
}

interface DocxBlueprint {
  title: string;
  subtitle?: string;
  author?: string;
  summary?: string;
  sections: DocxSectionSpec[];
}

function cleanStr(val: unknown): string {
  return typeof val === 'string' ? val.trim() : val === null || val === undefined ? '' : String(val);
}

function normalizeDocxBlueprint(raw: Partial<DocxBlueprint>, fallbackTitle: string): DocxBlueprint {
  const title = cleanStr(raw.title) || fallbackTitle;
  const sections: DocxSectionSpec[] = Array.isArray(raw.sections)
    ? raw.sections
        .filter((s) => s && (s.heading || (s.paragraphs && s.paragraphs.length > 0)))
        .map((s) => ({
          heading: cleanStr(s.heading) || 'Section',
          paragraphs: Array.isArray(s.paragraphs)
            ? s.paragraphs.map(cleanStr).filter(Boolean)
            : [],
          bullets: Array.isArray(s.bullets) ? s.bullets.map(cleanStr).filter(Boolean) : [],
          table:
            s.table && Array.isArray(s.table.headers) && Array.isArray(s.table.rows)
              ? {
                  headers: s.table.headers.map(cleanStr),
                  rows: s.table.rows.map((r) =>
                    Array.isArray(r) ? r.map(cleanStr) : [cleanStr(r)]
                  ),
                }
              : undefined,
        }))
    : [];

  return {
    title,
    subtitle: cleanStr(raw.subtitle),
    author: cleanStr(raw.author) || 'MIR.AI',
    summary: cleanStr(raw.summary),
    sections:
      sections.length > 0
        ? sections
        : [{ heading: 'Overview', paragraphs: [cleanStr(raw.summary) || fallbackTitle] }],
  };
}

function buildDocxTable(headers: string[], rows: string[][]): Table {
  const headerRow = new TableRow({
    tableHeader: true,
    children: headers.map(
      (h) =>
        new TableCell({
          shading: { fill: '4F46E5', type: ShadingType.CLEAR },
          margins: { top: 100, bottom: 100, left: 120, right: 120 },
          children: [
            new Paragraph({
              children: [new TextRun({ text: h, bold: true, color: 'FFFFFF', size: 20 })],
            }),
          ],
        })
    ),
  });

  const bodyRows = rows.map(
    (row, idx) =>
      new TableRow({
        children: headers.map((_, colIdx) => {
          const val = row[colIdx] ?? '';
          return new TableCell({
            shading:
              idx % 2 === 0 ? { fill: 'F8FAFC', type: ShadingType.CLEAR } : undefined,
            margins: { top: 80, bottom: 80, left: 120, right: 120 },
            children: [
              new Paragraph({
                children: [new TextRun({ text: val, size: 20, color: '1E293B' })],
              }),
            ],
          });
        }),
      })
  );

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
      left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
      right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
      insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
    },
    rows: [headerRow, ...bodyRows],
  });
}

export async function generateWordDocument(params: {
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
  const systemInstruction = `You are MIR.AI Word Document Architect. Create a professionally structured Microsoft Word (.docx) document specification in strict JSON format.
Match the language of the user's request (Tajik, Russian, English, or other requested language).
Return ONLY valid JSON:
{
  "title": "Document Title",
  "subtitle": "Document Subtitle",
  "author": "MIR.AI",
  "summary": "Executive summary paragraph",
  "sections": [
    {
      "heading": "Section Heading",
      "paragraphs": ["Detailed paragraph 1", "Paragraph 2"],
      "bullets": ["Bullet point 1", "Bullet point 2"],
      "table": {
        "headers": ["Column A", "Column B"],
        "rows": [["Value A", "Value B"]]
      }
    }
  ]
}
Include 4 to 7 rich sections and at least one structured table when useful.`;

  const fullPrompt = params.contextText
    ? `User Request:\n${params.prompt}\n\nVerified Source Context:\n${params.contextText.slice(0, 24_000)}`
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

  let blueprint: DocxBlueprint;
  try {
    const parsed = parseAiJsonResponse<Partial<DocxBlueprint>>(aiRes.text);
    blueprint = normalizeDocxBlueprint(parsed, 'MIR.AI Document');
  } catch {
    blueprint = normalizeDocxBlueprint(
      {
        title: 'MIR.AI Document',
        summary: aiRes.text.slice(0, 600),
        sections: [{ heading: 'Document Content', paragraphs: [aiRes.text] }],
      },
      'MIR.AI Document'
    );
  }

  const children: Array<Paragraph | Table> = [
    new Paragraph({
      heading: HeadingLevel.TITLE,
      spacing: { after: 120 },
      children: [new TextRun({ text: blueprint.title, bold: true, size: 44, color: '1E1B4B' })],
    }),
  ];

  if (blueprint.subtitle) {
    children.push(
      new Paragraph({
        spacing: { after: 120 },
        children: [new TextRun({ text: blueprint.subtitle, size: 24, color: '475569' })],
      })
    );
  }

  children.push(
    new Paragraph({
      spacing: { after: 280 },
      children: [
        new TextRun({
          text: `${blueprint.author || 'MIR.AI'} · ${new Date().toISOString().slice(0, 10)}`,
          size: 18,
          color: '64748B',
        }),
      ],
    })
  );

  if (blueprint.summary) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 120, after: 100 },
        children: [new TextRun({ text: 'Executive Summary', bold: true, color: '312E81' })],
      }),
      new Paragraph({
        spacing: { after: 200 },
        children: [new TextRun({ text: blueprint.summary, size: 22, color: '1E293B' })],
      })
    );
  }

  for (const section of blueprint.sections) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 240, after: 120 },
        children: [new TextRun({ text: section.heading, bold: true, size: 28, color: '1E1B4B' })],
      })
    );

    for (const p of section.paragraphs ?? []) {
      children.push(
        new Paragraph({
          spacing: { after: 140, line: 300 },
          children: [new TextRun({ text: p, size: 22, color: '1E293B' })],
        })
      );
    }

    for (const b of section.bullets ?? []) {
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          spacing: { after: 80 },
          children: [new TextRun({ text: b, size: 22, color: '1E293B' })],
        })
      );
    }

    if (section.table && section.table.headers.length > 0) {
      children.push(
        new Paragraph({ spacing: { before: 80 }, children: [] }),
        buildDocxTable(section.table.headers, section.table.rows),
        new Paragraph({ spacing: { after: 160 }, children: [] })
      );
    }
  }

  const doc = new Document({
    creator: blueprint.author || 'MIR.AI',
    title: blueprint.title,
    sections: [
      {
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: blueprint.title,
                    size: 18,
                    color: '64748B',
                  }),
                ],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({ text: 'MIR.AI Document · Page ', size: 18, color: '64748B' }),
                  new TextRun({ children: [PageNumber.CURRENT], size: 18, color: '475569' }),
                  new TextRun({ text: ' of ', size: 18, color: '64748B' }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 18, color: '475569' }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  const buffer = Buffer.from(await Packer.toBuffer(doc));
  const fileName = `${slugifyFilename(blueprint.title, 'mirai-document')}.docx`;
  const outline = blueprint.sections.map((s) => s.heading);

  const artifact = saveGeneratedFile({
    ownerKey: params.ownerKey,
    conversationId: params.conversationId,
    fileName,
    format: 'docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    title: blueprint.title,
    summary: blueprint.summary || `${blueprint.sections.length} sections`,
    previewOutline: outline,
    buffer,
  });

  const explanationMarkdown = [
    `I have generated your Word document **${blueprint.title}** (\`${artifact.fileName}\`).`,
    blueprint.summary ? `\n${blueprint.summary}` : '',
    outline.length > 0
      ? `\n### Document Sections\n${outline.map((h, i) => `${i + 1}. ${h}`).join('\n')}`
      : '',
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
