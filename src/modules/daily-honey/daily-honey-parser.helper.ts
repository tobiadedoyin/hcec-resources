import { Month } from '../../enum/daily-honey.enum';
import { CreateDailyHoneyDto } from './dto/create-daily-honey.dto';

const MONTH_LOOKUP: Record<string, Month> = {
  january: Month.January,
  february: Month.February,
  march: Month.March,
  april: Month.April,
  may: Month.May,
  june: Month.June,
  july: Month.July,
  august: Month.August,
  september: Month.September,
  october: Month.October,
  november: Month.November,
  december: Month.December,
};

function cleanText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\u200B-\u200F\uFEFF\u00AD]/g, '')
    .replace(/\u00A0/g, ' ');
}

function joinWrappedLines(text: string): string {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function normalizeParagraphs(text: string): string {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((para) => joinWrappedLines(para))
    .filter(Boolean);

  return paragraphs.join('\n\n').trim();
}

interface MonthBlock {
  month: Month;
  year: number;
  content: string;
}

export function parseDailyHoneyText(
  rawText: string,
  defaults?: { month?: Month; year?: number },
): CreateDailyHoneyDto[] {
  const normalized = cleanText(rawText);

  const monthHeaderRegex =
    /^\s*(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})\s*$/gim;

  const monthMatches: Array<{
    month: Month;
    year: number;
    index: number;
    endIndex: number;
  }> = [];

  let match: RegExpExecArray | null;
  while ((match = monthHeaderRegex.exec(normalized)) !== null) {
    const monthEnum = MONTH_LOOKUP[match[1].toLowerCase()];
    if (monthEnum) {
      monthMatches.push({
        month: monthEnum,
        year: parseInt(match[2], 10),
        index: match.index,
        endIndex: match.index + match[0].length,
      });
    }
  }

  const blocks: MonthBlock[] = [];
  if (monthMatches.length > 0) {
    for (let i = 0; i < monthMatches.length; i++) {
      const current = monthMatches[i];
      const nextStart =
        i + 1 < monthMatches.length
          ? monthMatches[i + 1].index
          : normalized.length;
      blocks.push({
        month: current.month,
        year: current.year,
        content: normalized.slice(current.endIndex, nextStart),
      });
    }
  } else if (defaults?.month && defaults?.year) {
    blocks.push({
      month: defaults.month,
      year: defaults.year,
      content: normalized,
    });
  } else {
    return [];
  }

  const results: CreateDailyHoneyDto[] = [];

  for (const block of blocks) {
    const lessonHeaderRegex = /^\s*(?:LESSON|DAY)\s*(\d+)\s*[:;]\s*(.*)$/gim;
    const headers: Array<{
      day: string;
      topicLine: string;
      index: number;
      endIndex: number;
    }> = [];

    let headerMatch: RegExpExecArray | null;
    while ((headerMatch = lessonHeaderRegex.exec(block.content)) !== null) {
      headers.push({
        day: String(parseInt(headerMatch[1], 10)),
        topicLine: headerMatch[2].trim(),
        index: headerMatch.index,
        endIndex: headerMatch.index + headerMatch[0].length,
      });
    }

    for (let i = 0; i < headers.length; i++) {
      const current = headers[i];
      const nextStart =
        i + 1 < headers.length ? headers[i + 1].index : block.content.length;
      const lessonChunk = block.content.slice(current.endIndex, nextStart);

      const scriptureRe = /^\s*Scripture\s+in\s+Focus\s*:+\s*/im;
      const learnRe = /^\s*Learn\s+by\s+Heart\s*:+\s*/im;
      const challengeRe = /^\s*Challenge\s*:+\s*/im;
      const prayerRe = /^\s*Prayer\s*:+\s*/im;

      const scriptureMatch = scriptureRe.exec(lessonChunk);
      const learnMatch = learnRe.exec(lessonChunk);
      const challengeMatch = challengeRe.exec(lessonChunk);
      const prayerMatch = prayerRe.exec(lessonChunk);

      const firstSectionIdx = [
        scriptureMatch?.index,
        learnMatch?.index,
        challengeMatch?.index,
        prayerMatch?.index,
      ]
        .filter((idx): idx is number => idx !== undefined)
        .reduce((min, idx) => Math.min(min, idx), lessonChunk.length);

      const extraTopicLines = lessonChunk.slice(0, firstSectionIdx).trim();
      const topic = joinWrappedLines(
        [current.topicLine, extraTopicLines].filter(Boolean).join('\n'),
      );

      if (!topic) continue;

      let scriptureInFocus: string | undefined;
      if (scriptureMatch) {
        const start = scriptureMatch.index + scriptureMatch[0].length;
        const end = [learnMatch?.index, challengeMatch?.index, prayerMatch?.index]
          .filter((idx): idx is number => idx !== undefined && idx > start)
          .reduce((min, idx) => Math.min(min, idx), lessonChunk.length);
        scriptureInFocus = joinWrappedLines(lessonChunk.slice(start, end)) || undefined;
      }

      const bodyEndIdx = [challengeMatch?.index, prayerMatch?.index]
        .filter((idx): idx is number => idx !== undefined)
        .reduce((min, idx) => Math.min(min, idx), lessonChunk.length);

      let learnByHeart: string | undefined;
      let body: string | undefined;

      if (learnMatch) {
        const learnStart = learnMatch.index + learnMatch[0].length;
        const afterLearn = lessonChunk.slice(learnStart, bodyEndIdx).trim();

        const paragraphBreakIdx = afterLearn.search(/\n\s*\n/);
        if (paragraphBreakIdx !== -1) {
          learnByHeart =
            joinWrappedLines(afterLearn.slice(0, paragraphBreakIdx)) ||
            undefined;
          body =
            normalizeParagraphs(afterLearn.slice(paragraphBreakIdx)) ||
            undefined;
        } else {
          // Fallback when single newlines separate Learn by Heart from body
          const lines = afterLearn.split('\n');
          let splitLineIdx = -1;
          for (let li = 0; li < lines.length; li++) {
            if (/\d+\s*:\s*\d+/.test(lines[li])) {
              splitLineIdx = li + 1;
              break;
            }
          }
          if (splitLineIdx > 0 && splitLineIdx < lines.length) {
            learnByHeart =
              joinWrappedLines(lines.slice(0, splitLineIdx).join('\n')) ||
              undefined;
            body =
              normalizeParagraphs(lines.slice(splitLineIdx).join('\n')) ||
              undefined;
          } else {
            learnByHeart = joinWrappedLines(afterLearn) || undefined;
          }
        }
      } else if (scriptureMatch) {
        const start = scriptureMatch.index + scriptureMatch[0].length;
        const afterScripture = lessonChunk.slice(start, bodyEndIdx).trim();
        const paragraphBreakIdx = afterScripture.search(/\n\s*\n/);
        if (paragraphBreakIdx !== -1) {
          scriptureInFocus =
            joinWrappedLines(afterScripture.slice(0, paragraphBreakIdx)) ||
            undefined;
          body =
            normalizeParagraphs(afterScripture.slice(paragraphBreakIdx)) ||
            undefined;
        }
      } else {
        body =
          normalizeParagraphs(lessonChunk.slice(firstSectionIdx, bodyEndIdx)) ||
          undefined;
      }

      let challenge: string | undefined;
      if (challengeMatch) {
        const start = challengeMatch.index + challengeMatch[0].length;
        const end =
          prayerMatch && prayerMatch.index > start
            ? prayerMatch.index
            : lessonChunk.length;
        challenge = joinWrappedLines(lessonChunk.slice(start, end)) || undefined;
      }

      let prayer: string | undefined;
      if (prayerMatch) {
        const start = prayerMatch.index + prayerMatch[0].length;
        const rawPrayer = lessonChunk
          .slice(start)
          .replace(/\n\s*\.\s*$/, '');
        prayer = joinWrappedLines(rawPrayer) || undefined;
      }

      const dto: CreateDailyHoneyDto = {
        day: current.day,
        month: block.month,
        year: block.year,
        topic,
        ...(scriptureInFocus ? { scriptureInFocus } : {}),
        ...(learnByHeart ? { learnByHeart } : {}),
        ...(body ? { body } : {}),
        ...(challenge ? { challenge } : {}),
        ...(prayer ? { prayer } : {}),
      };

      results.push(dto);
    }
  }

  return results;
}
