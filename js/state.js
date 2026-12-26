/**
 * js/state.js
 * Central state store, localStorage persistence, palette metadata, and sample datasets.
 */

import { DEFAULT_MAX_OCR_PAGES, MAX_ALLOWED_OCR_PAGES } from './docLoader.js';
import { DEFAULT_MODEL } from './ocrApi.js';
import {
  ALLOWED_DATE_ORDERS,
  ALLOWED_SOURCE_TYPES,
  DEFAULT_DATE_ORDER,
  DEFAULT_TIMEZONE,
  addDaysToDateString,
  generateId,
  getLocalDateString,
  isValidTimeZone,
  normalizeExtractionResult
} from './schema.js';

export const ALLOWED_PALETTES = Object.freeze(['aurora', 'sunset', 'emerald', 'burgundy']);

export const PALETTE_META = Object.freeze({
  aurora: {
    id: 'aurora',
    label: 'Aurora Glass',
    shortLabel: 'Aurora',
    swatch: 'linear-gradient(135deg, #4f46e5 0%, #9333ea 52%, #06b6d4 100%)',
    themeColorDark: '#070817',
    themeColorLight: '#f2f5ff'
  },
  sunset: {
    id: 'sunset',
    label: 'Sunset Coral',
    shortLabel: 'Sunset',
    swatch: 'linear-gradient(135deg, #c2410c 0%, #e11d48 54%, #e879f9 100%)',
    themeColorDark: '#130812',
    themeColorLight: '#fff6f2'
  },
  emerald: {
    id: 'emerald',
    label: 'Emerald Ocean',
    shortLabel: 'Emerald',
    swatch: 'linear-gradient(135deg, #047857 0%, #0f766e 50%, #38bdf8 100%)',
    themeColorDark: '#041315',
    themeColorLight: '#f0fdfb'
  },
  burgundy: {
    id: 'burgundy',
    label: 'Burgundy Gold',
    shortLabel: 'Burgundy',
    swatch: 'linear-gradient(135deg, #6d102c 0%, #9f1239 54%, #d97706 100%)',
    themeColorDark: '#14050b',
    themeColorLight: '#fdf7f2'
  }
});

const STORAGE_KEYS = Object.freeze({
  workspace: 'notice2cal.workspace.v1',
  prefs: 'notice2cal.prefs.v2',
  apiKey: 'notice2cal.gemini_api_key.v1'
});

const DEFAULT_PREFS = Object.freeze({
  theme: 'dark', // 'dark' | 'light'
  palette: 'aurora', // 'aurora' | 'sunset' | 'emerald' | 'burgundy'
  inputTab: 'file', // 'file' | 'text' | 'json'
  engine: 'local', // 'local' | 'ai'
  aiAuthMode: 'direct', // 'direct' | 'proxy'
  proxyUrl: '/api/extract',
  model: DEFAULT_MODEL,
  timeZone: DEFAULT_TIMEZONE,
  numericDateOrder: DEFAULT_DATE_ORDER,
  highContrastOcr: false,
  maxOcrPages: DEFAULT_MAX_OCR_PAGES
});

function safeReadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function safeWriteJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function loadPrefs() {
  // Fall back gently to legacy v1 prefs key if present
  const saved = safeReadJson(STORAGE_KEYS.prefs, null) || safeReadJson('notice2cal.prefs.v1', {});

  const theme = saved?.theme === 'light' ? 'light' : 'dark';
  const palette = ALLOWED_PALETTES.includes(saved?.palette) ? saved.palette : 'aurora';
  const inputTab = ['file', 'text', 'json'].includes(saved?.inputTab) ? saved.inputTab : 'file';
  const engine = saved?.engine === 'ai' ? 'ai' : (saved?.mode === 'ai' ? 'ai' : 'local');
  const aiAuthMode = saved?.aiAuthMode === 'proxy' ? 'proxy' : 'direct';
  const proxyUrl = typeof saved?.proxyUrl === 'string' && saved.proxyUrl.trim()
    ? saved.proxyUrl.trim()
    : '/api/extract';
  const model = typeof saved?.model === 'string' && saved.model.trim()
    ? saved.model.trim()
    : DEFAULT_MODEL;
  const timeZone = isValidTimeZone(saved?.timeZone) ? saved.timeZone : DEFAULT_TIMEZONE;
  const numericDateOrder = ALLOWED_DATE_ORDERS.includes(saved?.numericDateOrder)
    ? saved.numericDateOrder
    : DEFAULT_DATE_ORDER;
  const highContrastOcr = Boolean(saved?.highContrastOcr);
  const rawMaxPages = Number(saved?.maxOcrPages);
  const maxOcrPages = Number.isFinite(rawMaxPages) && rawMaxPages >= 1
    ? Math.min(MAX_ALLOWED_OCR_PAGES, Math.round(rawMaxPages))
    : DEFAULT_MAX_OCR_PAGES;

  return {
    theme,
    palette,
    inputTab,
    engine,
    aiAuthMode,
    proxyUrl,
    model,
    timeZone,
    numericDateOrder,
    highContrastOcr,
    maxOcrPages
  };
}

export function savePrefs(prefs) {
  safeWriteJson(STORAGE_KEYS.prefs, {
    theme: prefs.theme === 'light' ? 'light' : 'dark',
    palette: ALLOWED_PALETTES.includes(prefs.palette) ? prefs.palette : 'aurora',
    inputTab: ['file', 'text', 'json'].includes(prefs.inputTab) ? prefs.inputTab : 'file',
    engine: prefs.engine === 'ai' ? 'ai' : 'local',
    aiAuthMode: prefs.aiAuthMode === 'proxy' ? 'proxy' : 'direct',
    proxyUrl: String(prefs.proxyUrl || '/api/extract').trim(),
    model: String(prefs.model || DEFAULT_MODEL).trim(),
    timeZone: isValidTimeZone(prefs.timeZone) ? prefs.timeZone : DEFAULT_TIMEZONE,
    numericDateOrder: ALLOWED_DATE_ORDERS.includes(prefs.numericDateOrder)
      ? prefs.numericDateOrder
      : DEFAULT_DATE_ORDER,
    highContrastOcr: Boolean(prefs.highContrastOcr),
    maxOcrPages: Math.max(1, Math.min(MAX_ALLOWED_OCR_PAGES, Number(prefs.maxOcrPages) || DEFAULT_MAX_OCR_PAGES))
  });
}

export function loadApiKey() {
  try {
    return localStorage.getItem(STORAGE_KEYS.apiKey) || '';
  } catch {
    return '';
  }
}

export function saveApiKey(key) {
  try {
    const clean = String(key || '').trim();
    if (!clean) localStorage.removeItem(STORAGE_KEYS.apiKey);
    else localStorage.setItem(STORAGE_KEYS.apiKey, clean);
  } catch {
    // Ignore storage errors
  }
}

export function loadWorkspace(timeZone = DEFAULT_TIMEZONE, numericDateOrder = DEFAULT_DATE_ORDER) {
  const saved = safeReadJson(STORAGE_KEYS.workspace, null);
  if (!saved || typeof saved !== 'object' || !Array.isArray(saved.events)) {
    return { sourceType: 'other', events: [], rawOcrText: '' };
  }

  try {
    const normalized = normalizeExtractionResult(
      { source_type: saved.sourceType || saved.source_type || 'other', events: saved.events },
      { timeZone, numericDateOrder }
    );
    return {
      sourceType: normalized.source_type,
      events: normalized.events,
      rawOcrText: typeof saved.rawOcrText === 'string' ? saved.rawOcrText : ''
    };
  } catch {
    return { sourceType: 'other', events: [], rawOcrText: '' };
  }
}

export function saveWorkspace(workspace) {
  const safeType = ALLOWED_SOURCE_TYPES.includes(workspace.sourceType) ? workspace.sourceType : 'other';
  safeWriteJson(STORAGE_KEYS.workspace, {
    sourceType: safeType,
    events: Array.isArray(workspace.events) ? workspace.events : [],
    rawOcrText: typeof workspace.rawOcrText === 'string' ? workspace.rawOcrText : ''
  });
}

/**
 * Sample 3-event college timetable (includes mixed/word date + FN slot + all-day deadline).
 */
export function buildSampleTimetablePayload(
  timeZone = DEFAULT_TIMEZONE,
  numericDateOrder = DEFAULT_DATE_ORDER
) {
  const today = getLocalDateString(timeZone);
  const examDate = addDaysToDateString(today, 5);
  const deadlineDate = addDaysToDateString(today, 7);

  return normalizeExtractionResult(
    {
      source_type: 'timetable',
      events: [
        {
          id: generateId(),
          title: 'AI & Web Systems Hands-on Workshop',
          date: '22nd of December, twenty twenty-six',
          all_day: false,
          start_time: '14:00',
          end_time: '16:30',
          venue: 'Seminar Hall B, CS Block',
          description: 'Bring a laptop with Node.js and VS Code installed. Registration fee: ₹100 for non-club members. Contact: Aarav (98765-43210).',
          registration_url: 'https://forms.gle/notice2cal-sample-workshop',
          confidence_note: null
        },
        {
          id: generateId(),
          title: 'CS301 Operating Systems Mid-Sem Exam',
          date: examDate,
          all_day: false,
          start_time: '09:30',
          end_time: '12:30',
          venue: 'LH-204, Main Academic Block',
          description: 'Carry college ID card and printed hall ticket. Closed-book exam covering Units 1–3; arrive 20 minutes early.',
          registration_url: null,
          confidence_note: 'Assumed Forenoon/FN slot (09:30–12:30) — please confirm with department notice.'
        },
        {
          id: generateId(),
          title: 'Mini-Project Abstract Submission Deadline',
          date: deadlineDate,
          all_day: true,
          start_time: null,
          end_time: null,
          venue: 'Online Portal',
          description: 'Upload a 1-page PDF abstract with team members and faculty guide approval. Late submissions lose 10% marks.',
          registration_url: 'https://unstop.com/notice2cal-project-portal',
          confidence_note: 'Pure deadline with no cutoff time printed; marked as all-day.'
        }
      ]
    },
    { timeZone, numericDateOrder }
  );
}

/**
 * Sample WhatsApp-style raw notice text for "Load Sample Notice".
 */
export function buildSampleNoticeText() {
  return [
    '*📢 Department Notice — Upcoming Events*',
    '',
    '*AI Systems Hands-on Workshop*',
    'Date: *22nd of December, twenty twenty-six*',
    'Time: 10 AM onwards',
    'Venue: Seminar Hall B, CS Block',
    'Fee: ₹100. Register here: [RSVP Form](https://forms.gle/notice2cal-sample)',
    '',
    '*CS301 Operating Systems Internal Exam*',
    'Date: _26th December 2026_ | FN slot',
    'Venue: LH-204, Main Block',
    'Bring college ID card & hall ticket.'
  ].join('\n');
}

/**
 * Sample JSON string containing literal mixed/word dates for "Insert Sample JSON".
 */
export function buildSampleJsonText() {
  return JSON.stringify(
    {
      source_type: 'timetable',
      events: [
        {
          title: 'AI & Web Systems Hands-on Workshop',
          date: '22nd of December, twenty twenty-six',
          all_day: false,
          start_time: '14:00',
          end_time: '16:30',
          venue: 'Seminar Hall B, CS Block',
          description: 'Bring a laptop and student ID. Registration fee: ₹100.',
          registration_url: 'forms.gle/notice2cal-sample-workshop',
          confidence_note: null
        },
        {
          title: 'CS301 Operating Systems Mid-Sem Exam',
          date: 'Twenty-sixth December 2026',
          all_day: false,
          start_time: 'FN',
          end_time: null,
          venue: 'LH-204, Main Academic Block',
          description: 'Closed-book exam covering Units 1–3.',
          registration_url: null,
          confidence_note: null
        },
        {
          title: 'Mini-Project Abstract Submission Deadline',
          date: 'fifth of January, two thousand and twenty-seven',
          all_day: true,
          start_time: null,
          end_time: null,
          venue: 'Online Portal',
          description: 'Upload a 1-page PDF abstract with faculty guide approval.',
          registration_url: 'https://unstop.com/notice2cal-project-portal',
          confidence_note: null
        }
      ]
    },
    null,
    2
  );
}

export function createBlankEvent(timeZone = DEFAULT_TIMEZONE) {
  return {
    id: generateId(),
    title: 'New Event',
    date: getLocalDateString(timeZone),
    endDate: null,
    all_day: false,
    start_time: '10:00',
    end_time: '11:00',
    venue: null,
    description: '',
    registration_url: null,
    confidence_note: null
  };
}

export function createInitialState() {
  const prefs = loadPrefs();
  const apiKey = loadApiKey();
  const workspace = loadWorkspace(prefs.timeZone, prefs.numericDateOrder);

  return {
    prefs,
    apiKey,
    sourceType: workspace.sourceType,
    events: workspace.events,
    rawOcrText: workspace.rawOcrText,
    selectedFile: null,
    selectedFileMeta: null, // { kind: 'image'|'pdf'|'text', mimeType, name, size, previewUrl?, width?, height?, pageCount?, lineCount?, charCount?, snippet? }
    isExtracting: false,
    errorBanner: null,
    infoBanner: null
  };
}

export { DEFAULT_PREFS };
