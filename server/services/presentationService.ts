import PptxGenJS from 'pptxgenjs';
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

interface SlideSpec {
  title: string;
  subtitle?: string;
  layout?: 'title' | 'bullets' | 'two_column' | 'table' | 'summary';
  bullets?: string[];
  rightBullets?: string[];
  table?: {
    headers: string[];
    rows: string[][];
  };
  notes?: string;
}

interface DeckBlueprint {
  title: string;
  subtitle?: string;
  author?: string;
  summary?: string;
  slides: SlideSpec[];
}

function cleanStr(val: unknown): string {
  return typeof val === 'string' ? val.trim() : val === null || val === undefined ? '' : String(val);
}

function normalizeDeckBlueprint(raw: Partial<DeckBlueprint>, fallbackTitle: string): DeckBlueprint {
  const title = cleanStr(raw.title) || fallbackTitle;
  const rawSlides = Array.isArray(raw.slides) ? raw.slides : [];
  const slides: SlideSpec[] = rawSlides
    .filter((s) => s && (s.title || (s.bullets && s.bullets.length > 0)))
    .map((s) => ({
      title: cleanStr(s.title) || 'Slide',
      subtitle: cleanStr(s.subtitle),
      layout: s.layout,
      bullets: Array.isArray(s.bullets) ? s.bullets.map(cleanStr).filter(Boolean) : [],
      rightBullets: Array.isArray(s.rightBullets)
        ? s.rightBullets.map(cleanStr).filter(Boolean)
        : undefined,
      table:
        s.table && Array.isArray(s.table.headers) && Array.isArray(s.table.rows)
          ? {
              headers: s.table.headers.map(cleanStr),
              rows: s.table.rows.map((r) =>
                Array.isArray(r) ? r.map(cleanStr) : [cleanStr(r)]
              ),
            }
          : undefined,
      notes: cleanStr(s.notes),
    }));

  return {
    title,
    subtitle: cleanStr(raw.subtitle),
    author: cleanStr(raw.author) || 'MIR.AI',
    summary: cleanStr(raw.summary),
    slides:
      slides.length > 0
        ? slides
        : [{ title, subtitle: 'Presentation Overview', layout: 'title', bullets: [] }],
  };
}

export async function generatePresentationDeck(params: {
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
  const slideCountMatch = params.prompt.match(/\b(\d{1,2})\s*[- ]?\s*slides?\b/i);
  const requestedCount = slideCountMatch
    ? Math.min(20, Math.max(3, Number(slideCountMatch[1])))
    : 8;

  const systemInstruction = `You are MIR.AI Presentation Architect. Design a clean, executive Microsoft PowerPoint (.pptx) presentation in strict JSON format.
Match the language of the user's prompt (Tajik, Russian, English, etc.).
Create EXACTLY ${requestedCount} slides (unless the user asked for a specific number of slides). Slide 1 should be the title slide ("layout": "title"). Mix "bullets", "two_column", "table", and "summary" layouts across remaining slides. Keep bullets concise and scannable (max 5 bullets per column, max 16 words per bullet).
Return ONLY valid JSON:
{
  "title": "Presentation Title",
  "subtitle": "Subtitle or tagline",
  "author": "MIR.AI",
  "summary": "Brief deck summary",
  "slides": [
    {
      "title": "Slide 1 Title",
      "subtitle": "Subtitle",
      "layout": "title",
      "bullets": [],
      "notes": "Speaker notes"
    },
    {
      "title": "Key Insights",
      "subtitle": "Context",
      "layout": "bullets",
      "bullets": ["Point 1", "Point 2", "Point 3"],
      "notes": "Speaker notes"
    }
  ]
}`;

  const fullPrompt = params.contextText
    ? `User Request:\n${params.prompt}\n\nVerified Context:\n${params.contextText.slice(0, 20_000)}`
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

  let blueprint: DeckBlueprint;
  try {
    const parsed = parseAiJsonResponse<Partial<DeckBlueprint>>(aiRes.text);
    blueprint = normalizeDeckBlueprint(parsed, 'MIR.AI Presentation');
  } catch {
    blueprint = normalizeDeckBlueprint(
      {
        title: 'MIR.AI Presentation',
        slides: [
          { title: 'MIR.AI Presentation', subtitle: params.prompt.slice(0, 120), layout: 'title' },
          { title: 'Overview', layout: 'bullets', bullets: [aiRes.text.slice(0, 300)] },
        ],
      },
      'MIR.AI Presentation'
    );
  }

  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE'; // 13.33 x 7.5 in
  pptx.author = blueprint.author || 'MIR.AI';
  pptx.title = blueprint.title;

  const totalSlides = blueprint.slides.length;

  blueprint.slides.forEach((spec, idx) => {
    const slide = pptx.addSlide();
    const isTitleSlide = idx === 0 || spec.layout === 'title';

    if (isTitleSlide) {
      slide.background = { color: '0B1120' };
      slide.addShape(pptx.ShapeType.rect, {
        x: 0.75,
        y: 1.5,
        w: 1.4,
        h: 0.08,
        fill: { color: '6366F1' },
      });
      slide.addText(spec.title, {
        x: 0.75,
        y: 1.8,
        w: 11.8,
        h: 1.8,
        fontSize: 38,
        bold: true,
        color: 'FFFFFF',
        fontFace: 'Arial',
      });
      if (spec.subtitle || blueprint.subtitle) {
        slide.addText(spec.subtitle || blueprint.subtitle || '', {
          x: 0.75,
          y: 3.7,
          w: 11.5,
          h: 1.0,
          fontSize: 18,
          color: 'CBD5E1',
          fontFace: 'Arial',
        });
      }
      slide.addText(`${blueprint.author || 'MIR.AI'} · ${new Date().toISOString().slice(0, 10)}`, {
        x: 0.75,
        y: 6.4,
        w: 8,
        h: 0.4,
        fontSize: 12,
        color: '94A3B8',
        fontFace: 'Arial',
      });
    } else {
      slide.background = { color: 'F8FAFC' };
      slide.addShape(pptx.ShapeType.rect, {
        x: 0,
        y: 0,
        w: 13.33,
        h: 0.12,
        fill: { color: '4F46E5' },
      });

      slide.addText(spec.title, {
        x: 0.75,
        y: 0.45,
        w: 11.8,
        h: 0.7,
        fontSize: 26,
        bold: true,
        color: '0F172A',
        fontFace: 'Arial',
      });

      if (spec.subtitle) {
        slide.addText(spec.subtitle, {
          x: 0.75,
          y: 1.12,
          w: 11.8,
          h: 0.4,
          fontSize: 13,
          color: '64748B',
          fontFace: 'Arial',
        });
      }

      const contentTop = spec.subtitle ? 1.7 : 1.35;

      if (spec.table && spec.table.headers.length > 0) {
        const tableRows = [
          spec.table.headers.map((h) => ({
            text: h,
            options: { bold: true, color: 'FFFFFF', fill: { color: '4F46E5' }, fontSize: 13 },
          })),
          ...spec.table.rows.slice(0, 8).map((r, rIdx) =>
            spec.table!.headers.map((_, cIdx) => ({
              text: r[cIdx] ?? '',
              options: {
                color: '1E293B',
                fill: { color: rIdx % 2 === 0 ? 'FFFFFF' : 'F1F5F9' },
                fontSize: 12,
              },
            }))
          ),
        ];
        slide.addTable(tableRows, {
          x: 0.75,
          y: contentTop,
          w: 11.8,
          border: { pt: 0.5, color: 'CBD5E1' },
          margin: 6,
        });
      } else if (spec.layout === 'two_column' && spec.rightBullets && spec.rightBullets.length > 0) {
        slide.addShape(pptx.ShapeType.roundRect, {
          x: 0.75,
          y: contentTop,
          w: 5.7,
          h: 4.9,
          fill: { color: 'FFFFFF' },
          line: { color: 'E2E8F0', pt: 1 },
        });
        slide.addShape(pptx.ShapeType.roundRect, {
          x: 6.85,
          y: contentTop,
          w: 5.7,
          h: 4.9,
          fill: { color: 'FFFFFF' },
          line: { color: 'E2E8F0', pt: 1 },
        });

        slide.addText(
          (spec.bullets ?? []).slice(0, 6).map((b) => ({
            text: b,
            options: { bullet: true, breakLine: true, paraSpaceAfter: 10 },
          })),
          {
            x: 1.0,
            y: contentTop + 0.25,
            w: 5.2,
            h: 4.4,
            fontSize: 15,
            color: '1E293B',
            valign: 'top',
            fontFace: 'Arial',
          }
        );

        slide.addText(
          spec.rightBullets.slice(0, 6).map((b) => ({
            text: b,
            options: { bullet: true, breakLine: true, paraSpaceAfter: 10 },
          })),
          {
            x: 7.1,
            y: contentTop + 0.25,
            w: 5.2,
            h: 4.4,
            fontSize: 15,
            color: '1E293B',
            valign: 'top',
            fontFace: 'Arial',
          }
        );
      } else if (spec.bullets && spec.bullets.length > 0) {
        slide.addText(
          spec.bullets.slice(0, 7).map((b) => ({
            text: b,
            options: { bullet: true, breakLine: true, paraSpaceAfter: 12 },
          })),
          {
            x: 0.85,
            y: contentTop,
            w: 11.6,
            h: 5.0,
            fontSize: 17,
            color: '1E293B',
            valign: 'top',
            fontFace: 'Arial',
          }
        );
      }

      slide.addText(`MIR.AI · ${blueprint.title}`, {
        x: 0.75,
        y: 7.0,
        w: 8.5,
        h: 0.3,
        fontSize: 10,
        color: '64748B',
        fontFace: 'Arial',
      });
      slide.addText(`${idx + 1} / ${totalSlides}`, {
        x: 11.2,
        y: 7.0,
        w: 1.4,
        h: 0.3,
        align: 'right',
        fontSize: 10,
        color: '475569',
        fontFace: 'Arial',
      });
    }

    if (spec.notes) {
      slide.addNotes(spec.notes);
    }
  });

  const out = await pptx.write({ outputType: 'nodebuffer' });
  const buffer = Buffer.isBuffer(out) ? out : Buffer.from(out as ArrayBuffer);
  const fileName = `${slugifyFilename(blueprint.title, 'mirai-presentation')}.pptx`;
  const slideOutline = blueprint.slides.map((s) => s.title);

  const artifact = saveGeneratedFile({
    ownerKey: params.ownerKey,
    conversationId: params.conversationId,
    fileName,
    format: 'pptx',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    title: blueprint.title,
    summary: blueprint.summary || `${blueprint.slides.length} slides`,
    previewOutline: slideOutline,
    buffer,
  });

  const explanationMarkdown = [
    `I have generated your PowerPoint presentation **${blueprint.title}** (\`${artifact.fileName}\`, **${blueprint.slides.length} slides**).`,
    blueprint.summary ? `\n${blueprint.summary}` : '',
    `\n### Slide Outline\n${slideOutline.map((t, i) => `${i + 1}. ${t}`).join('\n')}`,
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
