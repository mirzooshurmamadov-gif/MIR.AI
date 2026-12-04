import type {
  AIModeDefinition,
  AIModeId,
  GeminiModelId,
  ImageAspectRatio,
  ImageStylePreset,
} from '../types/mirai';

export const AI_MODES: AIModeDefinition[] = [
  {
    id: 'general',
    name: 'AI Chat',
    shortDesc: 'Everyday questions, smart routing, reasoning, and open conversation.',
    starterPrompt: 'What is artificial intelligence and how is it transforming everyday life?',
    featuredInTools: true,
  },
  {
    id: 'image',
    name: 'Image Generator',
    shortDesc: 'Free-first AI image creation via Pollinations (no API key required), with optional Cloudflare FLUX.1 or NVIDIA NIM.',
    starterPrompt: 'Create a photorealistic image of a futuristic city skyline at sunset.',
    featuredInTools: true,
  },
  {
    id: 'coding',
    name: 'Coding Assistant',
    shortDesc: 'Write, edit, highlight, download, explain, and verify C++, Python, JS/TS, and more.',
    starterPrompt: 'Write a clean C++ program to calculate factorial and explain how it works.',
    featuredInTools: true,
  },
  {
    id: 'pdf',
    name: 'PDF Creator',
    shortDesc: 'Generate real downloadable Unicode PDF reports supporting Tajik, Russian & English.',
    starterPrompt: 'Create a detailed PDF report about the history and architecture of artificial intelligence.',
    featuredInTools: true,
  },
  {
    id: 'docx',
    name: 'Word (DOCX) Creator',
    shortDesc: 'Build downloadable Microsoft Word documents with headings, sections, and tables.',
    starterPrompt: 'Create a professional Word (DOCX) project proposal for launching an AI education platform.',
    featuredInTools: true,
  },
  {
    id: 'xlsx',
    name: 'Excel (XLSX) Creator',
    shortDesc: 'Generate multi-sheet Excel workbooks with styled headers and live Excel formulas.',
    starterPrompt: 'Create an Excel spreadsheet with a 12-month startup budget including revenue, expenses, and net profit formulas.',
    featuredInTools: true,
  },
  {
    id: 'pptx',
    name: 'PowerPoint (PPTX) Creator',
    shortDesc: 'Create multi-slide downloadable PowerPoint decks with structured slides and notes.',
    starterPrompt: 'Create a 10-slide PowerPoint presentation about Renewable Energy Trends and Future Outlook.',
    featuredInTools: true,
  },
  {
    id: 'search',
    name: 'Web Search',
    shortDesc: 'Search current information with Google Search grounding and source citations.',
    starterPrompt: 'Find the latest developments in artificial intelligence.',
    featuredInTools: true,
  },
  {
    id: 'document',
    name: 'Document Analyzer',
    shortDesc: 'Analyze, summarize, compare, and translate uploaded PDF, DOCX, XLSX, CSV & TXT files.',
    starterPrompt: 'I want to analyze a document. Tell me what formats I can upload and how you can help.',
    featuredInTools: true,
  },
  {
    id: 'vision',
    name: 'Image Analyzer',
    shortDesc: 'Understand uploaded photos, extract OCR text from screenshots, and explain diagrams.',
    starterPrompt: 'Upload an image, screenshot, or diagram and tell me what you would like analyzed.',
    featuredInTools: true,
  },
  {
    id: 'data',
    name: 'Data Analyzer',
    shortDesc: 'Compute real CSV/XLSX/JSON statistics and render interactive data visualizations.',
    starterPrompt: 'Attach a CSV, Excel (.xlsx), or JSON file and I will compute statistics and visualize trends.',
    featuredInTools: true,
  },
  {
    id: 'translator',
    name: 'Translator',
    shortDesc: 'Natural multilingual translation across Tajik, Russian, English, and more.',
    starterPrompt: 'Translate "Good morning, welcome to MIR.AI" into Tajik and Russian.',
    featuredInTools: true,
  },
  {
    id: 'math',
    name: 'Mathematics Assistant',
    shortDesc: 'Step-by-step algebra, calculus, physics, statistics, and verified calculations.',
    starterPrompt: 'Solve 2x^2 - 5x - 3 = 0 step by step and verify both roots.',
    featuredInTools: true,
  },
  {
    id: 'study',
    name: 'Study Assistant',
    shortDesc: 'Step-by-step tutoring, simple explanations, and educational examples.',
    starterPrompt: 'Explain how neural networks learn in simple language with a real-world analogy.',
  },
  {
    id: 'writing',
    name: 'Writing Assistant',
    shortDesc: 'Essays, reports, articles, letters, and structured professional prose.',
    starterPrompt: 'Write a structured, persuasive executive summary for a modern tech project.',
  },
  {
    id: 'creative',
    name: 'Creative Assistant',
    shortDesc: 'Stories, original concepts, scenarios, and powerful prompts.',
    starterPrompt: 'Generate 5 original creative concepts for an interactive science story.',
  },
  {
    id: 'business',
    name: 'Business Assistant',
    shortDesc: 'Business plans, marketing strategy, and entrepreneurship analysis.',
    starterPrompt: 'Help me structure a practical business strategy and value proposition.',
  },
];

export const IMAGE_STYLE_OPTIONS: Array<{ id: ImageStylePreset; label: string }> = [
  { id: 'auto', label: 'Auto Style' },
  { id: 'photorealistic', label: 'Photorealistic' },
  { id: '3d', label: '3D Render' },
  { id: 'anime', label: 'Anime' },
  { id: 'digital_art', label: 'Digital Art' },
  { id: 'logo', label: 'Logo Design' },
  { id: 'product', label: 'Product Photo' },
  { id: 'landscape', label: 'Landscape' },
  { id: 'portrait', label: 'Portrait' },
];

export const IMAGE_ASPECT_RATIOS: ImageAspectRatio[] = ['1:1', '16:9', '9:16', '4:3', '3:4'];

export const CODE_EDITOR_LANGUAGES: Array<{ id: string; label: string; ext: string }> = [
  { id: 'python', label: 'Python', ext: 'py' },
  { id: 'cpp', label: 'C++', ext: 'cpp' },
  { id: 'javascript', label: 'JavaScript', ext: 'js' },
  { id: 'typescript', label: 'TypeScript', ext: 'ts' },
  { id: 'java', label: 'Java', ext: 'java' },
  { id: 'csharp', label: 'C#', ext: 'cs' },
  { id: 'html', label: 'HTML', ext: 'html' },
  { id: 'css', label: 'CSS', ext: 'css' },
  { id: 'php', label: 'PHP', ext: 'php' },
  { id: 'sql', label: 'SQL', ext: 'sql' },
  { id: 'go', label: 'Go', ext: 'go' },
  { id: 'rust', label: 'Rust', ext: 'rs' },
  { id: 'kotlin', label: 'Kotlin', ext: 'kt' },
  { id: 'swift', label: 'Swift', ext: 'swift' },
  { id: 'json', label: 'JSON', ext: 'json' },
  { id: 'bash', label: 'Bash', ext: 'sh' },
];

export interface WelcomeCardItem {
  id: string;
  title: string;
  description: string;
  mode: AIModeId;
  prompt: string;
}

export const WELCOME_CARDS: WelcomeCardItem[] = [
  {
    id: 'learn',
    title: 'Learn Something',
    description: 'Explain any topic in simple language.',
    mode: 'study',
    prompt: 'Explain how artificial intelligence neural networks learn, using simple language and clear examples.',
  },
  {
    id: 'write',
    title: 'Create a Document',
    description: 'Generate downloadable PDF, Word, Excel, or PowerPoint files.',
    mode: 'pdf',
    prompt: 'Create a well-structured PDF report on the benefits and applications of clean renewable energy.',
  },
  {
    id: 'code',
    title: 'Code Assistant',
    description: 'Write, edit, highlight, and explain programming code.',
    mode: 'coding',
    prompt: 'Write a clean Python function to analyze text frequency and explain how each part works.',
  },
  {
    id: 'creative',
    title: 'Data & Insights',
    description: 'Analyze CSV, Excel, or JSON datasets with interactive charts.',
    mode: 'xlsx',
    prompt: 'Create an Excel budget workbook with monthly revenue, expenses, and automatic profit formulas.',
  },
];

export const MODEL_OPTIONS: Array<{ id: GeminiModelId; label: string; subtitle: string }> = [
  {
    id: 'gemini-3.1-flash-lite',
    label: 'MIR.AI Fast (Free)',
    subtitle: 'Gemini 3.1 Flash Lite — Fast, reliable free-tier responses, coding, math, and multimodal',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'MIR.AI Deep (Free)',
    subtitle: 'Gemini 4 Hydrogen — Extended reasoning depth (with automatic fallback under high demand)',
  },
];

export function getModeById(id: AIModeId): AIModeDefinition {
  return AI_MODES.find((m) => m.id === id) ?? AI_MODES[0];
}
