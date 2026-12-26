/**
 * js/ui.js
 * Safe DOM rendering (zero untrusted innerHTML), rich file previews, event cards,
 * frosted modals, toasts, banners, and live palette/theme synchronization.
 */

import { isMobileExportDevice } from './calendarExport.js';
import { formatFileSize, isSafeHttpUrl, isValidDateString, timeToMinutes } from './schema.js';
import { PALETTE_META } from './state.js';

const DESKTOP_ICS_TIP_KEY = 'notice2cal.desktop_ics_tip_dismissed.v1';

function el(tag, opts = {}) {
  const node = document.createElement(tag);
  if (opts.className) node.className = opts.className;
  if (opts.text !== undefined && opts.text !== null) node.textContent = String(opts.text);
  if (opts.attrs) {
    for (const [k, v] of Object.entries(opts.attrs)) {
      if (v === false || v === null || v === undefined) continue;
      if (v === true) node.setAttribute(k, '');
      else node.setAttribute(k, String(v));
    }
  }
  return node;
}

function createSvgIcon(pathData, size = 16, viewBox = '0 0 24 24') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', pathData);
  svg.appendChild(path);
  return svg;
}

const ICONS = {
  calendarPlus: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM12 14v4M10 16h4',
  download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
  copy: 'M9 9h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V11a2 2 0 0 1 2-2zM5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1',
  trash: 'M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6',
  external: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14L21 3',
  alert: 'M12 9v4M12 17h.01M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z',
  info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01',
  fileDoc: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M16 13H8M16 17H8',
  close: 'M18 6L6 18M6 6l12 12'
};

/**
 * Sync document theme, palette, meta[name="theme-color"], header swatches, and Settings picker.
 */
export function syncThemeAndPaletteUI(theme, palette) {
  const safeTheme = theme === 'light' ? 'light' : 'dark';
  const meta = PALETTE_META[palette] || PALETTE_META.aurora;

  document.documentElement.dataset.theme = safeTheme;
  document.documentElement.dataset.palette = meta.id;

  const metaTag = document.querySelector('meta[name="theme-color"]');
  if (metaTag) {
    metaTag.setAttribute('content', safeTheme === 'light' ? meta.themeColorLight : meta.themeColorDark);
  }

  const toggleBtn = document.getElementById('btn-theme-toggle');
  const sunIcon = document.getElementById('icon-sun');
  const moonIcon = document.getElementById('icon-moon');
  if (toggleBtn) {
    toggleBtn.setAttribute('aria-label', safeTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    toggleBtn.setAttribute('title', safeTheme === 'dark' ? 'Light theme' : 'Dark theme');
  }
  if (sunIcon && moonIcon) {
    sunIcon.hidden = safeTheme === 'light';
    moonIcon.hidden = safeTheme === 'dark';
  }

  document.querySelectorAll('[data-palette-pick]').forEach((btn) => {
    const active = btn.getAttribute('data-palette-pick') === meta.id;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  document.querySelectorAll('[data-settings-palette]').forEach((btn) => {
    const active = btn.getAttribute('data-settings-palette') === meta.id;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  const themeSelect = document.getElementById('setting-theme');
  if (themeSelect && themeSelect.value !== safeTheme) {
    themeSelect.value = safeTheme;
  }
}

/**
 * Show a polite frosted toast notification.
 */
export function showToast(message, variant = 'info', durationMs = 3200) {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = el('div', {
    className: `toast toast-${variant}`,
    attrs: { role: 'status' }
  });
  const text = el('span', { text: message });
  const closeBtn = el('button', {
    className: 'toast-close',
    attrs: { type: 'button', 'aria-label': 'Dismiss notification' }
  });
  closeBtn.appendChild(createSvgIcon(ICONS.close, 14));

  const remove = () => {
    toast.classList.add('toast-leaving');
    window.setTimeout(() => toast.remove(), 220);
  };

  closeBtn.addEventListener('click', remove);
  toast.append(text, closeBtn);
  container.appendChild(toast);

  window.setTimeout(remove, durationMs);
}

/**
 * Render an inline error or info banner safely.
 */
function renderBanner(slotId, banner, variant, onDismiss) {
  const root = document.getElementById(slotId);
  if (!root) return;
  root.replaceChildren();

  if (!banner) {
    root.hidden = true;
    return;
  }

  root.hidden = false;
  const box = el('div', {
    className: `banner banner-${variant}`,
    attrs: { role: variant === 'error' ? 'alert' : 'status' }
  });

  const iconWrap = el('div', { className: 'banner-icon' });
  iconWrap.appendChild(createSvgIcon(variant === 'error' ? ICONS.alert : ICONS.info, 18));

  const body = el('div', { className: 'banner-body' });
  body.appendChild(el('strong', { className: 'banner-title', text: banner.title || '' }));
  body.appendChild(el('p', { className: 'banner-message', text: banner.message || '' }));

  if (Array.isArray(banner.tips) && banner.tips.length > 0) {
    const ul = el('ul', { className: 'banner-tips' });
    for (const tip of banner.tips) ul.appendChild(el('li', { text: tip }));
    body.appendChild(ul);
  }

  const dismissBtn = el('button', {
    className: 'icon-btn banner-close',
    attrs: { type: 'button', 'aria-label': 'Dismiss message' }
  });
  dismissBtn.appendChild(createSvgIcon(ICONS.close, 16));
  dismissBtn.addEventListener('click', onDismiss);

  box.append(iconWrap, body, dismissBtn);
  root.appendChild(box);
}

export function renderErrorBanner(banner, onDismiss) {
  renderBanner('error-banner-slot', banner, 'error', onDismiss);
}

export function renderInfoBanner(banner, onDismiss) {
  renderBanner('info-banner-slot', banner, 'info', onDismiss);
}

/**
 * Render rich file preview card tailored to Image, PDF, or TXT/MD.
 */
export function renderFilePreview(meta) {
  const prompt = document.getElementById('dropzone-prompt');
  const card = document.getElementById('file-preview-card');
  const thumb = document.getElementById('preview-thumbnail');
  const badge = document.getElementById('preview-file-badge');
  const nameEl = document.getElementById('preview-name');
  const metaEl = document.getElementById('preview-meta');
  const snippetEl = document.getElementById('preview-snippet');

  if (!prompt || !card) return;

  if (!meta) {
    prompt.hidden = false;
    card.hidden = true;
    return;
  }

  prompt.hidden = true;
  card.hidden = false;
  if (nameEl) nameEl.textContent = meta.name || 'file';

  if (meta.kind === 'image' && meta.previewUrl) {
    if (thumb) {
      thumb.src = meta.previewUrl;
      thumb.alt = `Preview of ${meta.name}`;
      thumb.hidden = false;
    }
    if (badge) badge.hidden = true;
    if (metaEl) {
      const dims = meta.width && meta.height ? `${meta.width} × ${meta.height} px · ` : '';
      metaEl.textContent = `${dims}${formatFileSize(meta.size)}`;
    }
    if (snippetEl) snippetEl.hidden = true;
  } else if (meta.kind === 'pdf') {
    if (thumb) thumb.hidden = true;
    if (badge) {
      badge.replaceChildren(createSvgIcon(ICONS.fileDoc, 22), el('span', { text: 'PDF' }));
      badge.hidden = false;
    }
    if (metaEl) {
      const pages = meta.pageCount ? `${meta.pageCount} page${meta.pageCount === 1 ? '' : 's'} · ` : '';
      metaEl.textContent = `${pages}${formatFileSize(meta.size)}`;
    }
    if (snippetEl) snippetEl.hidden = true;
  } else {
    // text / markdown
    if (thumb) thumb.hidden = true;
    const isMd = meta.mimeType === 'text/markdown' || /\.(?:md|markdown)$/i.test(meta.name || '');
    if (badge) {
      badge.replaceChildren(createSvgIcon(ICONS.fileDoc, 22), el('span', { text: isMd ? 'MD' : 'TXT' }));
      badge.hidden = false;
    }
    if (metaEl) {
      const lines = meta.lineCount ? `${meta.lineCount} lines · ` : '';
      const chars = meta.charCount !== undefined ? `${meta.charCount.toLocaleString()} chars · ` : '';
      metaEl.textContent = `${lines}${chars}${formatFileSize(meta.size)}`;
    }
    if (snippetEl) {
      snippetEl.textContent = meta.snippet || '';
      snippetEl.hidden = !meta.snippet;
    }
  }
}

/**
 * Build an editable frosted glass event card strictly via document.createElement.
 */
function buildEventCard(evt, index, handlers) {
  const card = el('article', {
    className: 'event-card glass',
    attrs: { 'data-event-id': evt.id }
  });

  const missingDate = !isValidDateString(evt.date);
  const effectiveEndDate = isValidDateString(evt.endDate) && evt.date && evt.endDate > evt.date ? evt.endDate : '';
  const hasTimeOrderIssue =
    !evt.all_day &&
    !effectiveEndDate &&
    evt.start_time &&
    evt.end_time &&
    timeToMinutes(evt.end_time) !== null &&
    timeToMinutes(evt.start_time) !== null &&
    timeToMinutes(evt.end_time) <= timeToMinutes(evt.start_time);

  // Header index + title
  const cardHead = el('div', { className: 'event-card-head' });
  cardHead.appendChild(el('span', { className: 'event-index', text: `#${index + 1}` }));
  const titleId = `evt-title-${evt.id}`;
  const titleWrap = el('div', { className: 'field field-grow' });
  titleWrap.appendChild(el('label', { className: 'sr-only', text: 'Event title', attrs: { for: titleId } }));
  const titleInput = el('input', {
    className: 'input input-title',
    attrs: {
      id: titleId,
      type: 'text',
      placeholder: 'Event title',
      value: evt.title || '',
      maxlength: '160'
    }
  });
  titleInput.addEventListener('input', () => handlers.onFieldChange(evt.id, { title: titleInput.value }));
  titleWrap.appendChild(titleInput);
  cardHead.appendChild(titleWrap);
  card.appendChild(cardHead);

  // Semantic confidence_note callout bar
  if (evt.confidence_note) {
    const noteBar = el('div', { className: 'confidence-note', attrs: { role: 'note' } });
    const noteIcon = el('span', { className: 'confidence-note-icon' });
    noteIcon.appendChild(createSvgIcon(ICONS.alert, 14));
    const noteText = el('span', { className: 'confidence-note-text', text: evt.confidence_note });
    const noteClose = el('button', {
      className: 'confidence-note-dismiss',
      attrs: { type: 'button', 'aria-label': 'Dismiss note' }
    });
    noteClose.appendChild(createSvgIcon(ICONS.close, 13));
    noteClose.addEventListener('click', () => handlers.onDismissNote(evt.id));
    noteBar.append(noteIcon, noteText, noteClose);
    card.appendChild(noteBar);
  }

  // Schedule row
  const scheduleGrid = el('div', { className: 'event-grid event-grid-schedule' });

  const dateId = `evt-date-${evt.id}`;
  const dateWrap = el('div', { className: 'field' });
  dateWrap.appendChild(el('label', { className: 'field-label', text: 'Date', attrs: { for: dateId } }));
  const dateInput = el('input', {
    className: `input input-mono${missingDate ? ' input-warning' : ''}`,
    attrs: {
      id: dateId,
      type: 'date',
      value: evt.date || '',
      'aria-invalid': missingDate ? 'true' : null
    }
  });
  const dateHint = el('span', {
    className: 'field-hint field-hint-warning',
    text: 'Required for export'
  });
  dateHint.hidden = !missingDate;
  dateWrap.append(dateInput, dateHint);

  const endDateId = `evt-enddate-${evt.id}`;
  const endDateWrap = el('div', { className: 'field' });
  endDateWrap.appendChild(el('label', { className: 'field-label', text: 'End Date (optional)', attrs: { for: endDateId } }));
  const endDateInput = el('input', {
    className: 'input input-mono',
    attrs: {
      id: endDateId,
      type: 'date',
      value: effectiveEndDate
    }
  });
  endDateWrap.appendChild(endDateInput);

  const allDayId = `evt-allday-${evt.id}`;
  const allDayWrap = el('div', { className: 'field field-checkbox-wrap' });
  const allDayLabel = el('label', { className: 'checkbox-label', attrs: { for: allDayId } });
  const allDayInput = el('input', {
    className: 'checkbox-input',
    attrs: { id: allDayId, type: 'checkbox', checked: Boolean(evt.all_day) }
  });
  allDayLabel.append(allDayInput, el('span', { text: 'All-day' }));
  allDayWrap.appendChild(allDayLabel);

  const startId = `evt-start-${evt.id}`;
  const startWrap = el('div', { className: 'field field-time' });
  startWrap.hidden = Boolean(evt.all_day);
  startWrap.appendChild(el('label', { className: 'field-label', text: 'Start', attrs: { for: startId } }));
  const startInput = el('input', {
    className: 'input input-mono',
    attrs: { id: startId, type: 'time', value: evt.start_time || '', disabled: Boolean(evt.all_day) }
  });
  startWrap.appendChild(startInput);

  const endId = `evt-end-${evt.id}`;
  const endWrap = el('div', { className: 'field field-time' });
  endWrap.hidden = Boolean(evt.all_day);
  endWrap.appendChild(el('label', { className: 'field-label', text: 'End', attrs: { for: endId } }));
  const endInput = el('input', {
    className: `input input-mono${hasTimeOrderIssue ? ' input-warning' : ''}`,
    attrs: { id: endId, type: 'time', value: evt.end_time || '', disabled: Boolean(evt.all_day) }
  });
  endWrap.appendChild(endInput);

  const timeWarn = el('p', {
    className: 'field-hint field-hint-warning time-order-warning',
    text: 'End time is before or equal to start time — export will roll end date to the next day.'
  });
  timeWarn.hidden = !hasTimeOrderIssue;

  const syncTimeWarning = () => {
    const s = timeToMinutes(startInput.value);
    const e = timeToMinutes(endInput.value);
    const multiDay = Boolean(endDateInput.value && dateInput.value && endDateInput.value > dateInput.value);
    const bad = !allDayInput.checked && !multiDay && s !== null && e !== null && e <= s;
    endInput.classList.toggle('input-warning', bad);
    timeWarn.hidden = !bad;
  };

  dateInput.addEventListener('change', () => {
    const val = dateInput.value || null;
    const missing = !isValidDateString(val);
    dateInput.classList.toggle('input-warning', missing);
    dateInput.setAttribute('aria-invalid', missing ? 'true' : 'false');
    dateHint.hidden = !missing;
    if (endDateInput.value && val && endDateInput.value <= val) {
      endDateInput.value = '';
      handlers.onFieldChange(evt.id, { date: val, endDate: null });
    } else {
      handlers.onFieldChange(evt.id, { date: val });
    }
    syncTimeWarning();
    syncGcalHref?.();
  });

  endDateInput.addEventListener('change', () => {
    const val = endDateInput.value || null;
    if (val && dateInput.value && val < dateInput.value) {
      endDateInput.value = '';
      handlers.onFieldChange(evt.id, { endDate: null });
    } else if (val && dateInput.value && val === dateInput.value) {
      endDateInput.value = '';
      handlers.onFieldChange(evt.id, { endDate: null });
    } else {
      handlers.onFieldChange(evt.id, { endDate: val });
    }
    syncTimeWarning();
    syncGcalHref?.();
  });

  allDayInput.addEventListener('change', () => {
    const checked = allDayInput.checked;
    startWrap.hidden = checked;
    endWrap.hidden = checked;
    startInput.disabled = checked;
    endInput.disabled = checked;
    if (checked) {
      handlers.onFieldChange(evt.id, { all_day: true, start_time: null, end_time: null });
    } else {
      const nextStart = startInput.value || '10:00';
      const nextEnd = endInput.value || '11:00';
      startInput.value = nextStart;
      endInput.value = nextEnd;
      handlers.onFieldChange(evt.id, { all_day: false, start_time: nextStart, end_time: nextEnd });
    }
    syncTimeWarning();
  });

  startInput.addEventListener('change', () => {
    handlers.onFieldChange(evt.id, { start_time: startInput.value || null });
    syncTimeWarning();
  });

  endInput.addEventListener('change', () => {
    handlers.onFieldChange(evt.id, { end_time: endInput.value || null });
    syncTimeWarning();
  });

  scheduleGrid.append(dateWrap, endDateWrap, allDayWrap, startWrap, endWrap);

  // Smart flexible date input row
  const smartDateId = `evt-smartdate-${evt.id}`;
  const smartWrap = el('div', { className: 'field smart-date-row' });
  smartWrap.appendChild(
    el('label', {
      className: 'field-label',
      text: 'Type date or range (words or numbers)',
      attrs: { for: smartDateId }
    })
  );
  const smartGroup = el('div', { className: 'input-with-action' });
  const smartInput = el('input', {
    className: 'input input-sm',
    attrs: {
      id: smartDateId,
      type: 'text',
      placeholder: "e.g., January 9–10, 2027 or 22nd Dec '26"
    }
  });
  const smartApplyBtn = el('button', {
    className: 'btn btn-secondary btn-sm',
    attrs: { type: 'button' },
    text: 'Apply'
  });

  const triggerSmartParse = () => {
    const raw = smartInput.value.trim();
    if (!raw) return;
    if (handlers.onSmartDateApply?.(evt.id, raw)) {
      smartInput.value = '';
    }
  };
  smartApplyBtn.addEventListener('click', triggerSmartParse);
  smartInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      triggerSmartParse();
    }
  });
  smartGroup.append(smartInput, smartApplyBtn);
  smartWrap.appendChild(smartGroup);

  card.append(scheduleGrid, timeWarn, smartWrap);

  // Venue & Registration URL
  const metaGrid = el('div', { className: 'event-grid event-grid-meta' });

  const venueId = `evt-venue-${evt.id}`;
  const venueWrap = el('div', { className: 'field' });
  venueWrap.appendChild(el('label', { className: 'field-label', text: 'Venue / Room', attrs: { for: venueId } }));
  const venueInput = el('input', {
    className: 'input',
    attrs: {
      id: venueId,
      type: 'text',
      placeholder: 'e.g., Seminar Hall B or Online',
      value: evt.venue || ''
    }
  });
  venueInput.addEventListener('input', () => {
    handlers.onFieldChange(evt.id, { venue: venueInput.value.trim() || null });
  });
  venueWrap.appendChild(venueInput);

  const urlId = `evt-url-${evt.id}`;
  const urlWrap = el('div', { className: 'field' });
  urlWrap.appendChild(el('label', { className: 'field-label', text: 'Registration URL', attrs: { for: urlId } }));
  const urlInputGroup = el('div', { className: 'input-with-action' });
  const urlInput = el('input', {
    className: 'input',
    attrs: { id: urlId, type: 'url', placeholder: 'https://...', value: evt.registration_url || '' }
  });
  const externalLink = el('a', {
    className: 'icon-btn',
    attrs: {
      href: isSafeHttpUrl(evt.registration_url) ? evt.registration_url.trim() : null,
      target: '_blank',
      rel: 'noopener noreferrer',
      title: 'Open registration link',
      'aria-label': 'Open registration link in new tab'
    }
  });
  externalLink.appendChild(createSvgIcon(ICONS.external, 15));
  externalLink.hidden = !isSafeHttpUrl(evt.registration_url);

  urlInput.addEventListener('input', () => {
    const raw = urlInput.value.trim();
    if (isSafeHttpUrl(raw)) {
      externalLink.setAttribute('href', raw);
      externalLink.hidden = false;
    } else {
      externalLink.removeAttribute('href');
      externalLink.hidden = true;
    }
    handlers.onFieldChange(evt.id, { registration_url: raw || null });
  });

  urlInputGroup.append(urlInput, externalLink);
  urlWrap.appendChild(urlInputGroup);
  metaGrid.append(venueWrap, urlWrap);
  card.appendChild(metaGrid);

  // Description
  const descId = `evt-desc-${evt.id}`;
  const descWrap = el('div', { className: 'field' });
  descWrap.appendChild(el('label', { className: 'field-label', text: 'Description', attrs: { for: descId } }));
  const descInput = el('textarea', {
    className: 'textarea textarea-compact',
    attrs: { id: descId, rows: '2', placeholder: 'Fees, prerequisites, contact info, or key instructions...' }
  });
  descInput.value = evt.description || '';
  descInput.addEventListener('input', () => handlers.onFieldChange(evt.id, { description: descInput.value }));
  descWrap.appendChild(descInput);
  card.appendChild(descWrap);

  // Card footer actions: Local .ics primary button FIRST, Google Calendar secondary external link SECOND
  const footer = el('div', { className: 'event-card-footer' });
  const exportActions = el('div', { className: 'btn-group' });

  const icsBtn = el('button', {
    className: 'btn btn-primary btn-sm',
    attrs: {
      type: 'button',
      title: 'Export .ics file to your device calendar',
      'aria-label': 'Export .ics file to your device calendar'
    }
  });
  icsBtn.append(createSvgIcon(ICONS.download, 14), el('span', { text: 'Export .ics' }));
  icsBtn.addEventListener('click', () => {
    if (icsBtn.disabled) return;
    icsBtn.disabled = true;
    Promise.resolve(handlers.onDownloadIcs(evt.id)).finally(() => {
      icsBtn.disabled = false;
    });
  });

  const gcalLink = el('a', {
    className: 'btn btn-secondary btn-sm',
    attrs: {
      target: '_blank',
      rel: 'noopener noreferrer',
      referrerpolicy: 'no-referrer',
      title: 'Open in Google Calendar (external link)',
      'aria-label': 'Open in Google Calendar (external link)'
    }
  });
  gcalLink.append(createSvgIcon(ICONS.calendarPlus, 14), el('span', { text: 'Google Calendar' }));

  const syncGcalHref = () => {
    const rawGcalUrl = handlers.getGoogleCalendarUrl ? handlers.getGoogleCalendarUrl(evt.id) : null;
    if (isSafeHttpUrl(rawGcalUrl)) {
      gcalLink.setAttribute('href', rawGcalUrl.trim());
      gcalLink.removeAttribute('aria-disabled');
    } else {
      gcalLink.removeAttribute('href');
      gcalLink.setAttribute('aria-disabled', 'true');
    }
  };
  syncGcalHref();

  gcalLink.addEventListener('click', (e) => {
    if (!gcalLink.getAttribute('href')) {
      e.preventDefault();
      handlers.onGoogleCalendar?.(evt.id);
    }
  });

  titleInput.addEventListener('input', syncGcalHref);
  allDayInput.addEventListener('change', syncGcalHref);
  startInput.addEventListener('change', syncGcalHref);
  endInput.addEventListener('change', syncGcalHref);
  venueInput.addEventListener('input', syncGcalHref);
  urlInput.addEventListener('input', syncGcalHref);
  descInput.addEventListener('input', syncGcalHref);

  exportActions.append(icsBtn, gcalLink);

  const manageActions = el('div', { className: 'btn-group' });
  const dupBtn = el('button', { className: 'btn btn-ghost btn-sm', attrs: { type: 'button' } });
  dupBtn.append(createSvgIcon(ICONS.copy, 14), el('span', { text: 'Duplicate' }));
  dupBtn.addEventListener('click', () => handlers.onDuplicate(evt.id));

  const delBtn = el('button', { className: 'btn btn-ghost btn-danger-hover btn-sm', attrs: { type: 'button' } });
  delBtn.append(createSvgIcon(ICONS.trash, 14), el('span', { text: 'Delete' }));
  delBtn.addEventListener('click', () => handlers.onDelete(evt.id));
  manageActions.append(dupBtn, delBtn);

  footer.append(exportActions, manageActions);
  card.appendChild(footer);

  return card;
}

export function renderResultsPanel(data, handlers) {
  const section = document.getElementById('results-section');
  const list = document.getElementById('events-list');
  const countEl = document.getElementById('event-count');
  const sourceSelect = document.getElementById('source-type-select');
  const rawDrawer = document.getElementById('raw-ocr-drawer');
  const rawPre = document.getElementById('raw-ocr-text');
  const emptyState = document.getElementById('results-empty');
  const bulkIcsBtn = document.getElementById('btn-download-all-ics');
  const copyJsonBtn = document.getElementById('btn-copy-json');
  const clearAllBtn = document.getElementById('btn-clear-all');

  if (!section || !list) return;

  const events = Array.isArray(data.events) ? data.events : [];
  const hasEvents = events.length > 0;
  const hasRaw = Boolean(data.rawOcrText && data.rawOcrText.trim());

  section.hidden = !hasEvents && !hasRaw;
  if (countEl) countEl.textContent = `${events.length} event${events.length === 1 ? '' : 's'}`;
  if (sourceSelect) sourceSelect.value = data.sourceType || 'other';
  if (bulkIcsBtn) bulkIcsBtn.disabled = !hasEvents;
  if (copyJsonBtn) copyJsonBtn.disabled = !hasEvents;
  if (clearAllBtn) clearAllBtn.disabled = !hasEvents && !hasRaw;
  if (emptyState) emptyState.hidden = hasEvents;

  list.replaceChildren();
  const frag = document.createDocumentFragment();
  events.forEach((evt, index) => frag.appendChild(buildEventCard(evt, index, handlers)));
  list.appendChild(frag);

  if (rawDrawer && rawPre) {
    rawDrawer.hidden = !hasRaw;
    rawPre.textContent = hasRaw ? data.rawOcrText : '';
  }

  // Desktop-only one-time dismissible tip near bulk export bar
  let tipEl = document.getElementById('desktop-ics-tip');
  let tipDismissed = false;
  try {
    tipDismissed = localStorage.getItem(DESKTOP_ICS_TIP_KEY) === '1';
  } catch {
    tipDismissed = false;
  }

  if (hasEvents && !isMobileExportDevice() && !tipDismissed) {
    if (!tipEl) {
      tipEl = el('div', {
        className: 'desktop-export-tip',
        attrs: { id: 'desktop-ics-tip', role: 'note' }
      });
      const tipText = el('span', {
        className: 'desktop-export-tip-text',
        text: "Tip: After your first download, enable 'Always open files of this type' in your browser (or set a default app for .ics) for one-click calendar opening."
      });
      const dismissBtn = el('button', {
        className: 'desktop-export-tip-dismiss',
        attrs: { type: 'button', 'aria-label': 'Dismiss tip' }
      });
      dismissBtn.appendChild(createSvgIcon(ICONS.close, 13));
      dismissBtn.addEventListener('click', () => {
        try {
          localStorage.setItem(DESKTOP_ICS_TIP_KEY, '1');
        } catch {
          // Ignore storage errors
        }
        tipEl?.remove();
      });
      tipEl.append(tipText, dismissBtn);
      const toolbar = section.querySelector('.results-toolbar');
      if (toolbar && toolbar.parentNode === section) {
        toolbar.insertAdjacentElement('afterend', tipEl);
      } else {
        section.insertBefore(tipEl, list);
      }
    }
  } else if (tipEl) {
    tipEl.remove();
  }
}

/* ============================================================================
 * Accessible Modal Focus Trap
 * ========================================================================== */
const FOCUSABLE_SELECTOR = [
  'a[href]', 'button:not([disabled])', 'input:not([disabled])',
  'select:not([disabled])', 'textarea:not([disabled])', '[tabindex]:not([tabindex="-1"])'
].join(', ');

let lastFocusedElement = null;
let activeModalEl = null;

function handleModalKeydown(e) {
  if (!activeModalEl) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    activeModalEl.querySelector('[data-modal-close]')?.click();
    return;
  }
  if (e.key === 'Tab') {
    const focusables = Array.from(activeModalEl.querySelectorAll(FOCUSABLE_SELECTOR))
      .filter((node) => node.offsetParent !== null);
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
}

export function openModal(modalId) {
  const modal = document.getElementById(modalId);
  if (!modal) return;
  lastFocusedElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  activeModalEl = modal;
  modal.hidden = false;
  document.body.classList.add('modal-open');
  document.addEventListener('keydown', handleModalKeydown);
  const target = modal.querySelector('[data-autofocus]') || modal.querySelector(FOCUSABLE_SELECTOR);
  window.requestAnimationFrame(() => target?.focus());
}

export function closeModal(modalId) {
  const modal = document.getElementById(modalId);
  if (!modal || modal.hidden) return;
  modal.hidden = true;
  document.body.classList.remove('modal-open');
  document.removeEventListener('keydown', handleModalKeydown);
  activeModalEl = null;
  if (lastFocusedElement && typeof lastFocusedElement.focus === 'function') {
    lastFocusedElement.focus();
    lastFocusedElement = null;
  }
}

export function renderProgress(target, status) {
  const isText = target === 'text';
  const wrap = document.getElementById(isText ? 'text-extraction-progress' : 'extraction-progress');
  const bar = document.getElementById(isText ? 'text-progress-fill' : 'progress-bar-fill');
  const label = document.getElementById(isText ? 'text-progress-status' : 'progress-status-text');
  const pctText = document.getElementById(isText ? 'text-progress-pct' : 'progress-pct');

  if (!wrap || !bar || !label) return;
  if (!status.active) {
    wrap.hidden = true;
    bar.style.width = '0%';
    bar.parentElement?.setAttribute('aria-valuenow', '0');
    return;
  }

  const pct = Math.max(0, Math.min(100, Math.round(status.pct ?? 0)));
  wrap.hidden = false;
  bar.style.width = `${pct}%`;
  bar.parentElement?.setAttribute('aria-valuenow', String(pct));
  label.textContent = status.message || 'Processing...';
  if (pctText) pctText.textContent = `${pct}%`;
}
