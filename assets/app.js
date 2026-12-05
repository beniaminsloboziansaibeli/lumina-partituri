(async () => {
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const LS = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} } };
const today = () => new Date().toISOString().slice(0, 10);

const [P, DL] = await Promise.all([fetch('content/program.json').then(r => r.json()), fetch('content/downloads.json').then(r => r.json())]);
pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

let lang = LS.get('lang', 'ro');
const qT = new URLSearchParams(location.search).get('t');
let theme = qT || LS.get('theme', 'winter');
if (!['modern', 'winter'].includes(theme)) theme = 'winter';
document.documentElement.dataset.theme = theme;
let mine = LS.get('mine', null);
const seen = LS.get('seen', {});

/* ---------------- text ---------------- */
const T = {
  ro: {
    kick: 'Caravana de Nașterea Domnului', ed: `Ediția a ${P.edition}-a · ${P.year}`, folder: 'Mapa ta', change: 'schimbă partida',
    folderP: 'Toate partiturile tale, în ordinea concertului, gata de tipar sau de tabletă.',
    mapa: 'Mapa de concert', zip: 'Toate partiturile', pages: n => `${n} ${n === 1 ? 'pagină' : 'pagini'}`, pieces: n => `${n} ${n === 1 ? 'piesă' : 'piese'}`,
    program: 'Programul', soon: 'în curând', fresh: 'nou', upd: d => `actualizat ${d}`, mapaUpd: d => `Mapa a fost actualizată pe ${d}. Descarc-o din nou.`,
    pickK: 'Bine ai venit', pickQ: 'La ce cânți?', pickP: 'Alegi o singură dată. Site-ul îți pregătește mapa cu partitura ta, iar la fiecare piesă se deschide direct partea ta.',
    score: 'Partitura generală', lyrics: 'Versuri', others: 'Alte partide…', dl: 'Descarcă PDF', fit: 'Lățime', close: 'închide',
    months: ['ian.', 'feb.', 'mar.', 'apr.', 'mai', 'iun.', 'iul.', 'aug.', 'sep.', 'oct.', 'nov.', 'dec.'], internal: 'Materiale pentru uzul intern al ansamblului',
    listen: 'Ascultă', page: 'pag.', paper: 'Retro', modern: 'Modern', winter: 'Iarnă', seal: `Ediția a ${P.edition}-a · ${P.year} · `, edline: `Ediția a ${P.edition}-a`, forces: 'pentru cor de copii, orchestră de cameră, flaut, pian și percuție',
  },
  ru: {
    kick: 'Караван Рождества Христова', ed: `${P.edition} издание · ${P.year}`, folder: 'Ваша папка', change: 'сменить партию',
    folderP: 'Все ваши ноты в порядке концерта, готовые для печати или планшета.',
    mapa: 'Концертная папка', zip: 'Все партии', pages: n => `${n} стр.`, pieces: n => `${n} произв.`,
    program: 'Программа', soon: 'скоро', fresh: 'новое', upd: d => `обновлено ${d}`, mapaUpd: d => `Папка обновлена ${d}. Скачайте заново.`,
    pickK: 'Добро пожаловать', pickQ: 'На чём вы играете?', pickP: 'Выбираете один раз. Сайт подготовит папку с вашими нотами, а в каждом произведении сразу откроется ваша партия.',
    score: 'Общая партитура', lyrics: 'Текст', others: 'Другие партии…', dl: 'Скачать PDF', fit: 'По ширине', close: 'закрыть',
    months: ['янв.', 'фев.', 'мар.', 'апр.', 'мая', 'июн.', 'июл.', 'авг.', 'сен.', 'окт.', 'нояб.', 'дек.'], internal: 'Материалы для внутреннего пользования ансамбля',
    listen: 'Слушать', page: 'стр.', paper: 'Ретро', modern: 'Модерн', winter: 'Зима', seal: `${P.edition} издание · ${P.year} · `, edline: `${P.edition} издание`, forces: 'для детского хора, камерного оркестра, флейты, фортепиано и ударных',
  },
};
const t = k => T[lang][k];
const inst = id => P.instruments.find(i => i.id === id);
const instName = id => { const i = inst(id); return i ? (i[lang] || i.ro) : ''; };
// partidele pe care le primește un instrument: „uses” (ex. Viola primește Vioara III și Viola), altfel doar a lui
const usesOf = id => (inst(id) || {}).uses || [id];
// cine a ales un instrument ascuns („hide”) trece la instrumentul care îl folosește
if (mine && (inst(mine) || {}).hide) { const to = P.instruments.find(i => !i.hide && usesOf(i.id).includes(mine)); mine = to ? to.id : null; LS.set('mine', mine); }
const kb = b => b > 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.round(b / 1024) + ' KB';
const dateTxt = iso => { const d = new Date(iso + 'T12:00'); return `${d.getDate()} ${t('months')[d.getMonth()]}`; };
const fmt = s => { s = Math.max(0, s || 0); return Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0'); };
const media = (pc, f) => `media/${pc.slug}/${f}`;
/* contor anonim: descărcări și ascultări (fără cookie-uri) */
const HIT_URL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? 'http://localhost:8787/hit' : 'https://lumina-admin.beniaminsloboziansaibeli.workers.dev/hit';
/* modelul aparatului: pe Android îl dă browserul (Chrome); iPhone-ul nu-l dă, așa că îl ghicim după ecran (grup de modele) */
const IPHONES = { '320x568@2': 'SE (1) / 5s', '375x667@2': '6 / 7 / 8 / SE 2-3', '414x736@3': '6 Plus / 7 Plus / 8 Plus', '375x812@3': 'X / XS / 11 Pro / 12 mini / 13 mini',
  '414x896@2': 'XR / 11', '414x896@3': 'XS Max / 11 Pro Max', '390x844@3': '12 / 12 Pro / 13 / 13 Pro / 14 / 16e', '428x926@3': '12 Pro Max / 13 Pro Max / 14 Plus',
  '393x852@3': '14 Pro / 15 / 15 Pro / 16', '430x932@3': '14 Pro Max / 15 Plus / 15 Pro Max / 16 Plus', '402x874@3': '16 Pro / 17 / 17 Pro', '440x956@3': '16 Pro Max / 17 Pro Max', '420x912@3': 'Air' };
const devModel = (async () => {
  try {
    if (navigator.userAgentData?.getHighEntropyValues) { const v = await navigator.userAgentData.getHighEntropyValues(['model']); if (v.model) return v.model; }
    if (/iPhone/.test(navigator.userAgent)) { const w = Math.min(screen.width, screen.height), h = Math.max(screen.width, screen.height); return 'iPhone ' + (IPHONES[`${w}x${h}@${Math.round(devicePixelRatio)}`] || `${w}×${h}`); }
  } catch (_) {}
  return '';
})();
const hit = async (t, s = '', p = '') => { try { const b = JSON.stringify({ t, s, p, i: mine || '', m: await devModel }); navigator.sendBeacon ? navigator.sendBeacon(HIT_URL, b) : fetch(HIT_URL, { method: 'POST', body: b, keepalive: true }); } catch (_) {} };
const ICON = {
  play: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 2.2 13.5 8l-9 5.8z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5h2.8v11H4zM9.2 2.5H12v11H9.2z" fill="currentColor"/></svg>',
  dl: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v8m0 0L4.8 6.8M8 10l3.2-3.2M2.5 13.5h11" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  back: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  x: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
};
const live = P.pieces.filter(p => !p.soon);
const roman = n => [['M',1000],['CM',900],['D',500],['CD',400],['C',100],['XC',90],['L',50],['XL',40],['X',10],['IX',9],['V',5],['IV',4],['I',1]].reduce((a, [r, v]) => { while (n >= v) { a += r; n -= v; } return a; }, '');
const ORN = {
  rosette: `<svg viewBox="-20 -20 40 40" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width=".9">${Array.from({ length: 8 }, (_, k) => `<ellipse cx="0" cy="-9.5" rx="3.1" ry="6.6" transform="rotate(${k * 45})"/>`).join('')}<circle r="15.5" stroke-width=".6"/></g><circle r="3" fill="currentColor"/></svg>`,
  swell: '<svg viewBox="0 0 200 7" preserveAspectRatio="none" aria-hidden="true"><path d="M0 3.5Q100 0 200 3.5Q100 7 0 3.5Z" fill="currentColor"/></svg>',
  fleuron: `<svg viewBox="0 0 240 26" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-linecap="round"><g id="fh"><path d="M131 13C150 13 160 5 175 6.5C187 7.7 187.5 19.5 178.5 18.6C172.4 18 172.6 11.4 178.6 12" stroke-width="1.3"/><path d="M190 13H226" stroke-width=".8"/><path d="M140 13C150 13 156 19 166 19.5" stroke-width=".8"/></g><use href="#fh" transform="translate(240 0) scale(-1 1)"/></g><path d="M120 5.5 126 13 120 20.5 114 13Z" fill="currentColor"/><circle cx="231" cy="13" r="1.7" fill="currentColor"/><circle cx="9" cy="13" r="1.7" fill="currentColor"/></svg>`,
  flake: `<svg viewBox="-26 -26 52 52" aria-hidden="true"><g stroke="currentColor" stroke-width="1.5" stroke-linecap="round" fill="none">${Array.from({ length: 6 }, (_, k) => `<g transform="rotate(${k * 60})"><path d="M0 0V-23M0-9l-5.5-5M0-9l5.5-5M0-16l-4-4M0-16l4-4"/></g>`).join('')}<path d="M0-5 4.3-2.5V2.5L0 5-4.3 2.5V-2.5Z" stroke-width="1"/></g></svg>`,
  dot: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="8" cy="8" r="1.8" fill="currentColor"/></svg>',
  arc: '<svg viewBox="0 0 640 110" aria-hidden="true"><path id="arcP" d="M70 104Q320-14 570 104" fill="none"/><text><textPath href="#arcP" startOffset="50%" text-anchor="middle" data-k="kick"></textPath></text></svg>',
  seal: () => `<svg viewBox="0 0 140 140" aria-hidden="true"><path id="sealP" d="M70 70m-52 0a52 52 0 1 1 104 0a52 52 0 1 1-104 0" fill="none"/><circle cx="70" cy="70" r="64" fill="none" stroke="currentColor" stroke-width=".8"/><circle cx="70" cy="70" r="41" fill="none" stroke="currentColor" stroke-width=".6"/><text class="seal-ring"><textPath href="#sealP" data-k="seal" textLength="322"></textPath></text><text class="seal-num" x="70" y="80" text-anchor="middle">${P.edition}</text></svg>`,
  quill: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 13.5 12.5 4M12.8 2.5c-4 .5-7.6 3.5-8.3 8.3l2.2-.3c3.8-1 6-4.6 6.1-8Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>',
  snow: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5v13M2.4 4.75l11.2 6.5M2.4 11.25l11.2-6.5M8 3.5 6.6 2.2M8 3.5l1.4-1.3M8 12.5l-1.4 1.3M8 12.5l1.4 1.3" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" fill="none"/></svg>',
};
const pieceNo = pc => P.pieces.indexOf(pc) + 1;

/* ---------------- shell ---------------- */
const app = $('#app');
app.innerHTML = `
<header class="mast">
  <canvas class="frost l" aria-hidden="true"></canvas><canvas class="frost r" aria-hidden="true"></canvas>
  <div class="pines" aria-hidden="true"></div>
  <div class="mast-bar">
    <span class="mast-ed" data-k="ed"></span>
    <div class="bar-r">
      <div class="theme-sw" role="group"><button data-th="modern">${ORN.dot}<span data-k="modern"></span></button><button data-th="winter">${ORN.snow}<span data-k="winter"></span></button></div>
      <div class="lang"><button data-l="ro">RO</button><button data-l="ru">RU</button></div>
    </div>
  </div>
  <div class="title-page">
    <span class="arc">${ORN.arc}</span>
    <p class="kick" data-k="kick"></p>
    <span class="swell">${ORN.swell}</span>
    <h1><span>Lumina</span> <em>s-a arătat</em></h1>
    <p class="edline" data-k="edline"></p>
    <p class="forces" data-k="forces"></p>
    <div class="orn"><span class="fleuron">${ORN.fleuron}</span><span class="flake-orn">${ORN.flake}</span></div>
    <span class="seal">${ORN.seal()}</span>
  </div>
</header>
<canvas class="snow" aria-hidden="true"></canvas>
<main>
  <section class="mapa" id="mapa"></section>
  <section class="prog">
    <div class="prog-h"><h2 data-k="program"></h2><span class="prog-n" id="progN"></span></div>
    <ol class="list" id="list"></ol>
  </section>
</main>
<footer class="foot"><span>Lumina s-a arătat · ${P.year}</span><span data-k="internal"></span></footer>

<div class="viewer" id="viewer" aria-hidden="true">
  <div class="v-bar">
    <a class="v-back" href="#" aria-label="back">${ICON.back}</a>
    <div class="v-title"><b id="vTitle"></b></div>
    <div class="v-tabs" id="vTabs"></div>
    <div class="v-tools">
      <div class="zoom"><button id="zOut" aria-label="zoom out">−</button><button id="zFit" class="z-val">100%</button><button id="zIn" aria-label="zoom in">+</button></div>
      <button class="v-play" id="vPlay" aria-label="play"></button>
      <a class="v-dl" id="vDl" download>${ICON.dl}<span data-k="dl"></span></a>
    </div>
  </div>
  <div class="v-scroll" id="vScroll"><div class="v-pages" id="vPages"></div></div>
</div>

<div class="dock" id="dock" aria-hidden="true">
  <button class="d-play" id="dPlay" aria-label="play"></button>
  <div class="d-mid"><div class="d-t"><b id="dTitle"></b><span id="dTime">0:00</span></div><div class="d-bar" id="dBar"><i id="dFill"></i></div></div>
  <button class="d-x" id="dX" aria-label="close">${ICON.x}</button>
</div>

<div class="pick" id="pick" aria-hidden="true">
  <div class="pick-in">
    <p class="kick" data-k="pickK"></p>
    <h2 data-k="pickQ"></h2>
    <p class="pick-p" data-k="pickP"></p>
    <div class="pick-g" id="pickG"></div>
  </div>
</div>
<audio id="audio" preload="none"></audio>`;

/* ---------------- home ---------------- */
function renderMapa() {
  const box = $('#mapa'); const d = DL[mine];
  if (!mine || !d) { box.innerHTML = ''; return; }
  const got = LS.get('mapa:' + mine, null);
  const newest = live.map(p => p.updated || '').sort().pop();
  const note = got && newest && newest > got ? `<p class="mapa-note">${t('mapaUpd')(dateTxt(newest))}</p>` : '';
  box.innerHTML = `
    <div class="mapa-cover"><div class="sheet"><canvas id="coverC"></canvas></div><div class="sheet s2"></div><div class="sheet s3"></div></div>
    <div class="mapa-info">
      <p class="kick">${t('folder')}</p>
      <h2>${instName(mine)}</h2>
      <button class="change" id="change">${t('change')}</button>
      <p class="mapa-p">${t('folderP')}</p>
      <div class="acts">
        <a class="act primary" href="${d.mapa.url}" download="${d.mapa.name}" data-got="mapa">${ICON.dl}<span><b>${t('mapa')}</b><small>PDF · ${t('pages')(d.mapa.pages)} · ${kb(d.mapa.size)}</small></span></a>
        <a class="act" href="${d.zip.url}" download="${d.zip.name}" data-got="zip">${ICON.dl}<span><b>${t('zip')}</b><small>ZIP · ${t('pieces')(d.zip.count)} · ${kb(d.zip.size)}</small></span></a>
      </div>
      ${note}
    </div>`;
  $('#change').onclick = openPick;
  box.querySelectorAll('[data-got]').forEach(a => a.addEventListener('click', () => { hit(a.dataset.got, '', mine); LS.set('mapa:' + mine, today()); setTimeout(renderMapa, 400); }));
  thumb(d.mapa.url, $('#coverC'));
}
async function thumb(url, canvas) {
  try {
    const doc = await pdfjsLib.getDocument(url).promise, pg = await doc.getPage(1);
    const w = canvas.parentElement.clientWidth || 300, dpr = Math.min(devicePixelRatio || 1, 2.5);
    const vp = pg.getViewport({ scale: w * dpr / pg.getViewport({ scale: 1 }).width });
    canvas.width = vp.width; canvas.height = vp.height;
    await pg.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
    canvas.classList.add('on');
  } catch (e) { console.warn(e); }
}
function tagFor(pc) {
  if (!pc.updated) return '';
  const s = seen[pc.slug];
  const recent = (Date.now() - new Date(pc.updated + 'T12:00')) / 864e5 < 10;
  if (!s && recent) return `<span class="stamp">${t('fresh')}</span>`;
  if (s && pc.updated > s) return `<span class="stamp">${t('upd')(dateTxt(pc.updated))}</span>`;
  return '';
}
function renderList() {
  const ol = $('#list'); ol.innerHTML = '';
  P.pieces.forEach((pc, i) => {
    const li = el('li', 'row' + (pc.soon ? ' soon' : ''));
    const no = String(i + 1).padStart(2, '0');
    li.innerHTML = `
      ${pc.soon || !pc.audio ? '<span class="r-play ghost"></span>' : `<button class="r-play" data-play="${pc.slug}" aria-label="${t('listen')}">${ICON.play}</button>`}
      <${pc.soon ? 'div' : `a href="#p/${pc.slug}"`} class="r-main">
        <span class="r-no">${no}</span>
        <span class="r-t"><b>${pc.title}</b><small>${pc.credits || ''}</small></span>
        <span class="r-lead"></span>
        <span class="r-tags">${pc.soon ? `<span class="r-soon">${t('soon')}</span>` : tagFor(pc)}</span>
        <span class="r-dur">${pc.dur || ''}</span>
      </${pc.soon ? 'div' : 'a'}>`;
    ol.appendChild(li);
  });
  $('#progN').textContent = `${P.pieces.length} · ${live.length} ${lang === 'ru' ? 'готово' : 'gata'}`;
  syncPlay();
}
$('#list').addEventListener('click', e => { const b = e.target.closest('[data-play]'); if (b) { e.preventDefault(); togglePlay(b.dataset.play); } });

/* ---------------- picker ---------------- */
function openPick() {
  const g = $('#pickG'); g.innerHTML = '';
  P.instruments.filter(i => !i.hide).forEach((i, k) => {
    const b = el('button', i.id === mine ? 'on' : '', `<span class="pk-n">${String(k + 1).padStart(2, '0')}</span><span class="pk-t">${i[lang] || i.ro}</span>`);
    b.onclick = () => { mine = i.id; LS.set('mine', mine); hit('pick', '', mine); closePick(); renderMapa(); if (V.slug) openPiece(V.slug); };
    g.appendChild(b);
  });
  $('#pick').classList.add('open'); $('#pick').setAttribute('aria-hidden', 'false');
}
function closePick() { $('#pick').classList.remove('open'); $('#pick').setAttribute('aria-hidden', 'true'); }
$('#pick').addEventListener('click', e => { if (e.target.id === 'pick' && mine) closePick(); });

$('#vDl').addEventListener('click', e => hit('pdf', e.currentTarget.dataset.s, e.currentTarget.dataset.p));
/* ---------------- audio ---------------- */
const audio = $('#audio'); let playing = null;
function togglePlay(slug) {
  const pc = P.pieces.find(p => p.slug === slug); if (!pc || !pc.audio) return;
  if (playing !== slug) { audio.src = media(pc, pc.audio); playing = slug; $('#dTitle').textContent = pc.title; hit('audio', slug); }
  if (audio.paused) audio.play().catch(() => {}); else audio.pause();
  $('#dock').classList.add('on'); $('#dock').setAttribute('aria-hidden', 'false'); document.body.classList.add('docked');
}
function syncPlay() {
  const on = !audio.paused;
  document.querySelectorAll('[data-play]').forEach(b => { const me = b.dataset.play === playing && on; b.innerHTML = me ? ICON.pause : ICON.play; b.classList.toggle('on', me); });
  $('#dPlay').innerHTML = on ? ICON.pause : ICON.play;
  $('#vPlay').innerHTML = (on && playing === V.slug ? ICON.pause : ICON.play) + `<span>${t('listen')}</span>`;
}
['play', 'pause', 'ended'].forEach(ev => audio.addEventListener(ev, syncPlay));
audio.addEventListener('timeupdate', () => {
  const d = audio.duration || 0; $('#dTime').textContent = `${fmt(audio.currentTime)} / ${fmt(d)}`;
  $('#dFill').style.width = d ? (audio.currentTime / d * 100) + '%' : 0;
});
$('#dPlay').onclick = () => togglePlay(playing);
$('#vPlay').onclick = () => togglePlay(V.slug);
$('#dX').onclick = () => { audio.pause(); $('#dock').classList.remove('on'); $('#dock').setAttribute('aria-hidden', 'true'); document.body.classList.remove('docked'); };
{
  const bar = $('#dBar'); let drag = false;
  const seek = e => { const r = bar.getBoundingClientRect(); if (audio.duration) audio.currentTime = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * audio.duration; };
  bar.addEventListener('pointerdown', e => { drag = true; bar.setPointerCapture(e.pointerId); seek(e); });
  bar.addEventListener('pointermove', e => drag && seek(e));
  bar.addEventListener('pointerup', () => drag = false);
}

/* ---------------- PDF viewer (vector, re-rendered on zoom) ---------------- */
const V = { slug: null, part: null, doc: null, pages: [], zoom: 1, token: 0, visible: new Set() };
const scroller = $('#vScroll'), pagesEl = $('#vPages');
const io = new IntersectionObserver(es => es.forEach(e => {
  const p = V.pages.find(p => p.el === e.target); if (!p) return;
  if (e.isIntersecting) { V.visible.add(p); render(p); } else V.visible.delete(p);
}), { root: scroller, rootMargin: '900px 0px' });

function partsOf(pc) {
  const list = [];
  const ids = mine ? usesOf(mine) : [];
  // partida proprie a instrumentului (ex. Viola) vine prima și se deschide implicit; apoi cele împrumutate (ex. Vioara III)
  const my = ids.filter(id => pc.parts && pc.parts[id]).sort((a, b) => (b === mine) - (a === mine));
  my.forEach(id => list.push({ id, label: instName(id), file: pc.parts[id], mine: true }));
  list.push({ id: 'score', label: t('score'), file: pc.score, mine: !my.length && (inst(mine) || {}).fallback === 'score' });
  if (pc.lyrics) list.push({ id: 'lyrics', label: t('lyrics'), file: pc.lyrics });
  Object.entries(pc.parts || {}).forEach(([id, f]) => { if (!ids.includes(id)) list.push({ id, label: instName(id), file: f, other: true }); });
  return list;
}
function openPiece(slug, partId) {
  const pc = P.pieces.find(p => p.slug === slug); if (!pc || pc.soon) return;
  const parts = partsOf(pc);
  const part = parts.find(p => p.id === partId) || parts.find(p => p.mine) || parts[0];
  V.slug = slug;
  seen[slug] = today(); LS.set('seen', seen);
  $('#vTitle').textContent = pc.title;
  $('#vPlay').style.visibility = pc.audio ? '' : 'hidden';
  const tabs = $('#vTabs'); tabs.innerHTML = '';
  parts.filter(p => !p.other).forEach(p => {
    const b = el('a', 'tab' + (p.id === part.id ? ' on' : '') + (p.mine ? ' mine' : ''), p.label); b.href = `#p/${slug}/${p.id}`; tabs.appendChild(b);
  });
  const others = parts.filter(p => p.other);
  if (others.length) {
    const s = el('select', 'tab-sel' + (part.other ? ' on' : ''));
    s.innerHTML = `<option value="">${t('others')}</option>` + others.map(p => `<option value="${p.id}" ${p.id === part.id ? 'selected' : ''}>${p.label}</option>`).join('');
    s.onchange = () => { if (s.value) location.hash = `#p/${slug}/${s.value}`; };
    tabs.appendChild(s);
  }
  const dl = $('#vDl'); dl.href = media(pc, part.file);
  dl.dataset.s = slug; dl.dataset.p = part.id;
  dl.download = `${String(pieceNo(pc)).padStart(2, '0')} ${pc.title} — ${part.label}.pdf`;
  $('#viewer').classList.add('open'); $('#viewer').setAttribute('aria-hidden', 'false'); document.body.classList.add('viewing');
  if (V.part !== slug + '/' + part.id) { V.part = slug + '/' + part.id; loadPdf(media(pc, part.file)); }
  syncPlay(); renderList();
}
function closePiece() {
  $('#viewer').classList.remove('open'); $('#viewer').setAttribute('aria-hidden', 'true'); document.body.classList.remove('viewing');
}
async function loadPdf(url) {
  const tk = ++V.token;
  V.pages.forEach(p => io.unobserve(p.el)); V.pages = []; V.visible.clear(); pagesEl.innerHTML = ''; V.zoom = 1;
  pagesEl.classList.add('loading');
  const doc = await pdfjsLib.getDocument(url).promise; if (tk !== V.token) return;
  V.doc = doc;
  for (let i = 1; i <= doc.numPages; i++) {
    const pg = await doc.getPage(i); if (tk !== V.token) return;
    const vp = pg.getViewport({ scale: 1 });
    const d = el('div', 'pdfpage'); d.dataset.n = i;
    V.pages.push({ pg, vp, el: d, canvas: null, scale: 0, task: null });
    pagesEl.appendChild(d);
  }
  pagesEl.classList.remove('loading');
  layout(); scroller.scrollTo(0, 0);
  V.pages.forEach(p => io.observe(p.el));
}
const baseW = () => Math.min(scroller.clientWidth - (innerWidth < 640 ? 16 : 64), 940);
function layout() {
  const w = baseW() * V.zoom;
  V.pages.forEach(p => { p.el.style.width = w + 'px'; p.el.style.height = (w * p.vp.height / p.vp.width) + 'px'; });
  pagesEl.style.width = Math.max(scroller.clientWidth, w + (innerWidth < 640 ? 16 : 64)) + 'px';
  $('#zFit').textContent = Math.round(V.zoom * 100) + '%';
  clearTimeout(V.rt); V.rt = setTimeout(() => V.visible.forEach(render), 140);
}
function render(p) {
  const w = parseFloat(p.el.style.width) || p.el.clientWidth; if (!w) return;
  const dpr = Math.min(devicePixelRatio || 1, 3);
  let scale = w * dpr / p.vp.width;
  const px = p.vp.width * p.vp.height * scale * scale, MAX = 18e6;
  if (px > MAX) scale *= Math.sqrt(MAX / px);
  if (p.scale && Math.abs(p.scale - scale) / scale < .04) return;
  if (p.task) { p.task.cancel(); p.task = null; }
  const vp = p.pg.getViewport({ scale });
  const c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
  const task = p.pg.render({ canvasContext: c.getContext('2d', { alpha: false }), viewport: vp }); p.task = task;
  task.promise.then(() => { if (p.task !== task) return; p.task = null; if (p.canvas) p.canvas.remove(); p.el.appendChild(c); p.canvas = c; p.scale = scale; }).catch(() => {});
}
function setZoom(z, cx = scroller.clientWidth / 2, cy = scroller.clientHeight / 2) {
  z = Math.min(4, Math.max(.5, z)); if (Math.abs(z - V.zoom) < .001) return;
  const r = z / V.zoom, x = scroller.scrollLeft + cx, y = scroller.scrollTop + cy;
  V.zoom = z; layout();
  scroller.scrollLeft = x * r - cx; scroller.scrollTop = y * r - cy;
}
$('#zIn').onclick = () => setZoom(V.zoom * 1.25);
$('#zOut').onclick = () => setZoom(V.zoom / 1.25);
$('#zFit').onclick = () => setZoom(1);
scroller.addEventListener('wheel', e => {
  if (!e.ctrlKey && !e.metaKey) return; e.preventDefault();
  const r = scroller.getBoundingClientRect(); setZoom(V.zoom * Math.exp(-e.deltaY * .01), e.clientX - r.left, e.clientY - r.top);
}, { passive: false });
{ // pinch: live CSS scale, then a crisp re-render
  let st = null;
  const mid = (a, b, r) => [((a.clientX + b.clientX) / 2) - r.left, ((a.clientY + b.clientY) / 2) - r.top];
  const dist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  scroller.addEventListener('touchstart', e => {
    if (e.touches.length !== 2) return;
    const r = scroller.getBoundingClientRect(); const [cx, cy] = mid(e.touches[0], e.touches[1], r);
    st = { d: dist(e.touches[0], e.touches[1]), cx, cy, s: 1 };
    pagesEl.style.transformOrigin = `${scroller.scrollLeft + cx}px ${scroller.scrollTop + cy}px`;
  }, { passive: true });
  scroller.addEventListener('touchmove', e => {
    if (!st || e.touches.length !== 2) return; e.preventDefault();
    st.s = Math.min(4 / V.zoom, Math.max(.5 / V.zoom, dist(e.touches[0], e.touches[1]) / st.d));
    pagesEl.style.transform = `scale(${st.s})`;
  }, { passive: false });
  const end = () => { if (!st) return; const s = st.s, { cx, cy } = st; st = null; pagesEl.style.transform = ''; setZoom(V.zoom * s, cx, cy); };
  scroller.addEventListener('touchend', e => { if (e.touches.length < 2) end(); });
  scroller.addEventListener('touchcancel', end);
}
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (V.pages.length) layout(); }, 150); });
addEventListener('keydown', e => {
  if (!document.body.classList.contains('viewing')) return;
  if (e.key === 'Escape') location.hash = '';
  if (e.key === '+' || e.key === '=') setZoom(V.zoom * 1.25);
  if (e.key === '-') setZoom(V.zoom / 1.25);
  if (e.key === '0') setZoom(1);
});

/* ---------------- language + routing ---------------- */
function applyLang() {
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-k]').forEach(e => { const v = t(e.dataset.k); if (typeof v === 'string') e.textContent = v; });
  document.querySelectorAll('.lang button').forEach(b => b.classList.toggle('on', b.dataset.l === lang));
  renderMapa(); renderList();
  if (document.body.classList.contains('viewing') && V.slug) { const id = V.part.split('/')[1]; V.part = V.slug + '/' + id; openPiece(V.slug, id); }
}
$('.lang').onclick = e => { const b = e.target.closest('button'); if (b) { lang = b.dataset.l; LS.set('lang', lang); applyLang(); } };
function route() {
  const m = location.hash.match(/^#p\/([^/]+)(?:\/(.+))?$/);
  if (m) openPiece(decodeURIComponent(m[1]), m[2] && decodeURIComponent(m[2])); else closePiece();
}
addEventListener('hashchange', route);

/* ---------------- theme switch ---------------- */
function applyTheme() {
  document.documentElement.dataset.theme = theme;
  document.querySelectorAll('.theme-sw button').forEach(b => b.classList.toggle('on', b.dataset.th === theme));
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', { winter: '#0d2a52', modern: '#f7f6f3' }[theme]);
  if (theme === 'winter') Winter.start(); else Winter.stop();
  const d = DL[mine]; if (d && $('#coverC')) {} // cover is theme-independent
}
$('.theme-sw').onclick = e => { const b = e.target.closest('button'); if (!b || b.dataset.th === theme) return; theme = b.dataset.th; LS.set('theme', theme); if (location.search) history.replaceState(null, '', location.pathname + location.hash); applyTheme(); };

/* ---------------- winter: snowfall, frost, pines ---------------- */
const Winter = (() => {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let raf = 0, on = false, flakes = [], built = false;
  const snow = $('.snow'), sx = snow.getContext('2d');
  const rnd = (a, b) => a + Math.random() * (b - a);
  function sizeSnow() {
    const r = Math.min(devicePixelRatio || 1, 2); snow.width = innerWidth * r; snow.height = innerHeight * r; sx.setTransform(r, 0, 0, r, 0, 0);
    const n = Math.round(innerWidth * innerHeight / 17000);
    flakes = Array.from({ length: n }, () => {
      const z = Math.random(); // depth: 0 far … 1 near
      return { x: rnd(0, innerWidth), y: rnd(0, innerHeight), z, r: z < .7 ? rnd(.4, 1.3) : rnd(1.6, 3.2), v: .12 + z * .55, p: rnd(0, 6.3), a: z < .7 ? rnd(.18, .42) : rnd(.12, .26), crystal: z > .97 };
    });
  }
  function drawCrystal(x, y, r, a, rot) {
    sx.save(); sx.translate(x, y); sx.rotate(rot); sx.strokeStyle = `rgba(230,242,255,${a + .25})`; sx.lineWidth = .9; sx.beginPath();
    for (let k = 0; k < 6; k++) { const an = k * Math.PI / 3, c = Math.cos(an), s = Math.sin(an); sx.moveTo(0, 0); sx.lineTo(c * r * 2.4, s * r * 2.4);
      const bx = c * r * 1.4, by = s * r * 1.4; sx.moveTo(bx, by); sx.lineTo(bx + Math.cos(an + .7) * r * .8, by + Math.sin(an + .7) * r * .8); sx.moveTo(bx, by); sx.lineTo(bx + Math.cos(an - .7) * r * .8, by + Math.sin(an - .7) * r * .8); }
    sx.stroke(); sx.restore();
  }
  function tick(tm) {
    if (!on) return;
    if (document.body.classList.contains('viewing')) { raf = setTimeout(() => requestAnimationFrame(tick), 400); return; }
    sx.clearRect(0, 0, innerWidth, innerHeight);
    const wind = Math.sin(tm / 7000) * .35;
    for (const f of flakes) {
      f.y += f.v; f.x += wind * (.4 + f.z) + Math.sin(tm / 1800 + f.p) * .25 * (.3 + f.z);
      if (f.y > innerHeight + 6) { f.y = -6; f.x = rnd(-20, innerWidth + 20); }
      if (f.x > innerWidth + 20) f.x = -20; if (f.x < -20) f.x = innerWidth + 20;
      if (f.crystal) { drawCrystal(f.x, f.y, f.r, f.a, tm / 4000 + f.p); continue; }
      sx.globalAlpha = f.a; sx.fillStyle = '#eaf3ff';
      if (f.z > .7) { sx.shadowColor = 'rgba(220,235,255,.9)'; sx.shadowBlur = 3; } else sx.shadowBlur = 0;
      sx.beginPath(); sx.arc(f.x, f.y, f.r, 0, 6.283); sx.fill();
    }
    sx.globalAlpha = 1; sx.shadowBlur = 0;
    raf = requestAnimationFrame(tick);
  }
  function frost(c) {
    const W = c.clientWidth, H = c.clientHeight, r = Math.min(devicePixelRatio || 1, 2);
    c.width = W * r; c.height = H * r; const x = c.getContext('2d'); x.setTransform(r, 0, 0, r, 0, 0); x.clearRect(0, 0, W, H);
    const R = Math.hypot(W, H) * .75, g = x.createRadialGradient(0, 0, 0, 0, 0, R);
    g.addColorStop(0, 'rgba(225,240,255,.55)'); g.addColorStop(.45, 'rgba(200,225,255,.18)'); g.addColorStop(1, 'rgba(200,225,255,0)');
    x.strokeStyle = g; x.lineCap = 'round';
    const branch = (px, py, ang, len, w, d) => {
      if (len < 3 || w < .15) return;
      const ex = px + Math.cos(ang) * len, ey = py + Math.sin(ang) * len;
      x.lineWidth = w; x.beginPath(); x.moveTo(px, py); x.lineTo(ex, ey); x.stroke();
      if (d <= 0) return;
      const n = 2 + Math.floor(Math.random() * 4);
      for (let i = 1; i <= n; i++) {
        const t = i / (n + 1) + rnd(-.05, .05), bx = px + (ex - px) * t, by = py + (ey - py) * t, l = len * rnd(.22, .48) * (1 - t * .5);
        branch(bx, by, ang + Math.PI / 3 + rnd(-.08, .08), l, w * .6, d - 1);
        branch(bx, by, ang - Math.PI / 3 + rnd(-.08, .08), l, w * .6, d - 1);
      }
      branch(ex, ey, ang + rnd(-.25, .25), len * rnd(.35, .6), w * .75, d - 1);
    };
    for (let k = 0; k < 9; k++) branch(rnd(-10, W * .25), rnd(-10, H * .2), rnd(.1, 1.45), rnd(H * .25, H * .55), rnd(1, 1.8), 3);
    for (let k = 0; k < 26; k++) { const px = rnd(0, W * .7), py = rnd(0, H * .7), l = rnd(2, 5); for (let a = 0; a < 6; a++) branch(px, py, a * Math.PI / 3, l, .5, 0); }
  }
  function pines() {
    const host = $('.pines'), W = 1600, H = 220;
    const layer = (n, hmin, hmax, fill, seed) => {
      let d = '';
      for (let i = 0; i < n; i++) {
        const cx = (i + rnd(.1, .9)) * W / n, h = rnd(hmin, hmax), w = h * rnd(.36, .46), base = H - rnd(0, 10);
        const tiers = 5; let L = '', Rr = '';
        for (let k = 1; k <= tiers; k++) { const y = base - h + h * k / (tiers + .4), hw = w / 2 * k / tiers; Rr += ` L${(cx + hw).toFixed(1)} ${y.toFixed(1)} L${(cx + hw * .45).toFixed(1)} ${(y - h * .025).toFixed(1)}`; L = ` L${(cx - hw * .45).toFixed(1)} ${(y - h * .025).toFixed(1)} L${(cx - hw).toFixed(1)} ${y.toFixed(1)}` + L; }
        d += `M${cx.toFixed(1)} ${(base - h).toFixed(1)}${Rr} L${(cx + w * .06).toFixed(1)} ${base} L${(cx - w * .06).toFixed(1)} ${base}${L} Z`;
      }
      return `<path d="${d}" fill="${fill}"/>`;
    };
    host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMax slice">
      <defs><linearGradient id="fog" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#030a16" stop-opacity="0"/><stop offset=".75" stop-color="#030a16" stop-opacity=".55"/><stop offset="1" stop-color="#030a16"/></linearGradient>
      <linearGradient id="mist" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9cc4ff" stop-opacity="0"/><stop offset="1" stop-color="#9cc4ff" stop-opacity=".10"/></linearGradient></defs>
      ${layer(46, 60, 120, '#0e2546')}<rect width="${W}" height="${H}" fill="url(#mist)"/>
      ${layer(30, 90, 190, '#071630')}
      <rect width="${W}" height="${H}" fill="url(#mist)"/></svg>`;
  }
  return {
    start() {
      if (!built) { pines(); built = true; }
      document.querySelectorAll('.frost').forEach(frost);
      if (calm) return; if (on) return; on = true; sizeSnow(); raf = requestAnimationFrame(tick);
    },
    stop() { on = false; cancelAnimationFrame(raf); clearTimeout(raf); sx.clearRect(0, 0, snow.width, snow.height); },
    resize() { if (on) sizeSnow(); if (theme === 'winter') document.querySelectorAll('.frost').forEach(frost); },
  };
})();
addEventListener('resize', () => { clearTimeout(Winter._t); Winter._t = setTimeout(Winter.resize, 200); });

/* ---------------- fulgi la atingere (nu în cititorul de partituri) ---------------- */
(() => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const cv = document.createElement('canvas'); cv.className = 'tapsnow'; cv.setAttribute('aria-hidden', 'true');
  document.body.appendChild(cv);
  const cx = cv.getContext('2d'), rnd = (a, b) => a + Math.random() * (b - a);
  let parts = [], raf = 0, last = 0;
  const size = () => { const r = Math.min(devicePixelRatio || 1, 2); cv.width = innerWidth * r; cv.height = innerHeight * r; cx.setTransform(r, 0, 0, r, 0, 0); };
  size(); addEventListener('resize', size);
  function crystal(r) {
    cx.beginPath();
    for (let k = 0; k < 6; k++) {
      const an = k * Math.PI / 3, c = Math.cos(an), s = Math.sin(an), bx = c * r * .55, by = s * r * .55;
      cx.moveTo(0, 0); cx.lineTo(c * r, s * r);
      cx.moveTo(bx, by); cx.lineTo(bx + Math.cos(an + .8) * r * .35, by + Math.sin(an + .8) * r * .35);
      cx.moveTo(bx, by); cx.lineTo(bx + Math.cos(an - .8) * r * .35, by + Math.sin(an - .8) * r * .35);
    }
    cx.stroke();
  }
  function tick(tm) {
    const dt = Math.min(tm - last, 40) / 16.7; last = tm;
    cx.clearRect(0, 0, innerWidth, innerHeight);
    const winter = theme === 'winter', col = winter ? '234,243,255' : '120,150,190';
    parts = parts.filter(p => (p.t += dt * 16.7) < p.life);
    for (const p of parts) {
      const k = p.t / p.life, a = (1 - k) * (1 - k);
      p.vx *= .955; p.vy = p.vy * .955 + .035 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.spin * dt;
      cx.save(); cx.translate(p.x, p.y); cx.rotate(p.rot); cx.globalAlpha = a * p.a;
      if (winter) { cx.shadowColor = 'rgba(200,228,255,.9)'; cx.shadowBlur = 6; }
      if (p.crystal) { cx.strokeStyle = `rgb(${col})`; cx.lineWidth = 1.1; cx.lineCap = 'round'; crystal(p.r * (1 - k * .3)); }
      else { cx.fillStyle = `rgb(${col})`; cx.beginPath(); cx.arc(0, 0, p.r * .3, 0, 6.283); cx.fill(); }
      cx.restore();
    }
    raf = parts.length ? requestAnimationFrame(tick) : 0;
    if (!raf) cx.clearRect(0, 0, innerWidth, innerHeight);
  }
  addEventListener('pointerdown', e => {
    if (!e.isPrimary || document.body.classList.contains('viewing')) return;
    const n = 9, base = rnd(0, 6.283);
    for (let i = 0; i < n; i++) {
      const an = base + i * 6.283 / n + rnd(-.25, .25), sp = rnd(1.6, 3.4), crystal = i % 2 === 0;
      parts.push({ x: e.clientX, y: e.clientY, vx: Math.cos(an) * sp, vy: Math.sin(an) * sp - .6, r: crystal ? rnd(5, 8) : rnd(5, 9),
        crystal, rot: rnd(0, 6.283), spin: rnd(-.05, .05), t: 0, life: rnd(800, 1200), a: crystal ? .95 : .8 });
    }
    if (parts.length > 120) parts = parts.slice(-120);
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
  }, { passive: true });
})();

applyLang(); applyTheme(); route();
if (!mine) setTimeout(openPick, 500);
})();
