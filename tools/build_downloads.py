"""
Generează, pentru fiecare instrument din content/program.json:
  downloads/<id>/mapa.pdf   — Mapa de concert: copertă cu cuprins + toate părțile, în ordinea concertului
  downloads/<id>/partituri.zip — părțile numerotate: „01 Doarme Pruncul — Viola.pdf” …
și content/downloads.json (mărimi, pagini) pentru site.

Rulare:  python3 tools/build_downloads.py
"""
import json, os, zipfile, unicodedata, re
import pymupdf as fitz

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONTS = os.path.join(ROOT, 'tools', 'fonts')
F = {k: os.path.join(FONTS, v) for k, v in {'reg': 'OldStandard-Regular.ttf', 'it': 'OldStandard-Italic.ttf', 'mono': 'PTMono-Regular.ttf'}.items()}
FONT = {k: fitz.Font(fontfile=v) for k, v in F.items()}
INK, GREY, RED = (0.11, 0.1, 0.09), (0.45, 0.43, 0.4), (0.55, 0.12, 0.1)

def slug(s):
    s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode()
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')

def text(page, x, y, s, font='reg', size=12, color=INK, align='c', spacing=0):
    w = FONT[font].text_length(s, fontsize=size) + spacing * max(0, len(s) - 1)
    x0 = x - w / 2 if align == 'c' else (x - w if align == 'r' else x)
    if spacing:
        for ch in s:
            page.insert_text((x0, y), ch, fontname=font, fontfile=F[font], fontsize=size, color=color)
            x0 += FONT[font].text_length(ch, fontsize=size) + spacing
    else:
        page.insert_text((x0, y), s, fontname=font, fontfile=F[font], fontsize=size, color=color)
    return w

def diamond(page, x, y, r=3.2, color=INK):
    page.draw_polyline([(x, y - r), (x + r, y), (x, y + r), (x - r, y), (x, y - r)], color=color, fill=color, width=0)

def cover(doc, prog, inst, items):
    W, H = 595, 842
    p = doc.new_page(width=W, height=H)
    for k, v in F.items(): p.insert_font(fontname=k, fontfile=v)
    # double frame, like an old music edition
    p.draw_rect(fitz.Rect(34, 34, W - 34, H - 34), color=INK, width=1.3)
    p.draw_rect(fitz.Rect(40, 40, W - 40, H - 40), color=INK, width=.4)
    for x, y in [(40, 40), (W - 40, 40), (40, H - 40), (W - 40, H - 40)]: diamond(p, x, y, 3)
    cx = W / 2
    text(p, cx, 120, prog['subtitle']['ro'].upper(), 'mono', 9, GREY, spacing=2.6)
    text(p, cx, 138, f"EDIȚIA A {prog['edition']}-A · {prog['year']}", 'mono', 9, GREY, spacing=2.6)
    text(p, cx, 300, 'Lumina', 'reg', 64)
    text(p, cx, 370, 's-a arătat', 'it', 64)
    y = 410
    p.draw_line((cx - 120, y), (cx - 12, y), color=INK, width=.5); p.draw_line((cx + 12, y), (cx + 120, y), color=INK, width=.5)
    diamond(p, cx, y, 4, RED); diamond(p, cx - 126, y, 1.8); diamond(p, cx + 126, y, 1.8)
    text(p, cx, 500, 'PARTIDA', 'mono', 9, GREY, spacing=3)
    text(p, cx, 540, inst['ro'], 'it', 34, RED)
    # contents
    y0 = 610
    text(p, cx, y0, 'CUPRINS', 'mono', 9, GREY, spacing=3)
    y = y0 + 30; lx, rx = 130, W - 130
    for i, (piece, page_no) in enumerate(items):
        text(p, lx, y, f'{i + 1}.', 'reg', 12, GREY, align='l')
        tw = text(p, lx + 22, y, piece['title'], 'reg', 13, align='l')
        nw = text(p, rx, y, str(page_no), 'reg', 12, align='r')
        x = lx + 22 + tw + 8
        while x < rx - nw - 8: p.draw_circle((x, y - 3), .45, color=GREY, fill=GREY); x += 5
        y += 20
    text(p, cx, H - 58, 'pentru uzul intern al ansamblului', 'it', 9, GREY)

def footer(page, inst, n):
    W, H = page.rect.width, page.rect.height
    for k in ('it', 'reg'): page.insert_font(fontname=k, fontfile=F[k])
    text(page, 40, H - 12, f'Lumina s-a arătat · {inst["ro"]}', 'it', 7, GREY, align='l')
    text(page, W - 40, H - 12, str(n), 'reg', 7.5, GREY, align='r')

def build():
    prog = json.load(open(os.path.join(ROOT, 'content', 'program.json')))
    manifest = {}
    names = {i['id']: i['ro'] for i in prog['instruments']}
    for inst in prog['instruments']:
        if inst.get('hide'): continue  # partidele lui ajung în mapa instrumentului care le folosește („uses”)
        files = []
        for pc in prog['pieces']:
            if pc.get('soon'): continue
            base = os.path.join(ROOT, 'media', pc['slug'])
            # (fișier, eticheta din ZIP)
            got = [(pc['parts'][i], names.get(i, inst['ro'])) for i in inst.get('uses', [inst['id']]) if pc.get('parts', {}).get(i)]
            if not got and inst.get('fallback') == 'score': got = [(pc['score'], inst['ro'])]
            if not got: continue
            if inst['id'] == 'cor' and pc.get('lyrics'): got.append((pc['lyrics'], 'versuri'))
            files.append((pc, [(os.path.join(base, f), lab) for f, lab in got]))
        if not files: continue
        out = os.path.join(ROOT, 'downloads', inst['id']); os.makedirs(out, exist_ok=True)

        # --- Mapa PDF ---
        doc = fitz.open(); items = []; page_no = 2
        for pc, paths in files:
            items.append((pc, page_no)); page_no += sum(len(fitz.open(p)) for p, _ in paths)
        cover(doc, prog, inst, items)
        toc = [[1, 'Cuprins', 1]]
        for (pc, paths), (_, start) in zip(files, items):
            for pth, _ in paths: doc.insert_pdf(fitz.open(pth))
            toc.append([1, pc['title'], start])
        for i in range(1, len(doc)): footer(doc[i], inst, i + 1)
        doc.set_toc(toc); doc.subset_fonts()
        doc.set_metadata({'title': f"{prog['title']} — {inst['ro']}", 'author': prog['subtitle']['ro'] + ' ' + str(prog['year'])})
        mapa = os.path.join(out, 'mapa.pdf'); doc.save(mapa, garbage=4, deflate=True)
        pages = len(doc)

        # --- ZIP ---
        zp = os.path.join(out, 'partituri.zip')
        folder = f"{prog['title']} — {inst['ro']}"
        with zipfile.ZipFile(zp, 'w', zipfile.ZIP_DEFLATED) as z:
            z.write(mapa, f'{folder}/00 Mapa de concert — {inst["ro"]}.pdf')
            for i, (pc, paths) in enumerate(files):
                for pth, lab in paths: z.write(pth, f'{folder}/{i + 1:02d} {pc["title"]} — {lab}.pdf')
        manifest[inst['id']] = {
            'mapa': {'url': f'downloads/{inst["id"]}/mapa.pdf', 'name': f"{prog['title']} — {inst['ro']}.pdf", 'size': os.path.getsize(mapa), 'pages': pages},
            'zip': {'url': f'downloads/{inst["id"]}/partituri.zip', 'name': f"{prog['title']} — {inst['ro']}.zip", 'size': os.path.getsize(zp), 'count': len(files)},
        }
        print(f"{inst['ro']:12s} mapa {pages} pag. {os.path.getsize(mapa)//1024} KB · zip {len(files)} piese {os.path.getsize(zp)//1024} KB")
    json.dump(manifest, open(os.path.join(ROOT, 'content', 'downloads.json'), 'w'), ensure_ascii=False, indent=1)

if __name__ == '__main__':
    build()
