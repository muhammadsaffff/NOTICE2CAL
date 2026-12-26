/**
 * js/docLoader.js
 * File type/extension validation, metadata previews, PDF.js dynamic ESM loader
 * (with matching workerSrc), digital vs scanned PDF router, and TXT/MD file reader.
 */

import { parseTextToEvents } from './eventParser.js';
import { preprocessImageForOcr, recognizeCanvasWithOcr } from './ocrLocal.js';
import { DEFAULT_DATE_ORDER, DEFAULT_TIMEZONE, formatFileSize } from './schema.js';

const PDFJS_VERSION = '4.10.38';
const PDFJS_ESM_URL = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build/pdf.min.mjs`;
const PDFJS_WORKER_URL = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build/pdf.worker.min.mjs`;

export const MAX_IMAGE_OR_PDF_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024; // 2 MB
export const DEFAULT_MAX_OCR_PAGES = 5;
export const MAX_ALLOWED_OCR_PAGES = 15;
const SCANNED_PAGE_MIN_CHARS = 25;

let pdfjsLibPromise = null;

/**
 * Determine supported Notice2Cal file kind using BOTH MIME type and lowercase extension fallback
 * (crucial because many browsers report an empty file.type for .md files).
 *
 * @param {File} file
 * @returns {{
 *   valid: boolean,
 *   kind?: 'image' | 'pdf' | 'text',
 *   mimeType?: string,
 *   ext?: string,
 *   errorTitle?: string,
 *   errorMessage?: string
 * }}
 */
export function validateUploadedFile(file) {
  if (!file) {
    return { valid: false, errorTitle: 'No file selected', errorMessage: 'Choose an image, PDF, TXT, or Markdown file.' };
  }

  const name = String(file.name || '').toLowerCase();
  const dotIdx = name.lastIndexOf('.');
  const ext = dotIdx >= 0 ? name.slice(dotIdx) : '';
  const type = String(file.type || '').toLowerCase();

  let kind = null;
  let mimeType = type;

  if (type === 'image/png' || ext === '.png') {
    kind = 'image';
    mimeType = 'image/png';
  } else if (type === 'image/jpeg' || type === 'image/jpg' || ext === '.jpg' || ext === '.jpeg') {
    kind = 'image';
    mimeType = 'image/jpeg';
  } else if (type === 'image/webp' || ext === '.webp') {
    kind = 'image';
    mimeType = 'image/webp';
  } else if (type === 'application/pdf' || ext === '.pdf') {
    kind = 'pdf';
    mimeType = 'application/pdf';
  } else if (type === 'text/plain' || ext === '.txt') {
    kind = 'text';
    mimeType = 'text/plain';
  } else if (type === 'text/markdown' || type === 'text/x-markdown' || ext === '.md' || ext === '.markdown') {
    kind = 'text';
    mimeType = 'text/markdown';
  }

  if (!kind) {
    return {
      valid: false,
      errorTitle: 'Unsupported file type',
      errorMessage: `"${file.name}" (${type || ext || 'unknown'}) is not supported. Use PNG, JPG, WebP, PDF, TXT, or MD files.`
    };
  }

  const limit = kind === 'text' ? MAX_TEXT_FILE_BYTES : MAX_IMAGE_OR_PDF_BYTES;
  if (file.size > limit) {
    return {
      valid: false,
      errorTitle: 'File too large',
      errorMessage: `"${file.name}" is ${formatFileSize(file.size)}, exceeding the ${formatFileSize(limit)} limit for ${kind.toUpperCase()} files.`
    };
  }

  return { valid: true, kind, mimeType, ext };
}

/**
 * Dynamically load PDF.js via ESM from jsDelivr with an explicitly matched workerSrc.
 */
async function loadPdfJs() {
  if (pdfjsLibPromise) return pdfjsLibPromise;

  pdfjsLibPromise = import(PDFJS_ESM_URL)
    .then((mod) => {
      if (!mod || typeof mod.getDocument !== 'function') {
        throw new Error('PDF.js loaded without getDocument API.');
      }
      if (mod.GlobalWorkerOptions) {
        mod.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
      }
      return mod;
    })
    .catch((err) => {
      pdfjsLibPromise = null;
      if (String(err?.message || '').includes('Failed to fetch')) {
        throw new Error('Could not load PDF.js from CDN. Check your internet connection or ad-blocker.');
      }
      throw new Error('Could not load local PDF engine. Check your internet connection or try AI Mode.');
    });

  return pdfjsLibPromise;
}

/**
 * Open a PDF ArrayBuffer safely and translate common PDF.js errors (e.g., encrypted/password-protected).
 */
async function openPdfDocument(file) {
  const pdfjs = await loadPdfJs();
  const buffer = await file.arrayBuffer();

  try {
    const task = pdfjs.getDocument({ data: buffer });
    return await task.promise;
  } catch (err) {
    const name = err?.name || '';
    const msg = String(err?.message || '');
    if (name === 'PasswordException' || /password/i.test(msg)) {
      throw new Error('This PDF is password-protected or encrypted. Remove the password before uploading.');
    }
    if (name === 'InvalidPDFException' || /invalid pdf/i.test(msg)) {
      throw new Error('This file does not appear to be a valid or readable PDF.');
    }
    throw new Error(`Could not open PDF: ${msg || 'Unknown PDF parsing error.'}`);
  }
}

/**
 * Quickly inspect PDF metadata (page count) for rich upload preview cards.
 * Non-fatal: returns null if offline/CDN blocked.
 */
export async function inspectPdfMeta(file) {
  let doc = null;
  try {
    doc = await openPdfDocument(file);
    return { pageCount: doc.numPages };
  } catch {
    return null;
  } finally {
    try {
      await doc?.destroy?.();
    } catch {
      // Ignore cleanup errors
    }
  }
}

/**
 * Read a TXT or Markdown file cleanly via the native File API and compute preview stats.
 */
export async function readTextFile(file) {
  const text = await file.text();
  const normalized = text.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const snippet = normalized
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 3)
    .join(' · ')
    .slice(0, 140);

  return {
    text: normalized,
    lineCount: lines.length,
    charCount: normalized.length,
    snippet
  };
}

/**
 * Extract embedded text from a PDF page preserving approximate table rows using Y-coordinate bucketing.
 */
async function extractDigitalPageText(page) {
  const content = await page.getTextContent();
  const items = Array.isArray(content?.items) ? content.items : [];

  // Group text items by rounded Y coordinate (PDF origin is bottom-left)
  const rowTolerance = 4;
  const rows = [];

  for (const item of items) {
    const str = typeof item?.str === 'string' ? item.str : '';
    if (!str.trim()) continue;
    const x = Array.isArray(item.transform) ? item.transform[4] : 0;
    const y = Array.isArray(item.transform) ? item.transform[5] : 0;

    let bucket = rows.find((r) => Math.abs(r.y - y) <= rowTolerance);
    if (!bucket) {
      bucket = { y, cells: [] };
      rows.push(bucket);
    }
    bucket.cells.push({ x, str });
  }

  // Sort rows top-to-bottom (descending Y), and cells left-to-right (ascending X)
  rows.sort((a, b) => b.y - a.y);

  const lines = rows.map((row) => {
    row.cells.sort((a, b) => a.x - b.x);
    return row.cells.map((c) => c.str.trim()).filter(Boolean).join(' ').replace(/\s{2,}/g, ' ').trim();
  });

  return lines.filter(Boolean).join('\n');
}

/**
 * Render a PDF page onto an offscreen canvas (~1.75x scale, capped for browser memory safety).
 */
async function renderPdfPageToCanvas(page) {
  const baseViewport = page.getViewport({ scale: 1 });
  const maxBaseDim = Math.max(baseViewport.width, baseViewport.height, 1);
  const desiredScale = 1.75;
  const maxPixelsSide = 2200;
  const scale = Math.min(desiredScale, maxPixelsSide / maxBaseDim);
  const viewport = page.getViewport({ scale: Math.max(0.8, scale) });

  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvasContext: ctx, viewport }).promise;
  return canvas;
}

/**
 * Extract events from a PDF locally (digital text via PDF.js + OCR fallback for scanned pages).
 * Handles digital, scanned/image-only, and mixed PDFs independently per page.
 *
 * @param {File} file
 * @param {{
 *   highContrast?: boolean,
 *   maxOcrPages?: number,
 *   timeZone?: string,
 *   numericDateOrder?: 'DMY' | 'MDY',
 *   onProgress?: (pct: number, msg: string) => void
 * }} [options]
 * @returns {Promise<{
 *   source_type: string,
 *   events: object[],
 *   rawText: string,
 *   notice: string | null,
 *   pageCount: number,
 *   ocrPagesRun: number,
 *   ocrPagesSkipped: number
 * }>}
 */
export async function extractFromPdfLocal(file, options = {}) {
  const {
    highContrast = false,
    maxOcrPages = DEFAULT_MAX_OCR_PAGES,
    timeZone = DEFAULT_TIMEZONE,
    numericDateOrder = DEFAULT_DATE_ORDER,
    onProgress
  } = options;

  const ocrCap = Math.max(1, Math.min(MAX_ALLOWED_OCR_PAGES, Number(maxOcrPages) || DEFAULT_MAX_OCR_PAGES));
  onProgress?.(6, 'Opening PDF...');

  const doc = await openPdfDocument(file);
  const totalPages = doc.numPages;
  const pageSegments = [];
  let ocrPagesRun = 0;
  let ocrPagesSkipped = 0;

  try {
    onProgress?.(12, `Opening PDF (${totalPages} page${totalPages === 1 ? '' : 's'})...`);

    for (let pageNum = 1; pageNum <= totalPages; pageNum += 1) {
      const pageBase = 12 + ((pageNum - 1) / totalPages) * 78;
      const pageSpan = 78 / totalPages;
      const page = await doc.getPage(pageNum);

      const embeddedText = await extractDigitalPageText(page);
      const nonWsCount = embeddedText.replace(/\s+/g, '').length;

      if (nonWsCount >= SCANNED_PAGE_MIN_CHARS) {
        pageSegments.push(`--- Page ${pageNum} (Text) ---\n${embeddedText}`);
        onProgress?.(Math.round(pageBase + pageSpan), `Page ${pageNum}/${totalPages}: extracted digital text`);
      } else if (ocrPagesRun < ocrCap) {
        ocrPagesRun += 1;
        onProgress?.(Math.round(pageBase + 4), `Page ${pageNum}/${totalPages}: rendering scanned page...`);
        const rawCanvas = await renderPdfPageToCanvas(page);
        const processed = await preprocessImageForOcr(rawCanvas, { highContrast });
        const ocrText = await recognizeCanvasWithOcr(processed, {
          label: `Page ${pageNum}/${totalPages}: running OCR`,
          onProgress: (subPct, msg) => {
            onProgress?.(Math.round(pageBase + (subPct / 100) * pageSpan), msg);
          }
        });
        pageSegments.push(`--- Page ${pageNum} (OCR) ---\n${ocrText.trim()}`);
      } else {
        ocrPagesSkipped += 1;
        pageSegments.push(`--- Page ${pageNum} (Skipped — OCR page cap of ${ocrCap} reached) ---`);
      }

      page.cleanup?.();
    }
  } finally {
    try {
      await doc.destroy?.();
    } catch {
      // Ignore cleanup errors
    }
  }

  onProgress?.(93, 'Structuring events...');
  const combinedRaw = pageSegments.join('\n\n');
  const parsed = parseTextToEvents(combinedRaw, {
    timeZone,
    numericDateOrder,
    sourceHint: 'pdf',
    isOcr: ocrPagesRun > 0,
    originLabel: ocrPagesRun > 0 ? 'local PDF + OCR' : 'local PDF text'
  });

  let notice = null;
  if (ocrPagesSkipped > 0) {
    notice = `Skipped OCR on ${ocrPagesSkipped} scanned page${ocrPagesSkipped === 1 ? '' : 's'} (limit is ${ocrCap} pages). Increase "Max scanned PDF pages" in Settings or use AI Mode to read the full PDF.`;
  }

  onProgress?.(100, `Extracted ${parsed.events.length} event${parsed.events.length === 1 ? '' : 's'}.`);
  return {
    ...parsed,
    notice,
    pageCount: totalPages,
    ocrPagesRun,
    ocrPagesSkipped
  };
}
