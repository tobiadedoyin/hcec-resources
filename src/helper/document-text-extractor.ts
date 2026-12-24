import { BadRequestException } from '@nestjs/common';
import * as mammoth from 'mammoth';

export interface PdfTextItem {
  str: string;
  x: number;
  y: number; // Distance from top of page (0 = top)
  width: number;
  height: number;
}

export interface PdfPageLayout {
  pageNumber: number;
  width: number;
  height: number;
  items: PdfTextItem[];
}

export interface ExtractedDocument {
  kind: 'pdf' | 'docx' | 'txt';
  rawText: string;
  html?: string;
  pdfPages?: PdfPageLayout[];
}

const dynamicImport = new Function('specifier', 'return import(specifier)') as (
  specifier: string,
) => Promise<any>;

async function loadPdfJs(): Promise<any> {
  try {
    return await dynamicImport('pdfjs-dist/legacy/build/pdf.mjs');
  } catch {
    return await dynamicImport('pdfjs-dist/legacy/build/pdf.js');
  }
}

export function detectDocumentKind(
  file: Pick<Express.Multer.File, 'originalname' | 'mimetype'>,
): 'pdf' | 'docx' | 'txt' {
  const name = (file.originalname || '').toLowerCase();
  const mime = (file.mimetype || '').toLowerCase();

  if (name.endsWith('.pdf') || mime === 'application/pdf') {
    return 'pdf';
  }
  if (
    name.endsWith('.docx') ||
    mime ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'docx';
  }
  if (name.endsWith('.txt') || mime === 'text/plain') {
    return 'txt';
  }

  throw new BadRequestException(
    'Unsupported file format. Please upload a .pdf, .docx, or .txt document.',
  );
}

export function pdfItemsToText(
  items: PdfTextItem[],
  options?: { preserveParagraphs?: boolean },
): string {
  const preserveParagraphs = options?.preserveParagraphs ?? true;
  if (!items.length) return '';

  const filtered = items.filter((item) => item.str && item.str.length > 0);
  if (!filtered.length) return '';

  // Sort top-to-bottom, then left-to-right
  const sorted = [...filtered].sort((a, b) => {
    const tol = Math.max(2.5, Math.min(a.height, b.height) * 0.45);
    if (Math.abs(a.y - b.y) <= tol) {
      return a.x - b.x;
    }
    return a.y - b.y;
  });

  // Group into visual lines
  const lines: Array<{ y: number; height: number; items: PdfTextItem[] }> = [];
  for (const item of sorted) {
    const lastLine = lines[lines.length - 1];
    const tol = lastLine
      ? Math.max(2.5, Math.min(lastLine.height, item.height || 10) * 0.45)
      : 3;

    if (lastLine && Math.abs(item.y - lastLine.y) <= tol) {
      lastLine.items.push(item);
      lastLine.y = (lastLine.y + item.y) / 2;
      lastLine.height = Math.max(lastLine.height, item.height || 10);
    } else {
      lines.push({
        y: item.y,
        height: item.height || 10,
        items: [item],
      });
    }
  }

  // Build text for each visual line
  const renderedLines: Array<{ y: number; height: number; text: string }> = [];
  for (const line of lines) {
    line.items.sort((a, b) => a.x - b.x);
    let text = '';
    for (let i = 0; i < line.items.length; i++) {
      const curr = line.items[i];
      if (i === 0) {
        text = curr.str;
        continue;
      }
      const prev = line.items[i - 1];
      const gap = curr.x - (prev.x + prev.width);
      const fontHeight = Math.max(curr.height || 0, prev.height || 0, 9);
      const bothSingleChar =
        prev.str.trim().length === 1 && curr.str.trim().length === 1;
      const spaceThreshold = bothSingleChar
        ? Math.max(2.5, fontHeight * 0.42)
        : Math.max(1.2, fontHeight * 0.16);
      const needsSpace =
        !text.endsWith(' ') &&
        !curr.str.startsWith(' ') &&
        gap > spaceThreshold;

      text += needsSpace ? ` ${curr.str}` : curr.str;
    }

    const trimmed = text.replace(/\s{2,}/g, ' ').trim();
    if (trimmed) {
      renderedLines.push({ y: line.y, height: line.height, text: trimmed });
    }
  }

  if (!renderedLines.length) return '';
  if (!preserveParagraphs || renderedLines.length === 1) {
    return renderedLines.map((l) => l.text).join('\n');
  }

  // Estimate normal line spacing using median positive y-delta
  const deltas: number[] = [];
  for (let i = 1; i < renderedLines.length; i++) {
    const dy = renderedLines[i].y - renderedLines[i - 1].y;
    if (dy > 2) deltas.push(dy);
  }
  deltas.sort((a, b) => a - b);
  const medianDelta =
    deltas.length > 0 ? deltas[Math.floor(deltas.length * 0.45)] : 14;

  let output = renderedLines[0].text;
  for (let i = 1; i < renderedLines.length; i++) {
    const dy = renderedLines[i].y - renderedLines[i - 1].y;
    const paragraphBreak = dy > Math.max(medianDelta * 1.38, renderedLines[i].height * 1.6);
    output += (paragraphBreak ? '\n\n' : '\n') + renderedLines[i].text;
  }

  return output;
}

export async function extractPdfPages(
  buffer: Buffer,
): Promise<PdfPageLayout[]> {
  const pdfjs = await loadPdfJs();
  const data = new Uint8Array(buffer);
  const loadingTask = pdfjs.getDocument({
    data,
    useSystemFonts: true,
    disableFontFace: true,
    isEvalSupported: false,
  });

  const pdfDoc = await loadingTask.promise;
  const pages: PdfPageLayout[] = [];

  try {
    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const viewport = page.getViewport({ scale: 1.0 });
      const textContent = await page.getTextContent();

      const items: PdfTextItem[] = [];
      for (const rawItem of textContent.items as any[]) {
        if (!rawItem || typeof rawItem.str !== 'string') continue;
        const transform = rawItem.transform;
        if (!Array.isArray(transform) || transform.length < 6) continue;

        const fontHeight =
          Math.abs(transform[3]) || Math.abs(rawItem.height) || 10;
        const x = transform[4];
        const y = viewport.height - transform[5];
        const width = typeof rawItem.width === 'number' ? rawItem.width : 0;

        items.push({
          str: rawItem.str,
          x,
          y,
          width,
          height: fontHeight,
        });
      }

      pages.push({
        pageNumber: pageNum,
        width: viewport.width,
        height: viewport.height,
        items,
      });
    }
  } finally {
    await pdfDoc.destroy();
  }

  return pages;
}

export async function extractDocumentContent(
  file: Express.Multer.File,
): Promise<ExtractedDocument> {
  if (!file || !file.buffer || file.buffer.length === 0) {
    throw new BadRequestException('A non-empty document file is required');
  }

  const kind = detectDocumentKind(file);

  if (kind === 'txt') {
    return {
      kind,
      rawText: file.buffer.toString('utf8'),
    };
  }

  if (kind === 'docx') {
    const [rawResult, htmlResult] = await Promise.all([
      mammoth.extractRawText({ buffer: file.buffer }),
      mammoth.convertToHtml({ buffer: file.buffer }),
    ]);
    return {
      kind,
      rawText: rawResult.value || '',
      html: htmlResult.value || '',
    };
  }

  const pdfPages = await extractPdfPages(file.buffer);
  const rawText = pdfPages
    .map((page) => pdfItemsToText(page.items, { preserveParagraphs: true }))
    .filter(Boolean)
    .join('\n\n');

  return {
    kind,
    rawText,
    pdfPages,
  };
}
