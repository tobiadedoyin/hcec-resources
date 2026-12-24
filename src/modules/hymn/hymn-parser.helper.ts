import { HymnLanguage } from '../../enum/hymn.enum';
import { ExtractedDocument } from '../../helper/document-text-extractor';

export interface ParsedHymnVerse {
  number: number;
  text: string;
  stanza: number;
}

export interface ParsedHymn {
  language: HymnLanguage;
  number: number;
  title: string;
  tune?: string;
  author?: string;
  bibleVerse?: string;
  chorus?: string;
  tags: string[];
  verses: ParsedHymnVerse[];
}

interface DocLine {
  text: string;
  innerHtml?: string;
  hasStrong: boolean;
  hasEm: boolean;
  isAllEm: boolean;
  isAllStrong: boolean;
}

const BIBLE_BOOK_PREFIX_RE =
  /^[123]\s+(?:oba|sam(?:uel)?|kor(?:in(?:ti)?)?|kro(?:n)?|pet(?:er|eru)?|joh(?:an(?:nu)?|n)?|tim(?:o(?:ti)?)?|tes(?:sa)?|cor|kgs|kings|chr|chron|thess)\b/i;

const BIBLE_REF_RE =
  /\b(?:[123I]{1,3}\s+)?[A-Za-zÀ-ÿỌọẸẹṢṣ.]{2,20}\s+\d{1,3}\s*[:;]\s*\d{1,3}/;

const METER_OR_TUNE_RE =
  /(?:\b(?:C\.?\s*M\.?|L\.?\s*M\.?|S\.?\s*M\.?|P\.?\s*M\.?|H\.?\s*M\.?|D\.?\s*[CLS]\.?\s*M\.?|D\.?\s*\d+s)\b|\b\d+s\.?\s*(?:\d+s\.?)?|\b\d+\.\s*\d+\.\s*\d+|\b(?:H\.?\s*C\.?|S\.?\s*S\.?\s*&\s*S\.?|S\.?\s*&\s*S\.?|B\.?\s*H\.?|B\.?\s*J\.?|G\.?\s*M\.?|G\.?\s*B\.?|C\.?\s*I\.?|P\.?\s*&\s*P\.?|R\.?\s*S\.?|E\.?\s*S\.?|C\.?\s*C\.?|H\.?\s*O\.?\s*R\.?|T\.?\s*H\.?\s*C\.?|O\.?\s*T\.?\s*H\.?\s*C\.?|A\.?\s*&\s*M\.?|C\.?\s*M\.?\s*S\.?|S\.?\s*P\.?|G\.?\s*F\.?\s*M\.?|M\.?\s*H\.?|C\.?\s*H\.?\s*C\.?\s*Y\.?)\b|\b[A-Z]{1,3}\/\d+)/i;

const EXPLICIT_CHORUS_START_RE =
  /^(?:(?:chrs?|ch|chorus|egbe|refrain|ref)\s*[:.-]\s*|EGBE[\t ]{2,})(.*)$/i;

const CHORUS_REPEAT_CUE_RE =
  /(?:etc\.?|&c\.?)\s*(?:amin\.?)?$/i;

const AUTHOR_LINE_RE = /^(?:author|by|written\s+by)\s*[:\-]\s*(.+)$/i;

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(parseInt(code, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16)),
    );
}

function cleanLinePreserveTabs(input: string): string {
  return input
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim();
}

function collapseSpaces(input: string): string {
  return cleanLinePreserveTabs(input).replace(/[\t ]+/g, ' ').trim();
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ''));
}

function isAllCapsHeading(text: string): boolean {
  const cleaned = collapseSpaces(text);
  if (!cleaned || /^\d/.test(cleaned)) return false;
  const letters = cleaned.replace(/[^\p{L}]/gu, '');
  if (letters.length < 3) return false;
  const uppers = cleaned.replace(/[^\p{Lu}]/gu, '');
  return uppers.length / letters.length >= 0.85;
}

function isBibleBookStart(text: string): boolean {
  const t = collapseSpaces(text);
  return (
    BIBLE_BOOK_PREFIX_RE.test(t) ||
    /^[123]\s+[A-Za-zÀ-ÿ.]+\s+\d{1,3}\s*:\s*\d{1,3}/.test(t)
  );
}

function isVerse1Line(line: DocLine): boolean {
  if (line.isAllEm) return false;
  const t = collapseSpaces(line.text);
  if (!/^1(?:\.|\s)\s*\S/.test(t)) return false;
  if (isBibleBookStart(t)) return false;
  // Reject meter-only lines like "1. 2. 3." or "12s."
  if (/^1\s*\.?\s*(?:\d+s?\b|C\.?\s*M|L\.?\s*M|S\.?\s*M)/i.test(t)) return false;
  return true;
}

function parseDocLinesFromHtml(html: string): DocLine[] {
  const lines: DocLine[] = [];
  const blockRe = /<(p|li|h[1-6])[^>]*>([\s\S]*?)<\/\1>/gi;
  let match: RegExpExecArray | null;

  while ((match = blockRe.exec(html)) !== null) {
    const blockInner = match[2];
    const parts = blockInner.split(/<br\s*\/?>/gi);
    const blockHasStrong = /<strong\b/i.test(blockInner);
    const blockHasEm = /<em\b/i.test(blockInner);

    for (const rawPart of parts) {
      const text = cleanLinePreserveTabs(stripTags(rawPart));
      if (!text) continue;

      const partHasStrong = /<strong\b/i.test(rawPart) || blockHasStrong;
      const partHasEm = /<em\b/i.test(rawPart) || blockHasEm;

      const withoutStrong = stripTags(
        rawPart.replace(/<strong\b[^>]*>[\s\S]*?<\/strong>/gi, ''),
      ).trim();
      const withoutEm = stripTags(
        rawPart.replace(/<em\b[^>]*>[\s\S]*?<\/em>/gi, ''),
      ).trim();

      const isAllStrong =
        partHasStrong &&
        (withoutStrong.length === 0 ||
          (blockHasStrong && !/<strong\b/i.test(rawPart)));
      const isAllEm =
        partHasEm &&
        (withoutEm.length === 0 || (blockHasEm && !/<em\b/i.test(rawPart)));

      lines.push({
        text,
        innerHtml: rawPart,
        hasStrong: partHasStrong,
        hasEm: partHasEm,
        isAllEm,
        isAllStrong,
      });
    }
  }

  return lines;
}

function parseDocLinesFromText(rawText: string): DocLine[] {
  return rawText
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((raw) => cleanLinePreserveTabs(raw))
    .filter(Boolean)
    .map((text) => ({
      text,
      hasStrong: false,
      hasEm: false,
      isAllEm: false,
      isAllStrong: false,
    }));
}

function hasUpcomingVerse1(lines: DocLine[], fromIndex: number): boolean {
  const maxLook = Math.min(lines.length, fromIndex + 10);
  for (let i = fromIndex + 1; i < maxLook; i++) {
    if (isVerse1Line(lines[i])) return true;
  }
  return false;
}

function isLikelyHymnStart(
  lines: DocLine[],
  index: number,
  expectedNumber: number | null,
  hasRichFormatting: boolean,
): { number: number; rest: string } | null {
  const line = lines[index];
  const m = line.text.match(/^(\d{1,4})\.?(?:[\t ]+|$)(.*)$/);
  if (!m) return null;

  const num = parseInt(m[1], 10);
  const rest = m[2].trim();
  if (num < 1 || num > 2000) return null;

  // Never mistake Bible refs like "1 Oba 3:5", "1 Tim. 1:18-19", "1 Sam. 3:9" for hymn headers
  if (isBibleBookStart(line.text)) return null;

  // Reject pure meter continuations like "6. 6. 4. 6. 6. 4." when not matching expected hymn number
  if (
    /^\d+\.\s*\d+\.\s*\d+/.test(line.text) &&
    expectedNumber !== null &&
    num !== expectedNumber
  ) {
    return null;
  }

  if (expectedNumber !== null) {
    // Allow exact next number, or small forward skip (<= 5) if strongly formatted + followed by Verse 1
    if (num !== expectedNumber) {
      if (num > expectedNumber && num <= expectedNumber + 5) {
        const looksLikeHeader =
          (hasRichFormatting ? line.hasStrong : !rest || METER_OR_TUNE_RE.test(rest)) &&
          hasUpcomingVerse1(lines, index);
        if (!looksLikeHeader) return null;
      } else {
        return null;
      }
    }
  }

  if (hasRichFormatting) {
    if (!line.hasStrong && num <= 15) return null;
    // Extra guard for small numbers (<= 15) that might be bolded verse 1 lines
    if (num <= 15 && !hasUpcomingVerse1(lines, index)) return null;
    // Reject a bolded Verse 1 line like "1. Oluwa ti soro..." right after its own title
    if (
      num === 1 &&
      rest.length > 0 &&
      !METER_OR_TUNE_RE.test(rest) &&
      !BIBLE_REF_RE.test(rest) &&
      !/^[“"‘']/.test(rest) &&
      index > 0
    ) {
      return null;
    }
    return { number: num, rest };
  }

  // Plain-text mode (PDF / TXT)
  const restIsHeaderLike =
    rest.length === 0 ||
    METER_OR_TUNE_RE.test(rest) ||
    BIBLE_REF_RE.test(rest) ||
    /^[“"']/.test(rest) ||
    isAllCapsHeading(rest);

  if (!restIsHeaderLike) return null;
  if (!hasUpcomingVerse1(lines, index)) return null;

  return { number: num, rest };
}

function splitMixedBibleAndTitleLine(
  line: DocLine,
): { biblePart?: string; titlePart?: string } | null {
  // Case 1: HTML has <em>...</em> followed by non-<em> bold title (e.g. Hymns 129 & 136)
  if (line.innerHtml && /<em\b/i.test(line.innerHtml)) {
    const emMatches = [
      ...line.innerHtml.matchAll(/<em\b[^>]*>([\s\S]*?)<\/em>/gi),
    ];
    if (emMatches.length > 0) {
      const emText = collapseSpaces(
        emMatches.map((m) => stripTags(m[1])).join(' '),
      );
      const nonEmText = collapseSpaces(
        stripTags(
          line.innerHtml.replace(/<em\b[^>]*>[\s\S]*?<\/em>/gi, ' '),
        ),
      );
      if (emText && nonEmText && isAllCapsHeading(nonEmText)) {
        return { biblePart: emText, titlePart: nonEmText };
      }
    }
  }

  // Case 2: Tab-separated Bible ref + ALL-CAPS title in plain text
  if (line.text.includes('\t')) {
    const parts = line.text
      .split(/\t+/)
      .map((p) => collapseSpaces(p))
      .filter(Boolean);
    if (
      parts.length >= 2 &&
      (BIBLE_REF_RE.test(parts[0]) || /[“”"]/.test(parts[0])) &&
      isAllCapsHeading(parts[parts.length - 1])
    ) {
      return {
        biblePart: parts.slice(0, -1).join(' '),
        titlePart: parts[parts.length - 1],
      };
    }
  }

  return null;
}

function isCategoryHeadingLine(
  line: DocLine,
  hasRichFormatting: boolean,
): boolean {
  if (!line || !line.text) return false;
  if (hasRichFormatting && (!line.hasStrong || line.hasEm)) return false;
  if (/^\d/.test(line.text)) return false;
  if (!isAllCapsHeading(line.text)) return false;
  if (EXPLICIT_CHORUS_START_RE.test(line.text)) return false;
  return true;
}

function parseSingleHymn(
  chunk: DocLine[],
  hymnNumber: number,
  headerRest: string,
  language: HymnLanguage,
  currentCategory: string | undefined,
): ParsedHymn {
  // Locate verse 1 index
  let v1Idx = -1;
  for (let i = 1; i < chunk.length; i++) {
    if (isVerse1Line(chunk[i])) {
      v1Idx = i;
      break;
    }
  }

  const headerLines = v1Idx >= 0 ? chunk.slice(1, v1Idx) : chunk.slice(1);
  const bodyLines = v1Idx >= 0 ? chunk.slice(v1Idx) : [];

  const tuneParts: string[] = [];
  const bibleParts: string[] = [];
  const titleParts: string[] = [];
  const preVerseChorusLines: string[] = [];
  let author: string | undefined;

  // Process rest of Line 0 (after hymn number)
  if (headerRest) {
    const cleanedRest = collapseSpaces(headerRest);
    const restIsBible =
      (chunk[0].isAllEm && !/^tune\s*:/i.test(cleanedRest)) ||
      ((BIBLE_REF_RE.test(cleanedRest) || /^[“"']/.test(cleanedRest)) &&
        !METER_OR_TUNE_RE.test(cleanedRest));

    if (restIsBible) {
      bibleParts.push(cleanedRest);
    } else if (/^tune\s*:/i.test(cleanedRest)) {
      tuneParts.push(cleanedRest.replace(/^tune\s*:\s*/i, '').trim());
    } else {
      tuneParts.push(cleanedRest);
    }
  }

  // Process remaining header lines between line 0 and Verse 1
  for (const line of headerLines) {
    const cleaned = collapseSpaces(line.text);
    if (!cleaned) continue;

    // Author line?
    const authorMatch = cleaned.match(AUTHOR_LINE_RE);
    if (authorMatch && !author) {
      author = authorMatch[1].trim();
      continue;
    }

    // Explicit "Tune: ..." line (e.g. Hymn 369)
    if (/^tune\s*:/i.test(cleaned)) {
      tuneParts.push(cleaned.replace(/^tune\s*:\s*/i, '').trim());
      continue;
    }

    // Mixed Bible verse + ALL-CAPS title on the same line (e.g. Hymns 129, 136)
    const mixed = splitMixedBibleAndTitleLine(line);
    if (mixed) {
      if (mixed.biblePart) bibleParts.push(mixed.biblePart);
      if (mixed.titlePart) titleParts.push(mixed.titlePart);
      continue;
    }

    // Italicized line: before title -> Bible verse; after title -> pre-verse chorus (e.g. Hymn 298)
    if (line.isAllEm) {
      if (titleParts.length > 0 && !line.hasStrong) {
        preVerseChorusLines.push(cleaned);
      } else {
        bibleParts.push(cleaned);
      }
      continue;
    }

    // Meter / tune continuation line before title & bible verse (e.g. Hymns 406, 415, 559)
    const hasLongWord = /[A-Za-zÀ-ÿỌọẸẹṢṣ]{4,}/.test(cleaned);
    if (
      titleParts.length === 0 &&
      bibleParts.length === 0 &&
      METER_OR_TUNE_RE.test(cleaned) &&
      !BIBLE_REF_RE.test(cleaned) &&
      !hasLongWord
    ) {
      tuneParts.push(cleaned);
      continue;
    }

    // Unitalicized Bible verse / reference line before title (e.g. Hymns 64, 180, 378, 431, 489)
    if (
      titleParts.length === 0 &&
      (BIBLE_REF_RE.test(cleaned) ||
        isBibleBookStart(cleaned) ||
        /^-\s*[A-Za-zÀ-ÿ.]+\s+\d+/.test(cleaned) ||
        (/^[“"]/.test(cleaned) && !isAllCapsHeading(cleaned)) ||
        (bibleParts.length === 0 &&
          !isAllCapsHeading(cleaned) &&
          headerLines.some((hl) => isAllCapsHeading(hl.text))))
    ) {
      bibleParts.push(cleaned);
      continue;
    }

    // Otherwise it's the title (or continuation of title)
    titleParts.push(cleaned);
  }

  // Parse verses and chorus from bodyLines
  interface RawStanza {
    number: number;
    lines: DocLine[];
  }
  const rawStanzas: RawStanza[] = [];
  let currentStanza: RawStanza | null = null;
  let chorusLines: string[] = [...preVerseChorusLines];
  let inChorus = false;
  let chorusAlreadyCaptured = chorusLines.length > 0;

  for (let i = 0; i < bodyLines.length; i++) {
    const line = bodyLines[i];
    const cleaned = collapseSpaces(line.text);
    if (!cleaned) continue;

    // Check for next sequential verse start
    const nextExpectedVerse = rawStanzas.length + (currentStanza ? 1 : 0) + 1;
    const verseMatch = !line.isAllEm
      ? cleaned.match(/^(\d{1,2})\s*(?:\.\s*|\s+\.?)(.+)$/)
      : null;

    if (
      verseMatch &&
      parseInt(verseMatch[1], 10) === nextExpectedVerse &&
      !isBibleBookStart(cleaned)
    ) {
      // Finalize previous stanza or chorus
      if (inChorus) {
        inChorus = false;
        if (chorusLines.length > 0) chorusAlreadyCaptured = true;
      }
      if (currentStanza) {
        rawStanzas.push(currentStanza);
      }
      const firstText = verseMatch[2].replace(/^\.\s*/, '').trim();
      currentStanza = {
        number: nextExpectedVerse,
        lines: firstText ? [{ ...line, text: firstText }] : [],
      };
      continue;
    }

    // Check for explicit chorus start ("Chr:", "Chrs:", "Ch:", "Egbe:", "EGBE  ...")
    const rawTrimmed = cleanLinePreserveTabs(line.text);
    const chorusMatch =
      rawTrimmed.match(EXPLICIT_CHORUS_START_RE) ??
      (line.isAllEm ? cleaned.match(/^EGBE\s+(.+)$/) : null);
    if (chorusMatch) {
      inChorus = true;
      const firstChorusText = collapseSpaces(chorusMatch[1]);
      if (!chorusAlreadyCaptured && firstChorusText) {
        chorusLines.push(firstChorusText);
      }
      continue;
    }

    if (inChorus) {
      if (!chorusAlreadyCaptured) {
        chorusLines.push(cleaned);
      }
      continue;
    }

    if (currentStanza) {
      currentStanza.lines.push({ ...line, text: cleaned });
    }
  }

  if (currentStanza) {
    rawStanzas.push(currentStanza);
  }
  if (chorusLines.length > 0) {
    chorusAlreadyCaptured = true;
  }

  // Handle unlabeled trailing italicized chorus in Verse 1 (e.g. Hymns 5, 14, 24, 42, 258)
  if (!chorusAlreadyCaptured && rawStanzas.length >= 2) {
    const v1 = rawStanzas[0];
    let trailingEmCount = 0;
    for (let j = v1.lines.length - 1; j >= 0; j--) {
      if (v1.lines[j].isAllEm) {
        trailingEmCount++;
      } else {
        break;
      }
    }
    const v1NormalCount = v1.lines.length - trailingEmCount;
    const v2HasEm = rawStanzas[1].lines.some((l) => l.isAllEm);
    if (trailingEmCount >= 2 && v1NormalCount >= 2 && !v2HasEm) {
      const extracted = v1.lines.splice(v1NormalCount);
      chorusLines = extracted.map((l) => l.text);
      chorusAlreadyCaptured = true;
    }
  }

  // Strip trailing repeat-cue lines from verses 2+ when the hymn has a captured chorus
  // (e.g. "Baba mi etc.", "Duro, &c", "Gbogb'ogo, iyin, ola, etc.", "Ki nwa &c. Amin.")
  if (chorusAlreadyCaptured && rawStanzas.length >= 2) {
    for (let s = 1; s < rawStanzas.length; s++) {
      const stanza = rawStanzas[s];
      while (stanza.lines.length > 1) {
        const last = stanza.lines[stanza.lines.length - 1].text;
        if (CHORUS_REPEAT_CUE_RE.test(last)) {
          stanza.lines.pop();
        } else {
          break;
        }
      }
    }
  }

  const verses: ParsedHymnVerse[] = rawStanzas
    .map((s) => ({
      number: s.number,
      text: s.lines
        .map((l) => l.text)
        .filter(Boolean)
        .join('\n')
        .trim(),
      stanza: s.number,
    }))
    .filter((v) => v.text.length > 0);

  const title =
    collapseSpaces(titleParts.join(' ')) ||
    (verses[0]?.text.split('\n')[0]?.trim() ?? `Hymn ${hymnNumber}`);

  const tune = collapseSpaces(tuneParts.join(' ')) || undefined;
  const bibleVerse =
    collapseSpaces(bibleParts.join(' ')).replace(/\s+-\s+/g, ' - ') ||
    undefined;
  const chorus = chorusLines.join('\n').trim() || undefined;
  const tags = currentCategory ? [currentCategory] : [];

  return {
    language,
    number: hymnNumber,
    title,
    ...(tune ? { tune } : {}),
    ...(author ? { author } : {}),
    ...(bibleVerse ? { bibleVerse } : {}),
    ...(chorus ? { chorus } : {}),
    tags,
    verses,
  };
}

export function parseHymnsDocument(
  extracted: ExtractedDocument,
  language: HymnLanguage = HymnLanguage.YORUBA,
): ParsedHymn[] {
  const hasRichFormatting = Boolean(
    extracted.kind === 'docx' && extracted.html && extracted.html.trim().length > 0,
  );
  const lines = hasRichFormatting
    ? parseDocLinesFromHtml(extracted.html!)
    : parseDocLinesFromText(extracted.rawText || '');

  if (lines.length === 0) return [];

  // Identify sequential hymn starts
  const starts: Array<{ index: number; number: number; rest: string }> = [];
  let expectedNumber: number | null = null;

  for (let i = 0; i < lines.length; i++) {
    const candidate = isLikelyHymnStart(
      lines,
      i,
      expectedNumber,
      hasRichFormatting,
    );
    if (candidate) {
      starts.push({
        index: i,
        number: candidate.number,
        rest: candidate.rest,
      });
      expectedNumber = candidate.number + 1;
    }
  }

  if (starts.length === 0) return [];

  const hymns: ParsedHymn[] = [];
  let currentCategory: string | undefined;

  // Check if there is a category heading before the very first hymn
  for (let i = 0; i < starts[0].index; i++) {
    if (isCategoryHeadingLine(lines[i], hasRichFormatting)) {
      currentCategory = collapseSpaces(lines[i].text);
    }
  }

  for (let h = 0; h < starts.length; h++) {
    const start = starts[h];
    let endIndex = h + 1 < starts.length ? starts[h + 1].index : lines.length;

    // Detect if the line(s) right before the next hymn start are a section category heading
    // (e.g. ADURA, IHINRERE, IGBAGBO, etc.) — exclude from current hymn and apply to next hymn(s)
    let nextCategory = currentCategory;
    if (h + 1 < starts.length && endIndex - 1 > start.index) {
      const maybeCat = lines[endIndex - 1];
      if (isCategoryHeadingLine(maybeCat, hasRichFormatting)) {
        nextCategory = collapseSpaces(maybeCat.text);
        endIndex--;
      }
    }

    const chunk = lines.slice(start.index, endIndex);
    const parsed = parseSingleHymn(
      chunk,
      start.number,
      start.rest,
      language,
      currentCategory,
    );

    if (parsed.verses.length > 0) {
      hymns.push(parsed);
    }

    currentCategory = nextCategory;
  }

  return hymns;
}
