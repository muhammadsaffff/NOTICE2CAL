/**
 * js/eventParser.js
 * Shared heuristic text-to-events parser used uniformly by:
 * - Local Image OCR output (with isOcr: true)
 * - PDF digital/OCR extracted text
 * - Uploaded .txt / .md / .markdown files
 * - Pasted raw notice text (WhatsApp, Telegram, email announcements)
 */

import { findOcrDroppedDashWarnings, normalizeOcrDateNoise } from './ocrLocal.js';
import {
  DEFAULT_DATE_ORDER,
  DEFAULT_TIMEZONE,
  addDaysToDateString,
  addMinutesClamped,
  findAllFlexibleDates,
  generateId,
  getLocalDateString,
  isValidTimeZone,
  mapSlotLabel,
  normalizeEvent,
  normalizeTime,
  normalizeUrl,
  parseDateParts,
  parseDateRange
} from './schema.js';

const URL_RE = /\b(?:https?:\/\/[^\s)>,;"']+|www\.[^\s)>,;"']+|(?:forms\.gle|docs\.google\.com|bit\.ly|tinyurl\.com|lu\.ma|unstop\.com|meetup\.com|eventbrite\.com|meet\.google\.com|zoom\.us)\/[^\s)>,;"']+)/gi;

const MARKDOWN_LINK_RE = /\[([^\]]+)\]\((https?:\/\/[^\s)]+|(?:forms\.gle|docs\.google\.com|bit\.ly|tinyurl\.com|lu\.ma|unstop\.com)[^\s)]*)\)/gi;

const VENUE_HINT_RE = /\b(?:venue|location|place|room|hall|lab|laboratory|auditorium|audi|block|seminar\s+hall|lecture\s+hall|lh[\s-]?\d+|online|google\s+meet|zoom|ms\s+teams|teams|campus|ground|stage|library|building|dept\.?|department\s+of|college\s+of)\b/i;

const TIME_TOKEN_PART = '(?:1[0-2]|0?\\d)(?:[:.][0-5]\\d)?\\s*(?:a\\.?m\\.?|p\\.?m\\.?)|(?:[01]?\\d|2[0-3]):[0-5]\\d|noon|midnight';
const TIME_RANGE_RE = new RegExp(`(${TIME_TOKEN_PART})\\s*(?:-|–|—|to|till|until)\\s*(${TIME_TOKEN_PART})`, 'i');
const TIME_ONWARDS_RE = new RegExp(`(${TIME_TOKEN_PART})\\s*(?:onwards?|onward|\\+)`, 'i');
const TIME_SINGLE_RE = new RegExp(`\\b(${TIME_TOKEN_PART})\\b`, 'i');

const NOISE_LINE_RE = /^(?:page\s+\d+|sr\.?\s*no\.?|s\.?\s*no\.?|date\s+time|timetable|exam\s+schedule|notice|circular|all\s+are\s+invited|regards|principal|hod|dean|thanks|thank\s+you|best\s+regards|warm\s+regards|date\s*\|\s*day|---\s*page\s+\d+.*---|[-_=*#•|]{3,})$/i;

const DURATION_RE = /\b(?:duration\s*[:\-–]?\s*)?(\d+(?:\.\d+)?\s*(?:hours?|hrs?|days?|mins?|minutes?))\b/i;
const FIELD_LABEL_ONLY_RE = /^(?:date|time|venue|location|place|where|duration|register|registration|link|contact|fee|fees|notes?)\s*[:\-–]?$/i;

/* ============================================================================
 * Multi-Year Context Classifier
 * ========================================================================== */

const NOISE_YEAR_LINE_RE = /(?:©|copyright|all\s+rights\s+reserved|unsubscribe|privacy\s+policy|\bSent\s*:|\bForwarded\s+message|\bFrom\s*:|\bOn\s+.+\bwrote\s*:)/i;
const BATCH_SPAN_RE = /\b(?:batch|class\s+of|session|academic\s+year|ay)?\s*(20\d{2})\s*[-–—/]\s*(20\d{2})\b/gi;

/**
 * Scan full notice text for 4-digit years, separating non-event noise years
 * (copyright footers, email timestamps, batch spans) from event-context years,
 * and recording explicit month-day -> year associations.
 *
 * @param {string} fullText
 * @param {{ refDate?: string, timeZone?: string, numericDateOrder?: 'DMY' | 'MDY' }} [dateOpts]
 * @returns {{
 *   eventYears: number[],
 *   noiseYears: number[],
 *   monthDayYearMap: Map<string, Set<number>>,
 *   lineYears: Array<{ lineIdx: number, years: number[] }>
 * }}
 */
export function extractYearContext(fullText, dateOpts = {}) {
  const lines = String(fullText || '').replace(/\r\n?/g, '\n').split('\n');
  const eventYearSet = new Set();
  const noiseYearSet = new Set();
  const monthDayYearMap = new Map();
  const lineYears = [];

  const addMdYear = (isoDate, year) => {
    const parts = parseDateParts(isoDate);
    if (!parts) return;
    const key = `${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
    if (!monthDayYearMap.has(key)) monthDayYearMap.set(key, new Set());
    monthDayYearMap.get(key).add(year);
  };

  lines.forEach((rawLine, lineIdx) => {
    const line = rawLine.trim();
    if (!line) return;

    // Strip URLs, #hex, emails, and long IDs before scanning for years
    const sanitized = line
      .replace(URL_RE, ' ')
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, ' ')
      .replace(/#[0-9a-fA-F]{3,8}\b/g, ' ')
      .replace(/\b[A-Za-z0-9_-]{8,}\b/g, ' ');

    const isNoiseLine = NOISE_YEAR_LINE_RE.test(line);

    // Collect batch/cohort span years as noise
    const batchYearsInLine = new Set();
    let bm;
    BATCH_SPAN_RE.lastIndex = 0;
    while ((bm = BATCH_SPAN_RE.exec(sanitized)) !== null) {
      batchYearsInLine.add(Number(bm[1]));
      batchYearsInLine.add(Number(bm[2]));
    }

    const yearsInLine = [];
    const yearRe = /\b(20\d{2})\b/g;
    let ym;
    while ((ym = yearRe.exec(sanitized)) !== null) {
      const y = Number(ym[1]);
      if (isNoiseLine || batchYearsInLine.has(y)) {
        noiseYearSet.add(y);
      } else {
        eventYearSet.add(y);
        yearsInLine.push(y);
      }
    }

    if (yearsInLine.length > 0) {
      lineYears.push({ lineIdx, years: yearsInLine });
    }

    // Record explicit month-day -> year associations from explicit dated ranges/dates on non-noise lines
    if (!isNoiseLine && yearsInLine.length > 0) {
      const rangeRes = parseDateRange(line, dateOpts);
      if (rangeRes && !rangeRes.yearInferred) {
        let cur = rangeRes.startDate;
        const end = rangeRes.endDate || rangeRes.startDate;
        let guard = 0;
        while (cur && cur <= end && guard < 31) {
          addMdYear(cur, Number(cur.slice(0, 4)));
          if (cur === end) break;
          cur = addDaysToDateString(cur, 1);
          guard += 1;
        }
        for (const d of rangeRes.dates || []) {
          addMdYear(d, Number(d.slice(0, 4)));
        }
      } else {
        const singleDates = findAllFlexibleDates(line, dateOpts);
        for (const sd of singleDates) {
          if (/\b20\d{2}\b/.test(sd.rawMatch)) {
            addMdYear(sd.date, Number(sd.date.slice(0, 4)));
          }
        }
      }
    }
  });

  return {
    eventYears: Array.from(eventYearSet).sort((a, b) => a - b),
    noiseYears: Array.from(noiseYearSet).sort((a, b) => a - b),
    monthDayYearMap,
    lineYears
  };
}

/**
 * Gently pre-clean Markdown links, headings, list markers, and WhatsApp emphasis markers
 * (*bold*, _italic_, ~strike~) while preserving readable text and URLs.
 *
 * @param {string} rawText
 * @returns {string}
 */
export function preCleanNoticeText(rawText) {
  let text = String(rawText || '').replace(/\r\n?/g, '\n');

  // Convert Markdown links [Label](https://url) -> "Label (https://url)"
  text = text.replace(MARKDOWN_LINK_RE, (_, label, url) => `${label.trim()} (${url.trim()})`);

  // Process line-by-line to keep structure intact
  return text
    .split('\n')
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return '';
      if (/^[-_*]{3,}$/.test(trimmed)) return '';

      // Preserve page separator markers as blank lines for grouping
      if (/^---\s*page\s+\d+/i.test(trimmed)) return '';

      // Clean decorative Markdown heading hashes and blockquote markers
      let cleaned = trimmed
        .replace(/^#{1,6}\s+/, '')
        .replace(/^>\s+/, '')
        .replace(/^(?:[•◦▪▸►✓✔✦★📌📅📍🕒⏰🔗]+|-(?=\s)|\*(?=\s))\s*/u, '');

      // Unwrap WhatsApp/Markdown inline emphasis (*bold*, _italic_, ~strike~, `code`)
      // Only strip paired emphasis markers so standalone math/URLs stay safe
      cleaned = cleaned
        .replace(/\*([^*\n]{1,140})\*/g, '$1')
        .replace(/(?<![A-Za-z0-9/])_([^_\n]{1,140})_(?![A-Za-z0-9])/g, '$1')
        .replace(/~([^~\n]{1,140})~/g, '$1')
        .replace(/`([^`\n]{1,140})`/g, '$1');

      return cleaned.replace(/\s{2,}/g, ' ').trim();
    })
    .join('\n');
}

/**
 * Resolve yearless date using multi-year context rules.
 */
function resolveYearForMatch(isoDate, rawMatch, yearCtx, lineIdx, dateOpts) {
  const hasExplicitYear = /\b20\d{2}\b|['’]\d{2}|(?:twenty|two\s+thousand)/i.test(rawMatch);
  if (hasExplicitYear) {
    return { date: isoDate, notes: [] };
  }

  const parts = parseDateParts(isoDate);
  if (!parts) return { date: isoDate, notes: [] };

  const mdKey = `${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
  const matchedYears = yearCtx.monthDayYearMap.get(mdKey);

  // 1. Exact month/day match against an explicit dated/ranged event in the notice
  if (matchedYears && matchedYears.size === 1) {
    const targetYear = Array.from(matchedYears)[0];
    const updated = `${targetYear}-${mdKey}`;
    return {
      date: updated,
      notes: [`Year ${targetYear} matched to event date in notice; check for duplicate milestone.`]
    };
  }

  // 2. Single unambiguous event-context year
  if (yearCtx.eventYears.length === 1) {
    const targetYear = yearCtx.eventYears[0];
    const updated = `${targetYear}-${mdKey}`;
    return {
      date: updated,
      notes: [`Year ${targetYear} inferred from notice context.`]
    };
  }

  // 3. Multiple distinct event-context years (genuine conflict)
  if (yearCtx.eventYears.length > 1) {
    // Check nearby heading/section lines (+/- 4 lines) for a single unambiguous year
    const nearbyYears = new Set();
    for (const ly of yearCtx.lineYears) {
      if (Math.abs(ly.lineIdx - lineIdx) <= 4) {
        ly.years.forEach((y) => nearbyYears.add(y));
      }
    }
    if (nearbyYears.size === 1) {
      const targetYear = Array.from(nearbyYears)[0];
      const updated = `${targetYear}-${mdKey}`;
      return {
        date: updated,
        notes: [`Year ${targetYear} inferred from local section context.`]
      };
    }

    return {
      date: isoDate,
      notes: [`Multiple years found (${yearCtx.eventYears.join(', ')}) — verify year.`]
    };
  }

  return { date: isoDate, notes: [] };
}

/**
 * Extract date(s) or date-range from a text line/block, calling parseDateRange() FIRST.
 */
function extractDatesFromSegment(segment, dateOpts, yearCtx = null, lineIdx = 0) {
  const cleanScan = segment.replace(/[*`]/g, ' ');
  const fallbackYear = yearCtx && yearCtx.eventYears.length === 1 ? yearCtx.eventYears[0] : null;
  const rangeOpts = fallbackYear ? { ...dateOpts, fallbackYear } : dateOpts;

  // 1. Range-first parsing
  const rangeRes = parseDateRange(cleanScan, rangeOpts);
  if (rangeRes) {
    if (rangeRes.kind === 'range') {
      const notes = [...rangeRes.warnings];
      if (rangeRes.yearInferred && fallbackYear) {
        notes.push(`Year ${fallbackYear} inferred from notice context.`);
      }
      return [
        {
          date: rangeRes.startDate,
          endDate: rangeRes.endDate,
          notes,
          rawMatch: rangeRes.matched
        }
      ];
    }

    // Discrete conjunction dates (e.g., Jan 9 & 12, 2027) -> emit separate single-day events
    return rangeRes.dates.map((d) => ({
      date: d,
      endDate: null,
      notes: [...rangeRes.warnings, `Split from date pair "${rangeRes.matched}".`],
      rawMatch: rangeRes.matched
    }));
  }

  // 2. Universal flexible single-date finder
  const singleOpts = fallbackYear ? { ...dateOpts, fallbackYear } : dateOpts;
  const matches = findAllFlexibleDates(segment, singleOpts);
  if (matches.length === 0) return [];

  const first = matches[0];
  if (yearCtx) {
    const resolved = resolveYearForMatch(first.date, first.rawMatch, yearCtx, lineIdx, dateOpts);
    return [
      {
        date: resolved.date,
        endDate: null,
        notes: [...first.notes, ...resolved.notes],
        rawMatch: first.rawMatch
      }
    ];
  }

  return [{ ...first, endDate: null }];
}

/**
 * Extract time range, "10 AM onwards", single time, or FN/AN slot label.
 */
function extractTimeInfo(text) {
  const notes = [];

  const rangeMatch = TIME_RANGE_RE.exec(text);
  if (rangeMatch) {
    const start = normalizeTime(rangeMatch[1]);
    const end = normalizeTime(rangeMatch[2]);
    if (start && end) {
      return { all_day: false, start_time: start, end_time: end, notes, matchedText: rangeMatch[0] };
    }
  }

  const onwardsMatch = TIME_ONWARDS_RE.exec(text);
  if (onwardsMatch) {
    const start = normalizeTime(onwardsMatch[1]);
    if (start) {
      const plusOne = addMinutesClamped(start, 60);
      notes.push(
        plusOne.clamped
          ? `Found "${onwardsMatch[0].trim()}"; capped end time at 23:59.`
          : `Found "${onwardsMatch[0].trim()}"; defaulted end time to +1 hour.`
      );
      return { all_day: false, start_time: start, end_time: plusOne.time, notes, matchedText: onwardsMatch[0] };
    }
  }

  const singleMatch = TIME_SINGLE_RE.exec(text);
  if (singleMatch) {
    const start = normalizeTime(singleMatch[1]);
    if (start) {
      const plusOne = addMinutesClamped(start, 60);
      notes.push(
        plusOne.clamped
          ? `Only start time "${singleMatch[0].trim()}" found; capped end time at 23:59.`
          : `Only start time "${singleMatch[0].trim()}" found; defaulted end time to +1 hour.`
      );
      return { all_day: false, start_time: start, end_time: plusOne.time, notes, matchedText: singleMatch[0] };
    }
  }

  const slot = mapSlotLabel(text);
  if (slot) {
    notes.push(slot.note);
    return {
      all_day: false,
      start_time: slot.start_time,
      end_time: slot.end_time,
      notes,
      matchedText: text.match(/\b(?:forenoon|morning\s+session|fn|afternoon(?:\s+session)?|an)\b/i)?.[0] || null
    };
  }

  return { all_day: true, start_time: null, end_time: null, notes, matchedText: null };
}

function extractFirstUrl(text) {
  URL_RE.lastIndex = 0;
  let match;
  while ((match = URL_RE.exec(text)) !== null) {
    const cleaned = match[0].replace(/[.,;:]+$/, '');
    const normalized = normalizeUrl(cleaned);
    if (normalized) return normalized;
  }
  return null;
}

/**
 * Extract venue from inline labels, multi-line label blocks, or stacked columns.
 */
function extractVenue(text) {
  const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);

  // 1. Multi-line or inline "Venue[:/-] ..."
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const inlineMatch = /^(?:venue|location|place|where)\s*[:\-–]\s*(.+)$/i.exec(line);
    if (inlineMatch && inlineMatch[1].trim()) {
      const collected = [inlineMatch[1].trim().replace(/\s*\(https?:\/\/.*$/i, '')];
      // Collect continuation lines if they don't start a new field or look like a duration/date
      for (let j = i + 1; j < lines.length && j <= i + 3; j += 1) {
        if (/^(?:date|time|duration|register|link|fee|fees|contact|before\s+you\s+arrive|your\s+team)\b/i.test(lines[j])) break;
        if (DURATION_RE.test(lines[j]) && lines[j].length < 24) break;
        if (lines[j].length > 60) break;
        collected.push(lines[j]);
      }
      return collected.join(', ').replace(/,\s*,/g, ',').slice(0, 140);
    }

    if (/^(?:venue|location|place|where)\s*[:\-–]?$/i.test(line)) {
      const collected = [];
      for (let j = i + 1; j < lines.length && j <= i + 4; j += 1) {
        if (FIELD_LABEL_ONLY_RE.test(lines[j])) break;
        if (/^(?:date|time|duration|register|link|fee|fees|contact|before\s+you\s+arrive|your\s+team)\b/i.test(lines[j])) break;
        if (DURATION_RE.test(lines[j]) && lines[j].length < 24) break;
        collected.push(lines[j]);
      }
      if (collected.length > 0) {
        return collected.join(', ').replace(/,\s*,/g, ',').slice(0, 140);
      }
    }
  }

  // 2. Stacked-column fallback: "Date\nVenue\nDuration\nJanuary 9–10, 2027\nCollege...\n24 Hours"
  const stackedIdx = lines.findIndex((l, idx) =>
    /^date\s*:?$/i.test(l) &&
    lines[idx + 1] && /^(?:venue|location)\s*:?$/i.test(lines[idx + 1])
  );
  if (stackedIdx !== -1) {
    const afterLabels = lines.slice(stackedIdx + 2).filter((l) => !FIELD_LABEL_ONLY_RE.test(l));
    // Skip the date line(s) and collect venue lines before duration
    const venueParts = [];
    for (let k = 1; k < afterLabels.length && k <= 4; k += 1) {
      if (DURATION_RE.test(afterLabels[k]) && afterLabels[k].length < 24) break;
      venueParts.push(afterLabels[k]);
    }
    if (venueParts.length > 0) {
      return venueParts.join(', ').slice(0, 140);
    }
  }

  // 3. Inline hint scan
  const parts = text.split(/[|;\n]/).map((p) => p.trim()).filter(Boolean);
  for (const part of parts) {
    if (VENUE_HINT_RE.test(part) && part.length <= 75 && !FIELD_LABEL_ONLY_RE.test(part)) {
      return part.replace(/^(?:at|in|@)\s+/i, '').trim();
    }
  }

  const atMatch = /\b(?:at|@)\s+([A-Z0-9][A-Za-z0-9\s\-./&]{2,48}?(?:hall|room|lab|auditorium|block|campus|meet|zoom|lh[\s-]?\d+))/i.exec(text);
  if (atMatch) return atMatch[1].trim();

  return null;
}

/**
 * Extract explicit duration cue (e.g., "Duration: 24 Hours", "48 hrs") for notes/description.
 */
function extractDurationCue(text) {
  const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^(?:duration)\s*[:\-–]\s*(.+)$/i.exec(lines[i]);
    if (m && m[1].trim()) return `Duration: ${m[1].trim()}`;
    if (/^duration\s*[:\-–]?$/i.test(lines[i]) && lines[i + 1]) {
      return `Duration: ${lines[i + 1].trim()}`;
    }
  }
  const dm = DURATION_RE.exec(text);
  return dm ? `Duration: ${dm[1].trim()}` : null;
}

function cleanTitleText(raw, dateRaw = null, timeRaw = null, venueRaw = null) {
  let title = String(raw || '');
  if (dateRaw) title = title.replace(dateRaw, ' ');
  if (timeRaw) title = title.replace(timeRaw, ' ');
  if (venueRaw && title.toLowerCase().includes(venueRaw.toLowerCase())) {
    title = title.replace(new RegExp(venueRaw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ');
  }

  title = title
    .replace(URL_RE, ' ')
    .replace(/\(\s*\)/g, ' ')
    .replace(/^\s*(?:\d+[.)]|[•\-*–—|]+)\s*/, '')
    .replace(/^(?:subject|event|title)\s*[:\-–]\s*/i, '')
    .replace(/\b(?:date|time|venue|location|duration|slot|register|registration|link|fn|an)\s*[:\-–]?/gi, ' ')
    .replace(/\b(?:mon|tue|wed|thu|fri|sat|sun)(?:day)?\b[,.]?/gi, ' ')
    .replace(/[|]+/g, ' ')
    .replace(/\s*[-–—:,]+\s*$/g, '')
    .replace(/^\s*[-–—:,]+\s*/g, '')
    .replace(/\s+\b(?:on|at|by|from|dated)\s*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (title.length > 90) {
    title = `${title.slice(0, 87).trim()}...`;
  }
  return title;
}

function guessSourceType(rawText, eventCount, explicitHint = null) {
  if (explicitHint && ['poster', 'timetable', 'notice', 'pdf', 'text', 'other'].includes(explicitHint)) {
    return explicitHint;
  }
  if (/timetable|exam\s+schedule|time\s+table|date\s*sheet|lab\s+schedule|\bfn\b.*\ban\b/i.test(rawText) || eventCount >= 3) {
    return 'timetable';
  }
  if (/notice|circular|deadline|submission|last\s+date|mandatory|attention/i.test(rawText)) {
    return 'notice';
  }
  if (/register|workshop|hackathon|seminar|symposium|fest|webinar|speakers?|presents|onwards/i.test(rawText)) {
    return 'poster';
  }
  return 'other';
}

function splitIntoBlocks(cleanedText) {
  return cleanedText
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);
}

/**
 * Parse any plain text (OCR output, PDF extracted text, TXT/MD, or pasted WhatsApp notice)
 * into strict Notice2Cal schema events.
 *
 * @param {string} rawText
 * @param {{
 *   timeZone?: string,
 *   refDate?: string,
 *   numericDateOrder?: 'DMY' | 'MDY',
 *   sourceHint?: 'poster' | 'timetable' | 'notice' | 'pdf' | 'text' | 'other',
 *   originLabel?: string,
 *   isOcr?: boolean
 * }} [options]
 * @returns {{ source_type: string, events: object[], rawText: string }}
 */
export function parseTextToEvents(rawText, options = {}) {
  const timeZone = isValidTimeZone(options.timeZone) ? options.timeZone : DEFAULT_TIMEZONE;
  const refDate = options.refDate || getLocalDateString(timeZone);
  const numericDateOrder = options.numericDateOrder === 'MDY' ? 'MDY' : DEFAULT_DATE_ORDER;
  const originLabel = options.originLabel || 'local parser';
  const isOcr = Boolean(options.isOcr);
  const dateOpts = { refDate, timeZone, numericDateOrder };

  const original = String(rawText || '').replace(/\r\n?/g, '\n');
  let workingText = preCleanNoticeText(original);
  const ocrWarnings = [];

  if (isOcr) {
    ocrWarnings.push(...findOcrDroppedDashWarnings(workingText));
    workingText = normalizeOcrDateNoise(workingText);
  }

  const yearCtx = extractYearContext(workingText, dateOpts);

  const lines = workingText
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 1 && !NOISE_LINE_RE.test(l));

  const globalUrl = extractFirstUrl(workingText);
  const globalDuration = extractDurationCue(workingText);

  // Step 1: Try paragraph-block parsing first (ideal for WhatsApp/Markdown multi-event notices)
  const blocks = splitIntoBlocks(workingText)
    .map((b) => b.split('\n').map((l) => l.trim()).filter((l) => l && !NOISE_LINE_RE.test(l)))
    .filter((b) => b.length > 0);

  const blockEntries = [];
  if (blocks.length >= 2) {
    let runningLineIdx = 0;
    for (const blockLines of blocks) {
      const blockText = blockLines.join('\n');
      const datesInLines = [];
      blockLines.forEach((ln, offset) => {
        if (NOISE_YEAR_LINE_RE.test(ln)) return;
        extractDatesFromSegment(ln, dateOpts, yearCtx, runningLineIdx + offset).forEach((d) =>
          datesInLines.push({ ...d, line: ln })
        );
      });
      if (datesInLines.length === 1) {
        blockEntries.push({ blockLines, blockText, found: datesInLines[0] });
      } else if (datesInLines.length > 1) {
        datesInLines.forEach((d) => blockEntries.push({ blockLines: [d.line], blockText: d.line, found: d }));
      }
      runningLineIdx += blockLines.length;
    }
  }

  if (blockEntries.length >= 2) {
    const events = blockEntries.map(({ blockLines, blockText, found }) => {
      const timeInfo = extractTimeInfo(blockText);
      const venue = extractVenue(blockText);
      const url = extractFirstUrl(blockText) || globalUrl;
      const blockDuration = extractDurationCue(blockText);

      let titleLine = blockLines.find(
        (l) => !/^(?:date|time|venue|location|duration|register|link|fee|fees|contact|note)\s*[:\-–]?$/i.test(l)
          && !/^(?:date|time|venue|location|duration|register|link|fee|fees|contact|note)\s*[:\-–]/i.test(l)
          && l.replace(URL_RE, '').trim().length >= 3
      ) || blockLines[0];

      let title = cleanTitleText(titleLine, found.rawMatch, timeInfo.matchedText, venue);
      if (title.length < 3) {
        title = cleanTitleText(blockText, found.rawMatch, timeInfo.matchedText, venue) || 'Scheduled Event';
      }

      let desc = blockLines.join(' ').replace(/\s+/g, ' ').trim();
      if (blockDuration && !desc.toLowerCase().includes(blockDuration.toLowerCase())) {
        desc = desc ? `${desc} | ${blockDuration}` : blockDuration;
      }
      desc = desc.slice(0, 280);

      const notes = [
        ...ocrWarnings,
        ...timeInfo.notes,
        ...found.notes,
        `Parsed via ${originLabel} — double-check details.`
      ];

      return normalizeEvent({
        id: generateId(),
        title,
        date: found.date,
        endDate: found.endDate || null,
        all_day: timeInfo.all_day,
        start_time: timeInfo.start_time,
        end_time: timeInfo.end_time,
        venue,
        description: desc,
        registration_url: url,
        confidence_note: notes.join(' ')
      }, { refDate, timeZone, numericDateOrder });
    });

    return {
      source_type: guessSourceType(workingText, events.length, options.sourceHint),
      events,
      rawText: original
    };
  }

  // Step 2: Line-by-line parsing (timetables, OCR rows, bullet lists, PDF table rows, email screenshots)
  const lineEntries = [];
  lines.forEach((line, idx) => {
    if (NOISE_YEAR_LINE_RE.test(line)) return;
    const foundList = extractDatesFromSegment(line, dateOpts, yearCtx, idx);
    foundList.forEach((found) => lineEntries.push({ idx, found }));
  });

  if (lineEntries.length >= 2) {
    const datedIdxSet = new Set(lineEntries.map((e) => e.idx));
    const events = lineEntries.map(({ idx, found }) => {
      const line = lines[idx];
      const prevLine = idx > 0 && !datedIdxSet.has(idx - 1) ? lines[idx - 1] : '';
      const nextLine = idx < lines.length - 1 && !datedIdxSet.has(idx + 1) ? lines[idx + 1] : '';

      const timeInfo = extractTimeInfo(line);
      let venue = extractVenue(lines.slice(idx).join('\n')) || extractVenue(workingText);
      if (!venue && nextLine && VENUE_HINT_RE.test(nextLine)) {
        venue = extractVenue(nextLine) || nextLine.slice(0, 70);
      }

      let title = cleanTitleText(line, found.rawMatch, timeInfo.matchedText, venue);
      if (title.length < 3 && prevLine && !FIELD_LABEL_ONLY_RE.test(prevLine)) {
        title = cleanTitleText(prevLine, null, null, null);
      }
      if (title.length < 3 && nextLine && !FIELD_LABEL_ONLY_RE.test(nextLine)) {
        title = cleanTitleText(nextLine, null, null, venue);
      }
      if (!title) title = 'Scheduled Event';

      const lineUrl = extractFirstUrl(line) || globalUrl;
      const notes = [
        ...ocrWarnings,
        ...timeInfo.notes,
        ...found.notes,
        `Parsed via ${originLabel} — double-check details.`
      ];

      const descParts = [line];
      if (nextLine && nextLine !== venue && !VENUE_HINT_RE.test(nextLine) && !FIELD_LABEL_ONLY_RE.test(nextLine)) {
        descParts.push(nextLine);
      }
      if (globalDuration && !descParts.join(' ').toLowerCase().includes(globalDuration.toLowerCase())) {
        descParts.push(globalDuration);
      }

      return normalizeEvent({
        id: generateId(),
        title,
        date: found.date,
        endDate: found.endDate || null,
        all_day: timeInfo.all_day,
        start_time: timeInfo.start_time,
        end_time: timeInfo.end_time,
        venue,
        description: descParts.join(' ').slice(0, 280),
        registration_url: lineUrl,
        confidence_note: notes.join(' ')
      }, { refDate, timeZone, numericDateOrder });
    });

    return {
      source_type: guessSourceType(workingText, events.length, options.sourceHint),
      events,
      rawText: original
    };
  }

  // Step 3: Single dated event OR fallback draft card when zero dates detected
  const firstDateObj = lineEntries[0]?.found || null;
  const timeInfo = extractTimeInfo(workingText);
  const venue = extractVenue(workingText);

  let titleCandidate = '';
  for (const line of lines) {
    if (NOISE_YEAR_LINE_RE.test(line) || FIELD_LABEL_ONLY_RE.test(line)) continue;
    if (URL_RE.test(line) && line.replace(URL_RE, '').trim().length < 4) continue;
    const stripped = cleanTitleText(line, firstDateObj?.rawMatch || null, timeInfo.matchedText, venue);
    if (stripped.length >= 4 && !/^(?:date|time|venue|location|duration|register|contact|fee|fees|link)\s*[:\-–]?/i.test(line)) {
      titleCandidate = stripped;
      break;
    }
  }
  if (!titleCandidate && lines.length > 0) titleCandidate = lines[0].slice(0, 80);
  if (!titleCandidate) titleCandidate = 'Draft Event (Review Extracted Text)';

  const summaryParts = lines.filter((l) => l.length > 2).slice(0, 5);
  if (globalDuration && !summaryParts.join(' ').toLowerCase().includes(globalDuration.toLowerCase())) {
    summaryParts.push(globalDuration);
  }
  const summary = summaryParts.join(' ').slice(0, 280);

  const notes = [...ocrWarnings, ...timeInfo.notes];
  if (firstDateObj?.notes?.length) notes.push(...firstDateObj.notes);
  if (!firstDateObj) {
    notes.push('No date detected — type a date in words or numbers below to fill it in.');
  } else {
    notes.push(`Parsed via ${originLabel} — double-check details.`);
  }

  const singleEvent = normalizeEvent({
    id: generateId(),
    title: titleCandidate,
    date: firstDateObj ? firstDateObj.date : null,
    endDate: firstDateObj?.endDate || null,
    all_day: timeInfo.all_day,
    start_time: timeInfo.start_time,
    end_time: timeInfo.end_time,
    venue,
    description: summary || 'Review the raw extracted text below to fill in details.',
    registration_url: globalUrl,
    confidence_note: notes.join(' ')
  }, { refDate, timeZone, numericDateOrder });

  return {
    source_type: guessSourceType(workingText, firstDateObj ? 1 : 0, options.sourceHint),
    events: [singleEvent],
    rawText: original
  };
}
