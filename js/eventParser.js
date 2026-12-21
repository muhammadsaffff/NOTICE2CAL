/**
 * js/eventParser.js
 * Shared heuristic text-to-events parser used uniformly by:
 * - Local Image OCR output
 * - PDF digital/OCR extracted text
 * - Uploaded .txt / .md / .markdown files
 * - Pasted raw notice text (WhatsApp, Telegram, email announcements)
 */

import {
  DEFAULT_DATE_ORDER,
  DEFAULT_TIMEZONE,
  addMinutesClamped,
  findAllFlexibleDates,
  generateId,
  getLocalDateString,
  isValidTimeZone,
  mapSlotLabel,
  normalizeEvent,
  normalizeTime,
  normalizeUrl,
  parseFlexibleDate
} from './schema.js';

const URL_RE = /\b(?:https?:\/\/[^\s)>,;"']+|www\.[^\s)>,;"']+|(?:forms\.gle|docs\.google\.com|bit\.ly|tinyurl\.com|lu\.ma|unstop\.com|meetup\.com|eventbrite\.com|meet\.google\.com|zoom\.us)\/[^\s)>,;"']+)/gi;

const MARKDOWN_LINK_RE = /\[([^\]]+)\]\((https?:\/\/[^\s)]+|(?:forms\.gle|docs\.google\.com|bit\.ly|tinyurl\.com|lu\.ma|unstop\.com)[^\s)]*)\)/gi;

const VENUE_HINT_RE = /\b(?:venue|location|place|room|hall|lab|laboratory|auditorium|audi|block|seminar\s+hall|lecture\s+hall|lh[\s-]?\d+|online|google\s+meet|zoom|ms\s+teams|teams|campus|ground|stage|library|building|dept\.?|department\s+of)\b/i;

const TIME_TOKEN_PART = '(?:1[0-2]|0?\\d)(?:[:.][0-5]\\d)?\\s*(?:a\\.?m\\.?|p\\.?m\\.?)|(?:[01]?\\d|2[0-3]):[0-5]\\d|noon|midnight';
const TIME_RANGE_RE = new RegExp(`(${TIME_TOKEN_PART})\\s*(?:-|–|—|to|till|until)\\s*(${TIME_TOKEN_PART})`, 'i');
const TIME_ONWARDS_RE = new RegExp(`(${TIME_TOKEN_PART})\\s*(?:onwards?|onward|\\+)`, 'i');
const TIME_SINGLE_RE = new RegExp(`\\b(${TIME_TOKEN_PART})\\b`, 'i');

const NOISE_LINE_RE = /^(?:page\s+\d+|sr\.?\s*no\.?|s\.?\s*no\.?|date\s+time|timetable|exam\s+schedule|notice|circular|all\s+are\s+invited|regards|principal|hod|dean|thanks|thank\s+you|best\s+regards|warm\s+regards|date\s*\|\s*day|---\s*page\s+\d+.*---|[-_=*#•|]{3,})$/i;

const MONTH_TAIL_RE = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DATE_RANGE_TO_RE = new RegExp(
  `\\b(\\d{1,2}(?:st|nd|rd|th)?)\\s*(?:to|–|—|-|through|thru)\\s*(\\d{1,2}(?:st|nd|rd|th)?[\\s,-]+(?:of\\s+)?${MONTH_TAIL_RE}[.,]?(?:[\\s,-]+(?:\\d{4}|['’]?\\d{2}|twenty\\s+[a-z-]+|two\\s+thousand(?:\\s+and)?(?:\\s+[a-z-]+)?))?)\\b`,
  'i'
);
const DATE_PAIR_AMP_RE = new RegExp(
  `\\b(\\d{1,2}(?:st|nd|rd|th)?)\\s*(?:&|and)\\s*(\\d{1,2}(?:st|nd|rd|th)?[\\s,-]+(?:of\\s+)?${MONTH_TAIL_RE}[.,]?(?:[\\s,-]+(?:\\d{4}|['’]?\\d{2}|twenty\\s+[a-z-]+|two\\s+thousand(?:\\s+and)?(?:\\s+[a-z-]+)?))?)\\b`,
  'i'
);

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
 * Extract date(s) from a text line/block, supporting "&" pairs and "to" ranges.
 */
function extractDatesFromSegment(segment, dateOpts) {
  const cleanScan = segment.replace(/[*_~`]/g, ' ');

  // 1. Split simple "&" / "and" day pairs (e.g., "22nd & 23rd Dec 2026")
  const pairMatch = DATE_PAIR_AMP_RE.exec(cleanScan);
  if (pairMatch) {
    const rawFull = pairMatch[0].trim();
    const secondPart = pairMatch[2].trim();
    const tailMatch = new RegExp(`(${MONTH_TAIL_RE}[\\s\\S]*)$`, 'i').exec(secondPart);
    const monthAndYear = tailMatch ? tailMatch[1].trim() : '';
    const firstStr = `${pairMatch[1].trim()} ${monthAndYear}`.trim();

    const p1 = parseFlexibleDate(firstStr, dateOpts);
    const p2 = parseFlexibleDate(secondPart, dateOpts);
    if (p1.date && p2.date && p1.date !== p2.date) {
      return [
        { date: p1.date, notes: [...p1.notes, `Split from date pair "${rawFull}".`], rawMatch: rawFull },
        { date: p2.date, notes: [...p2.notes, `Split from date pair "${rawFull}".`], rawMatch: rawFull }
      ];
    }
  }

  // 2. Simple "to" / "–" ranges (e.g., "22 to 24 December 2026") -> keep start date + note
  const rangeMatch = DATE_RANGE_TO_RE.exec(cleanScan);
  if (rangeMatch) {
    const rawFull = rangeMatch[0].trim();
    const endPart = rangeMatch[2].trim();
    const tailMatch = new RegExp(`(${MONTH_TAIL_RE}[\\s\\S]*)$`, 'i').exec(endPart);
    const monthAndYear = tailMatch ? tailMatch[1].trim() : '';
    const startStr = `${rangeMatch[1].trim()} ${monthAndYear}`.trim();

    const pStart = parseFlexibleDate(startStr, dateOpts);
    if (pStart.date) {
      return [
        {
          date: pStart.date,
          notes: [...pStart.notes, `Date range detected ("${rawFull}"); kept start date — adjust if needed.`],
          rawMatch: rawFull
        }
      ];
    }
  }

  // 3. Universal flexible date finder
  const matches = findAllFlexibleDates(segment, dateOpts);
  return matches.length > 0 ? [matches[0]] : [];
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

function extractVenue(text) {
  const labelMatch = /\b(?:venue|location|place|where)\s*[:\-–]\s*([^|\n;]+)/i.exec(text);
  if (labelMatch && labelMatch[1].trim()) {
    return labelMatch[1].trim().replace(/\s*\(https?:\/\/.*$/i, '').slice(0, 80);
  }

  const parts = text.split(/[|;\n]/).map((p) => p.trim()).filter(Boolean);
  for (const part of parts) {
    if (VENUE_HINT_RE.test(part) && part.length <= 75) {
      return part.replace(/^(?:at|in|@)\s+/i, '').trim();
    }
  }

  const atMatch = /\b(?:at|@)\s+([A-Z0-9][A-Za-z0-9\s\-./&]{2,48}?(?:hall|room|lab|auditorium|block|campus|meet|zoom|lh[\s-]?\d+))/i.exec(text);
  if (atMatch) return atMatch[1].trim();

  return null;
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
    .replace(/\b(?:date|time|venue|location|slot|register|registration|link|fn|an)\s*[:\-–]?/gi, ' ')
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

/**
 * Split cleaned text into paragraph/list blocks so multi-event WhatsApp/Markdown notices
 * keep each event's date, time, venue, and link grouped together.
 */
function splitIntoBlocks(cleanedText) {
  const rawBlocks = cleanedText
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  // If there's only 1 block with multiple lines, check if each line is a timetable/list row
  return rawBlocks;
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
 *   originLabel?: string
 * }} [options]
 * @returns {{ source_type: string, events: object[], rawText: string }}
 */
export function parseTextToEvents(rawText, options = {}) {
  const timeZone = isValidTimeZone(options.timeZone) ? options.timeZone : DEFAULT_TIMEZONE;
  const refDate = options.refDate || getLocalDateString(timeZone);
  const numericDateOrder = options.numericDateOrder === 'MDY' ? 'MDY' : DEFAULT_DATE_ORDER;
  const originLabel = options.originLabel || 'local parser';
  const dateOpts = { refDate, timeZone, numericDateOrder };

  const original = String(rawText || '').replace(/\r\n?/g, '\n');
  const cleaned = preCleanNoticeText(original);
  const lines = cleaned
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 1 && !NOISE_LINE_RE.test(l));

  const globalUrl = extractFirstUrl(cleaned);

  // Step 1: Try paragraph-block parsing first (ideal for WhatsApp/Markdown multi-event notices)
  const blocks = splitIntoBlocks(cleaned)
    .map((b) => b.split('\n').map((l) => l.trim()).filter((l) => l && !NOISE_LINE_RE.test(l)))
    .filter((b) => b.length > 0);

  const blockEntries = [];
  if (blocks.length >= 2) {
    for (const blockLines of blocks) {
      const blockText = blockLines.join('\n');
      const datesInLines = [];
      blockLines.forEach((ln) => {
        extractDatesFromSegment(ln, dateOpts).forEach((d) => datesInLines.push({ ...d, line: ln }));
      });
      if (datesInLines.length === 1) {
        blockEntries.push({ blockLines, blockText, found: datesInLines[0] });
      } else if (datesInLines.length > 1) {
        // Block itself holds multiple distinct dated rows (e.g., exam timetable inside one paragraph)
        datesInLines.forEach((d) => blockEntries.push({ blockLines: [d.line], blockText: d.line, found: d }));
      }
    }
  }

  if (blockEntries.length >= 2) {
    const events = blockEntries.map(({ blockLines, blockText, found }) => {
      const timeInfo = extractTimeInfo(blockText);
      const venue = extractVenue(blockText);
      const url = extractFirstUrl(blockText) || globalUrl;

      // Pick best title line (prefer first non-metadata line or subject line)
      let titleLine = blockLines.find(
        (l) => !/^(?:date|time|venue|location|register|link|fee|fees|contact|note)\s*[:\-–]/i.test(l)
          && l.replace(URL_RE, '').trim().length >= 3
      ) || blockLines[0];

      let title = cleanTitleText(titleLine, found.rawMatch, timeInfo.matchedText, venue);
      if (title.length < 3) {
        title = cleanTitleText(blockText, found.rawMatch, timeInfo.matchedText, venue) || 'Scheduled Event';
      }

      const desc = blockLines.join(' ').replace(/\s+/g, ' ').trim().slice(0, 280);
      const notes = [...timeInfo.notes, ...found.notes, `Parsed via ${originLabel} — double-check details.`];

      return normalizeEvent({
        id: generateId(),
        title,
        date: found.date,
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
      source_type: guessSourceType(cleaned, events.length, options.sourceHint),
      events,
      rawText: original
    };
  }

  // Step 2: Line-by-line parsing (ideal for timetables, OCR rows, bullet lists, PDF table rows)
  const lineEntries = [];
  lines.forEach((line, idx) => {
    const foundList = extractDatesFromSegment(line, dateOpts);
    foundList.forEach((found) => lineEntries.push({ idx, found }));
  });

  if (lineEntries.length >= 2) {
    const datedIdxSet = new Set(lineEntries.map((e) => e.idx));
    const events = lineEntries.map(({ idx, found }) => {
      const line = lines[idx];
      const prevLine = idx > 0 && !datedIdxSet.has(idx - 1) ? lines[idx - 1] : '';
      const nextLine = idx < lines.length - 1 && !datedIdxSet.has(idx + 1) ? lines[idx + 1] : '';

      const timeInfo = extractTimeInfo(line);
      let venue = extractVenue(line);
      if (!venue && nextLine && VENUE_HINT_RE.test(nextLine)) {
        venue = extractVenue(nextLine) || nextLine.slice(0, 70);
      }

      let title = cleanTitleText(line, found.rawMatch, timeInfo.matchedText, venue);
      if (title.length < 3 && prevLine) title = cleanTitleText(prevLine, null, null, null);
      if (title.length < 3 && nextLine) title = cleanTitleText(nextLine, null, null, venue);
      if (!title) title = 'Scheduled Event';

      const lineUrl = extractFirstUrl(line) || globalUrl;
      const notes = [...timeInfo.notes, ...found.notes, `Parsed via ${originLabel} — double-check details.`];

      const descParts = [line];
      if (nextLine && nextLine !== venue && !VENUE_HINT_RE.test(nextLine)) {
        descParts.push(nextLine);
      }

      return normalizeEvent({
        id: generateId(),
        title,
        date: found.date,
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
      source_type: guessSourceType(cleaned, events.length, options.sourceHint),
      events,
      rawText: original
    };
  }

  // Step 3: Single dated event OR fallback draft card when zero dates detected
  const firstDateObj = lineEntries[0]?.found || null;
  const timeInfo = extractTimeInfo(cleaned);
  const venue = extractVenue(cleaned);

  let titleCandidate = '';
  for (const line of lines) {
    if (URL_RE.test(line) && line.replace(URL_RE, '').trim().length < 4) continue;
    const stripped = cleanTitleText(line, firstDateObj?.rawMatch || null, timeInfo.matchedText, venue);
    if (stripped.length >= 4 && !/^(?:date|time|venue|location|register|contact|fee|fees|link)\s*[:\-–]?/i.test(line)) {
      titleCandidate = stripped;
      break;
    }
  }
  if (!titleCandidate && lines.length > 0) titleCandidate = lines[0].slice(0, 80);
  if (!titleCandidate) titleCandidate = 'Draft Event (Review Extracted Text)';

  const summary = lines.filter((l) => l.length > 2).slice(0, 5).join(' ').slice(0, 280);
  const notes = [...timeInfo.notes];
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
    all_day: timeInfo.all_day,
    start_time: timeInfo.start_time,
    end_time: timeInfo.end_time,
    venue,
    description: summary || 'Review the raw extracted text below to fill in details.',
    registration_url: globalUrl,
    confidence_note: notes.join(' ')
  }, { refDate, timeZone, numericDateOrder });

  return {
    source_type: guessSourceType(cleaned, firstDateObj ? 1 : 0, options.sourceHint),
    events: [singleEvent],
    rawText: original
  };
}
