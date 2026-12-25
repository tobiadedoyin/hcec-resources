import { HftrLanguage, HftrType } from '../../enum/hftr.enum';
import {
  ExtractedDocument,
  PdfPageLayout,
  PdfTextItem,
  pdfItemsToText,
} from '../../helper/document-text-extractor';

export interface ParsedHftrLesson {
  language: HftrLanguage;
  type: HftrType;
  topic: string;
  lesson: string;
  date: Date;
  objective?: string;
  memoryVerse?: string;
  verse?: string;
  introduction?: string;
  lessonOutline?: string[];
  focus?: string[];
  questions: string[];
  lifeApplication?: string[];
  pointForAction?: string[];
}

const MONTH_INDEX: Record<string, number> = {
  jan: 0,
  janv: 0,
  january: 0,
  janvier: 0,
  feb: 1,
  fev: 1,
  fevr: 1,
  february: 1,
  fevrier: 1,
  mar: 2,
  mars: 2,
  march: 2,
  apr: 3,
  avr: 3,
  april: 3,
  avril: 3,
  may: 4,
  mai: 4,
  jun: 5,
  june: 5,
  juin: 5,
  jul: 6,
  july: 6,
  juil: 6,
  juillet: 6,
  aug: 7,
  august: 7,
  aout: 7,
  sep: 8,
  sept: 8,
  september: 8,
  septembre: 8,
  oct: 9,
  october: 9,
  octobre: 9,
  nov: 10,
  november: 10,
  novembre: 10,
  dec: 11,
  december: 11,
  decembre: 11,
};

export function stripDiacritics(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function cleanExtractedText(input: string): string {
  const base = input
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\u200B-\u200F\uFEFF\u00AD]/g, '')
    .replace(/\uFFFD/g, '-')
    .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' ');

  // Collapse PDF justified-tracking artifacts like "w i t h o u t" or "r e p e n t a n c e"
  // (sequences of 4+ single letters separated by single spaces) while preserving normal words.
  return base.replace(
    /(?<![A-Za-zÀ-ÿỌọẸẹṢṣ])([A-Za-zÀ-ÿỌọẸẹṢṣ](?: [A-Za-zÀ-ÿỌọẸẹṢṣ]){3,})(?![A-Za-zÀ-ÿỌọẸẹṢṣ])/g,
    (match) => match.replace(/ /g, ''),
  );
}

function collapseSpaces(input: string): string {
  return cleanExtractedText(input)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function normalizeProse(input: string): string {
  const cleaned = cleanExtractedText(input);
  return cleaned
    .split(/\n{2,}/)
    .map((para) =>
      para
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .join(' ')
        .replace(/\s{2,}/g, ' ')
        .trim(),
    )
    .filter(Boolean)
    .join('\n\n')
    .trim();
}

export function parseHftrDate(raw: string): Date | null {
  const cleaned = stripDiacritics(cleanExtractedText(raw)).trim();

  // ISO date: 2026-07-05
  const isoMatch = cleaned.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (isoMatch) {
    const year = parseInt(isoMatch[1], 10);
    const month = parseInt(isoMatch[2], 10) - 1;
    const day = parseInt(isoMatch[3], 10);
    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      return new Date(Date.UTC(year, month, day));
    }
  }

  // Day Month Year: "5TH JULY, 2026", "5TH JUIL., 2026", "2ND AOÛT, 2026", "1ER NOV. 2026"
  const dmyMatch = cleaned.match(
    /\b(\d{1,2})(?:st|nd|rd|th|er|eme|e)?\s+([a-z]{3,10})\.?,?\s+(\d{4})\b/,
  );
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1], 10);
    const monthKey = dmyMatch[2].replace(/\.$/, '');
    const year = parseInt(dmyMatch[3], 10);
    const monthIdx = MONTH_INDEX[monthKey];
    if (monthIdx !== undefined && day >= 1 && day <= 31) {
      return new Date(Date.UTC(year, monthIdx, day));
    }
  }

  // Month Day, Year: "July 5, 2026"
  const mdyMatch = cleaned.match(
    /\b([a-z]{3,10})\.?\s+(\d{1,2})(?:st|nd|rd|th|er|e)?,?\s+(\d{4})\b/,
  );
  if (mdyMatch) {
    const monthKey = mdyMatch[1].replace(/\.$/, '');
    const day = parseInt(mdyMatch[2], 10);
    const year = parseInt(mdyMatch[3], 10);
    const monthIdx = MONTH_INDEX[monthKey];
    if (monthIdx !== undefined && day >= 1 && day <= 31) {
      return new Date(Date.UTC(year, monthIdx, day));
    }
  }

  return null;
}

const DATE_PATTERN =
  /\b\d{1,2}(?:st|nd|rd|th|er|eme|e)?\s+[a-z]{3,10}\.?,?\s+\d{4}\b|\b\d{4}-\d{2}-\d{2}\b/;

function isFooterItem(item: PdfTextItem, pageHeight: number): boolean {
  if (item.y > pageHeight * 0.895) return true;
  if (item.y > pageHeight * 0.84) {
    const norm = stripDiacritics(cleanExtractedText(item.str)).trim();
    if (
      /^(honey from the rock|miel de la roche|oyin lati inu apata(?:\s+fun\s+omode)?|\d{1,3})$/.test(
        norm,
      )
    ) {
      return true;
    }
  }
  return false;
}

function isFrontMatterOrBlankPage(page: PdfPageLayout): boolean {
  const text = pdfItemsToText(page.items, { preserveParagraphs: false });
  const norm = stripDiacritics(cleanExtractedText(text)).trim();

  if (norm.replace(/\s+/g, '').length < 25) return true;

  const topItems = page.items.filter((i) => i.y < page.height * 0.35);
  const topNorm = stripDiacritics(
    cleanExtractedText(pdfItemsToText(topItems, { preserveParagraphs: false })),
  );

  const frontMatterMarkers = [
    /\bforeword\b/,
    /\bavant[- ]?propos\b/,
    /\boro\s+isaaju\b/,
    /\btable\s+of\s+contents\b/,
    /\btable\s+des\s+matieres\b/,
    /\bakojo\s+awon\s+akori\s+eko\b/,
    /\bpublished\s+by\b/,
    /\bcopies\s+are\s+available\b/,
  ];

  // Ensure we don't confuse a lesson page with front matter
  const hasObjectiveOrMemory =
    /\b(objective|objectif|erongba|memory\s+verse|verset\s+a\s+memoriser|ese\s+akosori)\b/.test(
      topNorm,
    );
  if (hasObjectiveOrMemory) return false;

  return frontMatterMarkers.some((re) => re.test(topNorm));
}

function isLessonStartPage(page: PdfPageLayout): boolean {
  const topItems = page.items.filter((i) => i.y < page.height * 0.58);
  const topNorm = stripDiacritics(
    cleanExtractedText(pdfItemsToText(topItems, { preserveParagraphs: false })),
  );

  const hasDate = DATE_PATTERN.test(topNorm);
  const hasHeaderAnchor =
    /\b(objective|objectif|erongba)\b/.test(topNorm) ||
    /\b(memory\s+verse|verset\s+a\s+memoriser|ese\s+akosori)\b/.test(topNorm);

  return hasDate && hasHeaderAnchor;
}

function detectLanguageFromText(
  text: string,
  fallback?: HftrLanguage,
): HftrLanguage {
  const norm = stripDiacritics(cleanExtractedText(text));

  if (
    /\b(erongba|ese\s+akosori|eko\s+kika|bibeli\s+kika|ifaara|pinpin\s+eko|pipin\s+eko|afojusun|afokansi|awon\s+ibeere|awon\s+koko\s+fun\s+igbese|oyin\s+lati\s+inu\s+apata)\b/.test(
      norm,
    )
  ) {
    return HftrLanguage.YORUBA;
  }
  if (
    /\b(objectif|verset\s+a\s+memoriser|plan\s+de\s+la\s+lecon|points?\s+essentiels?|points?\s+d['’]action|application\s+a\s+la\s+vie|application\s+pratique|miel\s+de\s+la\s+roche|lecon\s+[a-z0-9-]+)\b/.test(
      norm,
    )
  ) {
    return HftrLanguage.FRENCH;
  }
  if (
    /\b(objective|memory\s+verse|lesson\s+outlines?|life\s+application|points?\s+for\s+action|honey\s+from\s+the\s+rock)\b/.test(
      norm,
    )
  ) {
    return HftrLanguage.ENGLISH;
  }

  return fallback ?? HftrLanguage.ENGLISH;
}

function findAnchorY(
  items: PdfTextItem[],
  pattern: RegExp,
  minY = 0,
  maxY = Infinity,
): { y: number; x: number } | null {
  // Check individual items first, then grouped visual lines
  const candidates = items.filter((i) => i.y >= minY && i.y <= maxY);
  const sorted = [...candidates].sort((a, b) => a.y - b.y);

  // Group into lines to match multi-word labels like "Memory Verse" or "Eko Kika"
  const lines: Array<{ y: number; x: number; text: string }> = [];
  for (const item of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(item.y - last.y) <= Math.max(3, item.height * 0.5)) {
      last.text += ` ${item.str}`;
      last.x = Math.min(last.x, item.x);
    } else {
      lines.push({ y: item.y, x: item.x, text: item.str });
    }
  }

  for (const line of lines) {
    const norm = stripDiacritics(cleanExtractedText(line.text));
    if (pattern.test(norm)) {
      return { y: line.y, x: line.x };
    }
  }

  return null;
}

function splitNumberedItems(text: string): string[] {
  const cleaned = cleanExtractedText(text).trim();
  if (!cleaned) return [];

  // Match "1.", "(1)", "1)", or "1 " at line start (followed by non-digit text)
  const itemRegex = /(?:^|\n)\s*(?:\(\s*\d{1,2}\s*\)|\d{1,2}[.)]|\d{1,2}\s+(?=[A-Za-zÀ-ÿỌọẸẹṢṣ"«'‘“]))\s*/g;
  const matches: Array<{ index: number; end: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = itemRegex.exec(cleaned)) !== null) {
    matches.push({ index: m.index, end: m.index + m[0].length });
  }

  if (matches.length > 0) {
    const items: string[] = [];
    for (let i = 0; i < matches.length; i++) {
      const start = matches[i].end;
      const end = i + 1 < matches.length ? matches[i + 1].index : cleaned.length;
      const val = collapseSpaces(cleaned.slice(start, end));
      if (val) items.push(val);
    }
    return items;
  }

  // Fallback for unnumbered lists (e.g. French Children's Questions & Points d'action):
  // group wrapped continuation lines; start a new item after a blank line OR when the previous
  // line ended with terminal punctuation (., ?, !) and the next line begins with an uppercase letter.
  const rawLines = cleaned.split('\n');
  const items: string[] = [];
  let current = '';

  for (const rawLine of rawLines) {
    const line = rawLine.trim();
    if (!line) {
      if (current) {
        items.push(collapseSpaces(current));
        current = '';
      }
      continue;
    }

    if (!current) {
      current = line;
    } else if (
      /[.?!»"”']\s*$/.test(current) &&
      /^[\p{Lu}«"“]/u.test(line)
    ) {
      items.push(collapseSpaces(current));
      current = line;
    } else {
      current += ` ${line}`;
    }
  }

  if (current) {
    items.push(collapseSpaces(current));
  }

  return items.filter(Boolean);
}

function splitOutlineSections(text: string): string[] {
  const cleaned = cleanExtractedText(text).trim();
  if (!cleaned) return [];

  // Primary outline sections: "A.", "A:", "A)", "(A)", "B.", "C.", "D.", "E.", "F."
  const alphaHeadingRe =
    /(?:^|\n)\s*(?:\([A-H]\)|[A-H]\s*[.:)])\s+(?=\p{L})/gu;
  const alphaMatches: Array<{ index: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = alphaHeadingRe.exec(cleaned)) !== null) {
    alphaMatches.push({
      index: cleaned[m.index] === '\n' ? m.index + 1 : m.index,
    });
  }

  if (alphaMatches.length >= 2) {
    const sections: string[] = [];
    for (let i = 0; i < alphaMatches.length; i++) {
      const start = alphaMatches[i].index;
      const end =
        i + 1 < alphaMatches.length ? alphaMatches[i + 1].index : cleaned.length;
      const chunk = normalizeProse(cleaned.slice(start, end));
      if (chunk) sections.push(chunk);
    }
    return sections;
  }

  // Fallback for numbered outline sections (e.g. Lesson 4 / Lesson 18: "1. You Are a Soldier...")
  const numberedHeadingRe = /(?:^|\n)\s*(\d{1,2})\.\s+(?=\p{Lu})/gu;
  const numMatches: Array<{ index: number; num: number }> = [];
  while ((m = numberedHeadingRe.exec(cleaned)) !== null) {
    const num = parseInt(m[1], 10);
    const prevNum = numMatches.length ? numMatches[numMatches.length - 1].num : 0;
    if (num === prevNum + 1) {
      numMatches.push({
        index: cleaned[m.index] === '\n' ? m.index + 1 : m.index,
        num,
      });
    }
  }

  if (numMatches.length >= 2) {
    const sections: string[] = [];
    for (let i = 0; i < numMatches.length; i++) {
      const start = numMatches[i].index;
      const end =
        i + 1 < numMatches.length ? numMatches[i + 1].index : cleaned.length;
      const chunk = normalizeProse(cleaned.slice(start, end));
      if (chunk) sections.push(chunk);
    }
    return sections;
  }

  const single = normalizeProse(cleaned);
  return single ? [single] : [];
}

function findHeadingMatch(
  text: string,
  patterns: RegExp[],
  fromIndex = 0,
): { index: number; end: number } | null {
  const lines = text.split('\n');
  let offset = 0;

  for (const line of lines) {
    const lineEnd = offset + line.length;
    if (offset >= fromIndex) {
      const norm = stripDiacritics(cleanExtractedText(line)).trim();
      for (const pattern of patterns) {
        if (pattern.test(norm)) {
          return { index: offset, end: lineEnd };
        }
      }
    }
    offset = lineEnd + 1;
  }

  return null;
}

interface ParsedBodySections {
  introduction?: string;
  lessonOutline?: string[];
  focus?: string[];
  questions: string[];
  lifeApplication?: string[];
  pointForAction?: string[];
}

function parseLessonBody(bodyText: string, type: HftrType): ParsedBodySections {
  const cleaned = cleanExtractedText(bodyText);

  const introPatterns = [
    /^introduction\s*:?$/,
    /^ifaara\s*:?$/,
    /^oro\s+akoso\s*:?$/,
  ];
  const outlinePatterns = [
    /^lesson\s+outlines?\s*[:;-]*$/,
    /^plan\s+de\s+la\s+lecon\s*:?$/,
    /^pin?pin\s+(?:awon\s+)?eko\.?\s*:?$/,
  ];
  const focusPatterns = [
    /^focus\.?\s*[:;-]*$/,
    /^focalisation\.?\s*[:;-]*$/,
    /^points?\s+essentiels?\.?\s*[:;-]*$/,
    /^points?\s+foc(?:al|aux)\.?\s*[:;-]*$/,
    /^koko\s+eko\.?\s*[:;-]*$/,
    /^afojusun(?:\s+eko)?\.?\s*[:;-]*$/,
    /^afokansi(?:\s+eko)?\.?\s*[:;-]*$/,
  ];
  const questionsPatterns = [
    /^questions?\s*:?$/,
    /^awon\s+ibe+re\.?\s*:?$/,
  ];
  const lifeAppPatterns = [
    /^life\s+applications?\s*:?$/,
    /^applications?\s+a\s+la\s+vie\s*:?$/,
    /^application\s+pratique\s*:?$/,
    /^lilo\s+eko\s+naa\s+fun\s+[il]gbe(?:\s+aye)?\s+wa\.?\s*:?$/,
  ];
  const actionPatterns = [
    /^points?\s+for\s+action\s*:?$/,
    /^points?\s+d['’]action\s*:?$/,
    /^points?\s+a\s+pratiquer\s*:?$/,
    /^awon\s+koko\s+fun\s+igbese\.?\s*:?$/,
    /^igbese\s+fun\s+ise\s*:?$/,
    /^ohun\s+lati\s+se\s*:?$/,
  ];

  const introHeading = findHeadingMatch(cleaned, introPatterns);
  const outlineHeading = findHeadingMatch(
    cleaned,
    outlinePatterns,
    introHeading?.end ?? 0,
  );
  const focusHeading = findHeadingMatch(
    cleaned,
    focusPatterns,
    introHeading?.end ?? 0,
  );
  const questionsHeading = findHeadingMatch(
    cleaned,
    questionsPatterns,
    outlineHeading?.end ?? focusHeading?.end ?? introHeading?.end ?? 0,
  );
  const lifeAppHeading = findHeadingMatch(
    cleaned,
    lifeAppPatterns,
    questionsHeading?.end ?? 0,
  );
  const actionHeading = findHeadingMatch(
    cleaned,
    actionPatterns,
    questionsHeading?.end ?? 0,
  );

  const introStart = introHeading ? introHeading.end : 0;
  const introEnd = [
    outlineHeading?.index,
    focusHeading?.index,
    questionsHeading?.index,
    lifeAppHeading?.index,
    actionHeading?.index,
  ]
    .filter((i): i is number => i !== undefined && i >= introStart)
    .reduce((min, i) => Math.min(min, i), cleaned.length);

  const introduction =
    normalizeProse(cleaned.slice(introStart, introEnd)) || undefined;

  let lessonOutline: string[] | undefined;
  if (outlineHeading) {
    const start = outlineHeading.end;
    const end = [
      focusHeading?.index,
      questionsHeading?.index,
      lifeAppHeading?.index,
      actionHeading?.index,
    ]
      .filter((i): i is number => i !== undefined && i >= start)
      .reduce((min, i) => Math.min(min, i), cleaned.length);

    const sections = splitOutlineSections(cleaned.slice(start, end));
    if (sections.length > 0) lessonOutline = sections;
  }

  let focus: string[] | undefined;
  if (focusHeading) {
    const start = focusHeading.end;
    const end = [questionsHeading?.index, actionHeading?.index, lifeAppHeading?.index]
      .filter((i): i is number => i !== undefined && i >= start)
      .reduce((min, i) => Math.min(min, i), cleaned.length);
    const items = splitOutlineSections(cleaned.slice(start, end));
    if (items.length > 0) focus = items;
  }

  let questions: string[] = [];
  if (questionsHeading) {
    const start = questionsHeading.end;
    const end = [lifeAppHeading?.index, actionHeading?.index]
      .filter((i): i is number => i !== undefined && i >= start)
      .reduce((min, i) => Math.min(min, i), cleaned.length);
    questions = splitNumberedItems(cleaned.slice(start, end));
  }

  let lifeApplication: string[] | undefined;
  if (lifeAppHeading) {
    const start = lifeAppHeading.end;
    const end = [actionHeading?.index]
      .filter((i): i is number => i !== undefined && i >= start)
      .reduce((min, i) => Math.min(min, i), cleaned.length);
    const items = splitNumberedItems(cleaned.slice(start, end));
    if (items.length > 0) lifeApplication = items;
  }

  let pointForAction: string[] | undefined;
  if (actionHeading) {
    const start = actionHeading.end;
    const items = splitNumberedItems(cleaned.slice(start));
    if (items.length > 0) pointForAction = items;
  }

  if (type === HftrType.CHILD) {
    return {
      introduction,
      focus: focus ?? lessonOutline ?? [],
      questions,
      pointForAction: pointForAction ?? lifeApplication ?? [],
    };
  }

  return {
    introduction,
    lessonOutline: lessonOutline ?? [],
    questions,
    lifeApplication: lifeApplication ?? pointForAction ?? [],
  };
}

function detectColumnSplitX(
  items: PdfTextItem[],
  pageWidth: number,
  minRatio = 0.34,
  maxRatio = 0.66,
  fallbackRatio = 0.5,
): number {
  const usable = items.filter(
    (item) =>
      item.str &&
      item.str.trim().length > 0 &&
      item.width < pageWidth * 0.55,
  );

  if (usable.length < 2) {
    return pageWidth * fallbackRatio;
  }

  const startX = Math.floor(pageWidth * minRatio);
  const endX = Math.ceil(pageWidth * maxRatio);

  let minCrossings = Infinity;
  const crossingsByX: Array<{ x: number; crossings: number }> = [];

  for (let x = startX; x <= endX; x++) {
    let crossings = 0;
    let leftCount = 0;
    let rightCount = 0;

    for (const item of usable) {
      const len = Math.max(item.str.length, 1);
      const charW =
        item.width > 0 ? item.width / len : (item.height || 10) * 0.45;
      const leadSpaces = item.str.length - item.str.trimStart().length;
      const trailSpaces = item.str.length - item.str.trimEnd().length;
      const itemStart = item.x + leadSpaces * charW;
      const itemEnd = Math.max(
        itemStart + 1,
        item.x + (item.width > 0 ? item.width : len * charW) - trailSpaces * charW,
      );
      if (itemEnd <= x) {
        leftCount++;
      } else if (itemStart >= x) {
        rightCount++;
      } else {
        crossings++;
      }
    }

    if (leftCount === 0 || rightCount === 0) continue;

    crossingsByX.push({ x, crossings });
    if (crossings < minCrossings) {
      minCrossings = crossings;
    }
  }

  if (crossingsByX.length === 0) {
    return pageWidth * fallbackRatio;
  }

  // Pick the widest contiguous band achieving minCrossings (the real column gutter)
  let bestStart = -1;
  let bestEnd = -1;
  let curStart = -1;
  let curEnd = -1;

  for (const entry of crossingsByX) {
    if (entry.crossings === minCrossings) {
      if (curStart === -1 || entry.x !== curEnd + 1) {
        curStart = entry.x;
        curEnd = entry.x;
      } else {
        curEnd = entry.x;
      }
      if (curEnd - curStart > bestEnd - bestStart) {
        bestStart = curStart;
        bestEnd = curEnd;
      }
    }
  }

  if (bestStart === -1) {
    return pageWidth * fallbackRatio;
  }

  return (bestStart + bestEnd) / 2;
}

function splitItemSide(item: PdfTextItem, splitX: number): 'left' | 'right' {
  const centerX = item.x + Math.max(item.width, 0) / 2;
  return centerX < splitX ? 'left' : 'right';
}

function isTwoColumnRegion(items: PdfTextItem[], pageWidth: number): boolean {
  const nonEmpty = items.filter((i) => i.str && i.str.trim().length > 0);
  if (nonEmpty.length < 4) return false;

  // Group into visual lines and inspect how wide each full line is across the page
  const sorted = [...nonEmpty].sort((a, b) => a.y - b.y);
  const lines: Array<{ y: number; minX: number; maxX: number; items: PdfTextItem[] }> = [];
  for (const item of sorted) {
    const len = Math.max(item.str.length, 1);
    const charW = item.width > 0 ? item.width / len : (item.height || 10) * 0.45;
    const itemEnd = item.x + (item.width > 0 ? item.width : len * charW);
    const last = lines[lines.length - 1];
    if (last && Math.abs(item.y - last.y) <= Math.max(3, (item.height || 10) * 0.5)) {
      last.minX = Math.min(last.minX, item.x);
      last.maxX = Math.max(last.maxX, itemEnd);
      last.items.push(item);
    } else {
      lines.push({ y: item.y, minX: item.x, maxX: itemEnd, items: [item] });
    }
  }

  // Test if there is a clean vertical gutter (no single item spanning it, and significant
  // items on both left and right sides) AND lines aren't mostly single-column full-width prose.
  const startX = Math.floor(pageWidth * 0.35);
  const endX = Math.ceil(pageWidth * 0.65);

  let bestCrossings = Infinity;
  for (let x = startX; x <= endX; x += 2) {
    let crossings = 0;
    let leftLines = 0;
    let rightLines = 0;

    for (const line of lines) {
      let lineCrosses = false;
      let hasLeft = false;
      let hasRight = false;

      // Sort items on this line left-to-right and check if there is a real column gap around x
      const lineItems = [...line.items].sort((a, b) => a.x - b.x);
      for (const item of lineItems) {
        const len = Math.max(item.str.length, 1);
        const charW = item.width > 0 ? item.width / len : (item.height || 10) * 0.45;
        const itemStart = item.x;
        const itemEnd = item.x + (item.width > 0 ? item.width : len * charW);
        if (itemEnd <= x) hasLeft = true;
        else if (itemStart >= x) hasRight = true;
        else lineCrosses = true;
      }

      // On a single-column line split into multiple word items, there is only a normal
      // word-space (~3-6pt) across x, NOT a wide column gutter (~10+pt).
      if (!lineCrosses && hasLeft && hasRight) {
        let maxGapAroundX = 0;
        for (let i = 1; i < lineItems.length; i++) {
          const prev = lineItems[i - 1];
          const curr = lineItems[i];
          const prevEnd = prev.x + prev.width;
          if (prevEnd <= x + 4 && curr.x >= x - 4) {
            maxGapAroundX = Math.max(maxGapAroundX, curr.x - prevEnd);
          }
        }
        if (maxGapAroundX < 9) {
          lineCrosses = true;
        }
      }

      if (lineCrosses) crossings++;
      else {
        if (hasLeft) leftLines++;
        if (hasRight) rightLines++;
      }
    }

    if (leftLines >= 2 && rightLines >= 2 && crossings < bestCrossings) {
      bestCrossings = crossings;
    }
  }

  return bestCrossings <= Math.max(2, Math.floor(lines.length * 0.15));
}

function extractBodyTextSmart(
  items: PdfTextItem[],
  pageWidth: number,
): string {
  if (!items.length) return '';

  if (!isTwoColumnRegion(items, pageWidth)) {
    return pdfItemsToText(items, { preserveParagraphs: true });
  }

  const splitX = detectColumnSplitX(items, pageWidth, 0.35, 0.65, 0.5);
  const leftItems = items.filter((i) => splitItemSide(i, splitX) === 'left');
  const rightItems = items.filter((i) => splitItemSide(i, splitX) === 'right');

  const leftText = pdfItemsToText(leftItems, { preserveParagraphs: true });
  const rightText = pdfItemsToText(rightItems, { preserveParagraphs: true });

  return [leftText, rightText].filter(Boolean).join('\n');
}

function parsePdfLessonGroup(
  pages: PdfPageLayout[],
  type: HftrType,
  fallbackLanguage?: HftrLanguage,
): ParsedHftrLesson | null {
  const firstPage = pages[0];
  const fullFirstText = pdfItemsToText(firstPage.items, {
    preserveParagraphs: false,
  });
  const language = detectLanguageFromText(fullFirstText, fallbackLanguage);

  const firstItems = firstPage.items.filter(
    (item) => !isFooterItem(item, firstPage.height),
  );

  // Locate key vertical anchors on page 1
  const objectiveAnchor = findAnchorY(
    firstItems,
    /\b(objective|objectif|erongba)\b/,
    firstPage.height * 0.12,
    firstPage.height * 0.52,
  );
  const memoryVerseAnchor = findAnchorY(
    firstItems,
    /\b(memory\s+verse|verset\s+a\s+memoriser|ese\s+akosori)\b/,
    firstPage.height * 0.12,
    firstPage.height * 0.62,
  );

  const objectiveY = objectiveAnchor?.y ?? firstPage.height * 0.2;
  const isStackedHeader =
    !!memoryVerseAnchor && memoryVerseAnchor.y > objectiveY + 18;

  const textsMinY = isStackedHeader
    ? memoryVerseAnchor!.y + 10
    : objectiveY + 10;
  const textsAnchor = findAnchorY(
    firstItems,
    /^\s*(texts?|textes?|eko\s+kika|bibeli\s+kika)\s*[:;-]/,
    textsMinY,
    firstPage.height * 0.72,
  );
  const textsY = textsAnchor?.y ?? (isStackedHeader ? memoryVerseAnchor!.y + 70 : firstPage.height * 0.33);

  const belowTextsItems = firstItems.filter((i) => i.y >= textsY + 4);
  const bodyIsTwoCol = isTwoColumnRegion(belowTextsItems, firstPage.width);

  let introSearchItems = belowTextsItems;
  if (bodyIsTwoCol) {
    const bodySplitXPreview = detectColumnSplitX(
      belowTextsItems,
      firstPage.width,
      0.35,
      0.65,
      0.5,
    );
    introSearchItems = belowTextsItems.filter(
      (i) => splitItemSide(i, bodySplitXPreview) === 'left',
    );
  }

  const introAnchor = findAnchorY(
    introSearchItems,
    /^\s*(introduction|ifaara|oro\s+akoso)\s*:?\b/,
    textsY + 4,
    firstPage.height * 0.8,
  );

  const introY = introAnchor?.y ?? textsY + 22;

  // Zone 1: Top Header (Topic + Lesson + Date)
  const headerItems = firstItems.filter((i) => i.y < objectiveY - 6);
  let topic = '';
  let lesson = '';
  let date: Date | null = null;

  if (isStackedHeader) {
    // Children's layout: Lesson + Date + Topic are stacked vertically in the header box
    // (an illustration occupies the right side, so ignore any stray watermark/image text if present).
    const headerLines = cleanExtractedText(
      pdfItemsToText(headerItems, { preserveParagraphs: false }),
    )
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    let dateLineIdx = -1;
    for (let i = 0; i < headerLines.length; i++) {
      const parsed = parseHftrDate(headerLines[i]);
      if (parsed) {
        date = parsed;
        dateLineIdx = i;
        break;
      }
    }
    if (!date) date = parseHftrDate(fullFirstText);

    const lessonLines =
      dateLineIdx >= 0 ? headerLines.slice(0, dateLineIdx) : headerLines.slice(0, 1);
    const topicLines =
      dateLineIdx >= 0 ? headerLines.slice(dateLineIdx + 1) : headerLines.slice(1);

    lesson = collapseSpaces(
      lessonLines
        .join(' ')
        .replace(/^\s*(?:lesson|le[çc]on|[eẹ]k[oọ̀ó])\s*/i, '')
        .replace(/[.:]+$/, ''),
    );
    topic = collapseSpaces(topicLines.join(' '));
  } else {
    // Adult side-by-side layout: Topic on left, Lesson + Date on right
    const headerSplitX = detectColumnSplitX(
      headerItems,
      firstPage.width,
      0.38,
      0.72,
      0.55,
    );

    const topicItems = headerItems.filter(
      (i) => splitItemSide(i, headerSplitX) === 'left',
    );
    const badgeItems = headerItems.filter(
      (i) => splitItemSide(i, headerSplitX) === 'right',
    );

    topic = collapseSpaces(
      pdfItemsToText(topicItems, { preserveParagraphs: false }),
    );
    const badgeText = cleanExtractedText(
      pdfItemsToText(badgeItems, { preserveParagraphs: false }),
    );

    date = parseHftrDate(badgeText) ?? parseHftrDate(fullFirstText);
    const badgeWithoutDate = badgeText
      .split('\n')
      .filter((line) => !parseHftrDate(line))
      .join(' ');
    lesson = collapseSpaces(
      badgeWithoutDate
        .replace(/^\s*(?:lesson|le[çc]on|[eẹ]k[oọ̀ó])\s*/i, '')
        .replace(/[.:]+$/, ''),
    );
  }

  if (!topic || !lesson || !date) return null;

  // Zone 2: Objective & Memory Verse (either stacked vertically or side-by-side)
  let objectiveItems: PdfTextItem[];
  let memoryVerseItems: PdfTextItem[];

  if (isStackedHeader && memoryVerseAnchor) {
    objectiveItems = firstItems.filter(
      (i) => i.y >= objectiveY - 6 && i.y < memoryVerseAnchor.y - 6,
    );
    memoryVerseItems = firstItems.filter(
      (i) => i.y >= memoryVerseAnchor.y - 6 && i.y < textsY - 5,
    );
  } else {
    const subHeaderItems = firstItems.filter(
      (i) => i.y >= objectiveY - 6 && i.y < textsY - 5,
    );
    const boxSplitX = detectColumnSplitX(
      subHeaderItems,
      firstPage.width,
      0.34,
      0.66,
      0.49,
    );
    objectiveItems = subHeaderItems.filter(
      (i) => splitItemSide(i, boxSplitX) === 'left',
    );
    memoryVerseItems = subHeaderItems.filter(
      (i) => splitItemSide(i, boxSplitX) === 'right',
    );
  }

  const rawObjective = pdfItemsToText(objectiveItems, {
    preserveParagraphs: false,
  });
  const objective =
    collapseSpaces(
      rawObjective
        .split('\n')
        .map((line) => {
          const cleaned = cleanExtractedText(line).trim();
          const normLine = stripDiacritics(cleaned);
          if (/^(objective|objectif|erongba)\s*:?$/.test(normLine)) {
            return '';
          }
          if (/^(objective|objectif|erongba)\s*:/.test(normLine)) {
            const colonIdx = cleaned.indexOf(':');
            return colonIdx >= 0 ? cleaned.slice(colonIdx + 1).trim() : cleaned;
          }
          return cleaned;
        })
        .filter(Boolean)
        .join(' ')
        .replace(/^\s*:\s*/, ''),
    ) || undefined;

  const rawMemoryVerse = pdfItemsToText(memoryVerseItems, {
    preserveParagraphs: false,
  });
  const memoryVerse =
    collapseSpaces(
      rawMemoryVerse
        .split('\n')
        .map((line) => {
          const cleaned = cleanExtractedText(line).trim();
          const normLine = stripDiacritics(cleaned);
          if (
            /^(memory\s+verse|verset\s+a\s+memoriser|ese\s+akosori)\s*:?$/.test(
              normLine,
            )
          ) {
            return '';
          }
          if (
            /^(memory\s+verse|verset\s+a\s+memoriser|ese\s+akosori)\s*:/.test(
              normLine,
            )
          ) {
            const colonIdx = cleaned.indexOf(':');
            return colonIdx >= 0 ? cleaned.slice(colonIdx + 1).trim() : cleaned;
          }
          return cleaned;
        })
        .filter(Boolean)
        .join(' '),
    ) || undefined;

  // Zone 3: Texts / Verse banner (strictly above introY)
  const textsItems = firstItems.filter(
    (i) => i.y >= textsY - 5 && i.y < introY - 5,
  );
  const rawVerse = collapseSpaces(
    pdfItemsToText(textsItems, { preserveParagraphs: false }),
  );
  const normRawVerse = stripDiacritics(rawVerse);
  let verse: string | undefined;
  if (/^(texts?|textes?|eko\s+kika|bibeli\s+kika)\s*[:;-]+/.test(normRawVerse)) {
    const sepMatch = rawVerse.match(/[:;-]+/);
    verse = sepMatch && sepMatch.index !== undefined
      ? rawVerse.slice(sepMatch.index + sepMatch[0].length).trim() || undefined
      : rawVerse.trim() || undefined;
  } else {
    verse = rawVerse.trim() || undefined;
  }

  // Zone 4: Body across page 1 + continuation pages (automatically 1-col or 2-col per page)
  const page1BodyItems = firstItems.filter((i) => i.y >= introY - 5);
  const bodyChunks: string[] = [
    extractBodyTextSmart(page1BodyItems, firstPage.width),
  ];

  for (let p = 1; p < pages.length; p++) {
    const contPage = pages[p];
    const contItems = contPage.items.filter(
      (i) => !isFooterItem(i, contPage.height),
    );
    bodyChunks.push(extractBodyTextSmart(contItems, contPage.width));
  }

  const combinedBody = bodyChunks.filter(Boolean).join('\n');
  const sections = parseLessonBody(combinedBody, type);

  return {
    language,
    type,
    topic,
    lesson,
    date,
    ...(objective ? { objective } : {}),
    ...(memoryVerse ? { memoryVerse } : {}),
    ...(verse ? { verse } : {}),
    ...sections,
  };
}

export function parseHftrPdfPages(
  pages: PdfPageLayout[],
  type: HftrType,
  fallbackLanguage?: HftrLanguage,
): ParsedHftrLesson[] {
  const groups: PdfPageLayout[][] = [];
  let currentGroup: PdfPageLayout[] | null = null;

  for (const page of pages) {
    if (isFrontMatterOrBlankPage(page)) {
      if (currentGroup) {
        groups.push(currentGroup);
        currentGroup = null;
      }
      continue;
    }

    if (isLessonStartPage(page)) {
      if (currentGroup) {
        groups.push(currentGroup);
      }
      currentGroup = [page];
    } else if (currentGroup) {
      currentGroup.push(page);
    }
  }

  if (currentGroup) {
    groups.push(currentGroup);
  }

  const lessons: ParsedHftrLesson[] = [];
  for (const group of groups) {
    const parsed = parsePdfLessonGroup(group, type, fallbackLanguage);
    if (parsed) lessons.push(parsed);
  }

  return lessons;
}

export function parseHftrLinearText(
  rawText: string,
  type: HftrType,
  fallbackLanguage?: HftrLanguage,
): ParsedHftrLesson[] {
  const cleaned = cleanExtractedText(rawText);
  const lessonSplitRe =
    /(?:^|\n)\s*(?:lesson|le[çc]on|[eẹ]k[oọ̀ó])\s+([A-Za-zÀ-ÿ0-9-]+(?:\s+[A-Za-zÀ-ÿ0-9-]+)?)\.?\s*(?:\n|$)/gi;

  const starts: Array<{ lesson: string; index: number; end: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = lessonSplitRe.exec(cleaned)) !== null) {
    const candidate = m[1].trim();
    // Skip prose occurrences like "lesson outline"
    if (/^(outline|outlines|aims|seeks|is|presents)$/i.test(candidate)) {
      continue;
    }
    starts.push({
      lesson: candidate.replace(/[.:]+$/, ''),
      index: m.index,
      end: m.index + m[0].length,
    });
  }

  const results: ParsedHftrLesson[] = [];
  for (let i = 0; i < starts.length; i++) {
    const start = starts[i];
    const nextIdx = i + 1 < starts.length ? starts[i + 1].index : cleaned.length;
    const chunk = cleaned.slice(start.end, nextIdx).trim();
    if (!chunk) continue;

    const language = detectLanguageFromText(chunk, fallbackLanguage);
    const lines = chunk
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    let date: Date | null = null;
    let dateLineIdx = -1;
    for (let li = 0; li < Math.min(lines.length, 6); li++) {
      const parsed = parseHftrDate(lines[li]);
      if (parsed) {
        date = parsed;
        dateLineIdx = li;
        break;
      }
    }
    if (!date) continue;

    const extractLabeled = (labelRe: RegExp, stopRe: RegExp): string | undefined => {
      const match = labelRe.exec(chunk);
      if (!match) return undefined;
      const valStart = match.index + match[0].length;
      const rest = chunk.slice(valStart);
      const stop = stopRe.exec(rest);
      const val = stop ? rest.slice(0, stop.index) : rest;
      return collapseSpaces(val) || undefined;
    };

    const stopLabels =
      /(?:^|\n)\s*(?:objective|objectif|[eè]r[oò]ngb[aà]|memory\s+verse|verset\s+[àa]\s+m[eé]moriser|[eẹ]s[eẹ]\s+[aà]k[oọ́]s[oó]r[ií]|texts?|textes?|[eẹ]̀?k[oọ́̀]+\s+k[ií]k[aà]|introduction|[iì]f[aáà]+r[aà]|oro\s+akoso|lesson\s+outlines?|plan\s+de\s+la\s+le[çc]on|focus|questions?|life\s+applications?|points?\s+for\s+action)\s*[:;-]?/im;

    const objective = extractLabeled(
      /(?:^|\n)\s*(?:objective|objectif|[eè]r[oò]ngb[aà])\s*:?\s*/im,
      stopLabels,
    );
    const memoryVerse = extractLabeled(
      /(?:^|\n)\s*(?:memory\s+verse|verset\s+[àa]\s+m[eé]moriser|[eẹ]s[eẹ]\s+[aà]k[oọ́]s[oó]r[ií])\s*:?\s*/im,
      stopLabels,
    );
    const verse = extractLabeled(
      /(?:^|\n)\s*(?:texts?|textes?|verse|[eẹ]̀?k[oọ́̀]+\s+k[ií]k[aà])\s*[:;-]+\s*/im,
      stopLabels,
    );

    const topicExplicit = extractLabeled(
      /(?:^|\n)\s*(?:topic|sujet|akori)\s*:+\s*/im,
      stopLabels,
    );
    const topic =
      topicExplicit ||
      lines
        .slice(dateLineIdx + 1, dateLineIdx + 4)
        .filter((l) => !stopLabels.test(`\n${l}`))
        .join(' ')
        .trim();

    if (!topic) continue;

    const introHeading = findHeadingMatch(chunk, [
      /^introduction\s*:?$/,
      /^ifaara\s*:?$/,
      /^oro\s+akoso\s*:?$/,
    ]);
    const bodyPortion = introHeading ? chunk.slice(introHeading.index) : chunk;
    const sections = parseLessonBody(bodyPortion, type);

    results.push({
      language,
      type,
      topic,
      lesson: start.lesson,
      date,
      ...(objective ? { objective } : {}),
      ...(memoryVerse ? { memoryVerse } : {}),
      ...(verse ? { verse } : {}),
      ...sections,
    });
  }

  return results;
}

export function parseHftrDocument(
  extracted: ExtractedDocument,
  type: HftrType,
  fallbackLanguage?: HftrLanguage,
): ParsedHftrLesson[] {
  if (extracted.kind === 'pdf' && extracted.pdfPages?.length) {
    const pdfLessons = parseHftrPdfPages(
      extracted.pdfPages,
      type,
      fallbackLanguage,
    );
    if (pdfLessons.length > 0) {
      return pdfLessons;
    }
  }

  return parseHftrLinearText(extracted.rawText, type, fallbackLanguage);
}
