/**
 * api/extract.js
 * Optional Vercel-compatible Node serverless proxy handler for Notice2Cal AI Mode.
 * Supports BOTH:
 * 1) File payload: { mimeType, base64Data, currentDate, timeZone, numericDateOrder }
 *    allowing image/png, image/jpeg, image/webp, application/pdf
 * 2) Text payload: { rawText, sourceHint, currentDate, timeZone, numericDateOrder }
 *    for .txt, .md, and pasted raw notice text (max 200,000 characters).
 */

const DEFAULT_MODEL = 'gemini-3.7-flash';
const DEFAULT_TIMEZONE = 'Asia/Kolkata';
const DEFAULT_DATE_ORDER = 'DMY';
const DEFAULT_MAX_INLINE_BYTES = 4 * 1024 * 1024; // ~4 MB conservative serverless limit
const MAX_TEXT_CHARS = 200000;
const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'application/pdf']);
const ALLOWED_SOURCE_TYPES = new Set(['poster', 'timetable', 'notice', 'pdf', 'text', 'other']);

const EXTRACTION_PROMPT_TEMPLATE = `You are a precise event and notice extraction engine. Read the provided input (which may be an event poster image, exam timetable, PDF document, Markdown file, or raw plain-text notice/WhatsApp message) and extract all actionable calendar events into a strict JSON object.

Reference context:
- Current local date: {{CURRENT_DATE}}
- Local timezone: {{TIMEZONE}}
- Preferred numeric date order when ambiguous: {{DATE_ORDER}}

Rules:
1. Extract EVERY distinct event, deadline, exam row, or schedule item across all pages/sections as a separate item inside the events array.
2. Universal Date Normalization:
   - Output date in strict YYYY-MM-DD format.
   - Accept dates written in digits, ordinals, pure English words, or ANY mixed combination of words and numerals (e.g., "22 December 2026", "22nd of Dec, twenty twenty-six", "Twenty-second December 2026", "the twenty-second day of December, two thousand and twenty-six", "December twenty-second, '26", "22/12/two thousand twenty-six", "twenty-two-12-2026").
   - If the year is missing (e.g., "15 Jan", "fifth of January", "December twenty-second"), infer the next upcoming occurrence relative to Current local date and record that assumption in confidence_note.
   - If a numeric-only date is ambiguous (both day and month <= 12, e.g., 05/06/2026), follow {{DATE_ORDER}} and note the assumption in confidence_note.
   - If a relative day is printed (e.g., "This Friday", "Tomorrow", "Day after tomorrow"), calculate the exact date from Current local date and note it in confidence_note.
   - If a printed weekday contradicts the calendar date, keep the printed date and flag the mismatch in confidence_note.
   - If no valid date is given (or the printed date is impossible), set date to null and flag it in confidence_note.
3. Time normalization:
   - Output start_time and end_time in 24-hour HH:MM format.
   - If only a start time is printed (e.g., "10 AM onwards"), default end_time to +1 hour and note the assumption in confidence_note.
   - Map vague local slot labels only when exact times are absent:
     - "Forenoon" / "FN" / "Morning session" -> 09:30 to 12:30 (flag as assumed)
     - "Afternoon" / "AN" -> 13:30 to 16:30 (flag as assumed)
   - If it is a pure deadline or all-day notice with no time, set all_day to true and both start_time and end_time to null.
4. Keep description concise (1-2 sentences): include registration fees, prerequisites, contact numbers, or instructions if visible. Extract any URL (including Markdown link targets) into registration_url (null if absent).
5. Ignore boilerplate greetings, signatures, or emojis unless they carry schedule information.
6. Output ONLY valid JSON matching this schema with no extra text or markdown fences:
   {
     "source_type": "poster | timetable | notice | pdf | text | other",
     "events": [
       {
         "title": "string",
         "date": "YYYY-MM-DD | null",
         "all_day": false,
         "start_time": "HH:MM | null",
         "end_time": "HH:MM | null",
         "venue": "string | null",
         "description": "string",
         "registration_url": "string | null",
         "confidence_note": "string | null"
       }
     ]
   }`;

function getSafeLocalDate(timeZone) {
  let tz = DEFAULT_TIMEZONE;
  try {
    Intl.DateTimeFormat('en-CA', { timeZone });
    tz = timeZone;
  } catch {
    tz = DEFAULT_TIMEZONE;
  }
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  const parts = formatter.formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  const d = parts.find((p) => p.type === 'day')?.value;
  return y && m && d ? `${y}-${m}-${d}` : formatter.format(new Date());
}

function stripMarkdownFences(rawText) {
  const text = String(rawText || '').trim();
  const match = /^```(?:json|JSON)?\s*\r?\n([\s\S]*?)\r?\n?```$/.exec(text);
  if (match) return match[1].trim();
  return text.replace(/^```(?:json|JSON)?\s*/, '').replace(/\s*```$/, '').trim();
}

function isValidDateString(str) {
  if (typeof str !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str.trim());
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function isValidTimeString(str) {
  if (typeof str !== 'string') return false;
  const m = /^(\d{2}):(\d{2})$/.exec(str.trim());
  if (!m) return false;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  return h >= 0 && h <= 23 && mi >= 0 && mi <= 59;
}

function sanitizeUrl(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || /^(?:javascript|data|vbscript|file|blob):/i.test(trimmed)) return null;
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
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.hostname.includes('.') ? parsed.href : null;
  } catch {
    return null;
  }
}

function normalizeServerPayload(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.events)) {
    throw new Error('Invalid schema returned by model.');
  }

  const rawType = typeof raw.source_type === 'string' ? raw.source_type.trim().toLowerCase() : 'other';
  const source_type = ALLOWED_SOURCE_TYPES.has(rawType) ? rawType : 'other';

  const events = raw.events.map((evt, idx) => {
    const src = evt && typeof evt === 'object' ? evt : {};
    const title = typeof src.title === 'string' && src.title.trim() ? src.title.trim() : 'Untitled Event';

    let date = null;
    if (typeof src.date === 'string' && src.date.trim()) {
      const d = src.date.trim();
      date = /^\d{4}-\d{2}-\d{2}$/.test(d) ? (isValidDateString(d) ? d : null) : d;
    }

    let all_day = Boolean(src.all_day);
    let start_time = !all_day && isValidTimeString(src.start_time) ? src.start_time.trim() : null;
    let end_time = !all_day && isValidTimeString(src.end_time) ? src.end_time.trim() : null;

    if (!start_time && !end_time) {
      all_day = true;
      start_time = null;
      end_time = null;
    }

    const venue = typeof src.venue === 'string' && src.venue.trim() ? src.venue.trim() : null;
    const description = typeof src.description === 'string' ? src.description.trim() : '';
    const registration_url = sanitizeUrl(src.registration_url);
    const confidence_note = typeof src.confidence_note === 'string' && src.confidence_note.trim()
      ? src.confidence_note.trim()
      : null;

    return {
      id: typeof src.id === 'string' && src.id.trim() ? src.id.trim() : `srv-${Date.now()}-${idx}`,
      title,
      date,
      all_day,
      start_time,
      end_time,
      venue,
      description,
      registration_url,
      confidence_note
    };
  });

  return { source_type, events };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed. Use POST.' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'Server is not configured with GEMINI_API_KEY.' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ error: 'Invalid JSON request body.' });
    }
  }

  if (!body || typeof body !== 'object') {
    return res.status(400).json({ error: 'Request body is required.' });
  }

  const maxInlineBytes = Math.max(
    512 * 1024,
    Number(process.env.MAX_INLINE_BYTES) || DEFAULT_MAX_INLINE_BYTES
  );

  const {
    mimeType,
    base64Data,
    imageBase64, // backward-compatible alias
    rawText,
    sourceHint,
    currentDate,
    timeZone,
    numericDateOrder,
    model
  } = body;

  const safeTz = typeof timeZone === 'string' && timeZone.trim() ? timeZone.trim() : DEFAULT_TIMEZONE;
  const safeOrder = numericDateOrder === 'MDY' ? 'MDY' : DEFAULT_DATE_ORDER;
  const safeDate = isValidDateString(currentDate) ? currentDate.trim() : getSafeLocalDate(safeTz);
  const envModel = typeof process.env.GEMINI_MODEL === 'string' && process.env.GEMINI_MODEL.trim()
    ? process.env.GEMINI_MODEL.trim()
    : DEFAULT_MODEL;
  const safeModel = typeof model === 'string' && /^[a-zA-Z0-9._-]+$/.test(model.trim())
    ? model.trim()
    : envModel;

  const prompt = EXTRACTION_PROMPT_TEMPLATE
    .replaceAll('{{CURRENT_DATE}}', safeDate)
    .replaceAll('{{TIMEZONE}}', safeTz)
    .replaceAll('{{DATE_ORDER}}', safeOrder);

  let parts = null;

  // Payload Shape 2: Text payload
  if (typeof rawText === 'string') {
    const trimmed = rawText.trim();
    if (!trimmed) {
      return res.status(400).json({ error: 'Text payload is empty.' });
    }
    if (trimmed.length > MAX_TEXT_CHARS) {
      return res.status(413).json({
        error: `Text payload exceeds the ${MAX_TEXT_CHARS.toLocaleString()} character limit. Shorten the text or use Local Mode.`
      });
    }
    const hint = typeof sourceHint === 'string' && sourceHint.trim() ? sourceHint.trim() : 'text';
    parts = [
      { text: prompt },
      { text: `\n\n--- NOTICE CONTENT (${hint}) ---\n${trimmed}` }
    ];
  } else {
    // Payload Shape 1: File payload (image/png, image/jpeg, image/webp, application/pdf)
    const rawB64 = typeof base64Data === 'string' ? base64Data : imageBase64;
    if (typeof mimeType !== 'string' || !ALLOWED_MIME_TYPES.has(mimeType)) {
      return res.status(400).json({
        error: 'Unsupported mimeType. Allowed values: image/png, image/jpeg, image/webp, application/pdf.'
      });
    }
    if (typeof rawB64 !== 'string' || !rawB64.trim()) {
      return res.status(400).json({ error: 'Missing base64Data payload.' });
    }
    const cleanBase64 = rawB64.replace(/^data:[^;]+;base64,/, '').trim();
    const approxBytes = Math.floor((cleanBase64.length * 3) / 4);
    if (approxBytes > maxInlineBytes) {
      const mb = (maxInlineBytes / (1024 * 1024)).toFixed(1);
      return res.status(413).json({
        error: `File exceeds the serverless proxy limit (~${mb} MB). Switch to Local (Zero-API) Mode or Direct Browser Key in Settings.`
      });
    }
    parts = [
      { text: prompt },
      {
        inlineData: {
          mimeType,
          data: cleanBase64
        }
      }
    ];
  }

  try {
    const upstream = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(safeModel)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.1
          }
        })
      }
    );

    if (!upstream.ok) {
      return res.status(upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502).json({
        error: `Upstream AI request failed with status ${upstream.status}.`
      });
    }

    const data = await upstream.json();
    const respParts = data?.candidates?.[0]?.content?.parts;
    const outputText = Array.isArray(respParts)
      ? respParts.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('\n').trim()
      : '';

    if (!outputText) {
      return res.status(502).json({ error: 'Upstream AI returned an empty response.' });
    }

    const parsed = JSON.parse(stripMarkdownFences(outputText));
    const normalized = normalizeServerPayload(parsed);

    return res.status(200).json(normalized);
  } catch {
    return res.status(500).json({ error: 'Failed to process extraction request.' });
  }
}
