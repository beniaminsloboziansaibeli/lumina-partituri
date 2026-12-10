# Lumina s-a arătat — sheet-music site

**Live:** https://beniaminsloboziansaibeli.github.io/lumina-partituri/

| First visit: pick your part | In-page PDF reader with audio and download |
|---|---|
| ![First-visit dialog asking “What do you play?” with nine parts: violin I and II, viola, cello, double bass, piano, flute, percussion and conductor](docs/screenshots/part-picker.webp) | ![PDF reader showing the Violin I part of “Doarme Pruncul”, with part switcher, zoom, play and PDF download buttons](docs/screenshots/pdf-reader.webp) |

A free, password-less static site for the “Lumina s-a arătat” (“The Light Has Appeared”) Christmas concert tour, 3rd edition, 2026: a children's choir and a chamber orchestra. It replaced a Google Drive link: each musician picks their instrument and gets their own parts and the audio recordings directly. The interface is in Romanian and Russian.

## Features
- **In-page vector PDF reader** (pdf.js): on-demand rendering, zoom with +/−, Ctrl+wheel and pinch on phones
- **Part selection** on the first visit; the choice is remembered in `localStorage`
- **Audio player** that keeps playing while you move between pieces
- Two themes, “Winter” (with snowfall and frost) and “Modern”
- **Auto-generated concert book** for every instrument: one PDF with a cover and bookmarks, plus a ZIP archive

## How it works
- `content/program.json` describes the pieces, instruments and files
- `tools/build_downloads.py` (Python + PyMuPDF) generates the PDF books and ZIP files
- **GitHub Actions** runs the script on every content change and publishes the result
- An **admin panel** (`/admin`) lets organisers upload scores without knowing Git. Sign-in goes through a **Cloudflare Worker**, which keeps the GitHub token hidden and signs every commit with the person's name.

**Stack:** HTML · CSS · JavaScript (no framework) · pdf.js · Python · GitHub Actions · GitHub Pages · Cloudflare Workers

## License

Code: MIT, see [LICENSE](LICENSE). See [NOTICE](NOTICE) for the sheet music, lyrics, recordings and fonts, which are not covered.
