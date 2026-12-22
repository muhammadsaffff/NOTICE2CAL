# Notice2Cal

**Turn event posters, PDFs, and messy notices into clean calendar events—directly in your browser.**

**Live Demo:** [notice2cal.vercel.app](https://notice2cal.vercel.app/)

[![Live Demo](https://img.shields.io/badge/Live_Demo-Vercel-000000?style=flat-square&logo=vercel&logoColor=white)](https://notice2cal.vercel.app/)
![PWA](https://img.shields.io/badge/PWA-Installable-6366f1?style=flat-square)
![JavaScript](https://img.shields.io/badge/JavaScript-ES_Modules-f7df1e?style=flat-square&logo=javascript&logoColor=black)
![PDF.js](https://img.shields.io/badge/PDF-PDF.js-e11d48?style=flat-square)
![Tesseract.js](https://img.shields.io/badge/OCR-Tesseract.js-14b8a6?style=flat-square)
![Export](https://img.shields.io/badge/Export-RFC_5545_.ics-8b5cf6?style=flat-square)
![License: MIT](https://img.shields.io/badge/License-MIT-blue?style=flat-square)

---

## Overview

Event schedules, exam timetables, club posters, and forwarded circulars rarely include a calendar invite. **Notice2Cal** is a zero-login Progressive Web App that reads those notices, pulls out structured dates, times, venues, and links, lets you review or edit each entry, and exports ready-to-import calendar events.

Core extraction runs entirely in the browser using **PDF.js**, **Tesseract.js**, and a custom flexible date parser—with no account or API key required. For stylized flyers and complex layouts, an optional AI extraction mode is also built in.

## Features

- **Multi-format input** — Accepts PNG, JPG, and WebP images, digital or scanned PDFs, `.txt`/`.md` files, pasted announcements (WhatsApp, Telegram, email), and structured JSON.
- **Local-first extraction** — Reads selectable PDF text via `PDF.js` (with Y-coordinate row grouping), runs canvas-preprocessed OCR on images and scanned pages via `Tesseract.js`, and parses plain text or Markdown locally.
- **Optional AI mode** — Supports structured extraction via Google Gemini (direct browser key in `localStorage` or optional serverless proxy) for complex flyers and multi-column layouts.
- **Universal date & time parsing** — Normalizes numeric dates, ordinal words, pure English word dates, spoken years, mixed word-and-number formats, relative expressions, and omitted years into `YYYY-MM-DD`, while flagging DMY/MDY ambiguity and weekday mismatches.
- **Inline Smart Date field** — Type or paste natural dates like `Twenty-second December twenty twenty-six` directly on any event card to populate the date picker.
- **Android Web Share Target** — Installed Android users (Chrome, Edge, Samsung Internet) can tap **Share → Notice2Cal** from WhatsApp, Chrome, or Gallery to pass files or notice text straight into the app with no backend changes.
- **Standards-compliant export** — Generates one-click Google Calendar links and single or bulk RFC 5545 `.ics` files with proper escaping, CRLF endings, line folding, and UTC-safe day rollover across month and year boundaries.
- **Accessible glassmorphism UI** — Includes four switchable color palettes across Dark and Light modes, keyboard focus traps, `aria-live` status updates, and `prefers-reduced-motion` / `prefers-reduced-transparency` fallbacks.
- **Offline-ready app shell** — Uses a Service Worker and web app manifest so the core interface remains cached after loading.

## How It Works

1. **Add a notice** — Upload an image, PDF, `.txt`, or `.md` file, paste an image from the clipboard, drop raw text into the **Paste Notice** tab, or use **Share → Notice2Cal** on Android.
2. **Review and edit** — Inspect extracted events, check any ambiguity or weekday-mismatch notes, and adjust fields or natural-language dates inline.
3. **Export** — Open any event directly in Google Calendar or download a single or combined `.ics` file for Google Calendar, Apple Calendar, or Outlook.

## Run Locally

Because Notice2Cal uses ES modules, `PDF.js` workers, and a Service Worker, serve the folder over HTTP rather than opening `index.html` directly via `file://`.

```bash
git clone https://github.com/muhammadsaffff/NOTICE2CAL.git
cd NOTICE2CAL
```

Start a local server with any of these options:

```bash
# Node.js (npx)
npx serve .

# Python 3 (use `python3` on macOS/Linux)
python -m http.server 8000
```

You can also open the folder in VS Code and launch **Live Server**.

## Supported Inputs

| Input Type | Formats / Source | Processing |
| --- | --- | --- |
| **Images** | `.png`, `.jpg`, `.jpeg`, `.webp` | Canvas preprocessing + `Tesseract.js` OCR (up to 10 MB locally) |
| **Digital PDFs** | `.pdf` (selectable text) | `PDF.js` text layer extraction with row grouping (up to 10 MB) |
| **Scanned / Mixed PDFs** | `.pdf` (image-only or hybrid pages) | Per-page fallback OCR (5 scanned pages by default, up to 15 in Settings) |
| **Text & Markdown** | `.txt`, `.md`, `.markdown` | Native `File.text()` reading + heuristic event parser (up to 2 MB) |
| **Raw Notice Text** | Paste Notice tab | Strips informal formatting and extracts dates, slots, venues, and links |
| **Structured JSON** | Paste JSON tab | Validates and normalizes JSON payloads directly (strips Markdown fences) |

## Flexible Date Parsing

Notice2Cal normalizes dates across both extraction pipelines and the inline **Smart Date** input through `parseFlexibleDate()` in `js/schema.js`.

| Style | Example Input | Normalized Date |
| --- | --- | --- |
| **Numeric (DMY default)** | `22/12/2026`, `22-12-26`, `22.12.2026` | `2026-12-22` |
| **ISO / Year-first** | `2026-12-22`, `2026, December twenty-second` | `2026-12-22` |
| **Mixed numeric + word** | `22nd of Dec, 2026`, `December 22nd, '26` | `2026-12-22` |
| **Word day + numeric year** | `Twenty-second December 2026` | `2026-12-22` |
| **Spoken year / pure words** | `fifth of January, two thousand and twenty-seven` | `2027-01-05` |
| **Mixed triplet** | `twenty-eighth-12-twenty twenty-six`, `04/01/two thousand and twenty-seven` | `2026-12-28` / `2027-01-04` |
| **Relative / weekday** | `Today`, `Tomorrow`, `This Friday` | Resolved in configured timezone (`Asia/Kolkata` default) |
| **Omitted year** | `Jan 12` | Next upcoming occurrence (noted in confidence message) |
| **Rejected / ignored** | `31 February 2026`, `Room two, floor one` | `null` (invalid date or prose number) |

Time parsing also maps regional labels (`Forenoon` / `FN` → `09:30–12:30`, `Afternoon` / `AN` → `13:30–16:30`) and open-ended starts (`10 AM onwards` → `+1 hour` end time), clearly marking assumed values for review.

## Themes

Four palettes ship in both **Dark** and **Light** modes (eight visual themes total), persisted in `localStorage`:

| Palette | Description |
| --- | --- |
| **Aurora Glass** | Deep indigo, violet, magenta, and cyan *(default)* |
| **Sunset Coral** | Warm tangerine, coral rose, orchid, and amber |
| **Emerald Ocean** | Emerald, teal, cyan, and sky blue |
| **Burgundy Gold** | Wine burgundy, ruby, molten amber, and champagne gold |

## Android Web Share Target

1. Open [notice2cal.vercel.app](https://notice2cal.vercel.app/) over **HTTPS** in **Chrome**, **Edge**, or **Samsung Internet** on Android.
2. Install it via the browser menu (**Install app** / **Add to Home screen**).
3. From WhatsApp, Chrome, or Gallery, tap **Share → Notice2Cal** to load shared files into **Upload File** (first file if multiple) or shared text/links into **Paste Notice** (deduplicating URLs already in the text).

*(Requires HTTPS and an installed PWA; iOS Safari and Firefox for Android do not support `share_target`.)*

## Privacy & Security

- **Browser-side local mode** — Uploaded notices, OCR text, and pasted announcements stay in the browser during local extraction; third-party parser libraries (`PDF.js`, `Tesseract.js`) load from jsDelivr when needed.
- **Explicit AI opt-in** — External AI extraction runs only when switched on by the user.
- **Safe rendering & links** — Event cards and previews are built programmatically (`document.createElement` with `.textContent`/`.value`), and extracted URLs are validated to allow only `http:` and `https:` schemes.

## Tech Stack

- **Frontend:** Vanilla JavaScript (ES Modules), HTML5, CSS3
- **Parsing & OCR:** PDF.js, Tesseract.js, custom heuristic & flexible date parser
- **Calendar Export:** RFC 5545 `.ics` generator, Google Calendar `TEMPLATE` links
- **Optional Backend:** Node.js serverless proxy (`api/extract.js`) for AI extraction
- **PWA:** Web App Manifest (`share_target`), Service Worker app-shell caching

## Project Structure

```text
NOTICE2CAL/
├── api/
│   └── extract.js          # Optional serverless proxy for AI extraction
├── assets/
│   ├── icon.svg            # Vector PWA app icon
│   ├── icon-192.png        # 192×192 PNG icon (Android install / touch icon)
│   └── icon-512.png        # 512×512 PNG icon (any & maskable)
├── css/
│   └── styles.css          # Glassmorphism layout and 4 dual-mode palettes
├── js/
│   ├── app.js              # Controller, routing, share target, and UI wiring
│   ├── state.js            # State management, persistence, and sample data
│   ├── schema.js           # Validation, normalization, and flexible date parser
│   ├── eventParser.js      # Shared text-to-events heuristic parser
│   ├── ocrLocal.js         # Canvas preprocessing and Tesseract.js OCR
│   ├── docLoader.js        # File checks, PDF.js extraction, and text/MD loader
│   ├── ocrApi.js           # AI extraction client and structured prompt
│   ├── calendarExport.js   # Google Calendar URL and RFC 5545 .ics builder
│   └── ui.js               # Safe DOM rendering, modals, toasts, and themes
├── .env.example            # Optional serverless proxy env template
├── index.html
├── LICENSE
├── manifest.json
├── sw.js
└── README.md
```

## License

This project is licensed under the MIT License — see the [LICENSE](./LICENSE) file for details.
