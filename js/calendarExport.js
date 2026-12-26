/**
 * js/calendarExport.js
 * Google Calendar TEMPLATE URL builder & RFC 5545 compliant .ics generator.
 */

import {
  DEFAULT_TIMEZONE,
  addDaysToDateString,
  addMinutesClamped,
  isSafeHttpUrl,
  isValidDateString,
  isValidTimeString,
  isValidTimeZone,
  timeToMinutes
} from './schema.js';

const encoder = new TextEncoder();

/**
 * Format YYYY-MM-DD as compact YYYYMMDD.
 * @param {string} dateStr
 * @returns {string}
 */
function compactDate(dateStr) {
  return dateStr.replace(/-/g, '');
}

/**
 * Format HH:MM as compact HHMMSS.
 * @param {string} timeStr
 * @returns {string}
 */
function compactTime(timeStr) {
  return `${timeStr.replace(/:/g, '')}00`;
}

/**
 * Return current UTC timestamp formatted for iCalendar DTSTAMP (YYYYMMDDTHHMMSSZ).
 * @param {Date} [now=new Date()]
 * @returns {string}
 */
function formatUtcTimestamp(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}` +
    `T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`
  );
}

/**
 * Compute start/end calendar dates and times for an event.
 * Uses pure UTC date arithmetic for +1 day rollovers (Dec 31 -> Jan 1, Feb 28/29 -> Mar 1).
 *
 * @param {object} event
 * @returns {{
 *   valid: boolean,
 *   allDay: boolean,
 *   startDate: string,
 *   endDate: string,
 *   startTime: string | null,
 *   endTime: string | null,
 *   rolledOverMidnight: boolean
 * } | null}
 */
export function resolveEventDateRange(event) {
  if (!event || !isValidDateString(event.date)) {
    return null;
  }

  const startDate = event.date;
  const hasExplicitEndDate = isValidDateString(event.endDate) && event.endDate > startDate;
  const hasStart = isValidTimeString(event.start_time);
  const hasEnd = isValidTimeString(event.end_time);

  if (event.all_day || (!hasStart && !hasEnd)) {
    const inclusiveEnd = hasExplicitEndDate ? event.endDate : startDate;
    const exclusiveEnd = addDaysToDateString(inclusiveEnd, 1);
    return {
      valid: true,
      allDay: true,
      startDate,
      endDate: exclusiveEnd,
      startTime: null,
      endTime: null,
      rolledOverMidnight: false
    };
  }

  let startTime = hasStart ? event.start_time : null;
  let endTime = hasEnd ? event.end_time : null;
  let endDate = hasExplicitEndDate ? event.endDate : startDate;
  let rolledOverMidnight = false;

  if (startTime && !endTime) {
    const startMins = timeToMinutes(startTime);
    if (startMins + 60 >= 24 * 60) {
      const wrapMins = (startMins + 60) % (24 * 60);
      const pad = (n) => String(n).padStart(2, '0');
      endTime = `${pad(Math.floor(wrapMins / 60))}:${pad(wrapMins % 60)}`;
      if (!hasExplicitEndDate) {
        endDate = addDaysToDateString(startDate, 1);
        rolledOverMidnight = true;
      }
    } else {
      endTime = addMinutesClamped(startTime, 60).time;
    }
  } else if (!startTime && endTime) {
    const endMins = timeToMinutes(endTime);
    const startMins = Math.max(0, endMins - 60);
    const pad = (n) => String(n).padStart(2, '0');
    startTime = `${pad(Math.floor(startMins / 60))}:${pad(startMins % 60)}`;
  } else if (!hasExplicitEndDate && timeToMinutes(endTime) <= timeToMinutes(startTime)) {
    // Overnight or inverted range on single-day event: roll end date forward +1 day safely
    endDate = addDaysToDateString(startDate, 1);
    rolledOverMidnight = true;
  }

  return {
    valid: true,
    allDay: false,
    startDate,
    endDate,
    startTime,
    endTime,
    rolledOverMidnight
  };
}

/**
 * Build combined description text appending a valid registration URL if present.
 * @param {object} event
 * @returns {string}
 */
function buildDetailsText(event) {
  const parts = [];
  const desc = typeof event.description === 'string' ? event.description.trim() : '';
  if (desc) parts.push(desc);

  if (isSafeHttpUrl(event.registration_url)) {
    const url = event.registration_url.trim();
    if (!desc.includes(url)) {
      parts.push(`Registration: ${url}`);
    }
  }
  return parts.join('\n\n');
}

/**
 * Build a Google Calendar TEMPLATE URL for a single event.
 * Returns null if the event is missing a valid date.
 *
 * @param {object} event
 * @param {string} [timeZone=DEFAULT_TIMEZONE]
 * @returns {string | null}
 */
export function buildGoogleCalendarUrl(event, timeZone = DEFAULT_TIMEZONE) {
  const range = resolveEventDateRange(event);
  if (!range) return null;

  const safeTz = isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIMEZONE;
  const params = new URLSearchParams();
  params.set('action', 'TEMPLATE');
  params.set('text', (event.title || 'Untitled Event').trim());

  if (range.allDay) {
    params.set('dates', `${compactDate(range.startDate)}/${compactDate(range.endDate)}`);
  } else {
    const startStamp = `${compactDate(range.startDate)}T${compactTime(range.startTime)}`;
    const endStamp = `${compactDate(range.endDate)}T${compactTime(range.endTime)}`;
    params.set('dates', `${startStamp}/${endStamp}`);
    params.set('ctz', safeTz);
  }

  const details = buildDetailsText(event);
  if (details) {
    params.set('details', details);
  }

  if (event.venue && String(event.venue).trim()) {
    params.set('location', String(event.venue).trim());
  }

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/**
 * Escape text according to RFC 5545 Section 3.3.11 (TEXT value type).
 * Escapes backslashes, semicolons, commas, and line breaks.
 *
 * @param {string} value
 * @returns {string}
 */
export function escapeIcsText(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/**
 * Fold an iCalendar content line at 75 UTF-8 octets per RFC 5545 Section 3.1.
 * Never splits multi-byte UTF-8 characters. Continuation lines start with a single space.
 *
 * @param {string} line
 * @returns {string}
 */
export function foldIcsLine(line) {
  if (encoder.encode(line).length <= 75) {
    return line;
  }

  const lines = [];
  let current = '';
  let currentBytes = 0;
  const maxBytes = 75;

  for (const ch of line) {
    const chBytes = encoder.encode(ch).length;
    if (currentBytes + chBytes > maxBytes && current.length > 0) {
      lines.push(current);
      // Continuation lines begin with a single space (1 octet)
      current = ` ${ch}`;
      currentBytes = 1 + chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }

  if (current.length > 0) {
    lines.push(current);
  }

  return lines.join('\r\n');
}

/**
 * Generate a safe UID string for a VEVENT.
 * @param {object} event
 * @param {number} index
 * @param {number} timestampMs
 * @returns {string}
 */
function buildUid(event, index, timestampMs) {
  const rawId = typeof event.id === 'string' ? event.id : `evt-${index}`;
  const cleanId = rawId.replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 64) || `evt-${index}`;
  return `${cleanId}-${timestampMs}@notice2cal.local`;
}

/**
 * Generate RFC 5545 .ics file content from one or more events.
 * Skips events missing a valid date and returns counts so the UI can warn cleanly.
 *
 * @param {object[]} events
 * @param {string} [timeZone=DEFAULT_TIMEZONE]
 * @param {Date} [now=new Date()]
 * @returns {{
 *   ics: string | null,
 *   exportedCount: number,
 *   skippedCount: number,
 *   skippedTitles: string[]
 * }}
 */
export function generateIcsContent(events, timeZone = DEFAULT_TIMEZONE, now = new Date()) {
  const safeTz = isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIMEZONE;
  const list = Array.isArray(events) ? events : [];
  const dtstamp = formatUtcTimestamp(now);
  const tsMs = now.getTime();

  const veventLines = [];
  let exportedCount = 0;
  const skippedTitles = [];

  list.forEach((event, index) => {
    const range = resolveEventDateRange(event);
    if (!range) {
      skippedTitles.push(event?.title || 'Untitled Event');
      return;
    }

    const lines = [
      'BEGIN:VEVENT',
      `UID:${buildUid(event, index, tsMs)}`,
      `DTSTAMP:${dtstamp}`,
      `SUMMARY:${escapeIcsText((event.title || 'Untitled Event').trim())}`
    ];

    if (range.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${compactDate(range.startDate)}`);
      lines.push(`DTEND;VALUE=DATE:${compactDate(range.endDate)}`);
    } else {
      lines.push(`DTSTART;TZID=${safeTz}:${compactDate(range.startDate)}T${compactTime(range.startTime)}`);
      lines.push(`DTEND;TZID=${safeTz}:${compactDate(range.endDate)}T${compactTime(range.endTime)}`);
    }

    if (event.venue && String(event.venue).trim()) {
      lines.push(`LOCATION:${escapeIcsText(String(event.venue).trim())}`);
    }

    const details = buildDetailsText(event);
    if (details) {
      lines.push(`DESCRIPTION:${escapeIcsText(details)}`);
    }

    if (isSafeHttpUrl(event.registration_url)) {
      lines.push(`URL:${event.registration_url.trim()}`);
    }

    lines.push('END:VEVENT');
    veventLines.push(...lines.map(foldIcsLine));
    exportedCount += 1;
  });

  if (exportedCount === 0) {
    return {
      ics: null,
      exportedCount: 0,
      skippedCount: skippedTitles.length,
      skippedTitles
    };
  }

  const header = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Notice2Cal//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH'
  ];

  const footer = ['END:VCALENDAR'];
  const ics = [...header, ...veventLines, ...footer].join('\r\n') + '\r\n';

  return {
    ics,
    exportedCount,
    skippedCount: skippedTitles.length,
    skippedTitles
  };
}

/**
 * Generate a single-event .ics payload.
 * @param {object} event
 * @param {string} [timeZone=DEFAULT_TIMEZONE]
 * @returns {{ ics: string | null, exportedCount: number, skippedCount: number, skippedTitles: string[] }}
 */
export function generateSingleEventIcs(event, timeZone = DEFAULT_TIMEZONE) {
  return generateIcsContent([event], timeZone);
}

/**
 * Convert an event title into a sanitized lowercase .ics filename slug.
 * @param {string} title
 * @returns {string}
 */
export function slugifyFilename(title) {
  const base = String(title || 'event')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56);
  return `${base || 'notice2cal-event'}.ics`;
}

/**
 * Detect whether the current device is a mobile phone/tablet where native Web Share
 * for .ics files is preferred over direct file download.
 * Keeps Windows/macOS/Linux desktops (including touch laptops) on direct download.
 *
 * @returns {boolean}
 */
export function isMobileExportDevice() {
  const nav = globalThis.navigator;
  if (!nav) return false;
  if (nav.userAgentData?.mobile === true) return true;

  const win = globalThis.window;
  const isCoarse = win?.matchMedia?.('(pointer: coarse)')?.matches === true;
  const isMobileUa = /Android|iPhone|iPad|iPod/i.test(nav.userAgent || '');
  return isCoarse && isMobileUa;
}

function triggerBlobDownload(blobOrFile, safeName) {
  const url = URL.createObjectURL(blobOrFile);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  const timerFn = globalThis.window?.setTimeout || globalThis.setTimeout;
  timerFn(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Smart .ics export handoff:
 * - On mobile devices with Web Share file support (and preferShare: true), invokes navigator.share()
 *   synchronously to preserve transient user activation.
 * - On desktop, bulk export, unsupported browsers, or non-abort share errors, triggers a direct Blob download.
 *
 * @param {string} icsContent
 * @param {string} filename
 * @param {{ preferShare?: boolean }} [options]
 * @returns {Promise<{ method: 'shared' | 'cancelled' | 'downloaded', fallback?: boolean, filename: string }>}
 */
export function exportIcsFile(icsContent, filename, { preferShare = true } = {}) {
  const base = String(filename || 'notice2cal-event').replace(/\.ics$/i, '');
  const safeName = slugifyFilename(base);
  const file = new File([icsContent], safeName, { type: 'text/calendar;charset=utf-8' });
  const nav = globalThis.navigator;

  if (preferShare === true && isMobileExportDevice() && typeof nav?.share === 'function') {
    const shareData = { files: [file] };
    let canShare = false;
    try {
      canShare = typeof nav.canShare === 'function' && nav.canShare(shareData) === true;
    } catch {
      canShare = false;
    }

    if (canShare) {
      return nav.share(shareData).then(
        () => ({ method: 'shared', filename: safeName }),
        (err) => {
          if (err?.name === 'AbortError') {
            return { method: 'cancelled', filename: safeName };
          }
          triggerBlobDownload(file, safeName);
          return { method: 'downloaded', fallback: true, filename: safeName };
        }
      );
    }
  }

  triggerBlobDownload(file, safeName);
  return Promise.resolve({ method: 'downloaded', fallback: false, filename: safeName });
}

/**
 * Trigger a browser download for an .ics text string.
 * @param {string} icsContent
 * @param {string} filename
 */
export function downloadIcsFile(icsContent, filename) {
  return exportIcsFile(icsContent, filename, { preferShare: false });
}
