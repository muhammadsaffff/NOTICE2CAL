/**
 * js/ocrLocal.js
 * Canvas preprocessing (mixed-polarity & histogram-median), Tesseract.js v5 worker lifecycle,
 * spatial Y-coordinate row clustering, contextual OCR date noise repair, and live progress reporting.
 * Delegates text-to-events structuring to js/eventParser.js.
 */

import { parseTextToEvents } from './eventParser.js';
import {
  DEFAULT_DATE_ORDER,
  DEFAULT_TIMEZONE,
  MONTH_WORD_RE_PART,
  isValidDateString
} from './schema.js';

const TESSERACT_CDN_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
const BORDER_PAD_PX = 10;

let tesseractScriptPromise = null;
let ocrWorker = null;
let activeOcrLogger = null;

function loadTesseract() {
  if (globalThis.Tesseract && typeof globalThis.Tesseract.createWorker === 'function') {
    return Promise.resolve(globalThis.Tesseract);
  }
  if (tesseractScriptPromise) {
    return tesseractScriptPromise;
  }

  tesseractScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = TESSERACT_CDN_URL;
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.onload = () => {
      if (globalThis.Tesseract && typeof globalThis.Tesseract.createWorker === 'function') {
        resolve(globalThis.Tesseract);
      } else {
        tesseractScriptPromise = null;
        reject(new Error('Tesseract.js loaded but failed to initialize.'));
      }
    };
    script.onerror = () => {
      tesseractScriptPromise = null;
      reject(new Error('Could not load local OCR engine from CDN. Check your internet connection, ad-blocker, or try Paste Notice Text / Paste JSON mode.'));
    };
    document.head.appendChild(script);
  });

  return tesseractScriptPromise;
}

export async function terminateOcrWorker() {
  if (ocrWorker) {
    try {
      await ocrWorker.terminate();
    } catch {
      // Ignore termination errors
    }
    ocrWorker = null;
  }
}

function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode image file for OCR preprocessing.'));
    };
    img.src = url;
  });
}

/* ============================================================================
 * Histogram-Median Polarity Analysis & Mixed-Polarity Band Planning
 * ========================================================================== */

/**
 * Compute O(N) 256-bin histogram percentiles (p10, median, p90) from a grayscale array.
 * @param {Uint32Array} hist
 * @param {number} count
 * @returns {{ p10: number, median: number, p90: number }}
 */
function percentilesFromHistogram(hist, count) {
  if (count <= 0) return { p10: 255, median: 255, p90: 255 };
  const t10 = count * 0.10;
  const t50 = count * 0.50;
  const t90 = count * 0.90;
  let acc = 0;
  let p10 = 0;
  let median = 0;
  let p90 = 255;
  let got10 = false;
  let got50 = false;

  for (let i = 0; i < 256; i += 1) {
    acc += hist[i];
    if (!got10 && acc >= t10) {
      p10 = i;
      got10 = true;
    }
    if (!got50 && acc >= t50) {
      median = i;
      got50 = true;
    }
    if (acc >= t90) {
      p90 = i;
      break;
    }
  }
  return { p10, median, p90 };
}

/**
 * Convert RGBA pixel buffer to perceptual grayscale (compositing alpha onto white)
 * and compute global + horizontal-band polarity plan.
 *
 * @param {Uint8ClampedArray | Uint8Array} rgba
 * @param {number} width
 * @param {number} height
 * @returns {{
 *   gray: Uint8Array,
 *   globalStats: { p10: number, median: number, p90: number },
 *   mode: 'light' | 'dark' | 'mixed',
 *   runs: Array<{ startY: number, endY: number, polarity: 'light' | 'dark' }>
 * }}
 */
export function computeOcrPolarityPlan(rgba, width, height) {
  const pixelCount = width * height;
  const gray = new Uint8Array(pixelCount);
  const globalHist = new Uint32Array(256);

  for (let i = 0, p = 0; p < pixelCount; i += 4, p += 1) {
    const a = rgba[i + 3] / 255;
    const r = a < 1 ? rgba[i] * a + 255 * (1 - a) : rgba[i];
    const g = a < 1 ? rgba[i + 1] * a + 255 * (1 - a) : rgba[i + 1];
    const b = a < 1 ? rgba[i + 2] * a + 255 * (1 - a) : rgba[i + 2];
    const lum = Math.max(0, Math.min(255, Math.round(0.299 * r + 0.587 * g + 0.114 * b)));
    gray[p] = lum;
    globalHist[lum] += 1;
  }

  const globalStats = percentilesFromHistogram(globalHist, pixelCount);
  const globalPolarity = globalStats.median < 128 ? 'dark' : 'light';

  if (height < 160 || width < 20) {
    return {
      gray,
      globalStats,
      mode: globalPolarity,
      runs: [{ startY: 0, endY: height, polarity: globalPolarity }]
    };
  }

  const targetBands = Math.min(16, Math.max(4, Math.floor(height / 40)));
  const bandH = Math.ceil(height / targetBands);
  const xStart = Math.floor(width * 0.1);
  const xEnd = Math.ceil(width * 0.9);

  const bands = [];
  for (let b = 0; b < targetBands; b += 1) {
    const startY = b * bandH;
    const endY = Math.min(height, (b + 1) * bandH);
    if (startY >= endY) break;

    const hist = new Uint32Array(256);
    let count = 0;
    for (let y = startY; y < endY; y += 1) {
      const rowOffset = y * width;
      for (let x = xStart; x < xEnd; x += 1) {
        hist[gray[rowOffset + x]] += 1;
        count += 1;
      }
    }
    const stats = percentilesFromHistogram(hist, count);
    const hasContrast = (stats.p90 - stats.p10) >= 50;
    bands.push({
      startY,
      endY,
      median: stats.median,
      hasContrast,
      polarity: stats.median < 128 ? 'dark' : 'light'
    });
  }

  const contrasting = bands.filter((b) => b.hasContrast);
  if (contrasting.length === 0) {
    return {
      gray,
      globalStats,
      mode: globalPolarity,
      runs: [{ startY: 0, endY: height, polarity: globalPolarity }]
    };
  }

  const darkCount = contrasting.filter((b) => b.polarity === 'dark').length;
  const lightCount = contrasting.length - darkCount;
  const darkRatio = darkCount / contrasting.length;
  const lightRatio = lightCount / contrasting.length;

  if (darkRatio >= 0.70) {
    return {
      gray,
      globalStats,
      mode: 'dark',
      runs: [{ startY: 0, endY: height, polarity: 'dark' }]
    };
  }
  if (lightRatio >= 0.70) {
    return {
      gray,
      globalStats,
      mode: 'light',
      runs: [{ startY: 0, endY: height, polarity: 'light' }]
    };
  }

  // Check erratic polarity flips across contrasting bands
  let flips = 0;
  for (let i = 1; i < contrasting.length; i += 1) {
    if (contrasting[i].polarity !== contrasting[i - 1].polarity) flips += 1;
  }
  if (flips > 5) {
    return {
      gray,
      globalStats,
      mode: globalPolarity,
      runs: [{ startY: 0, endY: height, polarity: globalPolarity }]
    };
  }

  // Merge adjacent same-polarity bands into contiguous horizontal runs
  const runs = [];
  for (const band of bands) {
    const pol = band.hasContrast ? band.polarity : (runs[runs.length - 1]?.polarity || globalPolarity);
    const prev = runs[runs.length - 1];
    if (prev && prev.polarity === pol) {
      prev.endY = band.endY;
    } else {
      runs.push({ startY: band.startY, endY: band.endY, polarity: pol });
    }
  }

  if (runs.length <= 1 || runs.length > 3) {
    return {
      gray,
      globalStats,
      mode: globalPolarity,
      runs: [{ startY: 0, endY: height, polarity: globalPolarity }]
    };
  }

  return { gray, globalStats, mode: 'mixed', runs };
}

/**
 * Render a grayscale buffer with specified polarity and gentle contrast (or high-contrast threshold)
 * onto a new padded HTMLCanvasElement with a 10px white border.
 */
function renderPolarityCanvas(gray, width, height, targetPolarity, options = {}) {
  const { highContrast = false, activeRuns = null } = options;
  const pad = BORDER_PAD_PX;
  const outW = width + pad * 2;
  const outH = height + pad * 2;

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, outH);

  const imgData = ctx.getImageData(pad, pad, width, height);
  const out = imgData.data;

  for (let y = 0; y < height; y += 1) {
    const isIncluded = !activeRuns || activeRuns.some((r) => y >= r.startY && y < r.endY);
    const rowOff = y * width;
    for (let x = 0; x < width; x += 1) {
      const p = rowOff + x;
      const idx = p * 4;
      if (!isIncluded) {
        out[idx] = 255;
        out[idx + 1] = 255;
        out[idx + 2] = 255;
        out[idx + 3] = 255;
        continue;
      }

      let val = targetPolarity === 'dark' ? 255 - gray[p] : gray[p];
      if (highContrast) {
        val = val >= 140 ? 255 : 0;
      } else {
        val = Math.max(0, Math.min(255, Math.round((val - 128) * 1.15 + 128)));
      }
      out[idx] = val;
      out[idx + 1] = val;
      out[idx + 2] = val;
      out[idx + 3] = 255;
    }
  }

  ctx.putImageData(imgData, pad, pad);
  return canvas;
}

/**
 * Preprocess an image File/Blob OR existing HTMLCanvasElement into 1 or 2 polarity-aware canvases.
 *
 * @param {Blob | HTMLCanvasElement} source
 * @param {{ highContrast?: boolean }} [options]
 * @returns {Promise<{ canvases: Array<{ canvas: HTMLCanvasElement, polarity: 'light' | 'dark', startY: number }>, mode: string }>}
 */
export async function preprocessImageForOcrPasses(source, options = {}) {
  const { highContrast = false } = options;

  let srcEl = source;
  let srcW = 0;
  let srcH = 0;

  if (typeof HTMLCanvasElement !== 'undefined' && source instanceof HTMLCanvasElement) {
    srcW = source.width;
    srcH = source.height;
  } else {
    const img = await loadImageElement(source);
    srcEl = img;
    srcW = img.naturalWidth || img.width;
    srcH = img.naturalHeight || img.height;
  }

  if (!srcW || !srcH) {
    throw new Error('Image has invalid dimensions.');
  }

  const maxSide = Math.max(srcW, srcH);
  const targetMax = 1600;
  const capMax = 2400;
  let scale = 1;

  if (maxSide < targetMax) {
    scale = Math.min(2.4, targetMax / maxSide);
  } else if (maxSide > capMax) {
    scale = capMax / maxSide;
  }

  const outW = Math.max(1, Math.round(srcW * scale));
  const outH = Math.max(1, Math.round(srcH * scale));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = outW;
  workCanvas.height = outH;
  try {
    const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(srcEl, 0, 0, outW, outH);

    const imageData = ctx.getImageData(0, 0, outW, outH);
    const plan = computeOcrPolarityPlan(imageData.data, outW, outH);

    if (plan.mode !== 'mixed') {
      const canvas = renderPolarityCanvas(plan.gray, outW, outH, plan.mode, { highContrast });
      return {
        mode: plan.mode,
        canvases: [{ canvas, polarity: plan.mode, startY: 0 }]
      };
    }

    const darkRuns = plan.runs.filter((r) => r.polarity === 'dark');
    const lightRuns = plan.runs.filter((r) => r.polarity === 'light');
    const canvases = [];

    if (darkRuns.length > 0) {
      canvases.push({
        canvas: renderPolarityCanvas(plan.gray, outW, outH, 'dark', { highContrast, activeRuns: darkRuns }),
        polarity: 'dark',
        startY: darkRuns[0].startY
      });
    }
    if (lightRuns.length > 0) {
      canvases.push({
        canvas: renderPolarityCanvas(plan.gray, outW, outH, 'light', { highContrast, activeRuns: lightRuns }),
        polarity: 'light',
        startY: lightRuns[0].startY
      });
    }

    canvases.sort((a, b) => a.startY - b.startY);
    return { mode: 'mixed', canvases };
  } finally {
    workCanvas.width = 0;
    workCanvas.height = 0;
  }
}

/**
 * Backward-compatible single-canvas preprocessor (used by docLoader.js for PDFs).
 * @param {Blob | HTMLCanvasElement} source
 * @param {{ highContrast?: boolean }} [options]
 * @returns {Promise<HTMLCanvasElement>}
 */
export async function preprocessImageForOcr(source, options = {}) {
  const { canvases } = await preprocessImageForOcrPasses(source, options);
  return canvases[0].canvas;
}

/* ============================================================================
 * Spatial Y-Coordinate Row Clustering (Fixes Two-Column Label/Value Splits)
 * ========================================================================== */

/**
 * Group Tesseract word objects with bounding boxes into horizontal rows sorted top-to-bottom
 * and left-to-right within each row.
 *
 * @param {Array<{ text?: string, confidence?: number, bbox?: { x0: number, y0: number, x1: number, y1: number } }>} words
 * @returns {string}
 */
export function clusterOcrWordsToLines(words) {
  if (!Array.isArray(words) || words.length === 0) return '';

  const valid = [];
  const heights = [];

  for (const w of words) {
    const txt = typeof w?.text === 'string' ? w.text.trim() : '';
    if (!txt) continue;
    const conf = typeof w.confidence === 'number' ? w.confidence : 100;
    // Filter ultra-low-confidence single-character garbage punctuation without dropping short digits
    if (conf < 25 && txt.length === 1 && !/[a-zA-Z0-9]/.test(txt)) continue;

    const bb = w.bbox;
    if (!bb || typeof bb.y0 !== 'number' || typeof bb.y1 !== 'number' || typeof bb.x0 !== 'number') {
      continue;
    }
    const h = Math.max(1, bb.y1 - bb.y0);
    heights.push(h);
    valid.push({
      text: txt,
      x0: bb.x0,
      yCenter: (bb.y0 + bb.y1) / 2
    });
  }

  if (valid.length === 0) return '';

  heights.sort((a, b) => a - b);
  const medianHeight = heights[Math.floor(heights.length / 2)] || 16;
  const rowTolerance = Math.max(4, medianHeight * 0.55);

  // Sort top-to-bottom first so row clustering is deterministic
  valid.sort((a, b) => a.yCenter - b.yCenter || a.x0 - b.x0);

  const rows = [];
  for (const word of valid) {
    let targetRow = null;
    let bestDist = Infinity;
    for (const row of rows) {
      const dist = Math.abs(row.yCenter - word.yCenter);
      if (dist <= rowTolerance && dist < bestDist) {
        bestDist = dist;
        targetRow = row;
      }
    }
    if (!targetRow) {
      targetRow = { yCenter: word.yCenter, words: [word] };
      rows.push(targetRow);
    } else {
      const n = targetRow.words.length;
      targetRow.yCenter = (targetRow.yCenter * n + word.yCenter) / (n + 1);
      targetRow.words.push(word);
    }
  }

  rows.sort((a, b) => a.yCenter - b.yCenter);
  return rows
    .map((row) => {
      row.words.sort((a, b) => a.x0 - b.x0);
      return row.words.map((w) => w.text).join(' ').replace(/\s{2,}/g, ' ').trim();
    })
    .filter(Boolean)
    .join('\n');
}

/* ============================================================================
 * Contextual OCR Date Noise Repair (OCR-Only)
 * ========================================================================== */

const PROTECTED_TOKEN_RE = /(?:https?:\/\/\S+|www\.\S+|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|#[0-9a-fA-F]{3,8}\b)/gi;
const OCR_NUMERIC_TRIPLET_RE = /\b([0-9OoIl|]{1,2})([/.\-])([0-9OoIl|]{1,2})\2([0-9OoIl|]{2,4})\b/g;
const OCR_DATE_CONTEXT_YEAR_RE = new RegExp(
  `((?:${MONTH_WORD_RE_PART}|date\\s*[:\\-]|,|\\/|-)[^\\n]{0,28}?)\\b(2[0Oo][0-9OoIl|]{2})\\b`,
  'gi'
);
const OCR_ORD_AFTER_MONTH_RE = new RegExp(
  `\\b(${MONTH_WORD_RE_PART}[.,]?\\s+)((?:[OolI]|\\d){1,2}(?:st|nd|rd|th))\\b`,
  'gi'
);
const OCR_ORD_BEFORE_MONTH_RE = new RegExp(
  `\\b((?:[OolI]|\\d){1,2}(?:st|nd|rd|th))(\\s+(?:of\\s+)?${MONTH_WORD_RE_PART})\\b`,
  'gi'
);
const OCR_TILDE_AFTER_MONTH_RE = new RegExp(
  `\\b(${MONTH_WORD_RE_PART}[.,]?\\s+\\d{1,2}(?:st|nd|rd|th)?)\\s*[~_]\\s*(\\d{1,2}(?:st|nd|rd|th)?)\\b`,
  'gi'
);
const OCR_TILDE_BEFORE_MONTH_RE = new RegExp(
  `\\b(\\d{1,2}(?:st|nd|rd|th)?)\\s*[~_]\\s*(\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH_WORD_RE_PART})\\b`,
  'gi'
);
const OCR_DROPPED_DASH_RE = new RegExp(
  `\\b(${MONTH_WORD_RE_PART}[.,]?\\s+(\\d{3,4}))(?!\\s*(?:a\\.?m\\.?|p\\.?m\\.?|hrs?|hours?|mins?|room)\\b)`,
  'gi'
);

function mapOcrDigitChars(token) {
  return token.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1');
}

/**
 * Surgically repair OCR lookalike characters ONLY inside strict date-token contexts.
 * Never mutates URLs, emails, hex colors, or general alphanumeric IDs/prose.
 *
 * @param {string} text
 * @returns {string}
 */
export function normalizeOcrDateNoise(text) {
  const input = String(text || '');
  if (!input.trim()) return input;

  // Mask protected spans (URLs, emails, #hex) so they are never touched
  const masked = [];
  let work = input.replace(PROTECTED_TOKEN_RE, (match) => {
    const idx = masked.length;
    masked.push(match);
    return `\u0000PROT${idx}\u0000`;
  });

  // 1. Numeric date triplets: e.g. O9/01/2027, 10/Ol/2O27
  work = work.replace(
    OCR_NUMERIC_TRIPLET_RE,
    (full, p1, sep, p2, p3) => {
      const literalDigits = (full.match(/[0-9]/g) || []).length;
      if (literalDigits < 3) return full;

      const d1 = mapOcrDigitChars(p1);
      const d2 = mapOcrDigitChars(p2);
      const d3 = mapOcrDigitChars(p3);
      if (!/^\d{1,2}$/.test(d1) || !/^\d{1,2}$/.test(d2) || !/^\d{2,4}$/.test(d3)) return full;

      const yNum = d3.length === 2 ? (Number(d3) >= 70 ? 1900 + Number(d3) : 2000 + Number(d3)) : Number(d3);
      const n1 = Number(d1);
      const n2 = Number(d2);
      const isoDmy = `${yNum}-${String(n2).padStart(2, '0')}-${String(n1).padStart(2, '0')}`;
      const isoMdy = `${yNum}-${String(n1).padStart(2, '0')}-${String(n2).padStart(2, '0')}`;
      if (isValidDateString(isoDmy) || isValidDateString(isoMdy)) {
        return `${d1}${sep}${d2}${sep}${d3}`;
      }
      return full;
    }
  );

  // 2. 4-char year tokens in date context (e.g. 2O27, 202l, 2Ol7)
  work = work.replace(OCR_DATE_CONTEXT_YEAR_RE, (full, prefix, tok) => {
    const literalDigits = (tok.match(/[0-9]/g) || []).length;
    if (literalDigits < 2) return full;
    const fixed = mapOcrDigitChars(tok);
    const num = Number(fixed);
    if (Number.isInteger(num) && num >= 2000 && num <= 2099) {
      return `${prefix}${fixed}`;
    }
    return full;
  });

  // 3. Ordinals right next to a month name (e.g. "Jan l0th", "O9th Jan")
  work = work.replace(OCR_ORD_AFTER_MONTH_RE, (_, mPrefix, ord) => `${mPrefix}${mapOcrDigitChars(ord)}`);
  work = work.replace(OCR_ORD_BEFORE_MONTH_RE, (_, ord, mSuffix) => `${mapOcrDigitChars(ord)}${mSuffix}`);

  // 4. Range-dash substitutions (~ or _ directly between two 1-2 digit day numbers next to a month name)
  work = work.replace(OCR_TILDE_AFTER_MONTH_RE, '$1-$2');
  work = work.replace(OCR_TILDE_BEFORE_MONTH_RE, '$1-$2');

  // Restore protected spans
  return work.replace(/\u0000PROT(\d+)\u0000/g, (_, idx) => masked[Number(idx)] || '');
}

/**
 * Detect potential dropped-dash OCR glitches like "Jan 910, 2027" (without auto-rewriting).
 * @param {string} text
 * @returns {string[]}
 */
export function findOcrDroppedDashWarnings(text) {
  const input = String(text || '');
  if (!input.trim()) return [];
  const warnings = [];
  OCR_DROPPED_DASH_RE.lastIndex = 0;
  let m;
  while ((m = OCR_DROPPED_DASH_RE.exec(input)) !== null) {
    const num = Number(m[2]);
    if (num < 1990 || num > 2099) {
      warnings.push(`Possible dropped dash or OCR digit glitch in "${m[1]}" — please verify.`);
    }
  }
  return warnings;
}

/* ============================================================================
 * Tesseract.js v5 Worker Execution
 * ========================================================================== */

/**
 * Run Tesseract.js OCR on a preprocessed canvas and return raw text (preferring bbox row clustering).
 * Reuses a single worker cleanly across images and scanned PDF pages.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {{ label?: string, onProgress?: (pct: number, msg: string) => void }} [options]
 * @returns {Promise<string>}
 */
export async function recognizeCanvasWithOcr(canvas, options = {}) {
  const { label = 'Reading text', onProgress } = options;

  onProgress?.(10, 'Loading OCR engine...');
  const Tesseract = await loadTesseract();

  const handleLogger = (msg) => {
    if (!msg || !onProgress) return;
    const pct = typeof msg.progress === 'number' ? Math.max(0, Math.min(1, msg.progress)) : 0;
    if (msg.status === 'loading tesseract core' || msg.status === 'initializing tesseract') {
      onProgress(Math.round(12 + pct * 14), 'Loading OCR engine...');
    } else if (msg.status === 'loading language traineddata') {
      onProgress(Math.round(26 + pct * 18), 'Loading English language pack...');
    } else if (msg.status === 'recognizing text') {
      onProgress(Math.round(44 + pct * 54), `${label} (${Math.round(pct * 100)}%)...`);
    }
  };

  activeOcrLogger = handleLogger;
  if (!ocrWorker) {
    ocrWorker = await Tesseract.createWorker('eng', 1, {
      logger: (msg) => activeOcrLogger?.(msg)
    });
  } else {
    onProgress?.(44, `${label} (0%)...`);
  }

  let recognition;
  try {
    recognition = await ocrWorker.recognize(canvas);
  } catch {
    await terminateOcrWorker();
    ocrWorker = await Tesseract.createWorker('eng', 1, {
      logger: (msg) => activeOcrLogger?.(msg)
    });
    recognition = await ocrWorker.recognize(canvas);
  } finally {
    activeOcrLogger = null;
  }

  const words = recognition?.data?.words;
  if (Array.isArray(words) && words.length > 0 && words[0]?.bbox) {
    const clustered = clusterOcrWordsToLines(words);
    if (clustered) return clustered;
  }

  return recognition?.data?.text || '';
}

/**
 * Full local image OCR pipeline: polarity-aware preprocess -> Tesseract.js -> shared heuristic parser.
 */
export async function extractWithLocalOcr(file, options = {}) {
  const {
    highContrast = false,
    timeZone = DEFAULT_TIMEZONE,
    numericDateOrder = DEFAULT_DATE_ORDER,
    onProgress
  } = options;

  if (!file) {
    throw new Error('Please upload or paste an image before extracting events.');
  }

  onProgress?.(6, 'Preprocessing image for OCR...');
  const { canvases } = await preprocessImageForOcrPasses(file, { highContrast });

  const passTexts = [];
  try {
    for (let i = 0; i < canvases.length; i += 1) {
      const passLabel = canvases.length > 1
        ? `Reading text (pass ${i + 1}/${canvases.length})`
        : 'Reading text';
      const text = await recognizeCanvasWithOcr(canvases[i].canvas, {
        label: passLabel,
        onProgress: (subPct, msg) => {
          const base = 12 + (i / canvases.length) * 80;
          const span = 80 / canvases.length;
          onProgress?.(Math.min(92, Math.round(base + (subPct / 100) * span)), msg);
        }
      });
      if (text && text.trim()) {
        passTexts.push(text.trim());
      }
    }
  } finally {
    for (const c of canvases) {
      if (c?.canvas) {
        c.canvas.width = 0;
        c.canvas.height = 0;
      }
    }
  }

  const rawText = passTexts.join('\n\n');

  onProgress?.(94, 'Structuring events...');
  const parsed = parseTextToEvents(rawText, {
    timeZone,
    numericDateOrder,
    isOcr: true,
    originLabel: 'local OCR'
  });
  onProgress?.(100, `Extracted ${parsed.events.length} event${parsed.events.length === 1 ? '' : 's'}.`);

  return parsed;
}

export { parseTextToEvents as parseOcrText };
