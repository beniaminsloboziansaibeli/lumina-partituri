// Admin online pentru „Lumina s-a arătat”. Vorbește cu GitHub prin Worker-ul Cloudflare din
// lumina-site/worker/, care ține ascuns tokenul GitHub și dă acces cu nume și parolă.
// Mapele și ZIP-urile le reface GitHub Action-ul .github/workflows/build-downloads.yml.
'use strict';

const WORKER = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has('dev')
  ? 'http://localhost:8787' : 'https://lumina-admin.beniaminsloboziansaibeli.workers.dev';
const OWNER = 'beniaminsloboziansaibeli', REPO = 'lumina-partituri', BRANCH = 'main';
const SESSION_KEY = 'lumina-admin-session';
const MAX_FILE = 70 * 1024 * 1024;   // ~70 MB: codat base64 trebuie să încapă în 100 MB

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => new Date().toISOString().slice(0, 10);
const kb = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
const ascii = s => String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '');
const slugify = s => ascii(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'piesa';
const fileName = s => ascii(s).replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'fisier';
const sleep = ms => new Promise(r => setTimeout(r, ms));

let me = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');   // { token, name, role }
let P = null;              // program.json în lucru
let base = null;           // { commit, programSha }: versiunea de pe care am pornit
let tree = [];             // fișierele din repository (cale, mărime, sha)
let staged = new Map();    // cale → { sha, size, url }: fișiere urcate, încă necomise
let open = new Set();
let pendingDelete = [];
let dirty = false;

/* ---------- Worker / GitHub ---------- */
async function call(path, opts = {}) {
  let r;
  try {
    r = await fetch(WORKER + path, { ...opts, headers: { Authorization: `Bearer ${me?.token || ''}`, ...(opts.body ? { 'Content-Type': 'application/json' } : {}) } });
  } catch { throw new Error('Nu mă pot conecta la server. Verifică internetul.'); }
  let j = null; try { j = await r.json(); } catch { }
  if (r.status === 401 && path !== '/login') { me = null; localStorage.removeItem(SESSION_KEY); loginScreen(j?.error); throw Object.assign(new Error(j?.error || 'Intră din nou.'), { status: 401, silent: true }); }
  if (!r.ok) {
    const msg = j?.error || (r.status === 409 || r.status === 422 ? `GitHub: ${j?.message || 'conflict'}` : `Eroare ${r.status}: ${j?.message || ''}`);
    throw Object.assign(new Error(msg), { status: r.status });
  }
  return j;
}
const gh = (path, opts) => call('/gh' + path, opts);
const b64ToText = b64 => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\n/g, '')), c => c.charCodeAt(0)));
const fileToB64 = file => new Promise((ok, bad) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1] || ''); fr.onerror = () => bad(fr.error); fr.readAsDataURL(file); });

async function fetchHead() {
  const ref = await gh(`/git/ref/heads/${BRANCH}`);
  const commit = await gh(`/git/commits/${ref.object.sha}`);
  const t = await gh(`/git/trees/${commit.tree.sha}?recursive=1`);
  return { commit: ref.object.sha, tree: t.tree.filter(x => x.type === 'blob') };
}

/* ---------- conectare ---------- */
function loginScreen(err) {
  $('#state').textContent = ''; $('#savebar').hidden = true; $('#logout').hidden = true; $('#tabs').hidden = true; $('#build').innerHTML = '';
  $('#app').innerHTML = `<form class="login card" id="lf">
    <h2 style="margin-top:0">Intrare în admin</h2>
    <p class="hint" style="font-size:14px">Numele și parola le primești de la organizator.</p>
    <div class="grid" style="grid-template-columns:1fr">
      <label class="f">Numele tău<input type="text" id="ln" autocomplete="username" required value="${esc(localStorage.getItem('lumina-admin-name') || '')}"></label>
      <label class="f">Parola<input type="password" id="lp" autocomplete="current-password" required></label>
    </div>
    <div class="pub"><button class="btn primary" id="go">Intră</button></div>
    ${err ? `<p class="status-bad" style="font-size:14px">${esc(err)}</p>` : ''}
  </form>`;
  $('#lf').onsubmit = async e => {
    e.preventDefault();
    const btn = $('#go'); btn.disabled = true; btn.textContent = 'Se verifică…';
    try {
      const r = await call('/login', { method: 'POST', body: JSON.stringify({ name: $('#ln').value, password: $('#lp').value }) });
      me = { token: r.token, name: r.name, role: r.role };
      localStorage.setItem(SESSION_KEY, JSON.stringify(me)); localStorage.setItem('lumina-admin-name', r.name);
      start();
    } catch (e) { loginScreen(e.message); }
  };
  ($('#ln').value ? $('#lp') : $('#ln')).focus();
}
$('#logout').onclick = () => {
  if (dirty && !confirm('Ai modificări nesalvate. Ieși oricum?')) return;
  localStorage.removeItem(SESSION_KEY); me = null; dirty = false; staged.clear(); loginScreen();
};

/* ---------- utilitare ---------- */
function toast(msg, bad) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast on' + (bad ? ' bad' : '');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.className = 'toast', bad ? 7000 : 2800);
}
function setDirty(v = true) {
  dirty = v;
  $('#state').textContent = v ? 'modificări nesalvate' : 'totul e salvat';
  $('#state').className = 'state' + (v ? ' dirty' : '');
  $('#savebar').hidden = !v;
}
addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); if (dirty) save(); } });

const mediaPath = (pc, name) => `media/${pc.slug}/${name}`;
function filesOf(pc) {
  const pre = `media/${pc.slug}/`, out = new Map();
  for (const f of tree) if (f.path.startsWith(pre) && !f.path.slice(pre.length).includes('/')) out.set(f.path, { name: f.path.slice(pre.length), size: f.size });
  for (const [p, s] of staged) if (p.startsWith(pre)) out.set(p, { name: p.slice(pre.length), size: s.size, staged: true, url: s.url });
  return [...out.values()];
}
const hasFiles = pc => filesOf(pc).length > 0;
const fileInfo = (pc, name) => filesOf(pc).find(f => f.name === name);
const fileUrl = (pc, f) => f.staged ? f.url : `../${mediaPath(pc, f.name).split('/').map(encodeURIComponent).join('/')}?v=${f.size}`;

function audioDuration(file) {
  return new Promise(ok => {
    const a = new Audio(); const u = URL.createObjectURL(file);
    a.preload = 'metadata'; a.src = u;
    a.onloadedmetadata = () => { const s = Math.round(a.duration); ok(isFinite(s) ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : null); };
    a.onerror = () => ok(null); setTimeout(() => ok(null), 8000);
  });
}

/* ---------- încărcare ---------- */
let tab = 'program';       // fila deschisă
let sel = null;            // piesa aleasă în program

async function start(afterSave) {
  $('#logout').hidden = false; $('#logout').textContent = `Ieșire · ${me.name}`;
  $('#tabs').hidden = false; $('#tabs [data-tab=acces]').hidden = me.role !== 'owner';
  $('#app').innerHTML = '<p class="hint" style="margin-top:40px">Se încarcă de pe GitHub…</p>';
  try {
    const h = await fetchHead();
    tree = h.tree;
    const prog = tree.find(f => f.path === 'content/program.json');
    if (!prog) throw new Error('Nu găsesc content/program.json în repository.');
    P = JSON.parse(b64ToText((await gh(`/git/blobs/${prog.sha}`)).content));
    P.pieces.forEach(p => { p.parts ??= {}; splitCredits(p); });
    base = { commit: h.commit, programSha: prog.sha };
    staged.clear(); pendingDelete = [];
    const keep = sel && P.pieces.find(p => p.slug === sel.slug);
    sel = keep || P.pieces[0] || null;
    render(); setDirty(false); if (!afterSave) buildStatus();
  } catch (e) {
    if (e.silent) return;
    $('#app').innerHTML = `<div class="card" style="margin-top:30px"><b>Eroare</b><p>${esc(e.message)}</p></div>`;
  }
}

/* ---------- autori ---------- */
// câmpuri separate în program.json; „credits” (folosit de site) se compune din ele
const ROLES = [
  { k: 'composer', label: 'Compozitor', word: 'muzica', re: /^(muzica|muzică|music)\s+/i, ph: 'ex.: V. Gusakova' },
  { k: 'lyricist', label: 'Textier', word: 'versuri', re: /^(versuri|versurile|text|cuvinte|cuvintele)\s+/i, ph: 'autorul versurilor' },
  { k: 'translator', label: 'Traducere', word: 'traducere', re: /^(traducere|traducerea)\s+/i, ph: 'dacă textul e tradus' },
  { k: 'arranger', label: 'Aranjor', word: 'aranjament', re: /^(aranjament|aranjamentul|arr\.?)\s+/i, ph: 'cine a făcut aranjamentul' },
];
function splitCredits(pc) {
  if (ROLES.some(r => pc[r.k] !== undefined) || !pc.credits) return;
  const parts = pc.credits.split(/\s*·\s*/), found = {};
  for (const s of parts) { const r = ROLES.find(r => r.re.test(s)); if (!r) return; found[r.k] = s.replace(r.re, '').trim(); }
  Object.assign(pc, found);   // doar dacă tot textul s-a putut împărți
}
function joinCredits(pc) {
  const c = ROLES.filter(r => pc[r.k]).map(r => `${r.word} ${pc[r.k]}`).join(' · ');
  if (c) pc.credits = c; else delete pc.credits;
}

/* ---------- randare ---------- */
function render() {
  document.querySelectorAll('#tabs [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  const app = $('#app');
  if (tab === 'program') {
    app.innerHTML = `<div class="layout">
      <aside class="side">
        <div class="side-h"><span>Programul concertului</span><span class="hint" id="pcount"></span></div>
        <ol class="plist" id="plist"></ol>
        <button class="btn add" id="addPiece">+ Piesă nouă</button>
        <p class="hint">Ordinea de aici e ordinea din concert, din mapă și din ZIP. Mută piesele cu ↑ ↓.</p>
      </aside>
      <section class="editor" id="editor"></section>
    </div>`;
    $('#addPiece').onclick = addPiece;
    renderList(); renderEditor();
  } else if (tab === 'concert') {
    app.innerHTML = `<div class="narrow">
      <div class="block"><h3>Concertul</h3><p class="hint">Apar pe prima pagină a site-ului și pe coperta mapelor.</p>
      <div class="grid">
        <label class="f wide">Titlu<input type="text" data-g="title" value="${esc(P.title)}"></label>
        <label class="f">Ediția<input type="text" data-g="edition" value="${esc(P.edition)}"></label>
        <label class="f">Anul<input type="number" data-g="year" value="${esc(P.year)}"></label>
        <label class="f wide">Subtitlu în română<input type="text" data-g="subtitle.ro" value="${esc(P.subtitle?.ro)}"></label>
        <label class="f wide">Subtitlu în rusă<input type="text" data-g="subtitle.ru" value="${esc(P.subtitle?.ru)}"></label>
      </div></div></div>`;
    app.querySelectorAll('[data-g]').forEach(inp => inp.addEventListener('input', () => {
      const k = inp.dataset.g, v = inp.type === 'number' ? Number(inp.value) : inp.value;
      if (k.includes('.')) { const [a, b] = k.split('.'); (P[a] ??= {})[b] = v; } else P[k] = v;
      setDirty();
    }));
  } else if (tab === 'instr') {
    app.innerHTML = `<div class="narrow"><div class="block" id="inst"></div></div>`; renderInstruments();
  } else if (tab === 'stats') {
    app.innerHTML = `<div class="narrow"><div class="block" id="stats"><p class="hint">Se încarcă…</p></div></div>`; renderStats();
  } else if (tab === 'acces') {
    app.innerHTML = `<div class="narrow"><div class="block" id="people"></div></div>`; renderPeople();
  }
}
$('#tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (!b || !P) return; tab = b.dataset.tab; render(); });

function state(pc) {
  if (pc.soon) return { cls: 'soon', txt: 'În curând' };
  if (!pc.score || !pc.audio) return { cls: 'warn', txt: 'Incompletă' };
  return { cls: 'ok', txt: 'Publicată' };
}
function partsCount(pc) {
  const all = P.instruments.filter(i => i.fallback !== 'score');
  return { have: all.filter(i => pc.parts?.[i.id]).length, all: all.length };
}

function renderList() {
  const ol = $('#plist'); if (!ol) return;
  $('#pcount').textContent = P.pieces.length === 1 ? '1 piesă' : `${P.pieces.length} piese`;
  ol.innerHTML = P.pieces.map((pc, i) => {
    const s = state(pc);
    return `<li class="pitem${pc === sel ? ' on' : ''}" data-i="${i}">
      <span class="pno">${i + 1}</span>
      <span class="pmain"><b>${esc(pc.title || 'Fără titlu')}</b><small><i class="dot ${s.cls}"></i>${s.txt}${pc.dur ? ' · ' + esc(pc.dur) : ''}</small></span>
      <span class="pmove"><button data-mv="-1" ${i === 0 ? 'disabled' : ''} title="Mai sus">↑</button><button data-mv="1" ${i === P.pieces.length - 1 ? 'disabled' : ''} title="Mai jos">↓</button></span>
    </li>`;
  }).join('');
  ol.onclick = e => {
    const li = e.target.closest('.pitem'); if (!li) return;
    const i = +li.dataset.i, mv = e.target.closest('[data-mv]');
    if (mv) { const j = i + +mv.dataset.mv;[P.pieces[i], P.pieces[j]] = [P.pieces[j], P.pieces[i]]; setDirty(); return renderList(); }
    sel = P.pieces[i]; renderList(); renderEditor();
    if (innerWidth < 900) $('#editor').scrollIntoView({ behavior: 'smooth' });
  };
}

function renderEditor() {
  const box = $('#editor'); if (!box) return;
  const pc = sel;
  if (!pc) { box.innerHTML = '<div class="block empty-ed">Programul e gol. Adaugă prima piesă.</div>'; return; }
  const s = state(pc), pcnt = partsCount(pc);
  box.innerHTML = `
    <div class="ed-head">
      <div><span class="kick">Piesa ${P.pieces.indexOf(pc) + 1}</span><h2 id="edTitle">${esc(pc.title || 'Fără titlu')}</h2></div>
      <button class="btn small ghost danger" id="delPiece">Șterge piesa</button>
    </div>

    <div class="block">
      <h3>Despre piesă</h3>
      <div class="grid">
        <label class="f wide">Titlu<input type="text" data-k="title" value="${esc(pc.title)}"></label>
      </div>
      <div class="sub">Autori</div>
      <div class="grid g2">
        ${ROLES.map(r => `<label class="f">${r.label}<input type="text" data-a="${r.k}" value="${esc(pc[r.k])}" placeholder="${r.ph}"></label>`).join('')}
      </div>
      <p class="hint" id="credPrev">${creditsPreview(pc)}</p>
    </div>

    <div class="block">
      <h3>Pe site</h3>
      <div class="vis">
        <label class="opt${!pc.soon ? ' on' : ''}"><input type="radio" name="vis" value="live" ${!pc.soon ? 'checked' : ''}><b>Publicată</b><small>Muzicienii văd partiturile și audio.</small></label>
        <label class="opt${pc.soon ? ' on' : ''}"><input type="radio" name="vis" value="soon" ${pc.soon ? 'checked' : ''}><b>În curând</b><small>Apare doar titlul, fără fișiere.</small></label>
      </div>
      <ul class="check-list">
        <li class="${pc.score ? 'ok' : 'no'}">Partitura generală</li>
        <li class="${pc.audio ? 'ok' : 'no'}">Înregistrarea audio</li>
        <li class="${pc.lyrics ? 'ok' : 'optional'}">Versuri <small>(opțional)</small></li>
        <li class="${pcnt.have === pcnt.all ? 'ok' : pcnt.have ? 'part' : 'no'}">Partide: ${pcnt.have} din ${pcnt.all}</li>
      </ul>
    </div>

    <div class="block">
      <h3>Înregistrarea audio</h3>
      <div class="files" data-z="audio"></div>
    </div>

    <div class="block">
      <h3>Partitura generală și versuri</h3>
      <div class="files" data-z="score"></div>
    </div>

    <div class="block">
      <h3>Partidele <span class="hint">${pcnt.have} din ${pcnt.all} încărcate</span></h3>
      <p class="hint">Corul și dirijorul primesc automat partitura generală, dacă nu au partida lor.</p>
      <div class="files" data-z="parts"></div>
    </div>
    <p class="hint">Trage fișierul pe căsuță sau dă clic pe ea. Un fișier nou îl înlocuiește pe cel vechi. ✕ scoate fișierul de pe site. Fișierele urcă imediat, dar apar pe site abia după „Salvează și publică”.</p>`;

  box.querySelectorAll('[data-k]').forEach(inp => inp.addEventListener('input', () => {
    const k = inp.dataset.k, v = inp.value;
    if (v) pc[k] = v; else delete pc[k];
    if (k === 'title') {
      $('#edTitle').textContent = v || 'Fără titlu';
      if (!hasFiles(pc)) pc.slug = uniqueSlug(pc, v);
    }
    setDirty(); renderList();
  }));
  box.querySelectorAll('[data-a]').forEach(inp => inp.addEventListener('input', () => {
    const v = inp.value.trim(); if (v) pc[inp.dataset.a] = inp.value; else delete pc[inp.dataset.a];
    joinCredits(pc); $('#credPrev').innerHTML = creditsPreview(pc); setDirty();
  }));
  box.querySelectorAll('input[name=vis]').forEach(r => r.addEventListener('change', () => {
    if (r.value === 'soon') pc.soon = true; else delete pc.soon; setDirty(); renderList(); renderEditor();
  }));
  $('#delPiece').onclick = () => delPiece(pc);

  box.querySelector('[data-z=audio]').append(drop(pc, { label: 'Înregistrarea audio', accept: 'audio/*', field: 'audio', def: ext => 'audio' + ext, audio: true }));
  box.querySelector('[data-z=score]').append(
    drop(pc, { label: 'Partitura generală', accept: '.pdf', field: 'score', def: () => 'Partitura_generala.pdf' }),
    drop(pc, { label: 'Versuri', accept: '.pdf', field: 'lyrics', def: () => 'Versuri.pdf', note: 'opțional' }));
  const parts = box.querySelector('[data-z=parts]');
  P.instruments.forEach(ins => parts.append(
    drop(pc, { label: ins.ro, accept: '.pdf', part: ins.id, def: () => fileName(ins.ro) + '.pdf', note: ins.fallback === 'score' ? 'altfel primește partitura generală' : '' })));
}
// identificatorul: titlul cu litere mici, fără diacritice, cuvintele legate prin cratimă
function uniqueSlug(pc, title) {
  const b = slugify(title || 'piesa'); let s = b, n = 2;
  while (P.pieces.some(x => x !== pc && x.slug === s)) s = `${b}-${n++}`;
  return s;
}
function creditsPreview(pc) {
  return pc.credits ? `Pe site apare: <span class="prev">${esc(pc.credits)}</span>` : 'Completează autorii. Pe site vor apărea sub titlu, pe un singur rând.';
}

function drop(pc, o) {
  const get = () => o.part ? pc.parts?.[o.part] : pc[o.field];
  const set = v => {
    if (o.part) { pc.parts ??= {}; if (v) pc.parts[o.part] = v; else delete pc.parts[o.part]; }
    else if (v) pc[o.field] = v; else delete pc[o.field];
  };
  const el = document.createElement('div');
  el.className = 'drop' + (o.audio ? ' audio' : '');
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: o.accept, hidden: true });
  const draw = () => {
    const name = get(), info = name && fileInfo(pc, name);
    el.classList.toggle('has', !!name);
    const url = info ? fileUrl(pc, info) : '#';
    el.innerHTML = `<span class="lbl">${esc(o.label)}</span>` + (name
      ? `<span class="fn"><a href="${url}" target="_blank">${esc(name)}</a>${info ? ' · ' + kb(info.size) + (info.staged ? ' · <span class="status-run">nepublicat</span>' : '') : ' · <span class="status-bad">lipsește</span>'}</span>
         <button class="x" title="Scoate de pe site">✕</button>${o.audio && info ? `<audio controls preload="none" src="${url}"></audio>` : ''}`
      : `<span class="empty">${o.note ? esc(o.note) + ' · ' : ''}trage aici sau dă clic</span>`);
    el.append(input);
    el.querySelector('.x')?.addEventListener('click', e => { e.stopPropagation(); set(null); setDirty(); renderList(); renderEditor(); });
    el.querySelector('a')?.addEventListener('click', e => e.stopPropagation());
    el.querySelector('audio')?.addEventListener('click', e => e.stopPropagation());
  };

  const upload = async file => {
    const ext = (file.name.match(/\.[^.]+$/) || [''])[0].toLowerCase();
    if (o.accept === '.pdf' && ext !== '.pdf') return toast('Aici merge doar PDF.', true);
    if (o.audio && !/^\.(mp3|m4a|ogg|wav|aac)$/.test(ext)) return toast('Format audio nesuportat (mp3, m4a, ogg, wav, aac).', true);
    if (file.size > MAX_FILE) return toast(`Fișierul are ${kb(file.size)}. Limita e 70 MB. Pentru audio, folosește MP3.`, true);
    if (ext === '.pdf') {
      const head = new TextDecoder().decode(await file.slice(0, 5).arrayBuffer());
      if (head !== '%PDF-') return toast('Fișierul nu pare a fi PDF.', true);
    }
    if (P.pieces.some(x => x !== pc && x.slug === pc.slug)) return toast(`Mai există o piesă cu identificatorul „${pc.slug}”. Schimbă-l înainte.`, true);
    let name = get();
    if (!name || (o.audio && !name.toLowerCase().endsWith(ext))) name = o.def(ext);
    el.classList.add('busy');
    el.innerHTML = `<span class="lbl">${esc(o.label)}</span><span class="fn">se urcă ${esc(file.name)} (${kb(file.size)})…</span><div class="bar"><i style="width:30%"></i></div>`;
    try {
      const [content, dur] = await Promise.all([fileToB64(file), o.audio ? audioDuration(file) : null]);
      const bar = el.querySelector('.bar i'); if (bar) bar.style.width = '60%';
      const blob = await gh('/git/blobs', { method: 'POST', body: JSON.stringify({ content, encoding: 'base64' }) });
      const path = mediaPath(pc, name), old = staged.get(path);
      if (old) URL.revokeObjectURL(old.url);
      staged.set(path, { sha: blob.sha, size: file.size, url: URL.createObjectURL(file) });
      set(name); pc.updated = today();
      if (dur) pc.dur = dur;
      setDirty();
      toast(`${o.label}: urcat${dur ? ` (${dur})` : ''}. Apasă „Salvează și publică” când termini.`);
      if (sel === pc) { renderList(); renderEditor(); }
    } catch (e) {
      toast(e.message, true); el.classList.remove('busy'); draw();
    }
  };
  input.onchange = () => input.files[0] && upload(input.files[0]);
  el.addEventListener('click', () => input.click());
  el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('over'); });
  el.addEventListener('dragleave', () => el.classList.remove('over'));
  el.addEventListener('drop', e => { e.preventDefault(); el.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) upload(f); });
  draw();
  return el;
}

function addPiece() {
  let n = P.pieces.length + 1, slug;
  do slug = 'piesa-noua-' + n++; while (P.pieces.some(p => p.slug === slug));
  const pc = { slug, title: 'Piesă nouă', soon: true, parts: {} };
  pc.slug = uniqueSlug(pc, pc.title);
  P.pieces.push(pc); sel = pc; setDirty(); renderList(); renderEditor();
  const inp = $('#editor [data-k=title]'); inp.focus(); inp.select();
}

function delPiece(pc) {
  const f = filesOf(pc).length;
  if (!confirm(`Ștergi „${pc.title}”?${f ? `\n\nSe vor șterge și cele ${f} fișiere ale ei când salvezi. Rămân în istoricul GitHub, deci se pot recupera.` : ''}`)) return;
  const i = P.pieces.indexOf(pc);
  P.pieces.splice(i, 1);
  if (f) pendingDelete.push(pc.slug);
  sel = P.pieces[Math.min(i, P.pieces.length - 1)] || null;
  setDirty(); renderList(); renderEditor();
}

/* ---------- instrumente ---------- */
function renderInstruments() {
  const box = $('#inst'); if (!box) return;
  box.innerHTML = `<h3>Instrumente</h3>
    <p class="hint">Fiecare instrument are partida lui, mapa lui și ZIP-ul lui. Codul apare în adrese, așa că nu-l schimba după ce ai trimis linkuri.</p>
    <table><thead><tr><th>Cod</th><th>Română</th><th>Rusă</th><th title="Dacă nu are partidă proprie, primește partitura generală">Primește partitura gen.</th><th></th></tr></thead><tbody></tbody></table>
    <div style="margin-top:12px"><button class="btn small" id="addInst">+ Instrument</button></div>`;
  const tb = box.querySelector('tbody');
  P.instruments.forEach((ins, i) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td style="width:110px"><input type="text" data-i="id" value="${esc(ins.id)}"></td>
      <td><input type="text" data-i="ro" value="${esc(ins.ro)}"></td><td><input type="text" data-i="ru" value="${esc(ins.ru)}"></td>
      <td style="width:150px;text-align:center"><input type="checkbox" data-i="fallback" ${ins.fallback === 'score' ? 'checked' : ''} style="accent-color:var(--accent)"></td>
      <td style="width:40px"><button class="btn small ghost danger" title="Șterge">✕</button></td>`;
    tr.querySelectorAll('[data-i]').forEach(inp => inp.addEventListener(inp.type === 'checkbox' ? 'change' : 'input', () => {
      const k = inp.dataset.i;
      if (k === 'fallback') { if (inp.checked) ins.fallback = 'score'; else delete ins.fallback; }
      else if (k === 'id') {
        const nv = slugify(inp.value);
        P.pieces.forEach(p => { if (p.parts?.[ins.id] !== undefined && nv !== ins.id) { p.parts[nv] = p.parts[ins.id]; delete p.parts[ins.id]; } });
        ins.id = nv;
      } else ins[k] = inp.value;
      setDirty();
    }));
    tr.querySelector('input[data-i=id]').addEventListener('change', e => { e.target.value = ins.id; });
    tr.querySelector('button').onclick = () => {
      const used = P.pieces.filter(p => p.parts?.[ins.id]).length;
      if (!confirm(`Ștergi instrumentul „${ins.ro}”?${used ? `\nPartidele lui din ${used} piese nu vor mai apărea pe site.` : ''}`)) return;
      P.instruments.splice(i, 1); setDirty(); renderInstruments();
    };
    tb.append(tr);
  });
  $('#addInst').onclick = () => {
    let n = 1; while (P.instruments.some(x => x.id === 'instr' + n)) n++;
    P.instruments.push({ id: 'instr' + n, ro: 'Instrument nou', ru: '' }); setDirty(); renderInstruments();
  };
}

/* ---------- verificare, salvare ---------- */
function validate() {
  const ids = new Set();
  for (const i of P.instruments) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(i.id)) throw new Error(`Cod de instrument invalid: „${i.id}”`);
    if (ids.has(i.id)) throw new Error(`Instrument dublat: ${i.id}`); ids.add(i.id);
  }
  const slugs = new Set();
  for (const p of P.pieces) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(p.slug || '')) throw new Error(`Identificator invalid: „${p.slug}”`);
    if (slugs.has(p.slug)) throw new Error(`Două piese au identificatorul „${p.slug}”.`); slugs.add(p.slug);
    if (!p.title) throw new Error('O piesă nu are titlu.');
    if (p.soon) continue;
    if (!p.score) throw new Error(`„${p.title}” nu are partitura generală. Urc-o sau pune piesa pe „În curând”.`);
    const need = [p.score, p.lyrics, p.audio, ...Object.values(p.parts || {})].filter(Boolean);
    for (const f of need) if (!fileInfo(p, f)) throw new Error(`„${p.title}”: lipsește fișierul ${f}.`);
  }
  for (const p of P.pieces) if (p.parts && !Object.keys(p.parts).length) delete p.parts;
}

async function save() {
  try { validate(); } catch (e) { return toast(e.message, true); }
  const btn = $('#save'); btn.disabled = true; btn.textContent = 'Se publică…';
  try {
    const head = await fetchHead();
    const prog = head.tree.find(f => f.path === 'content/program.json');
    if (prog?.sha !== base.programSha) throw new Error('Programul a fost schimbat între timp din alt loc. Copiază-ți modificările, reîncarcă pagina și reia.');
    const entries = [{ path: 'content/program.json', mode: '100644', type: 'blob', content: JSON.stringify(P, null, 2) + '\n' }];
    for (const [path, s] of staged) entries.push({ path, mode: '100644', type: 'blob', sha: s.sha });
    for (const slug of pendingDelete) if (!P.pieces.some(p => p.slug === slug))
      for (const f of head.tree) if (f.path.startsWith(`media/${slug}/`) && !staged.has(f.path)) entries.push({ path: f.path, mode: '100644', type: 'blob', sha: null });
    const headCommit = await gh(`/git/commits/${head.commit}`);
    const t = await gh('/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: headCommit.tree.sha, tree: entries }) });
    const msg = $('#msg').value.trim() || 'Actualizare din admin';
    const c = await gh('/git/commits', { method: 'POST', body: JSON.stringify({ message: msg, tree: t.sha, parents: [head.commit] }) });
    await gh(`/git/refs/heads/${BRANCH}`, { method: 'PATCH', body: JSON.stringify({ sha: c.sha }) });
    setDirty(false); $('#msg').value = '';
    toast('Publicat. Mapele se refac, iar site-ul se actualizează în câteva minute.');
    await start(true);   // reîncarcă starea de pe GitHub
    buildStatus(c.sha);
  } catch (e) {
    toast(e.message, true);
  } finally {
    btn.textContent = 'Salvează și publică'; btn.disabled = false;
  }
}
$('#save').onclick = save;

// starea ultimei refaceri a mapelor (GitHub Actions)
async function buildStatus(sha) {
  const box = () => $('#build');
  const link = `<a href="https://github.com/${OWNER}/${REPO}/actions" target="_blank">detalii</a>`;
  for (let i = 0; i < (sha ? 60 : 1); i++) {
    let run;
    try { run = (await gh(`/actions/workflows/build-downloads.yml/runs?per_page=1${sha ? `&head_sha=${sha}` : ''}`)).workflow_runs[0]; }
    catch { return; }
    if (!box()) return;
    if (!run) { box().innerHTML = sha ? `<i class="dot warn"></i>Se așteaptă refacerea mapelor…` : ''; }
    else if (run.status !== 'completed') box().innerHTML = `<i class="dot warn"></i>Se refac mapele și ZIP-urile… · ${link}`;
    else {
      const when = new Date(run.updated_at).toLocaleString('ro-RO', { dateStyle: 'short', timeStyle: 'short' });
      box().innerHTML = run.conclusion === 'success'
        ? `<i class="dot ok"></i>Site-ul și mapele sunt la zi · ultima actualizare ${when} · ${link}`
        : `<i class="dot bad"></i>Refacerea mapelor a eșuat (${when}) · ${link}`;
      return;
    }
    await sleep(5000);
  }
}

/* ---------- statistici: descărcări și ascultări ---------- */
async function renderStats() {
  const box = $('#stats'); if (!box) return;
  let rows;
  try { rows = (await call('/stats')).rows; } catch (e) { if (!e.silent) box.innerHTML = `<span class="status-bad">${esc(e.message)}</span>`; return; }
  const pad = n => String(n).padStart(2, '0');
  const local = h => new Date(h + ':00:00Z');
  const now = new Date(), d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const sel = $('#stFrom')?.value || `${d0.getFullYear()}-${pad(d0.getMonth() + 1)}-${pad(d0.getDate())}T00:00`;
  const from = new Date(sel);
  const R = rows.filter(r => local(r.h) >= from);
  const title = s => P.pieces.find(p => p.slug === s)?.title || s || '—';
  const inst = id => P.instruments.find(i => i.id === id)?.ro || id || '—';
  const sum = f => R.filter(f).reduce((a, r) => a + r.n, 0);
  const T = { pick: 'Alegeri de partidă', pdf: 'Partide PDF', mapa: 'Mape', zip: 'ZIP-uri', audio: 'Ascultări audio' };
  const group = (t, key, name) => {
    const m = {}; R.filter(r => t === '*' || r.t === t).forEach(r => { const k = key(r); m[k] = (m[k] || 0) + r.n; });
    const e = Object.entries(m).sort((a, b) => b[1] - a[1]);
    return e.length ? e.map(([k, n]) => `<tr><td>${esc(name(k))}</td><td style="text-align:right">${n}</td></tr>`).join('') : '<tr><td class="hint">nimic</td></tr>';
  };
  box.innerHTML = `<h3>Descărcări și ascultări</h3>
    <p class="hint">Numărătoarea a început când a fost pus contorul. Se numără apăsările pe „descarcă” și prima pornire a fiecărei piese, fără să se știe cine. Datele se păstrează ${120} de zile.</p>
    <div class="pub"><label class="hint">De la</label><input type="datetime-local" id="stFrom" value="${sel}"><button class="btn" id="stReload">Reîncarcă</button></div>
    <table style="margin-top:14px"><tbody>${Object.entries(T).map(([t, l]) => `<tr><td><b>${l}</b></td><td style="text-align:right"><b>${sum(r => r.t === t)}</b></td></tr>`).join('')}</tbody></table>
    <h3 style="margin-top:22px">Alegeri de partidă</h3><table><tbody>${group('pick', r => r.p, inst)}</tbody></table>
    <h3 style="margin-top:22px">Activitate pe partida aleasă</h3><p class="hint">Toate descărcările și ascultările, după partida aleasă de persoană.</p><table><tbody>${group('*', r => r.i, k => k ? inst(k) : 'fără partidă aleasă')}</tbody></table>
    <h3 style="margin-top:22px">Dispozitive</h3><p class="hint">La iPhone, modelul e ghicit după ecran, deci apare un grup de modele.</p><table><tbody>${group('*', r => r.d, k => k || 'necunoscut (înainte de această versiune)')}</tbody></table>
    <h3 style="margin-top:22px">Ascultări pe piese</h3><table><tbody>${group('audio', r => r.s, title)}</tbody></table>
    <h3 style="margin-top:22px">Partide PDF descărcate</h3><table><tbody>${group('pdf', r => r.s + '|' + r.p, k => { const [s, p] = k.split('|'); return `${title(s)} — ${inst(p)}`; })}</tbody></table>
    <h3 style="margin-top:22px">Mape și ZIP-uri pe instrument</h3><table><tbody>${group('mapa', r => r.p, k => 'Mapă · ' + inst(k))}${group('zip', r => r.p, k => 'ZIP · ' + inst(k))}</tbody></table>`;
  $('#stFrom').onchange = renderStats; $('#stReload').onclick = renderStats;
}

/* ---------- persoane cu acces (doar proprietarul) ---------- */
async function renderPeople(shown) {
  const box = $('#people'); if (!box) return;
  let list = [];
  try { list = (await call('/people')).people; } catch (e) { if (!e.silent) box.innerHTML = `<span class="status-bad">${esc(e.message)}</span>`; return; }
  const link = location.href.split(/[?#]/)[0];
  box.innerHTML = `<h3>Persoane cu acces</h3>
    <p class="hint">Cine e pe listă poate urca fișiere și modifica programul. Parola se generează automat și se vede o singură dată. Trimite-o persoanei în privat, împreună cu linkul ${esc(location.host + location.pathname)}.</p>
    <div class="pub"><input type="text" id="newName" placeholder="Numele persoanei (ex.: Maria)"><button class="btn primary" id="addPerson">Dă acces</button></div>
    ${shown ? `<div class="shown"><b>${esc(shown.name)}</b> · parola: <code>${esc(shown.password)}</code>
      <button class="btn small" id="copyPw">Copiază mesajul</button><div class="hint">Nu o mai poți vedea după ce închizi pagina. Dacă se pierde, scoate persoana și adaug-o din nou.</div></div>` : ''}
    <table style="margin-top:14px"><tbody>${list.length ? list.map(u => `<tr><td>${esc(u.name)}</td><td class="hint">adăugat ${esc(u.created || '')}</td><td style="width:40px"><button class="btn small ghost danger" data-del="${esc(u.name)}" title="Scoate accesul">✕</button></td></tr>`).join('') : '<tr><td class="hint">Încă nu ai dat acces nimănui.</td></tr>'}</tbody></table>`;
  $('#copyPw')?.addEventListener('click', () => {
    navigator.clipboard.writeText(`Admin partituri „Lumina s-a arătat”: ${link}\nNume: ${shown.name}\nParola: ${shown.password}`).then(() => toast('Copiat. Trimite-l în privat.'));
  });
  const add = async () => {
    const name = $('#newName').value.trim(); if (!name) return;
    if (list.some(u => u.name.toLowerCase() === name.toLowerCase()) && !confirm(`${name} are deja acces. Generezi o parolă nouă? Cea veche nu va mai merge.`)) return;
    try { renderPeople(await call('/people', { method: 'POST', body: JSON.stringify({ name }) })); } catch (e) { toast(e.message, true); }
  };
  $('#addPerson').onclick = add; $('#newName').onkeydown = e => { if (e.key === 'Enter') add(); };
  box.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    if (!confirm(`Scoți accesul pentru ${b.dataset.del}? Va fi deconectat imediat.`)) return;
    try { await call('/people', { method: 'DELETE', body: JSON.stringify({ name: b.dataset.del }) }); renderPeople(); toast('Acces scos.'); } catch (e) { toast(e.message, true); }
  });
}

me ? start() : loginScreen();
