/**
 * js/ocrApi.js
 * Gemini API REST client + optional serverless proxy client.
 * Supports BOTH:
 * 1. Inline file payloads (PNG, JPEG, WebP, PDF)
 * 2. Raw text / Markdown / WhatsApp notice payloads
 */

import {
  DEFAULT_DATE_ORDER,
  DEFAULT_TIMEZONE,
  getLocalDateString,
  isValidTimeZone,
  parseAndNormalizeJson
} from './schema.js';

export const DEFAULT_MODEL = 'gemini-3.7-flash';

export const EXTRACTION_PROMPT_TEMPLATE = `You are a precise event and notice extraction engine. Read the provided input (which may be an event poster image, exam timetable, PDF document, Markdown file, or raw plain-text notice/WhatsApp message) and extract all actionable calendar events into a strict JSON object.

Reference context:
- Current local date: {{CURRENT_DATE}}
- Local timezone: {{TIMEZONE}}
- Preferred numeric date order when ambiguous: {{DATE_ORDER}}

Rules:
1. Extract EVERY distinct event, deadline, exam row, or schedule item across all pages/sections as a separate item inside the events array.
2. Universal Date Normalization:
   - Output date in strict YYYY-MM-DD format (and optional endDate in YYYY-MM-DD if the event spans multiple consecutive days, otherwise null).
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
         "endDate": "YYYY-MM-DD | null",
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

export function buildExtractionPrompt(
  currentDate,
  timeZone,
  numericDateOrder = DEFAULT_DATE_ORDER
) {
  const safeOrder = numericDateOrder === 'MDY' ? 'MDY' : 'DMY';
  return EXTRACTION_PROMPT_TEMPLATE
    .replaceAll('{{CURRENT_DATE}}', currentDate)
    .replaceAll('{{TIMEZONE}}', timeZone)
    .replaceAll('{{DATE_ORDER}}', safeOrder);
}

export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error('Failed to encode file as base64.'));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

async function buildHttpError(response, contextLabel) {
  let serverMessage = '';
  try {
    const data = await response.json();
    serverMessage = data?.error?.message || data?.error || data?.message || '';
  } catch {
    try {
      serverMessage = (await response.text()).slice(0, 240);
    } catch {
      serverMessage = '';
    }
  }

  const status = response.status;
  if (status === 401 || status === 403) {
    return new Error(`${contextLabel} authentication failed (${status}). Check your Gemini API key in Settings.`);
  }
  if (status === 404) {
    return new Error(`${contextLabel} endpoint or model not found (404). Verify the Model ID (e.g., ${DEFAULT_MODEL}) or proxy URL in Settings.`);
  }
  if (status === 413) {
    return new Error(serverMessage || `${contextLabel} rejected the file as too large (413). Use Local Mode or Direct Browser Key for large PDFs/images.`);
  }
  if (status === 429) {
    return new Error(`${contextLabel} rate limit reached (429). Wait a moment and retry, or switch to Local Mode.`);
  }
  if (status >= 500) {
    return new Error(`${contextLabel} server error (${status}). ${serverMessage || 'Please try again shortly.'}`);
  }
  return new Error(`${contextLabel} error (${status}): ${serverMessage || response.statusText || 'Request failed.'}`);
}

/**
 * Extract structured events using Gemini AI (direct browser key OR serverless proxy).
 * Accepts EITHER `{ file, mimeType }` (for images/PDFs) OR `{ rawText, sourceHint }` (for TXT/MD/raw notices).
 */
export async function extractWithAi(params) {
  const {
    file = null,
    mimeType: explicitMimeType = null,
    rawText = null,
    sourceHint = 'text',
    aiAuthMode = 'direct',
    apiKey = '',
    model = DEFAULT_MODEL,
    proxyUrl = '/api/extract',
    timeZone = DEFAULT_TIMEZONE,
    numericDateOrder = DEFAULT_DATE_ORDER,
    onProgress
  } = params;

  const isTextMode = typeof rawText === 'string';
  if (!isTextMode && !file) {
    throw new Error('Provide an image/PDF file or notice text before running AI extraction.');
  }

  const safeTz = isValidTimeZone(timeZone) ? timeZone : DEFAULT_TIMEZONE;
  const safeOrder = numericDateOrder === 'MDY' ? 'MDY' : 'DMY';
  const currentDate = getLocalDateString(safeTz);
  const safeModel = (model || DEFAULT_MODEL).trim() || DEFAULT_MODEL;

  let base64Data = null;
  let mimeType = explicitMimeType || file?.type || 'image/jpeg';

  if (isTextMode) {
    if (!rawText.trim()) {
      throw new Error('Notice text is empty. Paste an announcement or upload a file first.');
    }
    onProgress?.(20, 'Preparing notice text for AI...');
  } else {
    onProgress?.(18, mimeType === 'application/pdf' ? 'Preparing PDF payload...' : 'Preparing image payload...');
    base64Data = await fileToBase64(file);
  }

  // Proxy mode
  if (aiAuthMode === 'proxy') {
    const endpoint = (proxyUrl || '').trim();
    if (!endpoint) {
      throw new Error('Proxy URL is empty. Enter a valid endpoint (e.g., /api/extract) in Settings.');
    }

    onProgress?.(45, 'Sending payload to serverless proxy...');
    const body = isTextMode
      ? {
          rawText,
          sourceHint,
          currentDate,
          timeZone: safeTz,
          numericDateOrder: safeOrder,
          model: safeModel
        }
      : {
          mimeType,
          base64Data,
          currentDate,
          timeZone: safeTz,
          numericDateOrder: safeOrder,
          model: safeModel
        };

    let response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
    } catch {
      throw new Error(`Network or CORS error reaching proxy "${endpoint}". Verify the server is running and allows POST requests.`);
    }

    if (!response.ok) {
      throw await buildHttpError(response, 'Proxy');
    }

    onProgress?.(82, 'Normalizing extracted events...');
    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new Error('Proxy returned a non-JSON response.');
    }

    const responseText = JSON.stringify(payload, null, 2);
    const normalized = parseAndNormalizeJson(responseText, {
      refDate: currentDate,
      timeZone: safeTz,
      numericDateOrder: safeOrder
    });
    onProgress?.(100, 'AI extraction complete.');
    return { ...normalized, rawText: isTextMode ? rawText : responseText };
  }

  // Direct Gemini API mode
  const cleanKey = (apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('No Gemini API key configured. Open Settings to add your key, switch to a proxy URL, or use Local (Zero-API) Mode.');
  }

  const prompt = buildExtractionPrompt(currentDate, safeTz, safeOrder);
  const parts = isTextMode
    ? [
        { text: prompt },
        { text: `\n\n--- NOTICE CONTENT (${sourceHint}) ---\n${rawText.slice(0, 200000)}` }
      ]
    : [
        { text: prompt },
        {
          inlineData: {
            mimeType,
            data: base64Data
          }
        }
      ];

  const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(safeModel)}:generateContent`;
  onProgress?.(45, `Analyzing with ${safeModel}...`);

  let response;
  try {
    response = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cleanKey
      },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.1
        }
      })
    });
  } catch {
    throw new Error('Network or CORS error contacting Gemini API. Check your internet connection or try Local Mode.');
  }

  if (!response.ok) {
    throw await buildHttpError(response, 'Gemini API');
  }

  onProgress?.(82, 'Parsing structured response...');
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error('Gemini API returned an unreadable response.');
  }

  const candidate = data?.candidates?.[0];
  const respParts = candidate?.content?.parts;
  const outputText = Array.isArray(respParts)
    ? respParts.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('\n').trim()
    : '';

  if (!outputText) {
    const reason = candidate?.finishReason || data?.promptFeedback?.blockReason || 'empty response';
    throw new Error(`Gemini API did not return any event JSON (${reason}). Try a clearer input or Local Mode.`);
  }

  const normalized = parseAndNormalizeJson(outputText, {
    refDate: currentDate,
    timeZone: safeTz,
    numericDateOrder: safeOrder
  });
  onProgress?.(100, 'AI extraction complete.');
  return { ...normalized, rawText: isTextMode ? rawText : outputText };
}
