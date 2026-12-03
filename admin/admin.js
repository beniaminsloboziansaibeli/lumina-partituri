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
const autoSlug = new WeakSet();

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
  $('#state').textContent = ''; $('#save').hidden = true; $('#logout').hidden = true;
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
  $('#save').disabled = !v;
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
async function start(afterSave) {
  $('#save').hidden = false; $('#logout').hidden = false; $('#logout').textContent = `Ieșire (${me.name})`;
  $('#app').innerHTML = '<p class="hint" style="margin-top:40px">Se încarcă de pe GitHub…</p>';
  try {
    const h = await fetchHead();
    tree = h.tree;
    const prog = tree.find(f => f.path === 'content/program.json');
    if (!prog) throw new Error('Nu găsesc content/program.json în repository.');
    P = JSON.parse(b64ToText((await gh(`/git/blobs/${prog.sha}`)).content));
    P.pieces.forEach(p => p.parts ??= {});
    base = { commit: h.commit, programSha: prog.sha };
    staged.clear(); pendingDelete = [];
    render(); setDirty(false); if (!afterSave) buildStatus();
  } catch (e) {
    if (e.silent) return;
    $('#app').innerHTML = `<h2>Eroare</h2><div class="card">${esc(e.message)}</div>`;
  }
}

/* ---------- randare ---------- */
function render() {
  const app = $('#app');
  app.innerHTML = `
    <h2>Concertul</h2>
    <div class="card"><div class="grid">
      <label class="f wide">Titlu<input type="text" data-g="title" value="${esc(P.title)}"></label>
      <label class="f">Ediția<input type="text" data-g="edition" value="${esc(P.edition)}"></label>
      <label class="f">Anul<input type="number" data-g="year" value="${esc(P.year)}"></label>
      <label class="f">Subtitlu (ro)<input type="text" data-g="subtitle.ro" value="${esc(P.subtitle?.ro)}"></label>
      <label class="f">Subtitlu (ru)<input type="text" data-g="subtitle.ru" value="${esc(P.subtitle?.ru)}"></label>
    </div></div>

    <h2>Programul <button class="btn small" id="addPiece">+ Piesă nouă</button></h2>
    <div id="pieces"></div>
    <p class="hint">Ordinea de aici e ordinea din concert, din mapă și din ZIP. Fișierele urcă pe GitHub imediat ce le tragi, dar apar pe site abia după „Salvează și publică” (sau ⌘S).</p>

    <h2>Instrumente</h2>
    <div class="card" id="inst"></div>

    <h2>Publicare</h2>
    <div class="card" id="publish"></div>
    ${me.role === 'owner' ? '<h2>Persoane cu acces</h2><div class="card" id="people"></div>' : ''}`;

  app.querySelectorAll('[data-g]').forEach(inp => inp.addEventListener('input', () => {
    const k = inp.dataset.g, v = inp.type === 'number' ? Number(inp.value) : inp.value;
    if (k.includes('.')) { const [a, b] = k.split('.'); (P[a] ??= {})[b] = v; } else P[k] = v;
    setDirty();
  }));
  $('#addPiece').onclick = addPiece;
  renderPieces(); renderInstruments(); renderPublish();
  if (me.role === 'owner') renderPeople();
}

function pieceStatus(pc) {
  if (pc.soon) return '<span class="tag">în curând</span>';
  const miss = [];
  if (!pc.score) miss.push('partitura');
  if (!pc.audio) miss.push('audio');
  return miss.length ? `<span class="tag missing">lipsește ${miss.join(', ')}</span>` : '<span class="tag live">publicată</span>';
}

function renderPieces() {
  const box = $('#pieces'); box.innerHTML = '';
  P.pieces.forEach((pc, i) => {
    const el = document.createElement('div');
    el.className = 'piece' + (open.has(pc) ? ' open' : '') + (pc.soon ? ' soon' : '');
    const nParts = Object.values(pc.parts || {}).filter(Boolean).length;
    el.innerHTML = `
      <div class="p-head">
        <span class="chev">▸</span>
        <span class="p-no">${i + 1}</span>
        <span class="p-title"><b>${esc(pc.title)}</b><div class="meta">${esc(pc.credits || '')}${pc.dur ? ' · ' + esc(pc.dur) : ''}${nParts ? ` · ${nParts} partide` : ''}</div></span>
        ${pieceStatus(pc)}
        <span class="p-tools">
          <button class="btn small ghost" data-a="up" title="Mută mai sus" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button class="btn small ghost" data-a="down" title="Mută mai jos" ${i === P.pieces.length - 1 ? 'disabled' : ''}>↓</button>
          <button class="btn small ghost danger" data-a="del" title="Șterge piesa">✕</button>
        </span>
      </div>
      <div class="p-body"></div>`;
    el.querySelector('.p-head').addEventListener('click', e => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'up' || a === 'down') { const j = a === 'up' ? i - 1 : i + 1;[P.pieces[i], P.pieces[j]] = [P.pieces[j], P.pieces[i]]; setDirty(); return renderPieces(); }
      if (a === 'del') return delPiece(pc);
      if (open.has(pc)) open.delete(pc); else open.add(pc);
      renderPieces();
    });
    if (open.has(pc)) renderBody(pc, el.querySelector('.p-body'), el);
    box.appendChild(el);
  });
}

function renderBody(pc, body, card) {
  const locked = hasFiles(pc);
  body.innerHTML = `
    <div class="grid">
      <label class="f wide">Titlu<input type="text" data-k="title" value="${esc(pc.title)}"></label>
      <label class="f wide">Autori (muzica · versuri · aranjament)<input type="text" data-k="credits" value="${esc(pc.credits)}"></label>
      <label class="f">Identificator (în adresă)<input type="text" data-k="slug" value="${esc(pc.slug)}" ${locked ? 'disabled title="Are deja fișiere; nu se mai poate schimba."' : ''}></label>
      <label class="f">Durata<input type="text" data-k="dur" value="${esc(pc.dur)}" placeholder="se completează din audio"></label>
      <label class="f">Actualizată<input type="date" data-k="updated" value="${esc(pc.updated)}"></label>
      <label class="f" style="justify-content:flex-end"><span class="check"><input type="checkbox" data-k="soon" ${pc.soon ? 'checked' : ''}> În curând (fără fișiere pe site)</span></label>
    </div>
    <div class="sect">Audio și partitura</div>
    <div class="files" data-z="main"></div>
    <div class="sect">Partidele</div>
    <div class="files" data-z="parts"></div>
    <p class="hint">Trage fișierul pe căsuță sau dă clic pe ea. Un fișier nou îl înlocuiește pe cel vechi. ✕ scoate fișierul de pe site. Corul și dirijorul primesc partitura generală dacă nu au partida lor.</p>`;

  body.querySelectorAll('[data-k]').forEach(inp => inp.addEventListener(inp.type === 'checkbox' ? 'change' : 'input', () => {
    const k = inp.dataset.k;
    if (k === 'soon') { if (inp.checked) pc.soon = true; else delete pc.soon; setDirty(); return renderPieces(); }
    let v = inp.value;
    if (k === 'slug') { v = slugify(v); autoSlug.delete(pc); }
    if (v) pc[k] = v; else delete pc[k];
    if (k === 'title' && autoSlug.has(pc) && !hasFiles(pc)) { pc.slug = slugify(v); body.querySelector('[data-k=slug]').value = pc.slug; }
    if (k === 'title') card.querySelector('.p-title b').textContent = pc.title || '';
    setDirty();
  }));
  body.querySelector('[data-k=slug]')?.addEventListener('change', e => e.target.value = pc.slug);

  const main = body.querySelector('[data-z=main]'), parts = body.querySelector('[data-z=parts]');
  main.append(
    drop(pc, { label: 'Înregistrarea audio', accept: 'audio/*', field: 'audio', def: ext => 'audio' + ext, audio: true }),
    drop(pc, { label: 'Partitura generală', accept: '.pdf', field: 'score', def: () => 'Partitura_generala.pdf' }),
    drop(pc, { label: 'Versuri', accept: '.pdf', field: 'lyrics', def: () => 'Versuri.pdf' }),
  );
  P.instruments.forEach(ins => parts.append(
    drop(pc, { label: ins.ro, accept: '.pdf', part: ins.id, def: () => fileName(ins.ro) + '.pdf', note: ins.fallback === 'score' ? '→ partitura generală' : '' })));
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
  const refreshHead = () => { const tag = el.closest('.piece')?.querySelector('.p-head .tag'); if (tag) tag.outerHTML = pieceStatus(pc); };
  const draw = () => {
    const name = get(), info = name && fileInfo(pc, name);
    el.classList.toggle('has', !!name);
    const url = info ? fileUrl(pc, info) : '#';
    el.innerHTML = `<span class="lbl">${esc(o.label)}</span>` + (name
      ? `<span class="fn"><a href="${url}" target="_blank">${esc(name)}</a>${info ? ' · ' + kb(info.size) + (info.staged ? ' · <span class="status-run">nepublicat</span>' : '') : ' · <span class="status-bad">lipsește</span>'}</span>
         <button class="x" title="Scoate de pe site">✕</button>${o.audio && info ? `<audio controls preload="none" src="${url}"></audio>` : ''}`
      : `<span class="empty">${o.note ? esc(o.note) + ' · ' : ''}trage aici sau dă clic</span>`);
    el.append(input);
    el.querySelector('.x')?.addEventListener('click', e => { e.stopPropagation(); set(null); setDirty(); draw(); refreshHead(); });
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
      autoSlug.delete(pc);
      setDirty();
      toast(`${o.label}: urcat${dur ? ` (${dur})` : ''}. Apasă „Salvează și publică” când termini.`);
      renderPieces();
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
  const pc = { slug, title: 'Piesă nouă', credits: '', soon: true, parts: {} };
  autoSlug.add(pc);
  P.pieces.push(pc); open.add(pc); setDirty(); renderPieces();
  const inp = $('#pieces').lastElementChild.querySelector('[data-k=title]'); inp.focus(); inp.select();
}

function delPiece(pc) {
  const f = filesOf(pc).length;
  if (!confirm(`Ștergi „${pc.title}”?${f ? `\n\nSe vor șterge și cele ${f} fișiere ale ei când salvezi. Rămân în istoricul GitHub, deci se pot recupera.` : ''}`)) return;
  P.pieces.splice(P.pieces.indexOf(pc), 1); open.delete(pc);
  if (f) pendingDelete.push(pc.slug);
  setDirty(); renderPieces();
}

/* ---------- instrumente ---------- */
function renderInstruments() {
  const box = $('#inst');
  box.innerHTML = `<table><thead><tr><th>Cod</th><th>Română</th><th>Rusă</th><th title="Dacă nu are partidă proprie, primește partitura generală">Partitura gen.</th><th></th></tr></thead><tbody></tbody></table>
    <div style="margin-top:10px"><button class="btn small" id="addInst">+ Instrument</button>
    <span class="hint" style="margin-left:10px">Codul apare în adrese. Nu-l schimba după ce ai trimis linkuri.</span></div>`;
  const tb = box.querySelector('tbody');
  P.instruments.forEach((ins, i) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td style="width:110px"><input type="text" data-i="id" value="${esc(ins.id)}"></td>
      <td><input type="text" data-i="ro" value="${esc(ins.ro)}"></td><td><input type="text" data-i="ru" value="${esc(ins.ru)}"></td>
      <td style="width:110px;text-align:center"><input type="checkbox" data-i="fallback" ${ins.fallback === 'score' ? 'checked' : ''} style="accent-color:var(--accent)"></td>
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
    tr.querySelector('input[data-i=id]').addEventListener('change', e => { e.target.value = ins.id; renderPieces(); });
    tr.querySelector('button').onclick = () => {
      const used = P.pieces.filter(p => p.parts?.[ins.id]).length;
      if (!confirm(`Ștergi instrumentul „${ins.ro}”?${used ? `\nPartidele lui din ${used} piese nu vor mai apărea pe site.` : ''}`)) return;
      P.instruments.splice(i, 1); setDirty(); renderInstruments(); renderPieces();
    };
    tb.append(tr);
  });
  $('#addInst').onclick = () => {
    let n = 1; while (P.instruments.some(x => x.id === 'instr' + n)) n++;
    P.instruments.push({ id: 'instr' + n, ro: 'Instrument nou', ru: '' }); setDirty(); renderInstruments(); renderPieces();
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
    if (!p.score) throw new Error(`„${p.title}” nu are partitura generală. Urc-o sau bifează „în curând”.`);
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
    const msg = $('#msg')?.value.trim() || 'Actualizare din admin';
    const c = await gh('/git/commits', { method: 'POST', body: JSON.stringify({ message: msg, tree: t.sha, parents: [head.commit] }) });
    await gh(`/git/refs/heads/${BRANCH}`, { method: 'PATCH', body: JSON.stringify({ sha: c.sha }) });
    setDirty(false);
    if ($('#msg')) $('#msg').value = '';
    toast('Publicat. Mapele se refac, iar site-ul se actualizează în câteva minute.');
    await start(true);   // reîncarcă starea de pe GitHub
    buildStatus(c.sha);
  } catch (e) {
    toast(e.message, true);
  } finally {
    btn.textContent = 'Salvează și publică'; btn.disabled = !dirty;
  }
}
$('#save').onclick = save;

function renderPublish() {
  $('#publish').innerHTML = `
    <ol class="steps"><li>Urcă fișierele și completează informațiile.</li>
    <li>Scrie, dacă vrei, ce s-a schimbat, apoi apasă <b>Salvează și publică</b>.</li>
    <li>GitHub reface mapele PDF și ZIP-urile, iar site-ul se actualizează în 2–4 minute.</li></ol>
    <div class="pub"><input type="text" id="msg" placeholder="Ce s-a schimbat (ex.: Adăugat audio la Florile dalbe)"></div>
    <div class="changes" id="build"></div>`;
}

// starea ultimei refaceri a mapelor (GitHub Actions); tace dacă tokenul nu are drept de citire
async function buildStatus(sha) {
  const box = () => $('#build');
  const link = `<a href="https://github.com/${OWNER}/${REPO}/actions" target="_blank">vezi pe GitHub</a>`;
  for (let i = 0; i < (sha ? 60 : 1); i++) {
    let run;
    try { run = (await gh(`/actions/workflows/build-downloads.yml/runs?per_page=1${sha ? `&head_sha=${sha}` : ''}`)).workflow_runs[0]; }
    catch { return; }
    if (!box()) return;
    if (!run) { box().innerHTML = sha ? `<span class="status-run">Se așteaptă pornirea refacerii mapelor…</span>` : ''; }
    else if (run.status !== 'completed') box().innerHTML = `<span class="status-run">Se refac mapele și ZIP-urile…</span> · ${link}`;
    else {
      const when = new Date(run.updated_at).toLocaleString('ro-RO', { dateStyle: 'short', timeStyle: 'short' });
      box().innerHTML = run.conclusion === 'success'
        ? `<span class="status-ok">Mapele și ZIP-urile sunt la zi</span> (${when}). Site-ul online le arată în 1–2 minute. · ${link}`
        : `<span class="status-bad">Refacerea mapelor a eșuat</span> (${when}) · ${link}`;
      return;
    }
    await sleep(5000);
  }
}

/* ---------- persoane cu acces (doar proprietarul) ---------- */
async function renderPeople(shown) {
  const box = $('#people'); if (!box) return;
  let list = [];
  try { list = (await call('/people')).people; } catch (e) { if (!e.silent) box.innerHTML = `<span class="status-bad">${esc(e.message)}</span>`; return; }
  box.innerHTML = `
    <p class="hint" style="margin-top:0">Cine e pe listă poate urca fișiere și modifica programul. Parola se generează automat și se vede o singură dată. Trimite-o persoanei în privat, împreună cu linkul <a href="${location.href.split(/[?#]/)[0]}">${location.host}${location.pathname}</a>.</p>
    ${shown ? `<div class="card" style="margin:10px 0;background:var(--panel-2)"><b>${esc(shown.name)}</b> · parola: <code style="font-size:16px;color:var(--accent);user-select:all">${esc(shown.password)}</code>
      <button class="btn small" id="copyPw">Copiază mesajul</button><div class="hint">Nu o mai poți vedea după ce închizi pagina. Dacă se pierde, scoate persoana și adaug-o din nou.</div></div>` : ''}
    <table><tbody>${list.length ? list.map(u => `<tr><td>${esc(u.name)}</td><td class="hint">adăugat ${esc(u.created || '')}</td><td style="width:40px"><button class="btn small ghost danger" data-del="${esc(u.name)}" title="Scoate accesul">✕</button></td></tr>`).join('') : '<tr><td class="hint">Încă nu ai dat acces nimănui.</td></tr>'}</tbody></table>
    <div class="pub"><input type="text" id="newName" placeholder="Numele persoanei (ex.: Maria)"><button class="btn" id="addPerson">Dă acces</button></div>`;
  $('#copyPw')?.addEventListener('click', () => {
    navigator.clipboard.writeText(`Admin partituri „Lumina s-a arătat”: ${location.href.split(/[?#]/)[0]}\nNume: ${shown.name}\nParola: ${shown.password}`).then(() => toast('Copiat. Trimite-l în privat.'));
  });
  const add = async () => {
    const name = $('#newName').value.trim(); if (!name) return;
    if (list.some(u => u.name.toLowerCase() === name.toLowerCase()) && !confirm(`${name} are deja acces. Generezi o parolă nouă? Cea veche nu va mai merge.`)) return;
    try { renderPeople(await call('/people', { method: 'POST', body: JSON.stringify({ name }) })); } catch (e) { toast(e.message, true); }
  };
  $('#addPerson').onclick = add; $('#newName').onkeydown = e => e.key === 'Enter' && add();
  box.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    if (!confirm(`Scoți accesul pentru ${b.dataset.del}? Va fi deconectat imediat.`)) return;
    try { await call('/people', { method: 'DELETE', body: JSON.stringify({ name: b.dataset.del }) }); renderPeople(); toast('Acces scos.'); } catch (e) { toast(e.message, true); }
  });
}

me ? start() : loginScreen();
