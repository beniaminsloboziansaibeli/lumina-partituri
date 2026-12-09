# Lumina s-a arătat — site de partituri

**Online:** https://beniaminsloboziansaibeli.github.io/lumina-partituri/

Site static, gratuit și fără parolă, pentru caravana de Crăciun „Lumina s-a arătat” (ediția a III-a, 2026): un cor de copii și o orchestră de cameră. A înlocuit linkul de Google Drive: fiecare muzician își alege instrumentul și primește direct partidele lui și înregistrările audio. Interfața e în română și rusă.

## Ce face
- **Cititor PDF vectorial** în pagină (pdf.js): randare la cerere, zoom cu +/−, Ctrl+rotiță și pinch pe telefon
- **Alegerea partidei** la prima vizită; mapa se ține minte în `localStorage`
- **Player audio** care continuă când treci de la o piesă la alta
- Două teme, „Iarnă” (cu ninsoare și chiciură) și „Modern”
- **Mapă de concert generată automat** pentru fiecare instrument: un singur PDF cu copertă și semne de carte, plus arhivă ZIP

## Cum funcționează
- `content/program.json` descrie piesele, instrumentele și fișierele
- `tools/build_downloads.py` (Python + PyMuPDF) generează mapele PDF și ZIP-urile
- **GitHub Actions** rulează scriptul la fiecare schimbare de conținut și publică rezultatul
- **Panou de administrare** (`/admin`) prin care organizatorii urcă partituri fără să știe Git. Autentificarea trece printr-un **Cloudflare Worker**, care ține ascuns tokenul GitHub și semnează fiecare commit cu numele persoanei.

**Stack:** HTML · CSS · JavaScript (fără framework) · pdf.js · Python · GitHub Actions · GitHub Pages · Cloudflare Workers
