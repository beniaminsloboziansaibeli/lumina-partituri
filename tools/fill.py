"""Mărește muzica de pe o pagină stilizată (Stil 6c) ca să umple lățimea dintre ornamentele chenarului,
păstrând spațiile egale dintre rânduri. Analiza se face pe imagine (liniile portativului = rânduri aproape negre)."""
import pymupdf, numpy as np

A4 = pymupdf.Rect(0, 0, 595.28, 841.89)
CORNER = 88      # pt (pe A4): zona ornamentelor din colțuri
ZMAX = 1.3       # mărire maximă


def frame_rects(p):
    W = p.rect.width
    rs = []
    for d in p.get_drawings():
        if d.get('fill'):
            continue
        for it in d['items']:
            if it[0] == 're' and it[1].width > 0.8 * W and it[1].height > 0.8 * p.rect.height:
                rs.append((it[1], d.get('width') or 1))
    rs.sort(key=lambda r: r[0].width, reverse=True)
    return rs[:2] if len(rs) >= 2 else None


def analyse(p, inner, s=1.0):
    dpi = int(max(150, 160 * s))
    pix = p.get_pixmap(dpi=dpi, colorspace=pymupdf.csGRAY)
    a = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width)
    k = dpi / 72
    x0, x1 = int((inner.x0 + 3) * k), int((inner.x1 - 3) * k)
    y0, y1 = int((inner.y0 + 3) * k), int((inner.y1 - 3) * k)
    frac = (a[:, x0:x1] < 180).mean(axis=1)
    rows = [y for y in range(y0, y1) if frac[y] > 0.45]
    lines = []
    for y in rows:
        if lines and y - lines[-1][-1] <= 1: lines[-1].append(y)
        else: lines.append([y])
    lines = [sum(l) / len(l) / k for l in lines]
    staves, cur = [], []
    for y in lines:
        if cur and y - cur[-1] > 9 / s:
            staves.append(cur); cur = []
        cur.append(y)
    if cur: staves.append(cur)
    staves = [(t[0], t[-1]) for t in staves if len(t) >= 3 and t[-1] - t[0] > 8 / s]
    if not staves:
        return None
    # sisteme: o linie verticală continuă (bară, acoladă) leagă portativele
    systems = [[staves[0]]]
    for i in range(1, len(staves)):
        pt, pb = staves[i - 1][1], staves[i][0]
        blk = a[int(pt * k) + 1:int(pb * k), x0:x1] < 160
        joined = blk.shape[0] > 0 and blk.all(axis=0).any()
        if joined: systems[-1].append(staves[i])
        else: systems.append([staves[i]])
    systems = [(g[0][0], g[-1][1]) for g in systems]
    C = CORNER / s
    occ = a[:, x0:x1] < 200
    cx0, cx1 = int((inner.x0 + C) * k) - x0, int((inner.x1 - C) * k) - x0
    rowocc = occ.any(axis=1).copy()
    for y in range(a.shape[0]):
        yy = y / k
        if yy < inner.y0 + C or yy > inner.y1 - C:
            rowocc[y] = occ[y, cx0:cx1].any()
    xs = []
    for t, b in staves:
        for y in (int(t * k), int(b * k)):
            for yy in (y - 1, y, y + 1):
                cols = np.where(a[yy, x0:x1] < 180)[0]
                if len(cols) > 0.3 * (x1 - x0):
                    xs += [cols[0], cols[-1]]; break
    xmin, xmax = ((x0 + min(xs)) / k, (x0 + max(xs)) / k) if xs else (inner.x0, inner.x1)
    return dict(systems=systems, rowocc=rowocc, k=k, xmin=xmin, xmax=xmax)


def empty_mid(rowocc, k, ya, yb):
    """mijlocul celei mai lungi benzi goale între ya și yb (pt); altfel mijlocul."""
    best, start = None, None
    for y in range(int(ya * k), int(yb * k)):
        if not rowocc[y]:
            if start is None: start = y
            run = y - start + 1
            if best is None or run > best[1]: best = (start, run)
        else:
            start = None
    if best and best[1] >= 2:
        return (best[0] + best[1] / 2) / k, best[1] / k
    return (ya + yb) / 2, 0


def copy(page, src, pno, hide, s, tag):
    page.show_pdf_page(A4, src, pno)
    for h in hide:
        page.draw_rect(pymupdf.Rect(h.x0 * s - 2, h.y0 * s - 1.5, h.x1 * s + 2, h.y1 * s + 1.5), color=None, fill=(1, 1, 1), width=0)
    return tag


def fill_page(out, src, pno, hide=()):
    p = src[pno]
    s = A4.width / p.rect.width
    fr = frame_rects(p)
    page = out.new_page(width=A4.width, height=A4.height)
    if not fr:
        return copy(page, src, pno, hide, s, 'copie')
    outer, inner = fr[0], fr[1]
    an = analyse(p, inner[0], s)
    if not an:
        return copy(page, src, pno, hide, s, 'copie')
    sysm, rowocc, k = an['systems'], an['rowocc'], an['k']
    for h in hide:
        rowocc[int((h.y0 - 1) * k):int((h.y1 + 1) * k) + 1] = False
    I = inner[0]
    # tăieturi în benzile goale dintre sisteme
    top_cut, _ = empty_mid(rowocc, k, max(I.y0 + 20 / s, sysm[0][0] - 60 / s), sysm[0][0] - 2)
    cuts = [top_cut]
    for (t0, b0), (t1, b1) in zip(sysm, sysm[1:]):
        cuts.append(empty_mid(rowocc, k, b0 + 2, t1 - 2)[0])
    # coada: ce e sub ultimul sistem (vinieta, copyright), până la zona colțurilor de jos
    bottom_zone = I.y1 - CORNER / s
    last_b = sysm[-1][1]
    ys = [y / k for y in range(int((last_b + 2) * k), int(bottom_zone * k)) if rowocc[y]]
    gap_end = last_b + 2
    for y in ys:
        if y - gap_end > 6: break
        gap_end = y + 1
    tail = [y for y in ys if y > gap_end]
    end_cut = (gap_end + tail[0]) / 2 if tail else gap_end + 6
    cuts.append(end_cut)
    tail_rect = pymupdf.Rect(I.x0 + CORNER / s, end_cut, I.x1 - CORNER / s, (tail[-1] + 3) if tail else end_cut)
    g = 13 / s
    sx0 = max(I.x0 + g, an['xmin'] - 26 / s); sx1 = min(I.x1 - g, an['xmax'] + 14 / s)
    strips = [pymupdf.Rect(sx0, cuts[i], sx1, cuts[i + 1]) for i in range(len(sysm))]
    # mărire (cât permite lățimea și înălțimea)
    S = lambda v: v * s
    avail_w = (I.x1 - I.x0) - 2 * 10 / s
    z = max(1.0, min(ZMAX, avail_w / max(1, an['xmax'] - an['xmin'] + 22 / s)))
    tail_h = S(tail_rect.height) if tail else 0
    bottom_lim = A4.height - S(p.rect.height - (I.y1 - CORNER / s))
    def room_for(zz):
        used = S(top_cut) + sum(S(r.height) * zz for r in strips)
        return bottom_lim - used - (tail_h + 10 if tail else 0)
    band = S(I.x1 - g) - S(I.x0 + g)
    z = min(z, band / S(sx1 - sx0))
    while z > 1.0 and room_for(z) < 0: z -= 0.01
    if z < 1.015:
        return copy(page, src, pno, hide, s, 'neschimbat')
    # antet și partea de jos (cu rama), din original
    page.show_pdf_page(pymupdf.Rect(0, 0, A4.width, S(top_cut)), src, pno, clip=pymupdf.Rect(0, 0, p.rect.width, top_cut))
    yb = I.y1 - CORNER / s
    page.show_pdf_page(pymupdf.Rect(0, A4.height - S(p.rect.height - yb), A4.width, A4.height), src, pno,
                       clip=pymupdf.Rect(0, yb, p.rect.width, p.rect.height))
    mid0, mid1 = S(top_cut), A4.height - S(p.rect.height - yb)
    y = S(top_cut)
    for r in strips:
        L = S(I.x0 + g) + (band - S(r.width) * z) / 2
        page.show_pdf_page(pymupdf.Rect(L, y, L + S(r.width) * z, y + S(r.height) * z), src, pno, clip=r)
        y += S(r.height) * z
    if tail:
        ty = min(y, mid1 - tail_h)
        page.show_pdf_page(pymupdf.Rect(S(tail_rect.x0), ty, S(tail_rect.x1), ty + tail_h), src, pno, clip=tail_rect)
    # laturile ramei și ornamentele din colțuri, peste (rândurile mărite aduc fundal alb)
    for cx0, cx1 in ((0, I.x0 + 1.2), (I.x1 - 1.2, p.rect.width)):
        page.show_pdf_page(pymupdf.Rect(S(cx0), mid0, S(cx1), mid1), src, pno,
                           clip=pymupdf.Rect(cx0, top_cut, cx1, yb), keep_proportion=False)
    cy = I.y0 + CORNER / s
    if top_cut < cy:
        for cx0, cx1 in ((0, I.x0 + g), (I.x1 - g, p.rect.width)):
            r = pymupdf.Rect(cx0, top_cut, cx1, cy)
            page.show_pdf_page(pymupdf.Rect(S(r.x0), S(r.y0), S(r.x1), S(r.y1)), src, pno, clip=r)
    return f'umplut z={z:.2f}'
