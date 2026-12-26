/**
 * js/schema.js
 * Shared JSON normalization, validation, Universal Flexible Date Parser, and safe date helpers.
 * Pure, zero-dependency ES module.
 */

export const DEFAULT_TIMEZONE = 'Asia/Kolkata';
export const DEFAULT_DATE_ORDER = 'DMY';

export const ALLOWED_SOURCE_TYPES = Object.freeze(['poster', 'timetable', 'notice', 'pdf', 'text', 'other']);
export const ALLOWED_DATE_ORDERS = Object.freeze(['DMY', 'MDY']);

export const SUPPORTED_TIMEZONES = Object.freeze([
  { value: 'Asia/Kolkata', label: 'Asia/Kolkata (IST, UTC+05:30)' },
  { value: 'UTC', label: 'UTC (Coordinated Universal Time)' },
  { value: 'America/New_York', label: 'America/New_York (ET)' },
  { value: 'Europe/London', label: 'Europe/London (GMT/BST)' },
  { value: 'Asia/Dubai', label: 'Asia/Dubai (GST, UTC+04:00)' },
  { value: 'Asia/Singapore', label: 'Asia/Singapore (SGT, UTC+08:00)' }
]);

const MONTH_MAP = Object.freeze({
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12
});

// Careful OCR month-name typo tolerance — applied ONLY inside date parsing contexts
const OCR_MONTH_FIXES = Object.freeze({
  '0ct': 'oct',
  '0ctober': 'october',
  januray: 'january',
  janurary: 'january',
  feburary: 'february',
  febuary: 'february',
  febraury: 'february',
  rnarch: 'march',
  apri1: 'april',
  apriI: 'april',
  ju1y: 'july',
  septembar: 'september',
  septernber: 'september',
  octobar: 'october',
  novernber: 'november',
  novarnber: 'november',
  decernber: 'december',
  decembar: 'december',
  decenber: 'december'
});

const WEEKDAY_MAP = Object.freeze({
  sun: 0, sunday: 0,
  mon: 1, monday: 1,
  tue: 2, tues: 2, tuesday: 2,
  wed: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5,
  sat: 6, saturday: 6
});

const WEEKDAY_NAMES = Object.freeze([
  'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'
]);

const ONES_WORDS = Object.freeze({
  zero: 0, oh: 0, o: 0,
  one: 1, first: 1,
  two: 2, second: 2,
  three: 3, third: 3,
  four: 4, fourth: 4,
  five: 5, fifth: 5,
  six: 6, sixth: 6,
  seven: 7, seventh: 7,
  eight: 8, eighth: 8,
  nine: 9, ninth: 9,
  ten: 10, tenth: 10,
  eleven: 11, eleventh: 11,
  twelve: 12, twelfth: 12,
  thirteen: 13, thirteenth: 13,
  fourteen: 14, fourteenth: 14,
  fifteen: 15, fifteenth: 15,
  sixteen: 16, sixteenth: 16,
  seventeen: 17, seventeenth: 17,
  eighteen: 18, eighteenth: 18,
  nineteen: 19, nineteenth: 19
});

const TENS_WORDS = Object.freeze({
  twenty: 20, twentieth: 20,
  thirty: 30, thirtieth: 30,
  forty: 40, fortieth: 40,
  fifty: 50, fiftieth: 50,
  sixty: 60, sixtieth: 60,
  seventy: 70, seventieth: 70,
  eighty: 80, eightieth: 80,
  ninety: 90, ninetieth: 90
});

// Reusable regex building blocks for Universal Flexible Date Parsing
const UNITS_1_TO_9 = '(?:one|first|two|second|three|third|four|fourth|five|fifth|six|sixth|seven|seventh|eight|eighth|nine|ninth)';
const UNITS_1_TO_12_WORDS = '(?:twelve|twelfth|eleven|eleventh|ten|tenth|nine|ninth|eight|eighth|seven|seventh|six|sixth|five|fifth|four|fourth|three|third|two|second|one|first)';
const TEENS_10_TO_19 = '(?:ten|tenth|eleven|eleventh|twelve|twelfth|thirteen|thirteenth|fourteen|fourteenth|fifteen|fifteenth|sixteen|sixteenth|seventeen|seventeenth|eighteen|eighteenth|nineteen|nineteenth)';
const TENS_20_TO_90 = '(?:twenty|twentieth|thirty|thirtieth|forty|fortieth|fifty|fiftieth|sixty|sixtieth|seventy|seventieth|eighty|eightieth|ninety|ninetieth)';
const TWO_DIGIT_WORDS = `(?:(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[\\s-]+${UNITS_1_TO_9})?|${TENS_20_TO_90}|${TEENS_10_TO_19}|${UNITS_1_TO_9})`;

const DAY_WORD_ONLY = `(?:thirty[\\s-]+(?:second|two|first|one)|thirtieth|thirty|twenty[\\s-]+${UNITS_1_TO_9}|twentieth|twenty|${TEENS_10_TO_19}|${UNITS_1_TO_9})`;
const DAY_NUM_ORD = '(?:\\d{1,2}(?:\\s*(?:st|nd|rd|th))?)';
export const DAY_TOKEN_RE_PART = `(?:${DAY_NUM_ORD}|${DAY_WORD_ONLY})`;

export const MONTH_WORD_RE_PART = '(?:jan(?:uary|uray|urary)?|feb(?:ruary|urary|uary|raury)?|mar(?:ch)?|rnarch|apr(?:il|i1|iI)?|may|jun(?:e)?|jul(?:y)?|ju1y|aug(?:ust)?|sep(?:t|tember|tembar|ternber)?|oct(?:ober|obar)?|0ct(?:ober)?|nov(?:ember|ernber|arnber)?|dec(?:ember|ernber|embar|enber)?)';
const MONTH_NUM_OR_WORD_PART = `(?:\\d{1,2}|[lI]\\d|O\\d|${UNITS_1_TO_12_WORDS}|${MONTH_WORD_RE_PART})`;

const YEAR_TWO_DIGIT_APOSTROPHE = "(?:['’]\\d{2})";
const YEAR_WORDS_FULL = `(?:two\\s+thousand(?:\\s+and)?(?:\\s+(?:${TWO_DIGIT_WORDS}|\\d{1,2}))?)`;
const YEAR_WORDS_PAIR = `(?:(?:nineteen|twenty|19|20)\\s+(?:hundred|${TWO_DIGIT_WORDS}|(?:oh|o|zero)[\\s-]+${UNITS_1_TO_9}))`;
const YEAR_WORDS_ONLY = `(?:${YEAR_WORDS_FULL}|${YEAR_WORDS_PAIR})`;
const YEAR_NUM_4 = '(?:19|20|21)\\d{2}';
const YEAR_NUM_2 = '\\d{2}';

export const YEAR_EXPLICIT_RE_PART = `(?:${YEAR_WORDS_ONLY}|${YEAR_NUM_4}|${YEAR_TWO_DIGIT_APOSTROPHE})`;
export const YEAR_TOKEN_RE_PART = `(?:${YEAR_EXPLICIT_RE_PART}|${YEAR_NUM_2})`;

const WEEKDAY_TOKEN_PART = '(?:sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)';

/**
 * Generate a unique client-side ID for an event.
 * @returns {string}
 */
export function generateId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `evt-${ts}-${rand}`;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * Return today's local date string (YYYY-MM-DD) in the given IANA timezone.
 * Uses Intl.DateTimeFormat('en-CA', { timeZone }) — never toISOString() — so
 * timezones ahead of UTC (like Asia/Kolkata between 00:00 and 05:30) stay accurate.
 *
 * @param {string} [timeZone=DEFAULT_TIMEZONE]
 * @param {Date} [now=new Date()]
 * @returns {string} YYYY-MM-DD
 */
export function getLocalDateString(timeZone = DEFAULT_TIMEZONE, now = new Date()) {
  const safeTz = isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIMEZONE;
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });

  if (typeof formatter.formatToParts === 'function') {
    const parts = formatter.formatToParts(now);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) {
      return `${y}-${m}-${d}`;
    }
  }

  return formatter.format(now);
}

/**
 * Validate whether an IANA timezone identifier is supported by the runtime.
 * @param {string} tz
 * @returns {boolean}
 */
export function isValidTimeZone(tz) {
  if (typeof tz !== 'string' || !tz.trim()) return false;
  try {
    Intl.DateTimeFormat('en-CA', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * Parse YYYY-MM-DD into numeric parts, validating real Gregorian calendar date.
 * @param {string} dateStr
 * @returns {{ year: number, month: number, day: number } | null}
 */
export function parseDateParts(dateStr) {
  if (typeof dateStr !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }

  return { year, month, day };
}

/**
 * Check whether a string is a valid real calendar date in YYYY-MM-DD format.
 * @param {string | null | undefined} dateStr
 * @returns {boolean}
 */
export function isValidDateString(dateStr) {
  return parseDateParts(dateStr) !== null;
}

/**
 * Add an integer number of calendar days using pure UTC arithmetic.
 * @param {string} dateStr YYYY-MM-DD
 * @param {number} daysToAdd
 * @returns {string | null} YYYY-MM-DD
 */
export function addDaysToDateString(dateStr, daysToAdd) {
  const parts = parseDateParts(dateStr);
  if (!parts) return null;

  const dt = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + daysToAdd));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

/**
 * Check whether a string is a valid 24-hour HH:MM time.
 * @param {string | null | undefined} timeStr
 * @returns {boolean}
 */
export function isValidTimeString(timeStr) {
  if (typeof timeStr !== 'string') return false;
  const match = /^(\d{2}):(\d{2})$/.exec(timeStr.trim());
  if (!match) return false;
  const h = Number(match[1]);
  const m = Number(match[2]);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

export function timeToMinutes(timeStr) {
  if (!isValidTimeString(timeStr)) return null;
  const [h, m] = timeStr.split(':').map(Number);
  return h * 60 + m;
}

export function minutesToTime(minutes) {
  if (minutes >= 24 * 60) {
    return { time: '23:59', clamped: true };
  }
  const safe = Math.max(0, Math.floor(minutes));
  return { time: `${pad2(Math.floor(safe / 60))}:${pad2(safe % 60)}`, clamped: false };
}

export function addMinutesClamped(startTime, deltaMinutes = 60) {
  const start = timeToMinutes(startTime);
  if (start === null) return { time: null, clamped: false };
  return minutesToTime(start + deltaMinutes);
}

function buildValidatedDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function inferNextUpcomingYear(month, day, refDateStr) {
  const ref = parseDateParts(refDateStr);
  if (!ref) return null;

  for (let offset = 0; offset <= 8; offset += 1) {
    const candidate = buildValidatedDate(ref.year + offset, month, day);
    if (candidate && candidate >= refDateStr) {
      return candidate;
    }
  }
  return null;
}

/**
 * Pivot a 2-digit year safely: 00–69 -> 2000–2069, 70–99 -> 1970–1999.
 * @param {number} y
 * @returns {number}
 */
function pivotTwoDigitYear(y) {
  return y >= 70 ? 1900 + y : 2000 + y;
}

/* ============================================================================
 * Universal Flexible Date Parser
 * ========================================================================== */

/**
 * Parse a 0..99 integer from digits or English cardinal/ordinal words.
 * @param {string} raw
 * @returns {number | null}
 */
function parseSmallNumberWords(raw) {
  const clean = String(raw || '').toLowerCase().replace(/[-–—]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return null;

  if (/^\d+$/.test(clean)) {
    return Number(clean);
  }
  if (Object.prototype.hasOwnProperty.call(ONES_WORDS, clean)) {
    return ONES_WORDS[clean];
  }
  if (Object.prototype.hasOwnProperty.call(TENS_WORDS, clean)) {
    return TENS_WORDS[clean];
  }

  const parts = clean.split(' ');
  if (parts.length === 2) {
    const tens = TENS_WORDS[parts[0]];
    const ones = ONES_WORDS[parts[1]];
    if (tens !== undefined && ones !== undefined && ones >= 1 && ones <= 9) {
      return tens + ones;
    }
    if ((parts[0] === 'oh' || parts[0] === 'o' || parts[0] === 'zero') && ones !== undefined && ones >= 1 && ones <= 9) {
      return ones;
    }
  }
  return null;
}

/**
 * Fix common OCR lookalike characters ONLY inside explicit numeric tokens.
 * e.g. "l2" -> "12", "I5" -> "15", "O6" -> "06".
 * @param {string} raw
 * @returns {string}
 */
function fixNumericOcrToken(raw) {
  return String(raw || '')
    .replace(/^[lI](?=\d$)/, '1')
    .replace(/(?<=^\d)[lI]$/, '1')
    .replace(/^O(?=\d$)/, '0')
    .replace(/(?<=^\d)O$/, '0');
}

/**
 * Parse a day token (numeric, numeric ordinal with tolerant space, or cardinal/ordinal words).
 * @param {string} raw
 * @param {boolean} [allowOcrFix=false]
 * @returns {{ value: number, fromWords: boolean } | null}
 */
export function parseDayToken(raw, allowOcrFix = false) {
  let clean = String(raw || '').toLowerCase().trim();
  if (!clean) return null;

  // Strip numeric ordinal suffix with optional space ("22 nd" -> "22")
  clean = clean.replace(/^([0-9lIO]{1,2})\s*(?:st|nd|rd|th)$/i, '$1');
  if (allowOcrFix && /^[0-9lIO]{1,2}$/.test(clean)) {
    clean = fixNumericOcrToken(clean);
  }

  if (/^\d{1,2}$/.test(clean)) {
    const n = Number(clean);
    return n >= 1 && n <= 31 ? { value: n, fromWords: false } : null;
  }

  const num = parseSmallNumberWords(clean);
  if (num !== null && num >= 1 && num <= 31) {
    return { value: num, fromWords: true };
  }
  return null;
}

/**
 * Parse a month name (with careful OCR typo tolerance), number, or word number (1..12).
 * @param {string} raw
 * @param {{ allowNumeric?: boolean, allowWordNumber?: boolean, allowOcrFix?: boolean }} [opts]
 * @returns {{ value: number, isWordMonth: boolean, fromWords: boolean, ocrFixed: boolean } | null}
 */
export function parseMonthToken(raw, opts = {}) {
  const { allowNumeric = false, allowWordNumber = false, allowOcrFix = true } = opts;
  let clean = String(raw || '').toLowerCase().replace(/[.,]+$/g, '').trim();
  if (!clean) return null;

  if (Object.prototype.hasOwnProperty.call(MONTH_MAP, clean)) {
    return { value: MONTH_MAP[clean], isWordMonth: true, fromWords: false, ocrFixed: false };
  }

  if (allowOcrFix && Object.prototype.hasOwnProperty.call(OCR_MONTH_FIXES, clean)) {
    const fixed = OCR_MONTH_FIXES[clean];
    return { value: MONTH_MAP[fixed], isWordMonth: true, fromWords: false, ocrFixed: true };
  }

  if (allowWordNumber) {
    const numWord = parseSmallNumberWords(clean);
    if (numWord !== null && numWord >= 1 && numWord <= 12 && !/^\d+$/.test(clean)) {
      return { value: numWord, isWordMonth: false, fromWords: true, ocrFixed: false };
    }
  }

  if (allowNumeric) {
    const numericToken = allowOcrFix ? fixNumericOcrToken(clean) : clean;
    if (/^\d{1,2}$/.test(numericToken)) {
      const n = Number(numericToken);
      if (n >= 1 && n <= 12) {
        return {
          value: n,
          isWordMonth: false,
          fromWords: false,
          ocrFixed: numericToken !== clean
        };
      }
    }
  }

  return null;
}

/**
 * Parse a year token from 4-digit, 2-digit/'26, full spoken, century-pair spoken, or mixed numeric+word.
 * @param {string} raw
 * @returns {{ value: number, fromWords: boolean, twoDigit: boolean } | null}
 */
export function parseYearToken(raw) {
  let clean = String(raw || '').toLowerCase().trim();
  if (!clean) return null;

  // Apostrophe 2-digit year e.g. '26 or ’26
  const apostMatch = /^['’](\d{2})$/.exec(clean);
  if (apostMatch) {
    return { value: pivotTwoDigitYear(Number(apostMatch[1])), fromWords: false, twoDigit: true };
  }

  clean = clean.replace(/[-–—]/g, ' ').replace(/\s+/g, ' ').trim();

  if (/^\d{4}$/.test(clean)) {
    const y = Number(clean);
    return y >= 1900 && y <= 2100 ? { value: y, fromWords: false, twoDigit: false } : null;
  }

  if (/^\d{2}$/.test(clean)) {
    return { value: pivotTwoDigitYear(Number(clean)), fromWords: false, twoDigit: true };
  }

  // "two thousand [and] [twenty six | 26 | five]"
  let match = /^two thousand(?: and)?(?: (.+))?$/.exec(clean);
  if (match) {
    if (!match[1]) {
      return { value: 2000, fromWords: true, twoDigit: false };
    }
    const tail = parseSmallNumberWords(match[1]);
    if (tail !== null && tail >= 0 && tail <= 99) {
      return { value: 2000 + tail, fromWords: true, twoDigit: false };
    }
    return null;
  }

  // "twenty twenty six" / "20 twenty six" / "twenty oh five" / "nineteen ninety nine" / "twenty hundred"
  match = /^(nineteen|twenty|19|20) (.+)$/.exec(clean);
  if (match) {
    const century = (match[1] === 'twenty' || match[1] === '20') ? 2000 : 1900;
    if (match[2] === 'hundred') {
      return { value: century, fromWords: true, twoDigit: false };
    }
    const tail = parseSmallNumberWords(match[2]);
    if (tail !== null && tail >= 0 && tail <= 99) {
      return { value: century + tail, fromWords: true, twoDigit: false };
    }
  }

  return null;
}

/**
 * Compute UTC weekday index (0=Sun..6=Sat) for a valid YYYY-MM-DD string.
 * @param {string} dateStr
 * @returns {number | null}
 */
function getWeekdayForDate(dateStr) {
  const p = parseDateParts(dateStr);
  if (!p) return null;
  return new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
}

/**
 * Normalize filler/punctuation inside a candidate date string.
 * @param {string} str
 * @returns {string}
 */
function cleanDateInput(str) {
  return String(str || '')
    .replace(/\u2019/g, "'")
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[*_~`]+/g, '')
    .replace(/\bdated\b[:\s]*/gi, ' ')
    .replace(/\bday\s+of\b/gi, ' of ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strip optional leading/trailing weekday from a date expression and return its index (0..6).
 * @param {string} str
 * @returns {{ cleaned: string, weekday: number | null, weekdayRaw: string | null }}
 */
function stripSurroundingWeekday(str) {
  let cleaned = str.trim();
  let weekday = null;
  let weekdayRaw = null;

  const leadRe = new RegExp(`^(${WEEKDAY_TOKEN_PART})[.,]?\\s+`, 'i');
  const lead = leadRe.exec(cleaned);
  if (lead) {
    weekdayRaw = lead[1];
    weekday = WEEKDAY_MAP[lead[1].toLowerCase()];
    cleaned = cleaned.slice(lead[0].length).trim();
  } else {
    const trailRe = new RegExp(`[\\s,()]+(${WEEKDAY_TOKEN_PART})[.)]*$`, 'i');
    const trail = trailRe.exec(cleaned);
    if (trail) {
      weekdayRaw = trail[1];
      weekday = WEEKDAY_MAP[trail[1].toLowerCase()];
      cleaned = cleaned.slice(0, trail.index).trim();
    }
  }

  return { cleaned, weekday, weekdayRaw };
}

/**
 * Build final result with validation, weekday check, and clear notes.
 */
function finalizeFlexibleResult({
  day,
  month,
  yearObj,
  rawMatch,
  refDateStr,
  fallbackYear = null,
  numericOrder,
  ambiguousNumeric = false,
  fromWordsOrMixed = false,
  ocrFixed = false,
  printedWeekday = null,
  printedWeekdayRaw = null
}) {
  const notes = [];
  let year;

  if (yearObj) {
    year = yearObj.value;
    if (yearObj.twoDigit) {
      notes.push(`Expanded 2-digit year in "${rawMatch}" to ${year} — please confirm.`);
    }
  } else if (Number.isInteger(fallbackYear) && fallbackYear >= 1900 && fallbackYear <= 2100) {
    year = fallbackYear;
    const validFallback = buildValidatedDate(year, month, day);
    if (!validFallback) {
      return {
        date: null,
        notes: [`Invalid calendar date "${rawMatch}" rejected — please verify.`],
        rawMatch
      };
    }
    notes.push(`Year missing in "${rawMatch}"; inferred ${year} from notice context.`);
  } else {
    const inferred = inferNextUpcomingYear(month, day, refDateStr);
    if (!inferred) {
      return {
        date: null,
        notes: [`Invalid calendar date "${rawMatch}" rejected — please verify.`],
        rawMatch
      };
    }
    year = Number(inferred.slice(0, 4));
    notes.push(`Year missing in "${rawMatch}"; inferred next occurrence (${inferred}).`);
  }

  const valid = buildValidatedDate(year, month, day);
  if (!valid) {
    return {
      date: null,
      notes: [`Invalid calendar date "${rawMatch}" rejected — please verify.`],
      rawMatch
    };
  }

  if (fromWordsOrMixed) {
    notes.unshift(`Parsed flexible date "${rawMatch}" → ${valid} — please confirm.`);
  }
  if (ocrFixed) {
    notes.push(`Corrected OCR character typo inside "${rawMatch}" — please verify.`);
  }
  if (ambiguousNumeric) {
    notes.push(`Numeric date "${rawMatch}" is ambiguous; parsed as ${numericOrder} (${valid}).`);
  }
  if (printedWeekday !== null) {
    const actualDow = getWeekdayForDate(valid);
    if (actualDow !== null && actualDow !== printedWeekday) {
      notes.push(
        `Weekday mismatch: notice says "${printedWeekdayRaw}", but ${valid} is a ${WEEKDAY_NAMES[actualDow]}.`
      );
    }
  }

  return { date: valid, notes, rawMatch };
}

/**
 * Strip leading/trailing filler words ("the", "on") and punctuation inside a single date candidate.
 */
function stripEdgeFillers(s) {
  return s
    .replace(/^(?:on|the)\s+/i, '')
    .replace(/[.,;:\s]+$/g, '')
    .replace(/^[.,;:\s]+/g, '')
    .trim();
}

// Explicit regexes for parseFlexibleDate (anchored on full cleaned candidate string)
const RE_ISO_STRICT = /^(\d{4})-(\d{2})-(\d{2})$/;
const RE_YMD_NUMERIC = /^(\d{4})[\s/.-]+([0-9lIO]{1,2})[\s/.-]+([0-9lIO]{1,2})$/;
const RE_NUMERIC_TRIPLET = new RegExp(
  `^(${DAY_TOKEN_RE_PART})\\s*(?:[/.\\-]|\\s+of\\s+)\\s*(${MONTH_NUM_OR_WORD_PART})\\s*(?:[/.\\-,\\s]+)\\s*(${YEAR_TOKEN_RE_PART})$`,
  'i'
);
const RE_DMY_MONTH_WORD = new RegExp(
  `^(?:the\\s+)?(${DAY_TOKEN_RE_PART})(?:[\\s,-]+(?:of\\s+)?)(${MONTH_WORD_RE_PART})[.,]?(?:[\\s,-]+(${YEAR_EXPLICIT_RE_PART}))?$`,
  'i'
);
const RE_MDY_MONTH_WORD = new RegExp(
  `^(${MONTH_WORD_RE_PART})[.,]?[\\s-]+(?:the\\s+)?(${DAY_TOKEN_RE_PART})(?:[\\s,-]+(${YEAR_EXPLICIT_RE_PART}))?$`,
  'i'
);
const RE_YMD_MONTH_WORD = new RegExp(
  `^(${YEAR_WORDS_ONLY}|${YEAR_NUM_4})[\\s,.-]+(${MONTH_WORD_RE_PART})[.,]?[\\s-]+(?:the\\s+)?(${DAY_TOKEN_RE_PART})$`,
  'i'
);
const RE_YDM_MONTH_WORD = new RegExp(
  `^(${YEAR_WORDS_ONLY}|${YEAR_NUM_4})[\\s,.-]+(?:the\\s+)?(${DAY_TOKEN_RE_PART})[\\s,-]+(?:of\\s+)?(${MONTH_WORD_RE_PART})[.,]?$`,
  'i'
);
const RE_DM_NUMERIC_NO_YEAR = /^([0-9lIO]{1,2})\s*[-/]\s*([0-9lIO]{1,2})$/;

/**
 * Universal Flexible Date Parser.
 * Accepts pure digits, pure English words, ordinal words, spoken years,
 * relative expressions, and ANY mixed combination of words and numerals.
 *
 * @param {string | null | undefined} input
 * @param {{
 *   refDate?: string,
 *   timeZone?: string,
 *   numericDateOrder?: 'DMY' | 'MDY'
 * }} [options]
 * @returns {{ date: string | null, notes: string[], rawMatch: string | null }}
 */
export function parseFlexibleDate(input, options = {}) {
  if (input === null || input === undefined) {
    return { date: null, notes: [], rawMatch: null };
  }

  const original = String(input).trim();
  if (!original || /^(?:null|none|tbd|n\/a)$/i.test(original)) {
    return { date: null, notes: [], rawMatch: null };
  }

  const timeZone = isValidTimeZone(options.timeZone) ? options.timeZone : DEFAULT_TIMEZONE;
  const refDateStr = isValidDateString(options.refDate)
    ? options.refDate
    : getLocalDateString(timeZone);
  const numericOrder = ALLOWED_DATE_ORDERS.includes(options.numericDateOrder)
    ? options.numericDateOrder
    : DEFAULT_DATE_ORDER;
  const rawFallbackYear = Number(options.fallbackYear);
  const fallbackYear = Number.isInteger(rawFallbackYear) && rawFallbackYear >= 1900 && rawFallbackYear <= 2100
    ? rawFallbackYear
    : null;

  // 1. Strict YYYY-MM-DD fast path
  if (RE_ISO_STRICT.test(original)) {
    if (isValidDateString(original)) {
      return { date: original, notes: [], rawMatch: original };
    }
    return {
      date: null,
      notes: [`Invalid calendar date "${original}" rejected — please verify.`],
      rawMatch: original
    };
  }

  const prepped = cleanDateInput(original);
  const lowerSimple = prepped.toLowerCase().replace(/[.,!]/g, '').replace(/^(?:on|the)\s+/, '').trim();

  // 2. Relative keywords
  if (lowerSimple === 'today' || lowerSimple === 'tonight') {
    return { date: refDateStr, notes: [`Resolved "${original}" relative to ${refDateStr}.`], rawMatch: original };
  }
  if (lowerSimple === 'tomorrow' || lowerSimple === 'tmr' || lowerSimple === 'tmrw') {
    return {
      date: addDaysToDateString(refDateStr, 1),
      notes: [`Resolved "${original}" relative to ${refDateStr}.`],
      rawMatch: original
    };
  }
  if (lowerSimple === 'day after tomorrow') {
    return {
      date: addDaysToDateString(refDateStr, 2),
      notes: [`Resolved "${original}" relative to ${refDateStr}.`],
      rawMatch: original
    };
  }

  // 3. Relative weekdays: "this Friday", "next Monday", "coming Wednesday", "on Tuesday", "Friday"
  const relDayMatch = new RegExp(`^(?:(this|next|coming|on)\\s+)?(${WEEKDAY_TOKEN_PART})$`, 'i').exec(lowerSimple);
  if (relDayMatch) {
    const qualifier = (relDayMatch[1] || '').toLowerCase();
    const targetDow = WEEKDAY_MAP[relDayMatch[2].toLowerCase()];
    const refParts = parseDateParts(refDateStr);
    if (refParts && targetDow !== undefined) {
      const refDow = new Date(Date.UTC(refParts.year, refParts.month - 1, refParts.day)).getUTCDay();
      let delta = (targetDow - refDow + 7) % 7;
      if (qualifier === 'next' && delta === 0) delta = 7;
      else if (qualifier === 'next' && delta <= 2) delta += 7;
      const resolved = addDaysToDateString(refDateStr, delta);
      return {
        date: resolved,
        notes: [`Resolved relative day "${original}" from ${refDateStr}.`],
        rawMatch: original
      };
    }
  }

  // 4. Strip optional leading/trailing weekday name (verify mismatch later)
  const { cleaned: withoutDow, weekday: printedWeekday, weekdayRaw: printedWeekdayRaw } = stripSurroundingWeekday(prepped);
  const candidate = stripEdgeFillers(withoutDow);
  if (!candidate) {
    return { date: null, notes: [`Could not parse date "${original}".`], rawMatch: original };
  }

  // 5. Year-Month-Day with unambiguous word month (e.g., "2026 December twenty-second", "twenty twenty-six, Dec 22")
  let m = RE_YMD_MONTH_WORD.exec(candidate);
  if (m) {
    const yearObj = parseYearToken(m[1]);
    const monthObj = parseMonthToken(m[2], { allowOcrFix: true });
    const dayObj = parseDayToken(m[3], false);
    if (yearObj && monthObj && dayObj) {
      return finalizeFlexibleResult({
        day: dayObj.value,
        month: monthObj.value,
        yearObj,
        rawMatch: original,
        refDateStr,
        numericOrder,
        fromWordsOrMixed: yearObj.fromWords || dayObj.fromWords,
        ocrFixed: monthObj.ocrFixed,
        printedWeekday,
        printedWeekdayRaw
      });
    }
    return { date: null, notes: [`Invalid calendar date "${original}" rejected — please verify.`], rawMatch: original };
  }

  // 6. Year-Day-Month with unambiguous word month (e.g., "2026 22 December")
  m = RE_YDM_MONTH_WORD.exec(candidate);
  if (m) {
    const yearObj = parseYearToken(m[1]);
    const dayObj = parseDayToken(m[2], false);
    const monthObj = parseMonthToken(m[3], { allowOcrFix: true });
    if (yearObj && dayObj && monthObj) {
      return finalizeFlexibleResult({
        day: dayObj.value,
        month: monthObj.value,
        yearObj,
        rawMatch: original,
        refDateStr,
        numericOrder,
        fromWordsOrMixed: yearObj.fromWords || dayObj.fromWords,
        ocrFixed: monthObj.ocrFixed,
        printedWeekday,
        printedWeekdayRaw
      });
    }
    return { date: null, notes: [`Invalid calendar date "${original}" rejected — please verify.`], rawMatch: original };
  }

  // 7. Day-Month-[Year] with word month (accepts pure words & any mixed combo)
  m = RE_DMY_MONTH_WORD.exec(candidate);
  if (m) {
    const dayObj = parseDayToken(m[1], false);
    const monthObj = parseMonthToken(m[2], { allowOcrFix: true });
    const yearObj = m[3] ? parseYearToken(m[3]) : null;
    if (m[3] && !yearObj) {
      return { date: null, notes: [`Could not parse year in "${original}" — please verify.`], rawMatch: original };
    }
    if (dayObj && monthObj) {
      const fromWordsOrMixed = dayObj.fromWords || Boolean(yearObj?.fromWords);
      return finalizeFlexibleResult({
        day: dayObj.value,
        month: monthObj.value,
        yearObj,
        rawMatch: original,
        refDateStr,
        fallbackYear,
        numericOrder,
        fromWordsOrMixed,
        ocrFixed: monthObj.ocrFixed,
        printedWeekday,
        printedWeekdayRaw
      });
    }
    if (monthObj && !dayObj) {
      return { date: null, notes: [`Invalid calendar date "${original}" rejected — please verify.`], rawMatch: original };
    }
  }

  // 8. Month-Day-[Year] with word month (accepts pure words & any mixed combo)
  m = RE_MDY_MONTH_WORD.exec(candidate);
  if (m) {
    const monthObj = parseMonthToken(m[1], { allowOcrFix: true });
    const dayObj = parseDayToken(m[2], false);
    const yearObj = m[3] ? parseYearToken(m[3]) : null;
    if (m[3] && !yearObj) {
      return { date: null, notes: [`Could not parse year in "${original}" — please verify.`], rawMatch: original };
    }
    if (monthObj && dayObj) {
      const fromWordsOrMixed = dayObj.fromWords || Boolean(yearObj?.fromWords);
      return finalizeFlexibleResult({
        day: dayObj.value,
        month: monthObj.value,
        yearObj,
        rawMatch: original,
        refDateStr,
        fallbackYear,
        numericOrder,
        fromWordsOrMixed,
        ocrFixed: monthObj.ocrFixed,
        printedWeekday,
        printedWeekdayRaw
      });
    }
    if (monthObj && !dayObj) {
      return { date: null, notes: [`Invalid calendar date "${original}" rejected — please verify.`], rawMatch: original };
    }
  }

  // 9. YYYY/MM/DD numeric (e.g., 2026/12/22, 2026.12.22, 2026-l2-22)
  m = RE_YMD_NUMERIC.exec(candidate);
  if (m) {
    const yearObj = parseYearToken(m[1]);
    const monthObj = parseMonthToken(m[2], { allowNumeric: true, allowOcrFix: true });
    const dayObj = parseDayToken(m[3], true);
    if (yearObj && monthObj && dayObj) {
      return finalizeFlexibleResult({
        day: dayObj.value,
        month: monthObj.value,
        yearObj,
        rawMatch: original,
        refDateStr,
        numericOrder,
        ocrFixed: monthObj.ocrFixed,
        printedWeekday,
        printedWeekdayRaw
      });
    }
    return { date: null, notes: [`Invalid calendar date "${original}" rejected — please verify.`], rawMatch: original };
  }

  // 10. Separated 3-part date with numeric or written-number month:
  // e.g. "22/12/2026", "05/06/2026", "22 / 12 / twenty twenty-six", "twenty-two / 12 / 2026",
  //      "twenty-second of twelve, two thousand twenty-six", "twelve / 22 / 2026"
  m = RE_NUMERIC_TRIPLET.exec(candidate);
  if (m) {
    const p1Raw = m[1];
    const p2Raw = m[2];
    const p3Raw = m[3];
    const yearObj = parseYearToken(p3Raw);

    if (yearObj) {
      const p1Day = parseDayToken(p1Raw, true);
      const p2Month = parseMonthToken(p2Raw, { allowNumeric: true, allowWordNumber: true, allowOcrFix: true });
      const p1Month = parseMonthToken(p1Raw, { allowNumeric: true, allowWordNumber: true, allowOcrFix: true });
      const p2Day = parseDayToken(p2Raw, true);

      // Guard against random prose like "two of four five" — require real separator or month word/number
      const hasWordPart = Boolean(p1Day?.fromWords || p2Month?.fromWords || yearObj.fromWords);

      let day = null;
      let month = null;
      let ambiguous = false;
      let ocrFixed = Boolean(p2Month?.ocrFixed || p1Month?.ocrFixed);

      if (p1Day && p2Month && p1Month && p2Day) {
        // Both values are 1..12 -> follow configured numericDateOrder & flag ambiguity
        if (p1Day.value === p2Month.value) {
          day = p1Day.value;
          month = p2Month.value;
        } else if (numericOrder === 'MDY') {
          month = p1Month.value;
          day = p2Day.value;
          ambiguous = !p2Month.isWordMonth;
        } else {
          day = p1Day.value;
          month = p2Month.value;
          ambiguous = !p2Month.isWordMonth;
        }
      } else if (p1Day && p2Month) {
        day = p1Day.value;
        month = p2Month.value;
      } else if (p1Month && p2Day) {
        month = p1Month.value;
        day = p2Day.value;
      } else {
        return { date: null, notes: [`Invalid calendar date "${original}" rejected — please verify.`], rawMatch: original };
      }

      return finalizeFlexibleResult({
        day,
        month,
        yearObj,
        rawMatch: original,
        refDateStr,
        numericOrder,
        ambiguousNumeric: ambiguous,
        fromWordsOrMixed: hasWordPart,
        ocrFixed,
        printedWeekday,
        printedWeekdayRaw
      });
    }
  }

  // 11. 2-part numeric DD/MM or MM/DD without year (requires explicit / or -)
  m = RE_DM_NUMERIC_NO_YEAR.exec(candidate);
  if (m) {
    const a = parseDayToken(m[1], true);
    const b = parseDayToken(m[2], true);
    if (a && b) {
      let day = a.value;
      let month = b.value;
      let ambiguous = false;
      if (a.value <= 12 && b.value <= 12 && a.value !== b.value) {
        if (numericOrder === 'MDY') {
          month = a.value;
          day = b.value;
        }
        ambiguous = true;
      } else if (a.value <= 12 && b.value > 12) {
        month = a.value;
        day = b.value;
      }
      if (month >= 1 && month <= 12) {
        return finalizeFlexibleResult({
          day,
          month,
          yearObj: null,
          rawMatch: original,
          refDateStr,
          numericOrder,
          ambiguousNumeric: ambiguous,
          printedWeekday,
          printedWeekdayRaw
        });
      }
    }
    return { date: null, notes: [`Invalid calendar date "${original}" rejected — please verify.`], rawMatch: original };
  }

  return {
    date: null,
    notes: [`Could not parse date "${original}" — try e.g. "22nd Dec 2026" or "22/12/2026".`],
    rawMatch: original
  };
}

/**
 * Scan free-form text (e.g., an OCR line) and return all valid non-overlapping flexible date matches.
 * Prevents false positives by requiring a month name, relative keyword, or explicit separated triplet.
 *
 * @param {string} text
 * @param {{
 *   refDate?: string,
 *   timeZone?: string,
 *   numericDateOrder?: 'DMY' | 'MDY'
 * }} [options]
 * @returns {Array<{ date: string, notes: string[], rawMatch: string, start: number, end: number }>}
 */
export function findAllFlexibleDates(text, options = {}) {
  const input = String(text || '');
  if (!input.trim()) return [];
  // Normalize surrounding WhatsApp/Markdown emphasis markers while preserving rough char order
  const scanText = input.replace(/[*_~`]/g, ' ');

  // Guard 2-digit bare years in prose so "29 Dec 10 AM" or "January 9–10" never captures "10" as year 2010
  const proseYear = YEAR_EXPLICIT_RE_PART;
  const tripletYear = `(?:${YEAR_EXPLICIT_RE_PART}|${YEAR_NUM_2}(?!\\s*(?:[:.]\\d|a\\.?m\\.?|p\\.?m\\.?|hrs?|hours?|mins?|onwards?|to)\\b))`;
  const leadWeekday = `(?:${WEEKDAY_TOKEN_PART}[.,]?\\s+)?`;

  // Ordered most-specific first; longer matches win when overlapping
  const patterns = [
    // YYYY-MM-DD / YYYY/MM/DD / YYYY.MM.DD
    new RegExp(`\\b${leadWeekday}\\d{4}[-/.][0-9lIO]{1,2}[-/.][0-9lIO]{1,2}\\b`, 'gi'),
    // YMD with word month ("2026 December twenty-second", "twenty twenty-six, Dec 22")
    new RegExp(`\\b${leadWeekday}(?:${YEAR_WORDS_ONLY}|${YEAR_NUM_4})[\\s,.-]+${MONTH_WORD_RE_PART}[.,]?[\\s-]+(?:the\\s+)?${DAY_TOKEN_RE_PART}\\b`, 'gi'),
    // YDM with word month ("2026 22 December")
    new RegExp(`\\b${leadWeekday}(?:${YEAR_WORDS_ONLY}|${YEAR_NUM_4})[\\s,.-]+(?:the\\s+)?${DAY_TOKEN_RE_PART}[\\s,-]+(?:of\\s+)?${MONTH_WORD_RE_PART}[.,]?\\b`, 'gi'),
    // DMY with word month (handles "the 22nd day of December, two thousand and twenty-six")
    new RegExp(`\\b${leadWeekday}(?:the\\s+)?${DAY_TOKEN_RE_PART}[\\s,-]+(?:(?:day\\s+)?of\\s+)?${MONTH_WORD_RE_PART}[.,]?(?:[\\s,-]+${proseYear})?\\b`, 'gi'),
    // MDY with word month ("December twenty-second, two thousand twenty-six")
    new RegExp(`\\b${leadWeekday}${MONTH_WORD_RE_PART}[.,]?[\\s-]+(?:the\\s+)?${DAY_TOKEN_RE_PART}(?:[\\s,-]+${proseYear})?\\b`, 'gi'),
    // Explicit separated 3-part triplet (supports numeric or written-number month + word/numeric day/year)
    new RegExp(`\\b${leadWeekday}${DAY_TOKEN_RE_PART}\\s*(?:[/.\\-]|\\s+of\\s+)\\s*${MONTH_NUM_OR_WORD_PART}\\s*(?:[/.\\-,]|\\s)+\\s*${tripletYear}\\b`, 'gi'),
    // Relative expressions
    new RegExp(`\\b(?:day\\s+after\\s+tomorrow|tomorrow|tmrw|tmr|tonight|today|(?:this|next|coming)\\s+${WEEKDAY_TOKEN_PART})\\b`, 'gi')
  ];

  const candidates = [];

  for (const re of patterns) {
    re.lastIndex = 0;
    let match;
    while ((match = re.exec(scanText)) !== null) {
      const raw = match[0].trim();
      if (!raw) continue;

      // Extra prose guard: never treat bare "two / one" without 3-part year or word month
      const start = match.index;
      const end = match.index + match[0].length;
      const parsed = parseFlexibleDate(raw, options);
      if (parsed.date) {
        candidates.push({
          date: parsed.date,
          notes: parsed.notes,
          rawMatch: raw,
          start,
          end
        });
      }
    }
  }

  // Sort longest match first, then earliest start, keeping non-overlapping matches
  candidates.sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.start - b.start);

  const selected = [];
  for (const c of candidates) {
    const overlaps = selected.some((s) => !(c.end <= s.start || c.start >= s.end));
    if (!overlaps) {
      selected.push(c);
    }
  }

  selected.sort((a, b) => a.start - b.start);
  return selected;
}

const RANGE_DASH_SEP = '(?:[-\\u2013\\u2014\\u2212])';
const RANGE_WORD_SEP = '(?:to|through|thru|until)';
const RANGE_CONJ_SEP = '(?:&|and)';
const RANGE_TIME_DURATION_NEG_LOOKAHEAD = '(?!\\s*(?::\\d{2}|(?:a\\.?m\\.?|p\\.?m\\.?|hrs?|hours?|mins?|minutes?|secs?|seconds?|days?|weeks?|months?|years?|floor|room)\\b|%))';

const CROSS_MDY_PART = `(?:${MONTH_WORD_RE_PART}[.,]?\\s+(?:the\\s+)?${DAY_TOKEN_RE_PART}(?:\\s*,?\\s*${YEAR_EXPLICIT_RE_PART})?)`;
const CROSS_DMY_PART = `(?:(?:the\\s+)?${DAY_TOKEN_RE_PART}\\s+(?:of\\s+)?${MONTH_WORD_RE_PART}[.,]?(?:\\s*,?\\s*${YEAR_EXPLICIT_RE_PART})?)`;
const CROSS_SIDE = `(?:${CROSS_MDY_PART}|${CROSS_DMY_PART})`;
const RE_CROSS_RANGE = new RegExp(
  `\\b(${CROSS_SIDE})\\s*(?:${RANGE_DASH_SEP}|\\b${RANGE_WORD_SEP}\\b)\\s*(${CROSS_SIDE})${RANGE_TIME_DURATION_NEG_LOOKAHEAD}\\b`,
  'gi'
);
const RE_CROSS_ENDPOINT_MDY = new RegExp(
  `^(${MONTH_WORD_RE_PART})[.,]?\\s+(?:the\\s+)?(${DAY_TOKEN_RE_PART})(?:\\s*,?\\s*(${YEAR_EXPLICIT_RE_PART}))?$`,
  'i'
);
const RE_CROSS_ENDPOINT_DMY = new RegExp(
  `^(?:the\\s+)?(${DAY_TOKEN_RE_PART})\\s+(?:of\\s+)?(${MONTH_WORD_RE_PART})[.,]?(?:\\s*,?\\s*(${YEAR_EXPLICIT_RE_PART}))?$`,
  'i'
);
const RE_YMD_PAIR = new RegExp(
  `\\b(\\d{4})([-/.])(\\d{1,2})\\2(\\d{1,2})\\s*(?:${RANGE_DASH_SEP}|\\b${RANGE_WORD_SEP}\\b)\\s*(\\d{4})([-/.])(\\d{1,2})\\6(\\d{1,2})\\b`,
  'gi'
);
const NUM_DATE_PART = '(\\d{1,2})([/.\\-])(\\d{1,2})\\2(\\d{2,4})';
const NUM_PAIR_SEP = `(?:\\s+${RANGE_DASH_SEP}\\s+|\\s*[\\u2013\\u2014\\u2212]\\s*|\\s+\\b${RANGE_WORD_SEP}\\b\\s+)`;
const RE_NUM_PAIR = new RegExp(`\\b${NUM_DATE_PART}${NUM_PAIR_SEP}${NUM_DATE_PART}\\b`, 'gi');
const RE_SHARED_NUM_RANGE = new RegExp(
  `\\b(\\d{1,2})\\s*(${RANGE_DASH_SEP}|${RANGE_CONJ_SEP})\\s*(\\d{1,2})\\s*([/.])\\s*(\\d{1,2})\\4(\\d{2,4})\\b`,
  'gi'
);
const DAY_RANGE_SEP = `(?:${RANGE_DASH_SEP}|\\b${RANGE_WORD_SEP}\\b|\\b${RANGE_CONJ_SEP}\\b|&)`;
const RE_MDY_SAME_RANGE = new RegExp(
  `\\b(${MONTH_WORD_RE_PART})[.,]?\\s+(?:the\\s+)?(${DAY_TOKEN_RE_PART})\\s*(${DAY_RANGE_SEP}|\\/)\\s*(?:the\\s+)?(${DAY_TOKEN_RE_PART})(?:(?:\\s*,\\s*|\\s+)(${YEAR_EXPLICIT_RE_PART})|${RANGE_TIME_DURATION_NEG_LOOKAHEAD})\\b`,
  'gi'
);
const RE_DMY_SAME_RANGE = new RegExp(
  `\\b(?:the\\s+)?(${DAY_TOKEN_RE_PART})\\s*(${DAY_RANGE_SEP}|\\/)\\s*(?:the\\s+)?(${DAY_TOKEN_RE_PART})\\s+(?:of\\s+)?(${MONTH_WORD_RE_PART})[.,]?(?:(?:\\s*,\\s*|\\s+)(${YEAR_EXPLICIT_RE_PART}))?\\b`,
  'gi'
);

/**
 * Parse a date range or multi-date conjunction from free-form text.
 * Precedence:
 * 1. Cross-month / cross-year month-name ranges
 * 2. Full numeric date pairs (with consistent DMY/MDY endpoint ordering)
 * 3. Shared-month numeric ranges (4-token, distinct / or . separator)
 * 4. Same-month MDY & DMY ranges (dash/word, numeric or spelled-out)
 * 5. Conjunction pairs (&, and, day-context /) with consecutive vs discrete distinction
 *
 * @param {string} text
 * @param {{
 *   refDate?: string,
 *   timeZone?: string,
 *   fallbackYear?: number | string | null,
 *   numericDateOrder?: 'DMY' | 'MDY'
 * }} [options]
 * @returns {{
 *   kind: 'range' | 'discrete',
 *   startDate: string,
 *   endDate: string,
 *   dates: string[],
 *   matched: string,
 *   isConsecutive: boolean,
 *   yearInferred: boolean,
 *   ambiguityWarning: string | null,
 *   warnings: string[]
 * } | null}
 */
export function parseDateRange(text, options = {}) {
  const input = String(text || '');
  if (!input.trim()) return null;

  const timeZone = isValidTimeZone(options.timeZone) ? options.timeZone : DEFAULT_TIMEZONE;
  const refDateStr = isValidDateString(options.refDate)
    ? options.refDate
    : getLocalDateString(timeZone);
  const numericOrder = ALLOWED_DATE_ORDERS.includes(options.numericDateOrder)
    ? options.numericDateOrder
    : DEFAULT_DATE_ORDER;
  const rawFallbackYear = Number(options.fallbackYear);
  const fallbackYear = Number.isInteger(rawFallbackYear) && rawFallbackYear >= 1900 && rawFallbackYear <= 2100
    ? rawFallbackYear
    : null;

  const scanText = input.replace(/\u2019/g, "'").replace(/[*`]/g, ' ');

  const resolveInferredYear = (month, day) => {
    if (fallbackYear !== null) return fallbackYear;
    const inferred = inferNextUpcomingYear(month, day, refDateStr);
    return inferred ? Number(inferred.slice(0, 4)) : null;
  };

  // 1. Cross-month / cross-year month-name ranges
  const parseMonthDayEndpoint = (rawSide, defaultYear = null) => {
    const cleanSide = rawSide.replace(/^(?:the)\s+/i, '').trim();
    let m = RE_CROSS_ENDPOINT_MDY.exec(cleanSide);
    let monthRaw, dayRaw, yearRaw;
    if (m) {
      [, monthRaw, dayRaw, yearRaw] = m;
    } else {
      m = RE_CROSS_ENDPOINT_DMY.exec(cleanSide);
      if (!m) return null;
      [, dayRaw, monthRaw, yearRaw] = m;
    }
    const monthObj = parseMonthToken(monthRaw, { allowOcrFix: true });
    const dayObj = parseDayToken(dayRaw, false);
    const yearObj = yearRaw ? parseYearToken(yearRaw) : null;
    if (!monthObj || !dayObj || (yearRaw && !yearObj)) return null;
    const year = yearObj ? yearObj.value : defaultYear;
    return { month: monthObj.value, day: dayObj.value, year, yearExplicit: Boolean(yearObj) };
  };

  let cm;
  RE_CROSS_RANGE.lastIndex = 0;
  while ((cm = RE_CROSS_RANGE.exec(scanText)) !== null) {
    const ep2 = parseMonthDayEndpoint(cm[2]);
    const ep1 = parseMonthDayEndpoint(cm[1]);
    if (!ep1 || !ep2) continue;

    let y2 = ep2.year;
    let y1 = ep1.year;
    let yearInferred = false;
    const warnings = [];

    if (y1 !== null && y2 === null) {
      y2 = ep2.month < ep1.month ? y1 + 1 : y1;
    } else if (y2 !== null && y1 === null) {
      y1 = ep1.month > ep2.month ? y2 - 1 : y2;
    } else if (y1 === null && y2 === null) {
      y1 = resolveInferredYear(ep1.month, ep1.day);
      y2 = ep2.month < ep1.month && y1 !== null ? y1 + 1 : y1;
      yearInferred = true;
    }

    if (y1 === null || y2 === null) continue;
    const iso1 = buildValidatedDate(y1, ep1.month, ep1.day);
    const iso2 = buildValidatedDate(y2, ep2.month, ep2.day);
    if (!iso1 || !iso2 || iso2 <= iso1) continue;

    if (yearInferred) {
      warnings.push(`Year missing in "${cm[0].trim()}"; inferred ${y1}.`);
    }
    return {
      kind: 'range',
      startDate: iso1,
      endDate: iso2,
      dates: [iso1, iso2],
      matched: cm[0].trim(),
      isConsecutive: addDaysToDateString(iso1, 1) === iso2,
      yearInferred,
      ambiguityWarning: null,
      warnings
    };
  }

  // 2. Full numeric date pairs
  // YMD pair: 2027-01-09 – 2027-01-10
  RE_YMD_PAIR.lastIndex = 0;
  const ym = RE_YMD_PAIR.exec(scanText);
  if (ym) {
    const iso1 = buildValidatedDate(Number(ym[1]), Number(ym[3]), Number(ym[4]));
    const iso2 = buildValidatedDate(Number(ym[5]), Number(ym[7]), Number(ym[8]));
    if (iso1 && iso2 && iso2 >= iso1 && iso1 !== iso2) {
      return {
        kind: 'range',
        startDate: iso1,
        endDate: iso2,
        dates: [iso1, iso2],
        matched: ym[0].trim(),
        isConsecutive: addDaysToDateString(iso1, 1) === iso2,
        yearInferred: false,
        ambiguityWarning: null,
        warnings: []
      };
    }
    if (iso1 && iso2 && iso2 < iso1) return null;
  }

  // DMY/MDY numeric pair: 09/01/2027 – 10/01/2027, 09.01.27 - 10.01.27, 09-01-2027 - 10-01-2027
  RE_NUM_PAIR.lastIndex = 0;
  const nm = RE_NUM_PAIR.exec(scanText);
  if (nm) {
    const a1 = Number(nm[1]);
    const b1 = Number(nm[3]);
    const y1Raw = nm[4];
    const a2 = Number(nm[5]);
    const b2 = Number(nm[7]);
    const y2Raw = nm[8];
    const y1 = y1Raw.length === 2 ? pivotTwoDigitYear(Number(y1Raw)) : Number(y1Raw);
    const y2 = y2Raw.length === 2 ? pivotTwoDigitYear(Number(y2Raw)) : Number(y2Raw);

    const dmyValid = b1 >= 1 && b1 <= 12 && b2 >= 1 && b2 <= 12 && a1 >= 1 && a1 <= 31 && a2 >= 1 && a2 <= 31;
    const mdyValid = a1 >= 1 && a1 <= 12 && a2 >= 1 && a2 <= 12 && b1 >= 1 && b1 <= 31 && b2 >= 1 && b2 <= 31;

    if (!dmyValid && !mdyValid) {
      return null; // Contradictory endpoints
    }

    let order = numericOrder;
    let ambiguityWarning = null;
    const warnings = [];
    if (dmyValid && !mdyValid) {
      order = 'DMY';
    } else if (mdyValid && !dmyValid) {
      order = 'MDY';
    } else if ((a1 !== b1) || (a2 !== b2)) {
      ambiguityWarning = `Numeric date range "${nm[0].trim()}" is ambiguous; parsed as ${order}.`;
      warnings.push(ambiguityWarning);
    }

    const iso1 = order === 'MDY' ? buildValidatedDate(y1, a1, b1) : buildValidatedDate(y1, b1, a1);
    const iso2 = order === 'MDY' ? buildValidatedDate(y2, a2, b2) : buildValidatedDate(y2, b2, a2);
    if (!iso1 || !iso2 || iso2 <= iso1) return null;

    return {
      kind: 'range',
      startDate: iso1,
      endDate: iso2,
      dates: [iso1, iso2],
      matched: nm[0].trim(),
      isConsecutive: addDaysToDateString(iso1, 1) === iso2,
      yearInferred: false,
      ambiguityWarning,
      warnings
    };
  }

  // 3. Shared-month numeric ranges (4-token, distinct / or . separator: 09–10/01/2027, 9-10.01.2027, 09 & 10/01/2027)
  RE_SHARED_NUM_RANGE.lastIndex = 0;
  const snm = RE_SHARED_NUM_RANGE.exec(scanText);
  if (snm) {
    const d1 = Number(snm[1]);
    const sep = snm[2].trim().toLowerCase();
    const d2 = Number(snm[3]);
    const month = Number(snm[5]);
    const yRaw = snm[6];
    const year = yRaw.length === 2 ? pivotTwoDigitYear(Number(yRaw)) : Number(yRaw);

    const iso1 = buildValidatedDate(year, month, d1);
    const iso2 = buildValidatedDate(year, month, d2);
    if (!iso1 || !iso2 || iso2 <= iso1) return null;

    const isConj = sep === '&' || sep === 'and';
    const isConsecutive = addDaysToDateString(iso1, 1) === iso2;
    const kind = isConj && !isConsecutive ? 'discrete' : 'range';
    const ambiguityWarning = d1 <= 12 && d2 <= 12 && month <= 12
      ? `Numeric range "${snm[0].trim()}" parsed as DMY.`
      : null;

    return {
      kind,
      startDate: iso1,
      endDate: kind === 'discrete' ? '' : iso2,
      dates: [iso1, iso2],
      matched: snm[0].trim(),
      isConsecutive,
      yearInferred: false,
      ambiguityWarning,
      warnings: ambiguityWarning ? [ambiguityWarning] : []
    };
  }

  // 4, 5, 6. Same-month MDY & DMY ranges + conjunction pairs + spelled-out word ranges
  const trySameMonthMatch = (day1Raw, sepRaw, day2Raw, monthRaw, yearRaw, matchedStr) => {
    const monthObj = parseMonthToken(monthRaw, { allowOcrFix: true });
    const d1Obj = parseDayToken(day1Raw, false);
    const d2Obj = parseDayToken(day2Raw, false);
    const yearObj = yearRaw ? parseYearToken(yearRaw) : null;
    if (!monthObj || !d1Obj || !d2Obj || (yearRaw && !yearObj)) return null;
    if (d2Obj.value <= d1Obj.value) return null;

    let year = yearObj ? yearObj.value : null;
    let yearInferred = false;
    const warnings = [];
    if (year === null) {
      year = resolveInferredYear(monthObj.value, d1Obj.value);
      if (year === null) return null;
      yearInferred = true;
      warnings.push(`Year missing in "${matchedStr}"; inferred ${year}.`);
    }

    const iso1 = buildValidatedDate(year, monthObj.value, d1Obj.value);
    const iso2 = buildValidatedDate(year, monthObj.value, d2Obj.value);
    if (!iso1 || !iso2 || iso2 <= iso1) return null;

    const sepClean = sepRaw.trim().toLowerCase();
    const isConj = sepClean === '&' || sepClean === 'and' || sepClean === '/';
    const isConsecutive = addDaysToDateString(iso1, 1) === iso2;
    const kind = isConj && !isConsecutive ? 'discrete' : 'range';

    return {
      kind,
      startDate: iso1,
      endDate: kind === 'discrete' ? '' : iso2,
      dates: [iso1, iso2],
      matched: matchedStr,
      isConsecutive,
      yearInferred,
      ambiguityWarning: null,
      warnings
    };
  };

  let sm;
  RE_MDY_SAME_RANGE.lastIndex = 0;
  while ((sm = RE_MDY_SAME_RANGE.exec(scanText)) !== null) {
    // Extra check: if year was omitted, ensure the text immediately after the match doesn't violate time/duration guard
    if (!sm[5]) {
      const after = scanText.slice(sm.index + sm[0].length);
      if (/^\s*(?::\d{2}|(?:a\.?m\.?|p\.?m\.?|hrs?|hours?|mins?|minutes?|secs?|seconds?|days?|weeks?|months?|years?|floor|room)\b|%)/i.test(after)) {
        continue;
      }
    }
    const res = trySameMonthMatch(sm[2], sm[3], sm[4], sm[1], sm[5], sm[0].trim());
    if (res) return res;
  }

  RE_DMY_SAME_RANGE.lastIndex = 0;
  while ((sm = RE_DMY_SAME_RANGE.exec(scanText)) !== null) {
    const res = trySameMonthMatch(sm[1], sm[2], sm[3], sm[4], sm[5], sm[0].trim());
    if (res) return res;
  }

  return null;
}

/**
 * Backward-compatible wrapper around parseFlexibleDate().
 *
 * @param {string | null | undefined} raw
 * @param {string} [refDateStr] YYYY-MM-DD local reference date
 * @param {{ numericDateOrder?: 'DMY' | 'MDY', timeZone?: string }} [extraOptions]
 * @returns {{ date: string | null, note: string | null }}
 */
export function normalizeDate(raw, refDateStr = getLocalDateString(DEFAULT_TIMEZONE), extraOptions = {}) {
  const res = parseFlexibleDate(raw, {
    refDate: refDateStr,
    timeZone: extraOptions.timeZone || DEFAULT_TIMEZONE,
    numericDateOrder: extraOptions.numericDateOrder || DEFAULT_DATE_ORDER
  });
  return {
    date: res.date,
    note: res.notes.length ? res.notes.join(' ') : null
  };
}

/**
 * Normalize a single time token into 24-hour HH:MM format.
 * @param {string | null | undefined} raw
 * @returns {string | null}
 */
export function normalizeTime(raw) {
  if (raw === null || raw === undefined) return null;
  const str = String(raw).trim().toLowerCase();
  if (!str || /^null$|^none$|^tbd$|^n\/a$/.test(str)) return null;

  if (str === 'noon' || str === '12 noon') return '12:00';
  if (str === 'midnight') return '00:00';

  let match = /^([01]?\d|2[0-3])[:.]([0-5]\d)(?::[0-5]\d)?$/.exec(str);
  if (match) {
    return `${pad2(Number(match[1]))}:${match[2]}`;
  }

  match = /^(1[0-2]|0?\d)(?:[:.]([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)$/.exec(str);
  if (match) {
    let hour = Number(match[1]);
    const minute = match[2] || '00';
    const isPm = match[3].startsWith('p');
    if (isPm && hour < 12) hour += 12;
    if (!isPm && hour === 12) hour = 0;
    return `${pad2(hour)}:${minute}`;
  }

  match = /^([01]\d|2[0-3])([0-5]\d)$/.exec(str);
  if (match) {
    return `${match[1]}:${match[2]}`;
  }

  return null;
}

/**
 * Map vague local slot labels ("FN", "Forenoon", "Morning session", "AN", "Afternoon").
 * @param {string | null | undefined} raw
 * @returns {{ start_time: string, end_time: string, note: string } | null}
 */
export function mapSlotLabel(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const text = raw.trim();

  if (/\b(?:forenoon|morning\s+session|fn)\b/i.test(text)) {
    return {
      start_time: '09:30',
      end_time: '12:30',
      note: 'Assumed Forenoon/FN slot (09:30–12:30) — please confirm.'
    };
  }

  if (/\b(?:afternoon(?:\s+session)?|an)\b/i.test(text)) {
    return {
      start_time: '13:30',
      end_time: '16:30',
      note: 'Assumed Afternoon/AN slot (13:30–16:30) — please confirm.'
    };
  }

  return null;
}

/**
 * Validate and normalize registration URLs strictly (http:// and https:// only).
 * @param {string | null | undefined} raw
 * @returns {string | null}
 */
export function normalizeUrl(raw) {
  if (raw === null || raw === undefined) return null;
  const trimmed = String(raw).trim();
  if (!trimmed || /^null$|^none$|^n\/a$/i.test(trimmed)) return null;

  if (/^(?:javascript|data|vbscript|file|blob):/i.test(trimmed)) {
    return null;
  }

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    if (/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?:\/[^\s]*)?$/i.test(candidate)) {
      candidate = `https://${candidate}`;
    } else {
      return null;
    }
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

export function isSafeHttpUrl(urlStr) {
  if (typeof urlStr !== 'string' || !urlStr.trim()) return false;
  try {
    const parsed = new URL(urlStr.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function cleanText(val, allowNewlines = false) {
  if (val === null || val === undefined) return '';
  let str = String(val);
  if (allowNewlines) {
    str = str.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim();
  } else {
    str = str.replace(/\s+/g, ' ').trim();
  }
  return str;
}

function mergeNotes(notes) {
  const seen = new Set();
  const kept = [];
  for (const note of notes) {
    const cleaned = cleanText(note);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      kept.push(cleaned);
    }
  }
  return kept.length ? kept.join(' ') : null;
}

/**
 * Normalize a single event object into the strict Notice2Cal event schema.
 * Automatically runs parseFlexibleDate() when date is non-null and not already strict YYYY-MM-DD.
 *
 * @param {Record<string, unknown>} rawEvent
 * @param {{ refDate?: string, timeZone?: string, numericDateOrder?: 'DMY' | 'MDY' }} [options]
 * @returns {object}
 */
export function normalizeEvent(rawEvent, options = {}) {
  const timeZone = isValidTimeZone(options.timeZone) ? options.timeZone : DEFAULT_TIMEZONE;
  const refDate = isValidDateString(options.refDate)
    ? options.refDate
    : getLocalDateString(timeZone);
  const numericDateOrder = ALLOWED_DATE_ORDERS.includes(options.numericDateOrder)
    ? options.numericDateOrder
    : DEFAULT_DATE_ORDER;

  const src = rawEvent && typeof rawEvent === 'object' ? rawEvent : {};
  const notes = [];

  if (typeof src.confidence_note === 'string' && src.confidence_note.trim()) {
    notes.push(src.confidence_note);
  }

  const title = cleanText(src.title) || 'Untitled Event';

  // Universal Flexible Date Normalization
  const rawDate = src.date;
  let normalizedDate = null;
  if (rawDate !== null && rawDate !== undefined && String(rawDate).trim()) {
    const dateResult = parseFlexibleDate(String(rawDate), {
      refDate,
      timeZone,
      numericDateOrder
    });
    normalizedDate = dateResult.date;
    if (dateResult.notes.length) {
      notes.push(...dateResult.notes);
    }
  }
  if (!normalizedDate && notes.length === 0) {
    notes.push('No date detected — please set a date before exporting.');
  } else if (!normalizedDate && !notes.some((n) => /date|invalid|could not/i.test(n))) {
    notes.push('No date detected — please set a date before exporting.');
  }

  // Time normalization + slot labels
  let allDay = Boolean(src.all_day);
  let startTime = allDay ? null : normalizeTime(src.start_time);
  let endTime = allDay ? null : normalizeTime(src.end_time);

  if (!allDay && !startTime && typeof src.start_time === 'string') {
    const slot = mapSlotLabel(src.start_time);
    if (slot) {
      startTime = slot.start_time;
      endTime = endTime || slot.end_time;
      notes.push(slot.note);
    }
  }

  if (!startTime && !endTime) {
    allDay = true;
    startTime = null;
    endTime = null;
  } else if (startTime && !endTime) {
    const plusOne = addMinutesClamped(startTime, 60);
    endTime = plusOne.time;
    notes.push(
      plusOne.clamped
        ? 'No end time provided; capped at 23:59 (midnight boundary).'
        : 'No end time provided; defaulted to +1 hour.'
    );
  } else if (!startTime && endTime) {
    const minusOne = minutesToTime(Math.max(0, timeToMinutes(endTime) - 60));
    startTime = minusOne.time;
    notes.push('Only end time provided; defaulted start time to 1 hour earlier.');
  }

  const venueClean = cleanText(src.venue);
  const venue = venueClean && !/^null$|^none$/i.test(venueClean) ? venueClean : null;

  const description = cleanText(src.description, true);
  const registrationUrl = normalizeUrl(src.registration_url);

  if (
    src.registration_url &&
    !registrationUrl &&
    typeof src.registration_url === 'string' &&
    src.registration_url.trim() &&
    !/^null$|^none$/i.test(src.registration_url.trim())
  ) {
    notes.push('Ignored invalid or unsafe registration URL.');
  }

  const rawId = cleanText(src.id);

  // Optional endDate normalization & validation
  let normalizedEndDate = null;
  const rawEndDate = src.endDate;
  if (rawEndDate !== null && rawEndDate !== undefined && String(rawEndDate).trim()) {
    const endResult = parseFlexibleDate(String(rawEndDate), {
      refDate,
      timeZone,
      numericDateOrder
    });
    if (endResult.date) {
      if (normalizedDate && endResult.date === normalizedDate) {
        normalizedEndDate = null; // Normalize single-day event
      } else if (normalizedDate && endResult.date < normalizedDate) {
        notes.push(`Ignored end date (${endResult.date}) earlier than start date (${normalizedDate}).`);
        normalizedEndDate = null;
      } else {
        normalizedEndDate = endResult.date;
      }
    } else {
      notes.push(`Ignored invalid end date "${String(rawEndDate).trim()}".`);
    }
  }

  return {
    id: rawId || generateId(),
    title,
    date: normalizedDate,
    endDate: normalizedEndDate,
    all_day: allDay,
    start_time: allDay ? null : startTime,
    end_time: allDay ? null : endTime,
    venue,
    description,
    registration_url: registrationUrl,
    confidence_note: mergeNotes(notes)
  };
}

/**
 * Normalize a full Notice2Cal payload into the strict root schema.
 *
 * @param {unknown} payload
 * @param {{ refDate?: string, timeZone?: string, numericDateOrder?: 'DMY' | 'MDY' }} [options]
 * @returns {{ source_type: string, events: object[] }}
 */
export function normalizeExtractionResult(payload, options = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Expected a JSON object with a "source_type" string and an "events" array.');
  }

  const rawType = typeof payload.source_type === 'string' ? payload.source_type.trim().toLowerCase() : 'other';
  const sourceType = ALLOWED_SOURCE_TYPES.includes(rawType) ? rawType : 'other';

  if (!Array.isArray(payload.events)) {
    throw new Error('Missing or invalid "events" array in extraction JSON.');
  }

  const events = payload.events.map((item) => normalizeEvent(item, options));
  return {
    source_type: sourceType,
    events
  };
}

/**
 * Strip accidental Markdown code fences before JSON.parse.
 * @param {string} rawText
 * @returns {string}
 */
export function stripMarkdownFences(rawText) {
  if (typeof rawText !== 'string') return '';
  const text = rawText.trim();

  const fenceMatch = /^```(?:json|JSON)?\s*\r?\n([\s\S]*?)\r?\n?```$/.exec(text);
  if (fenceMatch) {
    return fenceMatch[1].trim();
  }

  return text.replace(/^```(?:json|JSON)?\s*/, '').replace(/\s*```$/, '').trim();
}

/**
 * Parse raw JSON text (stripping markdown fences) and normalize into the strict Notice2Cal schema.
 *
 * @param {string} rawText
 * @param {{ refDate?: string, timeZone?: string, numericDateOrder?: 'DMY' | 'MDY' }} [options]
 * @returns {{ source_type: string, events: object[] }}
 */
export function parseAndNormalizeJson(rawText, options = {}) {
  const cleaned = stripMarkdownFences(rawText);
  if (!cleaned) {
    throw new Error('JSON input is empty. Paste a valid Notice2Cal JSON object and try again.');
  }

  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    throw new Error(`Invalid JSON syntax: ${err.message}`);
  }

  if (Array.isArray(parsed)) {
    return normalizeExtractionResult({ source_type: 'other', events: parsed }, options);
  }

  return normalizeExtractionResult(parsed, options);
}

/**
 * Serialize current state into clean export JSON (matching the strict schema).
 */
export function serializeSchemaJson(sourceType, events) {
  const safeType = ALLOWED_SOURCE_TYPES.includes(sourceType) ? sourceType : 'other';
  const cleanEvents = (Array.isArray(events) ? events : []).map((evt) => ({
    id: evt.id,
    title: evt.title,
    date: evt.date || null,
    endDate: evt.endDate || null,
    all_day: Boolean(evt.all_day),
    start_time: evt.all_day ? null : (evt.start_time || null),
    end_time: evt.all_day ? null : (evt.end_time || null),
    venue: evt.venue || null,
    description: evt.description || '',
    registration_url: evt.registration_url || null,
    confidence_note: evt.confidence_note || null
  }));

  return JSON.stringify({ source_type: safeType, events: cleanEvents }, null, 2);
}

export function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
