# Notice2Cal

**Drop any poster, PDF, text file, or notice → get clean calendar events.**

**Live Demo:** [https://notice2cal.vercel.app/](https://notice2cal.vercel.app/)

Notice2Cal is a fast, zero-login Progressive Web App (PWA) featuring a vibrant gradient & frosted-glass (glassmorphism) interface with **4 built-in palettes** (Aurora Glass, Sunset Coral, Emerald Ocean, Burgundy Gold) in both **Dark** and **Light** modes.

---

## Quick Start (Local Development)

> **Important:** ES Modules, PDF.js workers, and Service Workers require HTTP/HTTPS rather than `file://`.

```bash
# Option 1: Python (built-in)
python -m http.server 8080

# Option 2: Node.js
npx serve .

# Option 3: VS Code Live Server
# Right-click index.html -> "Open with Live Server"
```

Open `http://localhost:8080` in your browser.

---

## Supported File Types & Limits

| Input Type | Local Mode (Zero-API) | Direct AI Mode (Gemini) | Serverless Proxy (`/api/extract`) |
| --- | --- | --- | --- |
| **Images** (`.png`, `.jpg`, `.jpeg`, `.webp`) | Canvas preprocessing + Tesseract.js OCR (≤ 10 MB) | Native base64 inline image (≤ 10 MB) | Native base64 (`MAX_INLINE_BYTES`, default ~4 MB) |
| **Digital PDF** (`.pdf`) | PDF.js row-aware Y-coord text extraction (≤ 10 MB) | Native `application/pdf` (≤ 10 MB) | Native `application/pdf` (default ~4 MB) |
| **Scanned / Mixed PDF** (`.pdf`) | Per-page fallback to Tesseract.js OCR (default cap 5 pages, editable 1–15) | Native `application/pdf` | Native `application/pdf` (default ~4 MB) |
| **Plain Text / Markdown** (`.txt`, `.md`, `.markdown`) | Native `file.text()` + Markdown/WhatsApp cleanup (≤ 2 MB) | Raw text prompt part (≤ 200,000 chars) | Raw text JSON payload (≤ 200,000 chars) |
| **Paste Notice Text** | Shared `eventParser.js` heuristic parser | Raw text prompt part | Raw text JSON payload |
| **Paste JSON** | Direct schema validation + fence stripping | N/A | N/A |

---

## Extraction Modes & Privacy

- **Local Mode (Zero-API, Default):** Runs completely in the browser with no API key required. Tesseract.js and PDF.js load from jsDelivr CDN when first needed; uploaded files never leave your device.
- **AI Mode — Personal Key:** Enter your own Gemini API key from [Google AI Studio](https://aistudio.google.com/) in **Settings**. Stored strictly in browser `localStorage` and sent directly to Google's Gemini endpoint (note: free-tier prompts may be used by Google per their terms).
- **AI Mode — Serverless Proxy:** Configure `GEMINI_API_KEY` (and optional `GEMINI_MODEL`, `MAX_INLINE_BYTES`) as server environment variables for `api/extract.js` so keys never appear in frontend code.

---

## Themes & Glassmorphism Design

Notice2Cal ships with **4 switchable color palettes** × **Dark & Light modes** (8 themes total), with a pre-paint `<head>` script to prevent flashing on reload:

| Palette ID | Name | Aesthetic |
| --- | --- | --- |
| `aurora` *(default)* | **Aurora Glass** | Cosmic indigo, violet, magenta & cyan |
| `sunset` | **Sunset Coral** | Warm orange, rose & soft magenta |
| `emerald` | **Emerald Ocean** | Teal, emerald & coastal sky blue |
| `burgundy` | **Burgundy Gold** | Deep crimson, amber & champagne gold |

- **Switch live:** Use the compact swatch dots in the header (desktop) or the **Color Palette** picker inside **Settings**.
- **Accessibility & Fallbacks:** Includes `@supports not (backdrop-filter)` opaque surface fallback, `prefers-reduced-transparency: reduce` blur removal, and `prefers-reduced-motion: reduce` disabling ambient orb drift and progress shimmer.

---

## Supported Universal Date Formats

All input modes normalize through `parseFlexibleDate()` in `js/schema.js` into strict `YYYY-MM-DD`:

| Category | Example Inputs | Output |
| --- | --- | --- |
| **Pure numeric** | `22/12/2026`, `2026-12-22`, `22-12-26`, `22.12.2026` | `2026-12-22` |
| **Ambiguous numeric** | `05/06/2026` | `2026-06-05` (`DMY`) or `2026-05-06` (`MDY`) + note |
| **Mixed digits + word month** | `22 December 2026`, `22nd of Dec, '26`, `December 22nd, 2026` | `2026-12-22` |
| **Word day + numeric year** | `Twenty-second December 2026`, `the twenty second day of Dec, 2026` | `2026-12-22` |
| **Numeric day + word year** | `22 December twenty twenty-six`, `22nd of December two thousand and twenty-six` | `2026-12-22` |
| **Pure English words** | `Twenty-second December twenty twenty-six`, `fifth of January, two thousand and twenty-seven` | `2026-12-22`, `2027-01-05` |
| **Word day + numeric month** | `Twenty-second / 12 / 2026`, `twenty-two-12-twenty twenty-six` | `2026-12-22` |
| **Numeric day/month + word year** | `22/12/two thousand twenty-six`, `22 / 12 / twenty twenty-six` | `2026-12-22` |
| **Written month number** | `twenty-second of twelve, two thousand twenty-six`, `twelve / 22 / 2026` | `2026-12-22` |
| **Year-first & YDM** | `2026 December twenty-second`, `twenty twenty-six, 22 Dec`, `2026 22 December` | `2026-12-22` |
| **Mixed numeric + word year** | `22 Dec 20 twenty-six`, `22nd Dec two thousand 26` | `2026-12-22` |
| **Relative & weekdays** | `Tomorrow`, `This Friday`, `Tuesday, 22nd December 2026` (mismatch warning) | Resolved local date |
| **Omitted year** | `15 Jan`, `fifth of January`, `December twenty-second` | Next occurrence + note |
| **Invalid dates** | `31 February 2026`, `29th Feb twenty twenty-six`, `thirty-second December 2026` | `null` + warning |

*(False-positive guard: `"Room two, floor one"` and `"Bring two pens for twenty minutes"` are never parsed as dates.)*

---

## Free Deployment Guides

### GitHub Pages (Static Zero-API Hosting)

1. Push the project files to the root of a GitHub repository (or `/docs`).
2. Go to **Settings → Pages → Build and deployment → Deploy from a branch** (`main`, `/ (root)`).
3. Wait ~1 minute. Local Image/PDF/TXT/MD/Text parsing, Paste JSON, and Personal-Key AI Mode work out of the box.

### Vercel (Static + `/api/extract.js` Serverless Proxy)

1. Import the repository at [vercel.com/new](https://vercel.com/new) with Framework Preset **Other**.
2. Set Environment Variables:
   - `GEMINI_API_KEY` *(required)*
   - `GEMINI_MODEL` *(optional, defaults to `gemini-3.7-flash`)*
   - `MAX_INLINE_BYTES` *(optional, defaults to `4194304` — ~4 MB to match typical serverless request limits)*
3. Deploy. In the live app's **Settings**, switch AI Routing to **Custom Serverless Proxy URL** (`/api/extract`).

---

## Android Web Share Target (`Share → Notice2Cal`)

Installed Android users can share images, PDFs, `.txt`/`.md` files, or raw notice text directly from WhatsApp, Chrome, Telegram, or their gallery into Notice2Cal — handled 100% locally by the Service Worker (`sw.js`) with no backend changes.

1. Open the deployed **HTTPS** site (e.g., [https://notice2cal.vercel.app/](https://notice2cal.vercel.app/)) in **Chrome**, **Edge**, or **Samsung Internet** on Android.
2. Tap the browser menu → **Install app** / **Add to Home screen** so the Service Worker and `share_target` manifest register.
3. From WhatsApp, Chrome, or Gallery, tap **Share → Notice2Cal**:
   - Shared **files** (PNG/JPG/WebP, PDF, TXT, MD) open straight inside **Upload File** (if multiple files are shared, the first is loaded with a notice).
   - Shared **text/links** open inside **Paste Notice** (duplicate URLs already embedded in the text are skipped automatically).

> **Browser support note:** Web Share Target (`share_target`) requires HTTPS + an installed PWA. It is supported in **Chrome**, **Edge**, and **Samsung Internet** on Android; **iOS Safari** and **Firefox for Android** do not support `share_target`.

---

## Manual Testing Checklist

- [ ] Pure-word & mixed dates (`"Twenty-second December twenty twenty-six"`, `"22nd of Dec, '26"`, `"22/12/two thousand twenty-six"`).
- [ ] Digital PDF multi-row timetable extraction + scanned PDF OCR cap notice + encrypted PDF error banner.
- [ ] `.txt` and `.md` uploads (including empty MIME fallback and `[Label](https://...)` Markdown links).
- [ ] WhatsApp `*bold*` / `_italic_` / `~strike~` raw notice paste extraction (**Load Sample Notice**).
- [ ] All-day deadlines, missing year inference, `Dec 31 → Jan 1` rollover, leap-year Feb 29 rejection, `FN`/`AN` slots, `"10 AM onwards"`.
- [ ] Clipboard image paste without breaking normal text paste inside textareas/inputs.
- [ ] Invalid JSON, Markdown fence stripping, XSS payloads (`<img onerror=...>` / `javascript:` URLs).
- [ ] Contrast, input legibility, and semantic note visibility across all 4 palettes (`aurora`, `sunset`, `emerald`, `burgundy`) in Dark & Light modes, plus zero flash on reload.
- [ ] Mobile `360px` layout with zero horizontal scrollbar from ambient orbs, and offline reload via Service Worker.

---

## License

MIT
