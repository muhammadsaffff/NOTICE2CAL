<div align="center">

# Notice2Cal

**Turn event posters, PDFs, schedules, and forwarded messages into ready-to-save calendar events—right in your browser.**

[![Live App](https://img.shields.io/badge/Live_App-notice2cal.vercel.app-6366f1?style=for-the-badge)](https://notice2cal.vercel.app/)
[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e?style=for-the-badge)](#license)
[![Local-First PWA](https://img.shields.io/badge/Local--First-PWA-0ea5e9?style=for-the-badge)](#privacy)

[Open App](https://notice2cal.vercel.app/) • [Features](#features) • [Running Locally](#running-locally) • [License](#license)

</div>

---

## Project Card

| Detail | Overview |
| --- | --- |
| **Live App** | [notice2cal.vercel.app](https://notice2cal.vercel.app/) |
| **What It Does** | Converts posters, PDFs, text files, and chat messages into calendar events |
| **Default Processing** | Local in your browser (optional AI mode for complex posters) |
| **Calendar Export** | Primary **`Export .ics`** and bulk download, optional **`Google Calendar`** link |
| **Platforms & Look** | Installable PWA for desktop and mobile; 4 themes in Dark and Light modes |
| **License** | MIT License (open source) |

## Features

- **Accepts everyday notice formats:** Upload PNG, JPG, or WebP images, digital or scanned PDFs, `.txt` or `.md` files, pasted messages, or structured JSON.
- **Handles light and dark screenshots:** Works across standard flyers, dark-mode cards, mixed light/dark screenshots, and multi-column layouts.
- **Local-first by default:** Reads text and notices directly in your browser without sending them to a server, with an optional AI mode for stylized or complex posters.
- **Flexible date and range reading:** Understands numeric dates, written dates, ordinals, relative terms, shorthand session labels, multi-day spans, and separate multi-date pairs without treating clock times or durations as extra days.
- **Smart context and review warnings:** Resolves years cleanly when notices contain footer or header dates, preserves durations and multi-line venues, and flags ambiguous dates, weekday mismatches, or unclear text for review.
- **Editable review cards and Smart Date box:** Adjust titles, start dates, optional end dates, times, venues, and notes—or enter natural dates and ranges directly in **Smart Date**—before exporting.
- **Calendar export options:**
  - **`Export .ics` (primary):** Creates standard `.ics` files compatible with Google Calendar, Apple Calendar, Outlook, and offline calendar apps, along with **`Download All (.ics)`** for batch exports.
  - **`Google Calendar` (secondary):** Optional external link for saving directly in a browser tab.
- **Installable, accessible interface:** Functions as an installable Progressive Web App with offline app-shell caching, four switchable color palettes across Dark and Light modes, and keyboard navigation.

## Privacy

- **Local Mode:** Pasted text and uploaded notices are processed inside your browser and are not uploaded to a backend server. On first use, OCR and PDF libraries load from a CDN unless already cached.
- **`.ics` export:** Files are created directly on your device without contacting external calendar servers.
- **Optional actions:** Clicking **`Google Calendar`** opens Google Calendar externally with the event details in the link, and AI mode sends notice content only when enabled.

## Opening `.ics` Files

Browsers generally cannot add events straight into a device's built-in calendar app without a quick handoff:

- **Desktop:** **`Export .ics`** downloads the file directly. Setting a default app for `.ics` files in your OS settings—and, where supported by your browser, enabling **Always open files of this type**—helps future downloads open faster.
- **Android:** On supported browsers, **`Export .ics`** opens the share sheet; otherwise it downloads the file so you can open it from notifications or Downloads.
- **iOS / macOS (Safari):** Downloading or sharing a `.ics` file typically opens Apple Calendar's preview sheet to save the event.

## Built With

- HTML, CSS, and Vanilla JavaScript
- [PDF.js](https://mozilla.github.io/pdf.js/) and [Tesseract.js](https://github.com/naptha/tesseract.js)
- Progressive Web App (Manifest & Service Worker)
- Hosted on Vercel

## Running Locally

### Prerequisites

- A modern web browser
- **Node.js** or **Python 3** (either one works to start a local server)

### Steps

1. **Get the project files:** Clone the repository with Git, or download and extract the ZIP archive from GitHub.
2. **Open a terminal in the project root:** Navigate into the extracted or cloned folder (the directory containing `index.html`).
3. **Start a local HTTP server** using either option below:

   **Option A — Node.js (`serve`)**
   ```bash
   npx serve
   ```
   Opens on `http://localhost:3000` by default. If port `3000` is already in use, specify a different port:
   ```bash
   npx serve -l 8080
   ```

   **Option B — Python 3**
   ```bash
   # Windows
   python -m http.server

   # macOS / Linux
   python3 -m http.server
   ```
   Listens on port `8000` (`http://localhost:8000`) by default. If port `8000` is busy, pass another port number:
   ```bash
   python -m http.server 8080
   ```

4. **Open in your browser:** Visit the `http://localhost:...` address displayed in your terminal.
5. **Stop the server:** Press `Ctrl+C` in the terminal when you are done.

> **Important:** Serve the folder over `http://localhost` rather than double-clicking `index.html`. Browser features used by the app—including PDF workers, ES modules, and the Service Worker—do not operate properly over `file://` URLs. After pulling updates locally, do a hard refresh (`Ctrl+Shift+R`) if older cached files still appear.

## License

This project is open source under the **MIT License** — see the [LICENSE](LICENSE) file for the full license text and copyright notice.

| Permitted | Conditions | Limitations |
| --- | --- | --- |
| Commercial use, modification, distribution, and private use | Keep the original copyright notice and license text with copies or substantial portions | Provided "as is" with no warranty or liability |
