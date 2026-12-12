"""Mapa de concert (aceeași ca mapa tipărită): copertă albastră (neagră la dirijor), interiorul copertei,
programul cu codul QR al site-ului, piesele în ordinea concertului. O piesă de 2+ pagini începe pe stânga
(pagini goale unde trebuie), muzica e mărită cât să umple lățimea (fill.py), 5 mm liberi pe partea spiralei.

Folosit de build_downloads.py (mapa de pe site) și de machete-mape/ (PDF-urile de tipar)."""
import json, math, os, sys, pymupdf
TOOLS = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(TOOLS)
sys.path.insert(0, TOOLS)
import fill, qr

SITE = 'https://beniaminsloboziansaibeli.github.io/lumina-partituri/'
FONTS, ORN = os.path.join(TOOLS, 'fonts'), os.path.join(TOOLS, 'orn')
FT = {'cinzel': f'{FONTS}/cinzeldecorative_CinzelDecorative-Bold.ttf', 'cinr': f'{FONTS}/cinzeldecorative_CinzelDecorative-Regular.ttf',
      'fell': f'{FONTS}/imfellenglishsc_IMFeENsc28P.ttf', 'os': f'{FONTS}/OldStandard-Regular.ttf', 'osi': f'{FONTS}/OldStandard-Italic.ttf'}
FONT = {k: pymupdf.Font(fontfile=v) for k, v in FT.items()}
hexc = lambda h: tuple(int(h[i:i + 2], 16) / 255 for i in (1, 3, 5))
INK, GREY, RED, LINE = (0.11, 0.10, 0.09), (0.37, 0.35, 0.32), (0.48, 0.12, 0.14), (0.81, 0.79, 0.74)
NAVY, BLACK = hexc('#0E1A2B'), hexc('#0B0B0C')
WHITE, ICE, CGREY, FLAKE = (1, 1, 1), hexc('#9CC9EC'), hexc('#A9BED3'), hexc('#CFE2F0')
W, H = 595.28, 841.89
BIND = 5 / 25.4 * 72   # 5 mm consumați de spirală

def svg(name):
    return pymupdf.open('pdf', pymupdf.open(os.path.join(ORN, name)).convert_to_pdf())
_svg = {}
def orn(name):
    if name not in _svg: _svg[name] = svg(name)
    return _svg[name]

_cache = {}
def opensrc(f):
    if f not in _cache: _cache[f] = pymupdf.open(f)
    return _cache[f]
LOG = []

def txt(p, x, y, s, f, size, color=INK, align='c'):
    w = FONT[f].text_length(s, fontsize=size)
    x0 = x - w / 2 if align == 'c' else (x - w if align == 'r' else x)
    p.insert_text((x0, y), s, fontname=f, fontfile=FT[f], fontsize=size, color=color)

def load_program():
    prog = json.load(open(os.path.join(ROOT, 'content', 'program.json')))
    return prog, {i['id']: i for i in prog['instruments']}, [x for x in prog['pieces'] if not x.get('soon')]

def files_for(iid, pc):
    parts = pc.get('parts', {})
    if iid == 'dir':
        return [parts['dir']] if 'dir' in parts else [pc['score']]
    if iid == 'va':   # la Violă: varianta în cheia sol (Vioara III) unde există
        return [parts['v3']] if 'v3' in parts else ([parts['va']] if 'va' in parts else [])
    return [parts[iid]] if iid in parts else []

def spiral_page(out, src, i, binding_left):
    z = (W - BIND) / W; h = H * z; y0 = (H - h) / 2
    q = out.new_page(width=W, height=H)
    x0 = BIND if binding_left else 0
    q.show_pdf_page(pymupdf.Rect(x0, y0, x0 + W - BIND, y0 + h), src, i)
    return q

# ---------- coperta ----------
def _line_base(f, size, top, lh=None):
    fo = FONT[f]; content = (fo.ascender - fo.descender) * size
    lh = content if lh is None else lh
    return top + (lh - content) / 2 + fo.ascender * size, lh

def _text_c(p, s, f, size, top, color, spacing=0, lh=None, upper=False):
    if upper: s = s.upper()
    base, lh = _line_base(f, size, top, lh)
    widths = [FONT[f].text_length(ch, fontsize=size) for ch in s]
    x = W / 2 - (sum(widths) + spacing * len(s)) / 2
    for ch, w in zip(s, widths):
        p.insert_text((x, base), ch, fontname=f, fontfile=FT[f], fontsize=size, color=color)
        x += w + spacing
    return top + lh

FLAKES = [(58,150,14,.35),(92,236,9,.28),(64,330,18,.22),(100,420,10,.3),(54,520,12,.25),(86,640,16,.2),(62,705,9,.3),
          (520,142,11,.3),(488,250,16,.22),(530,350,9,.32),(496,452,13,.25),(528,560,18,.2),(484,668,10,.3),(522,712,12,.24)]

def _flake(p, x, y, s, o):
    cx, cy, k = x + s / 2, y + s / 2, s / 100
    sh = p.new_shape()
    segs = [((0, 0), (0, -44)), ((0, -16), (-9, -25)), ((0, -16), (9, -25)), ((0, -30), (-7, -37)), ((0, -30), (7, -37))]
    for a in range(0, 360, 60):
        c, si = math.cos(math.radians(a)), math.sin(math.radians(a))
        P = lambda X, Y: (cx + (X * c - Y * si) * k, cy + (X * si + Y * c) * k)
        for (x1, y1), (x2, y2) in segs: sh.draw_line(P(x1, y1), P(x2, y2))
    sh.finish(color=FLAKE, width=3 * k, lineCap=1, stroke_opacity=o)
    sh.commit()

def cover(out, instrument, edition, year):
    black = instrument == 'Dirijor'
    fg = pymupdf.open(); p = fg.new_page(width=W, height=H)
    p.show_pdf_page(p.rect, orn('chenar_negru.svg' if black else 'chenar_gheata.svg'), 0)
    y = _text_c(p, 'Caravana de Nașterea Domnului', 'os', 11, 140, CGREY, spacing=3.5, upper=True) + 6
    _text_c(p, f'Ediția a {edition}-a · {year}', 'os', 11, y, CGREY, spacing=3.5, upper=True)
    y = _text_c(p, 'Lumina', 'cinzel', 64, 262, WHITE, spacing=1, lh=64) + 8
    y = _text_c(p, 's-a arătat', 'cinr', 34, y, ICE, lh=34 * 1.2) + 26
    p.show_pdf_page(pymupdf.Rect(W / 2 - 190, y, W / 2 + 190, y + 42), orn('frontispiciu_bogat_gheata.svg'), 0)
    y = _text_c(p, 'Partida', 'os', 11, 522, CGREY, spacing=4, upper=True) + 8
    _text_c(p, instrument, 'fell', 54, y, WHITE, lh=54 * 1.05)
    for f in FLAKES: _flake(p, *f)
    p.show_pdf_page(pymupdf.Rect(W / 2 - 75, H - 96, W / 2 + 75, H - 70), orn('final_bogat_gheata.svg'), 0)
    z = (W - BIND) / W; h = H * z; y0 = (H - h) / 2
    q = out.new_page(width=W, height=H)
    q.draw_rect(q.rect, color=None, fill=BLACK if black else NAVY, width=0)
    q.show_pdf_page(pymupdf.Rect(BIND, y0, W, y0 + h), fg, 0)

# ---------- interiorul ----------
def program_page(doc, name, pieces, start):
    p = doc.new_page(width=W, height=H)
    p.show_pdf_page(p.rect, orn('chenar.svg'), 0)
    txt(p, W / 2, 100, name, 'fell', 16, RED)
    txt(p, W / 2, 138, 'Programul', 'cinzel', 30)
    txt(p, W / 2, 160, 'în ordinea concertului', 'osi', 12, GREY)
    p.show_pdf_page(pymupdf.Rect(W / 2 - 150, 172, W / 2 + 150, 205), orn('frontispiciu_bogat.svg'), 0)
    x0, x1, y = 84, W - 84, 250
    txt(p, x0, y, 'NR.', 'os', 9, GREY, 'l'); txt(p, x0 + 44, y, 'PIESA', 'os', 9, GREY, 'l'); txt(p, x1, y, 'PAGINA', 'os', 9, GREY, 'r')
    p.draw_line((x0, y + 7), (x1, y + 7), color=INK, width=0.8)
    y += 7
    for k, pc in enumerate(pieces, 1):
        y += 36
        txt(p, x0, y - 12, f'{k:02d}', 'fell', 17, RED, 'l')
        has = k in start
        txt(p, x0 + 44, y - 12, pc['title'], 'os', 15.5, INK if has else GREY, 'l')
        if has:
            a, b = start[k]; txt(p, x1, y - 12, f'{a}' if a == b else f'{a}–{b}', 'os', 15.5, INK, 'r')
        else:
            txt(p, x1, y - 12, 'tacet', 'osi', 13, GREY, 'r')
        p.draw_line((x0, y), (x1, y), color=LINE, width=0.5)
    qrm = qr.qr_matrix(SITE); nq = len(qrm); qs = 66; mod = qs / nq
    lines = [('Partituri, audio și mape PDF', 'fell', 15, RED), ('scanează codul ca să deschizi site-ul', 'osi', 11.5, GREY)]
    tw = max(FONT[f].text_length(t, fontsize=sz) for t, f, sz, c in lines)
    gx = W / 2 - (qs + 16 + tw) / 2; gy = max(y + 26, 668)
    for r in range(nq):
        c = 0
        while c < nq:
            if qrm[r][c]:
                c2 = c
                while c2 < nq and qrm[r][c2]: c2 += 1
                p.draw_rect(pymupdf.Rect(gx + c * mod, gy + r * mod, gx + c2 * mod, gy + (r + 1) * mod + 0.05), color=None, fill=INK, width=0)
                c = c2
            else: c += 1
    tx = gx + qs + 16
    for (t, f, sz, col), dy in zip(lines, (30, 49)):
        txt(p, tx, gy + dy, t, f, sz, col, 'l')

def interior(iid):
    """-> (document fără spirală aplicată, start {nr piesă: (pag, pag)}, nr. pagini goale). Pagina 1 = programul."""
    prog, inst, pieces = load_program()
    name = inst[iid]['ro']
    seq = []; idx = 2; start = {}
    for k, pc in enumerate(pieces, 1):
        fs = files_for(iid, pc)
        if not fs: continue
        pages = [(os.path.join(ROOT, 'media', pc['slug'], f), i) for f in fs
                 for i in range(opensrc(os.path.join(ROOT, 'media', pc['slug'], f)).page_count)]
        if len(pages) >= 2 and idx % 2 == 1:
            seq.append(('blank', None)); idx += 1
        start[k] = (idx, idx + len(pages) - 1)
        for pg in pages: seq.append(('music', pg))
        idx += len(pages)
    if idx % 2 == 0: seq.append(('blank', None))    # număr par de pagini, pentru față-verso
    doc = pymupdf.open()
    program_page(doc, name, pieces, start)
    n = 1
    for kind, data in seq:
        n += 1
        if kind == 'music':
            f, i = data
            src = opensrc(f)
            hide = [pymupdf.Rect(r.x0, r.y0, src[i].rect.width - r.x0, r.y1) for r in src[i].search_for('Sheet Music Plus Order')]
            LOG.append((name, n, os.path.basename(os.path.dirname(f)), os.path.basename(f), i, fill.fill_page(doc, src, i, hide)))
            q = doc[-1]
        else:
            q = doc.new_page(width=W, height=H)
            q.show_pdf_page(q.rect, orn('chenar.svg'), 0)
        txt(q, W - 150 if n % 2 == 1 else 150, 804, str(n), 'os', 10, GREY)
    return doc, start, sum(1 for s in seq if s[0] == 'blank')

def interior_print(iid):
    """Interiorul pentru tipar: spirala pe stânga la paginile impare (programul e pe dreapta)."""
    doc, start, blanks = interior(iid)
    out = pymupdf.open()
    for i in range(len(doc)): spiral_page(out, doc, i, (i + 1) % 2 == 1)
    return out, start, blanks

def mapa(iid):
    """Mapa întreagă pentru site: copertă, interiorul copertei (gol), apoi interiorul. Cu semne de carte."""
    prog, inst, pieces = load_program()
    inner, start, _ = interior_print(iid)
    out = pymupdf.open()
    cover(out, inst[iid]['ro'], prog['edition'], prog['year'])
    out.new_page(width=W, height=H)                      # interiorul copertei
    out.insert_pdf(inner)
    toc = [[1, 'Copertă', 1], [1, 'Programul', 3]]
    for k, pc in enumerate(pieces, 1):
        if k in start: toc.append([1, pc['title'], start[k][0] + 2])
    out.set_toc(toc)
    return out
