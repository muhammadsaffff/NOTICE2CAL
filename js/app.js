/**
 * js/app.js
 * Main controller, event wiring, multi-format routing (Image / PDF / TXT / MD / Raw Text / JSON),
 * two-part controls (Input Tabs + Local/AI engine), live 4-palette glass theme switching, and PWA bootstrap.
 */

import {
  buildGoogleCalendarUrl,
  exportIcsFile,
  generateIcsContent,
  generateSingleEventIcs,
  slugifyFilename
} from './calendarExport.js';
import {
  DEFAULT_MAX_OCR_PAGES,
  MAX_ALLOWED_OCR_PAGES,
  extractFromPdfLocal,
  inspectPdfMeta,
  readTextFile,
  validateUploadedFile
} from './docLoader.js';
import { parseTextToEvents } from './eventParser.js';
import { DEFAULT_MODEL, extractWithAi } from './ocrApi.js';
import { extractWithLocalOcr } from './ocrLocal.js';
import {
  SUPPORTED_TIMEZONES,
  generateId,
  isValidDateString,
  parseAndNormalizeJson,
  parseDateRange,
  parseFlexibleDate,
  serializeSchemaJson
} from './schema.js';
import {
  ALLOWED_PALETTES,
  PALETTE_META,
  buildSampleJsonText,
  buildSampleNoticeText,
  buildSampleTimetablePayload,
  createBlankEvent,
  createInitialState,
  saveApiKey,
  savePrefs,
  saveWorkspace
} from './state.js';
import {
  closeModal,
  openModal,
  renderErrorBanner,
  renderFilePreview,
  renderInfoBanner,
  renderProgress,
  renderResultsPanel,
  showToast,
  syncThemeAndPaletteUI
} from './ui.js';

const state = createInitialState();

function persistWorkspace() {
  saveWorkspace({
    sourceType: state.sourceType,
    events: state.events,
    rawOcrText: state.rawOcrText
  });
}

function setError(title, message, tips = []) {
  state.errorBanner = { title, message, tips };
  renderErrorBanner(state.errorBanner, () => clearError());
}

function clearError() {
  state.errorBanner = null;
  renderErrorBanner(null, () => clearError());
}

function setInfo(title, message) {
  state.infoBanner = { title, message };
  renderInfoBanner(state.infoBanner, () => clearInfo());
}

function clearInfo() {
  state.infoBanner = null;
  renderInfoBanner(null, () => clearInfo());
}

function applyThemeAndPalette(theme, palette, persist = true, notifyPalette = false) {
  const safeTheme = theme === 'light' ? 'light' : 'dark';
  const safePalette = ALLOWED_PALETTES.includes(palette) ? palette : 'aurora';
  state.prefs.theme = safeTheme;
  state.prefs.palette = safePalette;
  syncThemeAndPaletteUI(safeTheme, safePalette);
  if (persist) savePrefs(state.prefs);
  if (notifyPalette) {
    showToast(`Palette switched to ${PALETTE_META[safePalette].label}.`, 'info', 2000);
  }
}

function syncEngineHints() {
  const fileHint = document.getElementById('engine-hint-file');
  const textHint = document.getElementById('engine-hint-text');
  const fileBtnLabel = document.getElementById('btn-extract-file-label');
  const textBtnLabel = document.getElementById('btn-extract-text-label');

  const isAi = state.prefs.engine === 'ai';
  if (fileBtnLabel) fileBtnLabel.textContent = isAi ? 'Extract with AI' : 'Extract Events';
  if (textBtnLabel) textBtnLabel.textContent = isAi ? 'Extract with AI' : 'Extract Events';

  if (fileHint) {
    if (!isAi) {
      fileHint.textContent = 'Local mode runs in-browser (PDF.js for digital PDFs, Tesseract.js for images/scans, File API for TXT/MD) — zero API setup.';
    } else if (state.prefs.aiAuthMode === 'proxy') {
      fileHint.textContent = `AI Mode via serverless proxy (${state.prefs.proxyUrl || '/api/extract'}). Images & PDFs sent natively (~4 MB default cap).`;
    } else {
      fileHint.textContent = state.apiKey
        ? `AI Mode ready with ${state.prefs.model || DEFAULT_MODEL} — reads images, PDFs & text natively.`
        : 'AI Mode requires a Gemini API key or proxy URL in Settings.';
    }
  }

  if (textHint) {
    if (!isAi) {
      textHint.textContent = 'Local mode parses Markdown links, WhatsApp *bold* formatting, and pure-word or mixed dates right in your browser.';
    } else if (state.prefs.aiAuthMode === 'proxy') {
      textHint.textContent = `AI Mode sends notice text to your proxy (${state.prefs.proxyUrl || '/api/extract'}).`;
    } else {
      textHint.textContent = state.apiKey
        ? `AI Mode sends raw notice text directly to ${state.prefs.model || DEFAULT_MODEL}.`
        : 'AI Mode requires a Gemini API key or proxy URL in Settings.';
    }
  }
}

function applyInputTab(tab) {
  const safeTab = ['file', 'text', 'json'].includes(tab) ? tab : 'file';
  state.prefs.inputTab = safeTab;

  document.querySelectorAll('[role="tab"][data-input-tab]').forEach((node) => {
    const active = node.getAttribute('data-input-tab') === safeTab;
    node.setAttribute('aria-selected', active ? 'true' : 'false');
    node.setAttribute('tabindex', active ? '0' : '-1');
    node.classList.toggle('active', active);
  });

  const filePanel = document.getElementById('panel-file-input');
  const textPanel = document.getElementById('panel-text-input');
  const jsonPanel = document.getElementById('panel-json-input');
  const engineWrap = document.getElementById('engine-switch-wrap');

  if (filePanel) filePanel.hidden = safeTab !== 'file';
  if (textPanel) textPanel.hidden = safeTab !== 'text';
  if (jsonPanel) jsonPanel.hidden = safeTab !== 'json';
  if (engineWrap) engineWrap.hidden = safeTab === 'json';

  savePrefs(state.prefs);
}

function applyEngine(engine) {
  const safeEngine = engine === 'ai' ? 'ai' : 'local';
  state.prefs.engine = safeEngine;

  document.querySelectorAll('[data-engine]').forEach((btn) => {
    const active = btn.getAttribute('data-engine') === safeEngine;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  syncEngineHints();
  savePrefs(state.prefs);
}

function syncBusyState() {
  const extractFileBtn = document.getElementById('btn-extract-file');
  const extractTextBtn = document.getElementById('btn-extract-text');
  const removeBtn = document.getElementById('btn-remove-file');
  const fileInput = document.getElementById('file-input');

  if (extractFileBtn) extractFileBtn.disabled = state.isExtracting || !state.selectedFile;
  if (extractTextBtn) extractTextBtn.disabled = state.isExtracting;
  if (removeBtn) removeBtn.disabled = state.isExtracting;
  if (fileInput) fileInput.disabled = state.isExtracting;
}

async function copyToClipboard(text, successMsg) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    showToast(successMsg, 'success');
  } catch {
    showToast('Clipboard copy failed — copy manually instead.', 'error');
  }
}

/* ============================================================================
 * File Selection, Rich Preview & Clipboard Paste
 * ========================================================================== */

function clearSelectedFile() {
  if (state.selectedFileMeta?.previewUrl) {
    URL.revokeObjectURL(state.selectedFileMeta.previewUrl);
  }
  state.selectedFile = null;
  state.selectedFileMeta = null;
  const fileInput = document.getElementById('file-input');
  if (fileInput) fileInput.value = '';
  renderFilePreview(null);
  syncBusyState();
}

function readImageDimensions(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => resolve({ width: 0, height: 0 });
    img.src = url;
  });
}

async function handleSelectedFile(file) {
  clearError();
  clearInfo();

  const check = validateUploadedFile(file);
  if (!check.valid) {
    setError(check.errorTitle, check.errorMessage, [
      'Supported: PNG, JPG, WebP, PDF (max 10 MB) and TXT, MD (max 2 MB).'
    ]);
    return;
  }

  if (state.selectedFileMeta?.previewUrl) {
    URL.revokeObjectURL(state.selectedFileMeta.previewUrl);
  }

  const meta = {
    kind: check.kind,
    mimeType: check.mimeType,
    name: file.name || `upload${check.ext || ''}`,
    size: file.size
  };

  if (check.kind === 'image') {
    const previewUrl = URL.createObjectURL(file);
    const dims = await readImageDimensions(previewUrl);
    meta.previewUrl = previewUrl;
    meta.width = dims.width;
    meta.height = dims.height;
  } else if (check.kind === 'text') {
    try {
      const stats = await readTextFile(file);
      meta.lineCount = stats.lineCount;
      meta.charCount = stats.charCount;
      meta.snippet = stats.snippet;
      meta.cachedText = stats.text;
    } catch {
      setError('Unreadable text file', `Could not read "${meta.name}". Verify the file encoding is UTF-8.`);
      return;
    }
  } else if (check.kind === 'pdf') {
    // Render immediate preview, then enrich page count asynchronously
    state.selectedFile = file;
    state.selectedFileMeta = meta;
    renderFilePreview(meta);
    if (state.prefs.inputTab !== 'file') applyInputTab('file');
    syncBusyState();
    showToast(`PDF ready: ${meta.name}`, 'info', 2200);

    inspectPdfMeta(file).then((info) => {
      if (info && state.selectedFile === file) {
        meta.pageCount = info.pageCount;
        renderFilePreview(meta);
      }
    });
    return;
  }

  state.selectedFile = file;
  state.selectedFileMeta = meta;
  renderFilePreview(meta);
  if (state.prefs.inputTab !== 'file') applyInputTab('file');
  syncBusyState();
  showToast(`File ready: ${meta.name}`, 'info', 2200);
}

/* ============================================================================
 * Results Rendering & Handlers
 * ========================================================================== */

function renderAllResults() {
  renderResultsPanel(
    {
      sourceType: state.sourceType,
      events: state.events,
      rawOcrText: state.rawOcrText
    },
    {
      onFieldChange: (id, patch) => {
        const target = state.events.find((e) => e.id === id);
        if (!target) return;
        Object.assign(target, patch);
        persistWorkspace();
      },
      onSmartDateApply: (id, rawDateText) => {
        const target = state.events.find((e) => e.id === id);
        if (!target) return false;
        const rangeResult = parseDateRange(rawDateText, {
          timeZone: state.prefs.timeZone,
          numericDateOrder: state.prefs.numericDateOrder
        });
        if (rangeResult) {
          clearError();
          if (rangeResult.kind === 'range') {
            target.date = rangeResult.startDate;
            target.endDate = rangeResult.endDate;
            if (rangeResult.warnings.length) {
              target.confidence_note = rangeResult.warnings.join(' ');
            }
            persistWorkspace();
            renderAllResults();
            showToast(`Set date range to ${rangeResult.startDate} – ${rangeResult.endDate}`, 'success', 2600);
            return true;
          }
          // Discrete non-consecutive dates (e.g. Jan 9 & 12, 2027)
          target.date = rangeResult.dates[0];
          target.endDate = null;
          target.confidence_note = `Non-consecutive dates detected (${rangeResult.dates.join(', ')}); set first date — duplicate this card for additional dates.`;
          persistWorkspace();
          renderAllResults();
          showToast(`Set start date to ${rangeResult.dates[0]} (non-consecutive dates noted)`, 'warning', 3000);
          return true;
        }

        const result = parseFlexibleDate(rawDateText, {
          timeZone: state.prefs.timeZone,
          numericDateOrder: state.prefs.numericDateOrder
        });
        if (!result.date) {
          setError(
            'Could not parse date',
            result.notes[0] || `Could not parse "${rawDateText}".`,
            [
              'Try e.g. "January 9–10, 2027", "22nd of Dec, twenty twenty-six", "22/12/2026", or "Tomorrow".',
              'Impossible dates like "31 February 2026" are rejected automatically.'
            ]
          );
          showToast('Date not recognized.', 'warning', 3000);
          return false;
        }
        clearError();
        target.date = result.date;
        target.endDate = null;
        const newNote = result.notes.join(' ').trim();
        if (newNote) target.confidence_note = newNote;
        persistWorkspace();
        renderAllResults();
        showToast(`Set date to ${result.date}`, 'success', 2400);
        return true;
      },
      getGoogleCalendarUrl: (id) => {
        const target = state.events.find((e) => e.id === id);
        if (!target || !isValidDateString(target.date)) return null;
        return buildGoogleCalendarUrl(target, state.prefs.timeZone);
      },
      onDismissNote: (id) => {
        const target = state.events.find((e) => e.id === id);
        if (!target) return;
        target.confidence_note = null;
        persistWorkspace();
        renderAllResults();
      },
      onGoogleCalendar: (id) => {
        const target = state.events.find((e) => e.id === id);
        if (!target) return;
        if (!isValidDateString(target.date)) {
          setError('Missing event date', `"${target.title || 'Untitled Event'}" needs a valid date before exporting.`);
          return;
        }
        clearError();
        const url = buildGoogleCalendarUrl(target, state.prefs.timeZone);
        if (!url) return;
        window.open(url, '_blank', 'noopener,noreferrer');
        showToast('Opened Google Calendar draft in a new tab.', 'success');
      },
      onDownloadIcs: (id) => {
        const target = state.events.find((e) => e.id === id);
        if (!target) return Promise.resolve();
        const res = generateSingleEventIcs(target, state.prefs.timeZone);
        if (!res.ics) {
          setError('Missing event date', `"${target.title || 'Untitled Event'}" needs a valid date before exporting .ics.`);
          return Promise.resolve();
        }
        clearError();
        return exportIcsFile(res.ics, slugifyFilename(target.title), { preferShare: true }).then((outcome) => {
          if (outcome?.method === 'downloaded') {
            showToast(`Saved ${outcome.filename} — open it to add to your calendar`, 'success');
          }
        });
      },
      onDuplicate: (id) => {
        const idx = state.events.findIndex((e) => e.id === id);
        if (idx === -1) return;
        state.events.splice(idx + 1, 0, {
          ...state.events[idx],
          id: generateId(),
          title: `${state.events[idx].title} (Copy)`
        });
        persistWorkspace();
        renderAllResults();
        showToast('Event duplicated.', 'info', 2000);
      },
      onDelete: (id) => {
        const idx = state.events.findIndex((e) => e.id === id);
        if (idx === -1) return;
        const [removed] = state.events.splice(idx, 1);
        persistWorkspace();
        renderAllResults();
        showToast(`Deleted "${removed?.title || 'event'}".`, 'info', 2200);
      }
    }
  );
}

/* ============================================================================
 * Extraction Pipelines (File & Raw Notice Text)
 * ========================================================================== */

async function runFileExtraction() {
  if (state.isExtracting || !state.selectedFile || !state.selectedFileMeta) return;

  clearError();
  clearInfo();
  state.isExtracting = true;
  syncBusyState();

  const meta = state.selectedFileMeta;
  const onProgress = (pct, message) => renderProgress('file', { active: true, pct, message });

  try {
    let result;
    if (state.prefs.engine === 'ai') {
      if (meta.kind === 'text') {
        const text = meta.cachedText ?? (await readTextFile(state.selectedFile)).text;
        result = await extractWithAi({
          rawText: text,
          sourceHint: meta.mimeType === 'text/markdown' ? 'markdown' : 'text file',
          aiAuthMode: state.prefs.aiAuthMode,
          apiKey: state.apiKey,
          model: state.prefs.model || DEFAULT_MODEL,
          proxyUrl: state.prefs.proxyUrl,
          timeZone: state.prefs.timeZone,
          numericDateOrder: state.prefs.numericDateOrder,
          onProgress
        });
      } else {
        result = await extractWithAi({
          file: state.selectedFile,
          mimeType: meta.mimeType,
          aiAuthMode: state.prefs.aiAuthMode,
          apiKey: state.apiKey,
          model: state.prefs.model || DEFAULT_MODEL,
          proxyUrl: state.prefs.proxyUrl,
          timeZone: state.prefs.timeZone,
          numericDateOrder: state.prefs.numericDateOrder,
          onProgress
        });
      }
    } else {
      // Local zero-API routing
      if (meta.kind === 'image') {
        result = await extractWithLocalOcr(state.selectedFile, {
          highContrast: state.prefs.highContrastOcr,
          timeZone: state.prefs.timeZone,
          numericDateOrder: state.prefs.numericDateOrder,
          onProgress
        });
      } else if (meta.kind === 'pdf') {
        result = await extractFromPdfLocal(state.selectedFile, {
          highContrast: state.prefs.highContrastOcr,
          maxOcrPages: state.prefs.maxOcrPages,
          timeZone: state.prefs.timeZone,
          numericDateOrder: state.prefs.numericDateOrder,
          onProgress
        });
        if (result.pageCount && !meta.pageCount) {
          meta.pageCount = result.pageCount;
          renderFilePreview(meta);
        }
        if (result.notice) {
          setInfo('PDF OCR page limit reached', result.notice);
        }
      } else {
        onProgress(30, 'Reading text file...');
        const text = meta.cachedText ?? (await readTextFile(state.selectedFile)).text;
        onProgress(70, 'Structuring events...');
        result = parseTextToEvents(text, {
          timeZone: state.prefs.timeZone,
          numericDateOrder: state.prefs.numericDateOrder,
          sourceHint: 'text',
          originLabel: meta.mimeType === 'text/markdown' ? 'local Markdown parser' : 'local text parser'
        });
        onProgress(100, `Extracted ${result.events.length} event${result.events.length === 1 ? '' : 's'}.`);
      }
    }

    state.sourceType = result.source_type;
    state.events = result.events;
    state.rawOcrText = result.rawText || '';
    persistWorkspace();
    renderAllResults();

    showToast(`Extracted ${state.events.length} event${state.events.length === 1 ? '' : 's'}.`, 'success');
    document.getElementById('results-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    const tips = state.prefs.engine === 'ai'
      ? [
          'Check your Gemini API key or serverless proxy URL in Settings.',
          'Large PDFs may exceed serverless proxy limits (~4 MB) — switch to Local Mode or Direct Browser Key.',
          'Verify Model ID is valid (e.g., gemini-3.7-flash or gemini-2.5-flash).'
        ]
      : [
          'If this PDF is password-protected, unlock it first and re-upload.',
          'For faded scans, enable "High-contrast OCR preprocessing" in Settings.',
          'Try AI Mode for stylized posters or dense multi-column layouts.'
        ];
    setError('Extraction failed', err?.message || 'Unexpected extraction error.', tips);
  } finally {
    state.isExtracting = false;
    syncBusyState();
    window.setTimeout(() => {
      if (!state.isExtracting) renderProgress('file', { active: false });
    }, 650);
  }
}

async function runTextExtraction() {
  if (state.isExtracting) return;
  const textarea = document.getElementById('notice-text-textarea');
  const rawText = textarea?.value || '';
  if (!rawText.trim()) {
    setError('Notice text is empty', 'Paste an announcement, email, or WhatsApp message first — or click "Load Sample Notice".');
    return;
  }

  clearError();
  clearInfo();
  state.isExtracting = true;
  syncBusyState();
  const onProgress = (pct, message) => renderProgress('text', { active: true, pct, message });

  try {
    let result;
    if (state.prefs.engine === 'ai') {
      result = await extractWithAi({
        rawText,
        sourceHint: 'raw notice text',
        aiAuthMode: state.prefs.aiAuthMode,
        apiKey: state.apiKey,
        model: state.prefs.model || DEFAULT_MODEL,
        proxyUrl: state.prefs.proxyUrl,
        timeZone: state.prefs.timeZone,
        numericDateOrder: state.prefs.numericDateOrder,
        onProgress
      });
    } else {
      onProgress(35, 'Cleaning formatting & finding dates...');
      result = parseTextToEvents(rawText, {
        timeZone: state.prefs.timeZone,
        numericDateOrder: state.prefs.numericDateOrder,
        sourceHint: 'notice',
        originLabel: 'local notice parser'
      });
      onProgress(100, `Extracted ${result.events.length} event${result.events.length === 1 ? '' : 's'}.`);
    }

    state.sourceType = result.source_type;
    state.events = result.events;
    state.rawOcrText = result.rawText || rawText;
    persistWorkspace();
    renderAllResults();

    showToast(`Extracted ${state.events.length} event${state.events.length === 1 ? '' : 's'}.`, 'success');
    document.getElementById('results-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    setError('Text extraction failed', err?.message || 'Unexpected error.', [
      'Check your Gemini API key or proxy URL in Settings, or switch to Local (Zero-API) mode.'
    ]);
  } finally {
    state.isExtracting = false;
    syncBusyState();
    window.setTimeout(() => {
      if (!state.isExtracting) renderProgress('text', { active: false });
    }, 650);
  }
}

function loadSampleTimetable() {
  clearError();
  clearInfo();
  const sample = buildSampleTimetablePayload(state.prefs.timeZone, state.prefs.numericDateOrder);
  state.sourceType = sample.source_type;
  state.events = sample.events;
  state.rawOcrText = [
    'SAMPLE COLLEGE NOTICE & TIMETABLE',
    '1. AI & Web Systems Hands-on Workshop | 22nd of December, twenty twenty-six | 14:00 - 16:30 | Seminar Hall B, CS Block | Fee: ₹100 | https://forms.gle/notice2cal-sample-workshop',
    '2. CS301 Operating Systems Mid-Sem Exam | FN Slot (Forenoon) | LH-204, Main Academic Block',
    '3. Mini-Project Abstract Submission Deadline | All-day deadline | Online Portal | https://unstop.com/notice2cal-project-portal'
  ].join('\n');
  persistWorkspace();
  renderAllResults();
  showToast('Loaded sample 3-event college timetable.', 'success');
  document.getElementById('results-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function parseJsonInput() {
  clearError();
  clearInfo();
  const raw = document.getElementById('json-input-textarea')?.value || '';
  try {
    const normalized = parseAndNormalizeJson(raw, {
      timeZone: state.prefs.timeZone,
      numericDateOrder: state.prefs.numericDateOrder
    });
    state.sourceType = normalized.source_type;
    state.events = normalized.events;
    state.rawOcrText = '';
    persistWorkspace();
    renderAllResults();
    showToast(`Parsed ${normalized.events.length} event${normalized.events.length === 1 ? '' : 's'} from JSON.`, 'success');
    document.getElementById('results-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    setError(
      'Invalid JSON input',
      err?.message || 'Could not parse JSON.',
      [
        'Markdown code fences (```json ... ```) are stripped automatically.',
        'Click "Insert Sample JSON" to see a working example with mixed/word dates.'
      ]
    );
  }
}

/* ============================================================================
 * Settings Modal
 * ========================================================================== */

function populateTimezoneSelect() {
  const select = document.getElementById('setting-timezone');
  if (!select) return;
  select.replaceChildren();
  for (const tz of SUPPORTED_TIMEZONES) {
    const opt = document.createElement('option');
    opt.value = tz.value;
    opt.textContent = tz.label;
    select.appendChild(opt);
  }
}

function syncSettingsAuthVisibility() {
  const isDirect = document.getElementById('auth-mode-direct')?.checked !== false;
  const keyGroup = document.getElementById('setting-api-key-group');
  const proxyGroup = document.getElementById('setting-proxy-url-group');
  if (keyGroup) keyGroup.hidden = !isDirect;
  if (proxyGroup) proxyGroup.hidden = isDirect;
}

function openSettingsModal() {
  const themeSel = document.getElementById('setting-theme');
  const dateOrderSel = document.getElementById('setting-date-order');
  const modeDirect = document.getElementById('auth-mode-direct');
  const modeProxy = document.getElementById('auth-mode-proxy');
  const keyInput = document.getElementById('setting-api-key');
  const proxyInput = document.getElementById('setting-proxy-url');
  const modelInput = document.getElementById('setting-model');
  const tzSelect = document.getElementById('setting-timezone');
  const maxPagesInput = document.getElementById('setting-max-ocr-pages');
  const hcToggle = document.getElementById('setting-high-contrast');

  if (themeSel) themeSel.value = state.prefs.theme;
  if (dateOrderSel) dateOrderSel.value = state.prefs.numericDateOrder;
  if (modeDirect) modeDirect.checked = state.prefs.aiAuthMode !== 'proxy';
  if (modeProxy) modeProxy.checked = state.prefs.aiAuthMode === 'proxy';
  if (keyInput) {
    keyInput.value = state.apiKey || '';
    keyInput.type = 'password';
  }
  const revealBtn = document.getElementById('btn-toggle-key-visibility');
  if (revealBtn) revealBtn.textContent = 'Show';
  if (proxyInput) proxyInput.value = state.prefs.proxyUrl || '/api/extract';
  if (modelInput) modelInput.value = state.prefs.model || DEFAULT_MODEL;
  if (tzSelect) tzSelect.value = state.prefs.timeZone;
  if (maxPagesInput) maxPagesInput.value = String(state.prefs.maxOcrPages || DEFAULT_MAX_OCR_PAGES);
  if (hcToggle) hcToggle.checked = Boolean(state.prefs.highContrastOcr);

  syncThemeAndPaletteUI(state.prefs.theme, state.prefs.palette);
  syncSettingsAuthVisibility();
  openModal('settings-modal');
}

function saveSettingsFromModal(e) {
  e.preventDefault();
  const themeSel = document.getElementById('setting-theme');
  const dateOrderSel = document.getElementById('setting-date-order');
  const modeProxy = document.getElementById('auth-mode-proxy');
  const keyInput = document.getElementById('setting-api-key');
  const proxyInput = document.getElementById('setting-proxy-url');
  const modelInput = document.getElementById('setting-model');
  const tzSelect = document.getElementById('setting-timezone');
  const maxPagesInput = document.getElementById('setting-max-ocr-pages');
  const hcToggle = document.getElementById('setting-high-contrast');

  state.prefs.theme = themeSel?.value === 'light' ? 'light' : 'dark';
  state.prefs.numericDateOrder = dateOrderSel?.value === 'MDY' ? 'MDY' : 'DMY';
  state.prefs.aiAuthMode = modeProxy?.checked ? 'proxy' : 'direct';
  state.prefs.proxyUrl = proxyInput?.value.trim() || '/api/extract';
  state.prefs.model = modelInput?.value.trim() || DEFAULT_MODEL;
  state.prefs.timeZone = tzSelect?.value || state.prefs.timeZone;
  const parsedMax = Number(maxPagesInput?.value);
  state.prefs.maxOcrPages = Number.isFinite(parsedMax) && parsedMax >= 1
    ? Math.min(MAX_ALLOWED_OCR_PAGES, Math.round(parsedMax))
    : DEFAULT_MAX_OCR_PAGES;
  state.prefs.highContrastOcr = Boolean(hcToggle?.checked);

  state.apiKey = keyInput?.value.trim() || '';
  saveApiKey(state.apiKey);
  savePrefs(state.prefs);

  applyThemeAndPalette(state.prefs.theme, state.prefs.palette, false);
  syncEngineHints();
  closeModal('settings-modal');
  showToast('Settings saved.', 'success');
}

/* ============================================================================
 * Event Wiring & Init
 * ========================================================================== */

function wireEventListeners() {
  // Header theme toggle
  document.getElementById('btn-theme-toggle')?.addEventListener('click', () => {
    applyThemeAndPalette(state.prefs.theme === 'dark' ? 'light' : 'dark', state.prefs.palette, true);
  });

  // Header live palette swatches
  document.querySelectorAll('[data-palette-pick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyThemeAndPalette(state.prefs.theme, btn.getAttribute('data-palette-pick'), true, true);
    });
  });

  // Settings live palette cards
  document.querySelectorAll('[data-settings-palette]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyThemeAndPalette(state.prefs.theme, btn.getAttribute('data-settings-palette'), true, true);
    });
  });

  // Live theme preview in Settings select
  document.getElementById('setting-theme')?.addEventListener('change', (e) => {
    applyThemeAndPalette(e.target.value, state.prefs.palette, false);
  });

  // Settings modal open/save
  document.getElementById('btn-open-settings')?.addEventListener('click', openSettingsModal);
  document.getElementById('settings-form')?.addEventListener('submit', saveSettingsFromModal);
  document.getElementById('auth-mode-direct')?.addEventListener('change', syncSettingsAuthVisibility);
  document.getElementById('auth-mode-proxy')?.addEventListener('change', syncSettingsAuthVisibility);

  document.getElementById('btn-toggle-key-visibility')?.addEventListener('click', (e) => {
    const keyInput = document.getElementById('setting-api-key');
    if (!keyInput) return;
    const isHidden = keyInput.type === 'password';
    keyInput.type = isHidden ? 'text' : 'password';
    e.currentTarget.textContent = isHidden ? 'Hide' : 'Show';
  });

  document.getElementById('btn-clear-api-key')?.addEventListener('click', () => {
    const keyInput = document.getElementById('setting-api-key');
    if (keyInput) keyInput.value = '';
    state.apiKey = '';
    saveApiKey('');
    showToast('Stored API key cleared from browser.', 'info');
  });

  // Modal close triggers
  document.querySelectorAll('[data-modal-close]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const modal = btn.closest('.modal-backdrop');
      if (modal?.id) closeModal(modal.id);
    });
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop && backdrop.id) closeModal(backdrop.id);
    });
  });

  // Input tabs + keyboard arrow support
  const tabList = document.querySelector('[role="tablist"]');
  const tabs = Array.from(document.querySelectorAll('[role="tab"][data-input-tab]'));
  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      clearError();
      applyInputTab(tab.getAttribute('data-input-tab'));
    });
  });
  tabList?.addEventListener('keydown', (e) => {
    const idx = tabs.indexOf(document.activeElement);
    if (idx === -1) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = tabs[(idx + 1) % tabs.length];
      next.focus();
      applyInputTab(next.getAttribute('data-input-tab'));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = tabs[(idx - 1 + tabs.length) % tabs.length];
      prev.focus();
      applyInputTab(prev.getAttribute('data-input-tab'));
    }
  });

  // Extraction engine switch (Local / AI Mode)
  document.querySelectorAll('[data-engine]').forEach((btn) => {
    btn.addEventListener('click', () => {
      clearError();
      applyEngine(btn.getAttribute('data-engine'));
    });
  });

  // Upload dropzone
  const dropzone = document.getElementById('upload-dropzone');
  const fileInput = document.getElementById('file-input');
  document.getElementById('btn-browse-file')?.addEventListener('click', () => fileInput?.click());
  fileInput?.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) handleSelectedFile(file);
  });

  if (dropzone) {
    ['dragenter', 'dragover'].forEach((evt) => {
      dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.add('drag-over');
      });
    });
    ['dragleave', 'drop'].forEach((evt) => {
      dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropzone.classList.remove('drag-over');
      });
    });
    dropzone.addEventListener('drop', (e) => {
      const file = e.dataTransfer?.files?.[0];
      if (file) handleSelectedFile(file);
    });
    dropzone.addEventListener('click', (e) => {
      if (e.target === dropzone && !state.selectedFile) fileInput?.click();
    });
  }

  // Global clipboard paste: handle images & copied files, NEVER hijack plain text paste inside inputs/textareas
  document.addEventListener('paste', (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;

    const target = e.target;
    const isEditable = target instanceof HTMLElement && (
      target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.isContentEditable
    );

    for (const item of items) {
      if (item.kind === 'file') {
        const blob = item.getAsFile();
        if (!blob) continue;
        // Inside text inputs/textareas, only intercept image files if user pasted a screenshot
        if (isEditable && !blob.type.startsWith('image/')) continue;
        e.preventDefault();
        const ext = blob.type === 'application/pdf' ? 'pdf' : (blob.type.split('/')[1] || 'png');
        const file = blob.name && blob.name !== 'image.png'
          ? blob
          : new File([blob], `clipboard-${Date.now()}.${ext}`, { type: blob.type });
        handleSelectedFile(file);
        return;
      }
    }
  });

  // Upload File panel actions
  document.getElementById('btn-remove-file')?.addEventListener('click', clearSelectedFile);
  document.getElementById('btn-extract-file')?.addEventListener('click', runFileExtraction);
  document.getElementById('btn-load-sample')?.addEventListener('click', loadSampleTimetable);

  // Paste Notice Text panel actions
  const noticeTextarea = document.getElementById('notice-text-textarea');
  const charCounter = document.getElementById('notice-char-count');
  const updateCharCount = () => {
    if (charCounter && noticeTextarea) {
      charCounter.textContent = `${noticeTextarea.value.length.toLocaleString()} chars`;
    }
  };
  noticeTextarea?.addEventListener('input', updateCharCount);

  document.getElementById('btn-extract-text')?.addEventListener('click', runTextExtraction);
  document.getElementById('btn-load-sample-notice')?.addEventListener('click', () => {
    if (!noticeTextarea) return;
    noticeTextarea.value = buildSampleNoticeText();
    updateCharCount();
    noticeTextarea.focus();
    showToast('Loaded sample WhatsApp-style notice.', 'info', 2200);
  });
  document.getElementById('btn-clear-notice-text')?.addEventListener('click', () => {
    if (!noticeTextarea) return;
    noticeTextarea.value = '';
    updateCharCount();
    noticeTextarea.focus();
  });

  // Paste JSON actions
  document.getElementById('btn-parse-json')?.addEventListener('click', parseJsonInput);
  document.getElementById('btn-insert-sample-json')?.addEventListener('click', () => {
    const textarea = document.getElementById('json-input-textarea');
    if (!textarea) return;
    textarea.value = buildSampleJsonText();
    textarea.focus();
    showToast('Sample JSON inserted (includes mixed/word dates).', 'info', 2200);
  });

  // Results bulk actions
  document.getElementById('source-type-select')?.addEventListener('change', (e) => {
    state.sourceType = e.target.value;
    persistWorkspace();
  });
  document.getElementById('btn-add-event')?.addEventListener('click', () => {
    state.events.push(createBlankEvent(state.prefs.timeZone));
    persistWorkspace();
    renderAllResults();
    showToast('Added a new event card.', 'info', 2000);
  });
  document.getElementById('btn-copy-json')?.addEventListener('click', () => {
    copyToClipboard(serializeSchemaJson(state.sourceType, state.events), 'Copied normalized JSON to clipboard.');
  });
  document.getElementById('btn-copy-raw-ocr')?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!state.rawOcrText) return;
    copyToClipboard(state.rawOcrText, 'Copied raw extracted text.');
  });
  document.getElementById('btn-download-all-ics')?.addEventListener('click', () => {
    const res = generateIcsContent(state.events, state.prefs.timeZone);
    if (!res.ics) {
      setError('No exportable events', 'Every event is missing a valid date. Set at least one date before downloading.');
      return;
    }
    clearError();
    exportIcsFile(res.ics, 'notice2cal-events.ics', { preferShare: false }).then(() => {
      if (res.skippedCount > 0) {
        showToast(
          `Exported ${res.exportedCount} event${res.exportedCount === 1 ? '' : 's'} (skipped ${res.skippedCount} missing a date).`,
          'warning',
          4500
        );
      } else {
        showToast(`Exported ${res.exportedCount} event${res.exportedCount === 1 ? '' : 's'} to notice2cal-events.ics`, 'success');
      }
    });
  });

  // Clear All confirm modal
  document.getElementById('btn-clear-all')?.addEventListener('click', () => openModal('confirm-clear-modal'));
  document.getElementById('btn-confirm-clear')?.addEventListener('click', () => {
    state.events = [];
    state.rawOcrText = '';
    state.sourceType = 'other';
    persistWorkspace();
    renderAllResults();
    clearError();
    clearInfo();
    closeModal('confirm-clear-modal');
    showToast('Cleared all events.', 'info');
  });
}

const SHARE_CACHE_NAME = 'notice2cal-share-v1';

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
    return;
  }
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

/**
 * Consume an incoming Android Web Share Target payload (?share-target=1 or ?share-target=error).
 * Cleans the URL via history.replaceState, reads & deletes cached entries using the SW scope,
 * and routes shared files to Upload File or shared text/title/url to Paste Notice Text.
 */
async function consumeShareTargetPayload() {
  const params = new URLSearchParams(window.location.search);
  const flag = params.get('share-target');
  if (!flag) return;

  // Clean URL immediately so refreshes never re-import the same share
  params.delete('share-target');
  const nextQuery = params.toString();
  const cleanUrl = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}${window.location.hash}`;
  window.history.replaceState(null, '', cleanUrl);

  if (flag === 'error') {
    setError(
      'Could not read shared content',
      'Notice2Cal could not process the item shared from the other app.',
      ['Try downloading or copying the notice and uploading/pasting it directly.']
    );
    return;
  }

  if (flag !== '1' || !('caches' in window)) return;

  try {
    let scope = new URL('./', window.location.href).href;
    if ('serviceWorker' in navigator) {
      try {
        const reg = await Promise.race([
          navigator.serviceWorker.ready,
          new Promise((resolve) => window.setTimeout(() => resolve(null), 1500))
        ]);
        if (reg?.scope) scope = reg.scope;
      } catch {
        // Fallback to current directory scope
      }
    }

    const shareCache = await caches.open(SHARE_CACHE_NAME);
    const metaKey = new URL('__share-meta', scope).href;
    const metaRes = await shareCache.match(metaKey);
    if (!metaRes) return;

    const meta = await metaRes.json();
    const sharedFiles = Array.isArray(meta?.files) ? meta.files : [];

    let firstFile = null;
    if (sharedFiles.length > 0) {
      const firstMeta = sharedFiles[0];
      const fileRes = await shareCache.match(firstMeta.cacheKey);
      if (fileRes) {
        const blob = await fileRes.blob();
        const fileName = firstMeta.name || 'shared-file';
        const fileType = firstMeta.type || (blob.type !== 'application/octet-stream' ? blob.type : '');
        firstFile = new File([blob], fileName, { type: fileType });
      }
    }

    // Delete all cached share entries cleanly so nothing lingers
    const allKeys = await shareCache.keys();
    await Promise.all(allKeys.map((req) => shareCache.delete(req)));

    if (firstFile) {
      applyInputTab('file');
      await handleSelectedFile(firstFile);
      if (sharedFiles.length > 1) {
        setInfo(
          'Multiple files shared',
          `Loaded the first file ("${firstFile.name}"). ${sharedFiles.length - 1} additional file${sharedFiles.length - 1 === 1 ? ' was' : 's were'} skipped because Notice2Cal processes one file at a time.`
        );
        showToast(`Loaded "${firstFile.name}" (first of ${sharedFiles.length} shared files).`, 'warning', 4200);
      } else {
        showToast(`Shared file "${firstFile.name}" loaded — click Extract Events.`, 'success', 3200);
      }
      return;
    }

    // Shared text / title / url fallback
    const sharedTitle = typeof meta?.title === 'string' ? meta.title.trim() : '';
    const sharedText = typeof meta?.text === 'string' ? meta.text.trim() : '';
    const sharedUrl = typeof meta?.url === 'string' ? meta.url.trim() : '';

    const parts = [];
    if (sharedTitle && !sharedText.includes(sharedTitle)) {
      parts.push(sharedTitle);
    }
    if (sharedText) {
      parts.push(sharedText);
    }
    // Avoid duplicating the URL when Android already embedded it inside shared text
    if (sharedUrl && !parts.some((p) => p.includes(sharedUrl))) {
      parts.push(sharedUrl);
    }

    const combined = parts.join('\n\n').trim();
    if (combined) {
      applyInputTab('text');
      const textarea = document.getElementById('notice-text-textarea');
      const charCounter = document.getElementById('notice-char-count');
      if (textarea) {
        textarea.value = combined;
        textarea.focus();
      }
      if (charCounter) {
        charCounter.textContent = `${combined.length.toLocaleString()} chars`;
      }
      showToast('Shared notice text loaded — click Extract Events.', 'success', 3200);
    }
  } catch {
    setError(
      'Share import failed',
      'Something went wrong while loading the shared item from browser storage.',
      ['Try pasting or uploading the notice manually.']
    );
  }
}

function init() {
  populateTimezoneSelect();
  applyThemeAndPalette(state.prefs.theme, state.prefs.palette, false);
  applyInputTab(state.prefs.inputTab);
  applyEngine(state.prefs.engine);
  syncBusyState();
  renderAllResults();
  wireEventListeners();
  registerServiceWorker();
  consumeShareTargetPayload();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
