/**
 * js/ocrLocal.js
 * Canvas preprocessing + Tesseract.js worker lifecycle + live progress reporting.
 * Delegates text-to-events structuring to js/eventParser.js.
 */

import { parseTextToEvents } from './eventParser.js';
import { DEFAULT_DATE_ORDER, DEFAULT_TIMEZONE } from './schema.js';

const TESSERACT_CDN_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';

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

/**
 * Preprocess an image File/Blob OR existing HTMLCanvasElement onto an offscreen canvas:
 * moderate upscale toward ~1600px, grayscale conversion, contrast stretch, optional threshold.
 *
 * @param {Blob | HTMLCanvasElement} source
 * @param {{ highContrast?: boolean }} [options]
 * @returns {Promise<HTMLCanvasElement>}
 */
export async function preprocessImageForOcr(source, options = {}) {
  const { highContrast = false } = options;

  let srcEl = source;
  let srcW = 0;
  let srcH = 0;

  if (source instanceof HTMLCanvasElement) {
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

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, outH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(srcEl, 0, 0, outW, outH);

  const imageData = ctx.getImageData(0, 0, outW, outH);
  const data = imageData.data;

  const gray = new Uint8Array(outW * outH);
  let minLum = 255;
  let maxLum = 0;

  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    gray[p] = lum;
    if (lum < minLum) minLum = lum;
    if (lum > maxLum) maxLum = lum;
  }

  const span = Math.max(1, maxLum - minLum);
  let sumNorm = 0;
  const norm = new Uint8Array(gray.length);
  for (let p = 0; p < gray.length; p += 1) {
    const stretched = Math.max(0, Math.min(255, Math.round(((gray[p] - minLum) / span) * 255)));
    norm[p] = stretched;
    sumNorm += stretched;
  }

  const mean = sumNorm / Math.max(1, norm.length);
  const threshold = Math.max(95, Math.min(185, mean * 0.88));

  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    let val = norm[p];
    if (highContrast) {
      val = val >= threshold ? 255 : 0;
    } else {
      val = Math.max(0, Math.min(255, Math.round((val - 128) * 1.18 + 128)));
    }
    data[i] = val;
    data[i + 1] = val;
    data[i + 2] = val;
    data[i + 3] = 255;
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

/**
 * Run Tesseract.js OCR on a preprocessed canvas and return raw text.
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

  return recognition?.data?.text || '';
}

/**
 * Full local image OCR pipeline: preprocess -> Tesseract.js -> shared heuristic parser.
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
  const canvas = await preprocessImageForOcr(file, { highContrast });

  const rawText = await recognizeCanvasWithOcr(canvas, {
    label: 'Reading text',
    onProgress: (subPct, msg) => {
      onProgress?.(Math.min(92, Math.round(12 + subPct * 0.8)), msg);
    }
  });

  onProgress?.(94, 'Structuring events...');
  const parsed = parseTextToEvents(rawText, {
    timeZone,
    numericDateOrder,
    originLabel: 'local OCR'
  });
  onProgress?.(100, `Extracted ${parsed.events.length} event${parsed.events.length === 1 ? '' : 's'}.`);

  return parsed;
}

export { parseTextToEvents as parseOcrText };
