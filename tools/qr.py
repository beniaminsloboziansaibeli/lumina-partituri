"""Generator QR minimal (mod byte, corecție M), fără dependențe. qr_matrix(text) -> listă de rânduri cu 0/1."""

# ---------- Reed–Solomon în GF(256) ----------
EXP, LOG = [0] * 512, [0] * 256
x = 1
for i in range(255):
    EXP[i] = x; LOG[x] = i
    x <<= 1
    if x & 0x100: x ^= 0x11D
for i in range(255, 512): EXP[i] = EXP[i - 255]

def gmul(a, b):
    return 0 if a == 0 or b == 0 else EXP[LOG[a] + LOG[b]]

def rs_gen(n):
    g = [1]
    for i in range(n):
        ng = [0] * (len(g) + 1)
        for j, c in enumerate(g):
            ng[j] ^= c
            ng[j + 1] ^= gmul(c, EXP[i])
        g = ng
    return g

def rs_ecc(data, n):
    g = rs_gen(n); res = list(data) + [0] * n
    for i in range(len(data)):
        c = res[i]
        if c:
            for j in range(1, len(g)):
                res[i + j] ^= gmul(g[j], c)
    return res[len(data):]

# ---------- tabele (nivel M), versiunile 1–10 ----------
# (cuvinte ECC pe bloc, [(nr. blocuri, cuvinte de date pe bloc), ...])
EC_M = {1: (10, [(1, 16)]), 2: (16, [(1, 28)]), 3: (26, [(1, 44)]), 4: (18, [(2, 32)]), 5: (24, [(2, 43)]),
        6: (16, [(4, 27)]), 7: (18, [(4, 31)]), 8: (22, [(2, 38), (2, 39)]), 9: (22, [(3, 36), (2, 37)]),
        10: (26, [(4, 43), (1, 44)])}
ALIGN = {1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42],
         9: [6, 26, 46], 10: [6, 28, 50]}

def bch_format(ecbits, mask):
    d = (ecbits << 3) | mask
    v = d << 10
    for i in range(14, 9, -1):
        if v >> i & 1: v ^= 0x537 << (i - 10)
    return ((d << 10) | v) ^ 0x5412

def bch_version(ver):
    v = ver << 12
    for i in range(17, 11, -1):
        if v >> i & 1: v ^= 0x1F25 << (i - 12)
    return (ver << 12) | v

def qr_matrix(text):
    data = text.encode('utf-8')
    for ver in range(1, 11):
        ecn, groups = EC_M[ver]
        cap = sum(n * k for n, k in groups)
        cnt_bits = 8 if ver < 10 else 16
        if 4 + cnt_bits + 8 * len(data) <= cap * 8: break
    else:
        raise ValueError('text prea lung')
    bits = [0, 1, 0, 0] + [(len(data) >> i) & 1 for i in range(cnt_bits - 1, -1, -1)]
    for b in data: bits += [(b >> i) & 1 for i in range(7, -1, -1)]
    bits += [0] * min(4, cap * 8 - len(bits))
    bits += [0] * (-len(bits) % 8)
    cw = [int(''.join(map(str, bits[i:i + 8])), 2) for i in range(0, len(bits), 8)]
    pad = [0xEC, 0x11]; i = 0
    while len(cw) < cap: cw.append(pad[i % 2]); i += 1
    blocks, pos = [], 0
    for n, k in groups:
        for _ in range(n): blocks.append(cw[pos:pos + k]); pos += k
    eccs = [rs_ecc(b, ecn) for b in blocks]
    final = []
    for i in range(max(len(b) for b in blocks)):
        for b in blocks:
            if i < len(b): final.append(b[i])
    for i in range(ecn):
        for e in eccs: final.append(e[i])
    size = 17 + 4 * ver
    M = [[None] * size for _ in range(size)]
    def finder(r, c):
        for dr in range(-1, 8):
            for dc in range(-1, 8):
                rr, cc = r + dr, c + dc
                if 0 <= rr < size and 0 <= cc < size:
                    inside = 0 <= dr <= 6 and 0 <= dc <= 6
                    v = inside and (dr in (0, 6) or dc in (0, 6) or (2 <= dr <= 4 and 2 <= dc <= 4))
                    M[rr][cc] = 1 if v else 0
    finder(0, 0); finder(0, size - 7); finder(size - 7, 0)
    for i in range(8, size - 8):
        M[6][i] = M[i][6] = 1 if i % 2 == 0 else 0
    al = ALIGN[ver]
    for r in al:
        for c in al:
            if M[r][c] is not None: continue
            for dr in range(-2, 3):
                for dc in range(-2, 3):
                    M[r + dr][c + dc] = 1 if max(abs(dr), abs(dc)) != 1 else 0
    M[size - 8][8] = 1                                     # modul întunecat
    reserved = [[M[r][c] is not None for c in range(size)] for r in range(size)]
    for i in range(9):                                    # zona de format
        if i < size: reserved[8][i] = reserved[i][8] = True
    for i in range(8):
        reserved[8][size - 1 - i] = reserved[size - 1 - i][8] = True
    if ver >= 7:
        for i in range(6):
            for j in range(3):
                reserved[i][size - 11 + j] = reserved[size - 11 + j][i] = True
    # plasarea datelor
    dbits = [(b >> i) & 1 for b in final for i in range(7, -1, -1)]
    idx = 0; up = True; c = size - 1
    coords = []
    while c > 0:
        if c == 6: c -= 1
        rows = range(size - 1, -1, -1) if up else range(size)
        for r in rows:
            for cc in (c, c - 1):
                if not reserved[r][cc]: coords.append((r, cc))
        up = not up; c -= 2
    masks = [lambda r, c: (r + c) % 2 == 0, lambda r, c: r % 2 == 0, lambda r, c: c % 3 == 0,
             lambda r, c: (r + c) % 3 == 0, lambda r, c: (r // 2 + c // 3) % 2 == 0,
             lambda r, c: (r * c) % 2 + (r * c) % 3 == 0, lambda r, c: ((r * c) % 2 + (r * c) % 3) % 2 == 0,
             lambda r, c: ((r + c) % 2 + (r * c) % 3) % 2 == 0]
    def build(mask):
        A = [row[:] for row in M]
        for k, (r, cc) in enumerate(coords):
            b = dbits[k] if k < len(dbits) else 0
            A[r][cc] = b ^ (1 if masks[mask](r, cc) else 0)
        f = bch_format(0b00, mask)                         # nivel M = 00
        for i in range(15):
            bit = (f >> i) & 1
            # copia 1 (în jurul finder-ului din stânga sus)
            if i < 6: A[i][8] = bit
            elif i < 8: A[i + 1][8] = bit
            else: A[8][14 - i if i >= 9 else 7] = bit
            # copia 2
            if i < 8: A[8][size - 1 - i] = bit
            else: A[size - 15 + i][8] = bit
        A[size - 8][8] = 1
        if ver >= 7:
            v = bch_version(ver)
            for i in range(18):
                bit = (v >> i) & 1
                A[i // 3][size - 11 + i % 3] = bit
                A[size - 11 + i % 3][i // 3] = bit
        return A
    def penalty(A):
        p = 0; n = size
        for line in A + [list(col) for col in zip(*A)]:
            run = 1
            for i in range(1, n):
                if line[i] == line[i - 1]: run += 1
                else:
                    if run >= 5: p += run - 2
                    run = 1
            if run >= 5: p += run - 2
            s = ''.join(map(str, line))
            p += 40 * (s.count('10111010000') + s.count('00001011101'))
        for r in range(n - 1):
            for c in range(n - 1):
                if A[r][c] == A[r][c + 1] == A[r + 1][c] == A[r + 1][c + 1]: p += 3
        dark = sum(map(sum, A)); p += 10 * (abs(dark * 20 - n * n * 10) // (n * n))
        return p
    best = min(range(8), key=lambda m: penalty(build(m)))
    return build(best)

if __name__ == '__main__':
    import sys
    m = qr_matrix(sys.argv[1] if len(sys.argv) > 1 else 'https://example.com')
    for row in m: print(''.join('██' if v else '  ' for v in row))
