#!/usr/bin/env node
// Checks guide content and diagrams against the code at HEAD, then renders one offline HTML file.
//   node build-guide.mjs --repo <dir> --content <guide.json> [--out <file.html>]
// Without --out it only checks. Exit: 0 good, 1 a check failed (nothing written), 2 bad input.
import { readFileSync, writeFileSync, mkdirSync, realpathSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { esc, inline, git, snapshot, findSecrets, graph, page } from './page.mjs';
import { boxes, sequence, LEGEND, CARDINALITY, CLASS_EDGES, DIAGRAM_CSS, DIAGRAM_JS } from './diagrams.mjs';

const die = (code, msg) => { console.error(`build-guide: ${msg}`); process.exit(code); };
let o, c, snap;
try { o = parseArgs({ options: { repo: { type: 'string' }, content: { type: 'string' }, out: { type: 'string' } } }).values; } catch (e) { die(2, e.message); }
if (!o.content) die(2, 'need --content');
const repo = realpathSync(resolve(o.repo ?? '.'));
try { c = JSON.parse(readFileSync(resolve(o.content), 'utf8')); } catch (e) { die(2, `cannot read content: ${e.message}`); }
try { snap = snapshot(repo); } catch { die(2, `${repo} is not a Git repository with a commit`); }

const errors = [], notes = [], STATUS = { implemented: ['Implemented', ''], tested: ['Covered by a test', 'good'], planned: ['Planned, not built', 'bad'], unknown: ['Not recorded', 'bad'] };
const need = (cond, msg) => cond || errors.push(msg);
const arr = v => Array.isArray(v) ? v : [];
const cache = new Map();
const file = p => { if (!cache.has(p)) { let t = null; try { t = git(repo, 'show', `HEAD:${p}`); } catch { /* not in HEAD */ } cache.set(p, t); } return cache.get(p); };
const test = p => /(^|\/)(src\/)?(test|tests|integrationTest|acceptanceTest)\//i.test(p) || /[._-](test|spec)\.[a-z]+$/i.test(p);

// A source is { path, find }. `find` must appear exactly as written in the file at HEAD.
function cite(list, where) {
  return arr(list).map(s => {
    const t = typeof s?.path === 'string' ? file(s.path) : null;
    if (t === null) { errors.push(`${where}: ${s?.path ?? 'a source with no path'} does not exist at ${snap.sha}`); return ''; }
    if (!s.find) { errors.push(`${where}: ${s.path} needs "find", the text that backs the claim`); return ''; }
    const i = t.indexOf(s.find);
    if (i < 0) { errors.push(`${where}: "${s.find}" is no longer in ${s.path}`); return ''; }
    return `<li class="src">${esc(s.path)}:${t.slice(0, i).split('\n').length}</li>`;
  }).join('');
}
const sources = (list, where) => { const x = cite(list, where); return x ? `<ul class="small">${x}</ul>` : ''; };
const claim = (x, where) => {
  need(STATUS[x.status], `${where}: status must be one of ${Object.keys(STATUS).join(', ')}`);
  if (x.status === 'implemented' || x.status === 'tested') need(arr(x.sources).length, `${where}: "${x.status}" needs at least one source`);
  if (x.status === 'tested') need(arr(x.sources).some(s => test(s.path ?? '')), `${where}: "tested" needs a test file among its sources`);
  const s = STATUS[x.status] ?? ['?', 'bad'];
  return `<span class="tag ${s[1]}">${s[0]}</span>`;
};
const ids = new Set();
const id = (v, where) => { need(/^[a-z0-9-]+$/.test(v ?? ''), `${where}: id must use a-z, 0-9 and -`); need(!ids.has(v), `${where}: duplicate id "${v}"`); ids.add(v); return esc(v); };

for (const k of ['title', 'summary']) need(typeof c[k] === 'string' && c[k].trim(), `missing "${k}"`);

// Diagrams are checked against the code too: a column, member or link that is not in the cited file fails the build.
const count = {}, word = (t, w) => new RegExp(`(?<![\\w$])${String(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w$])`, 'i').test(t);
const cited = n => arr(n?.sources).map(s => file(s.path ?? '') ?? '').join('\n');
// The statements that define one table, so a column of a neighbouring table can't pass by accident.
function ddl(n) {
  const q = `(?:["\`\\[]?\\w+["\`\\]]?\\.)?["\`\\[]?${n.label}["\`\\]]?(?!\\w)`;
  return arr(n.sources).filter(s => /\.sql$/i.test(s.path ?? '')).map(s => (file(s.path) ?? '').replace(/--.*$/gm, '')).flatMap(t =>
    [...t.matchAll(new RegExp(`(?:create\\s+(?:\\w+\\s+)?table\\s+(?:if\\s+not\\s+exists\\s+)?|alter\\s+table\\s+(?:only\\s+|if\\s+exists\\s+)*)${q}[^;]*;`, 'gi'))].map(m => m[0])).join('\n');
}
function diagram(d, where) {
  const w = `${where} diagram "${d.title ?? '?'}"`, before = errors.length;
  need(d.title && d.caption, `${w}: needs a title and a caption that says what to notice`);
  need(LEGEND[d.type], `${w}: type must be one of ${Object.keys(LEGEND).join(', ')}`);
  let svg = '', words = '';
  if (d.type === 'sequence') {
    const A = arr(d.actors), S = arr(d.steps);
    need(A.length > 1 && S.length, `${w}: needs two or more actors, and steps`);
    S.forEach((t, i) => { need(A.includes(t.from) && A.includes(t.to), `${w} step ${i + 1}: "from" and "to" must be listed in actors`); need(t.label && t.label.length <= 48, `${w} step ${i + 1}: needs a label of 48 characters or fewer`); need(arr(t.sources).length || t.outside || t.reply, `${w} step ${i + 1}: needs a source, "outside": true or "reply": true`); });
    arr(d.frames).forEach(f => need(f.label && f.from >= 1 && f.to >= f.from && f.to <= S.length, `${w}: a frame needs a label and valid step numbers`));
    words = `<ol>${S.map((t, i) => `<li><strong>${esc(t.from)} → ${esc(t.to)}:</strong> ${inline(t.label)}${t.text ? `. ${inline(t.text)}` : ''}${sources(t.sources, `${w} step ${i + 1}`)}</li>`).join('')}</ol>${arr(d.frames).length ? `<ul>${d.frames.map(f => `<li><strong>${inline(f.label)}</strong> applies to steps ${f.from} to ${f.to}.</li>`).join('')}</ul>` : ''}`;
    if (errors.length === before) svg = sequence(d);
  } else if (LEGEND[d.type]) {
    const N = arr(d.nodes), E = arr(d.edges), by = new Map(N.map(n => [n.id, n])), code = d.type === 'er' || d.type === 'class';
    need(N.length > 1, `${w}: needs two or more nodes`); need(by.size === N.length, `${w}: node ids must be unique`);
    need(N.length <= 14, `${w}: ${N.length} boxes is too many to read. Split it by area`);
    for (const n of N) {
      const nw = `${w} box "${n.label ?? n.id}"`;
      if (n.kind !== 'start') { need(n.label, `${nw}: missing "label"`); need(arr(n.sources).length || (n.outside && !code), `${nw}: needs a source${code ? '' : ', or "outside": true if it is outside this code'}`); }
      if (!E.some(e => e.from === n.id || e.to === n.id)) notes.push(`${nw} is not linked to anything`);
      if (d.type === 'er') {
        const sql = arr(n.sources).some(s => /\.sql$/i.test(s.path ?? '')), t = sql ? ddl(n) : cited(n);
        need(t, `${nw}: no CREATE or ALTER TABLE for "${n.label}" in its sources`); need(arr(n.columns).length, `${nw}: needs columns`);
        if (t) arr(n.columns).forEach(x => need(word(t, x.name), `${nw}: column "${x.name}" is not in its sources`));
      }
      if (d.type === 'class') { const t = cited(n); need(word(t, n.label), `${nw}: not named in its sources`); [...arr(n.fields), ...arr(n.methods)].forEach(m => { const name = /[A-Za-z_$][\w$]*/.exec(m)?.[0]; need(name && word(t, name), `${nw}: member "${m}" is not in its sources`); }); }
    }
    E.forEach((e, i) => {
      const ew = `${w} link ${i + 1} (${e.from} → ${e.to})`, a = by.get(e.from), b = by.get(e.to);
      if (!need(a && b, `${ew}: unknown box`) || !a || !b) return;
      if (d.type === 'er') {
        need(arr(e.ends).length === 2 && e.ends.every(x => CARDINALITY.includes(x)), `${ew}: "ends" must be two of ${CARDINALITY.join(' ')}`);
        const refs = (x, y) => { const t = ddl(x); return t ? new RegExp(`references\\s+(?:\\w+\\.)?["\`]?${y.label}(?!\\w)`, 'i').test(t) : word(cited(x), y.label); };
        if (!e.logical) need(refs(b, a) || refs(a, b), `${ew}: no foreign key found between them. Cite the file that has it, or set "logical": true`);
      }
      if (d.type === 'class') { need(CLASS_EDGES.includes(e.kind), `${ew}: "kind" must be one of ${CLASS_EDGES.join(', ')}`); need(word(cited(a), b.label), `${ew}: ${b.label} is not mentioned in the sources of ${a.label}`); }
    });
    words = `<ul>${N.filter(n => n.kind !== 'start').map(n => `<li><strong>${esc(n.label)}</strong>${n.text ? `: ${inline(n.text)}` : ''}${n.outside ? ' (outside this code)' : ''}${sources(n.sources, `${w} box "${n.label}"`)}</li>`).join('')}</ul><ul>${E.filter(e => by.get(e.from) && by.get(e.to)).map(e => `<li>${esc(by.get(e.from).label ?? 'Start')} → ${esc(by.get(e.to).label)}${e.label ? `: ${inline(e.label)}` : ''}${e.ends ? ` (${esc(e.ends.join(' to '))})` : ''}${sources(e.sources, `${w} link`)}</li>`).join('')}</ul>`;
    if (errors.length === before) svg = boxes(d);
  }
  count[d.type] = (count[d.type] ?? 0) + 1;
  return `<figure class="dgf"><div class="row"><h4>${esc(d.title)}</h4><button type="button" class="big js-only" data-title="${esc(d.title)}">Enlarge</button></div><p>${inline(d.caption)}</p>${svg}<p class="small mute">${LEGEND[d.type] ?? ''}</p><details class="small"><summary>The same in words, with sources</summary>${words}</details></figure>`;
}
const diagrams = (list, where) => arr(list).map(d => diagram(d, where)).join('');
// The second layer of any part: titled sections, each with its own text, points, diagrams and sources.
const deeper = (x, w) => arr(x.deeper).map((s, i) => {
  const sw = `${w} deeper ${i + 1}`; need(s.title && (s.text || arr(s.points).length || arr(s.diagrams).length), `${sw}: needs a title and some content`);
  need(arr(s.sources).length || arr(s.diagrams).length, `${sw}: needs a source, or a diagram that has them`);
  return `<div class="deep"><h4>${esc(s.title)}</h4>${s.text ? `<p>${inline(s.text)}</p>` : ''}${arr(s.points).length ? `<ul>${s.points.map(p => `<li>${inline(p)}</li>`).join('')}</ul>` : ''}${diagrams(s.diagrams, sw)}${sources(s.sources, sw)}</div>`;
}).join('');
const built = x => x.status === 'implemented' || x.status === 'tested';
const hasDiagram = x => arr(x.diagrams).length || arr(x.deeper).some(s => arr(s.diagrams).length);

need(c.overview?.text && arr(c.overview?.diagrams).length, 'missing "overview": it needs text and at least one diagram of how the whole system works');
const overview = c.overview ? `<section id="overview"><h2>How it all fits together</h2><article class="card find"><p>${inline(c.overview.text)}</p>${diagrams(c.overview.diagrams, 'overview')}${arr(c.overview.deeper).length ? `<details class="tech"><summary>Go deeper</summary>${deeper(c.overview, 'overview')}</details>` : ''}</article></section>` : '';

const topics = arr(c.topics).map((t, i) => {
  const w = `topic ${t.id ?? i + 1}`;
  for (const k of ['title', 'what', 'why']) need(t[k], `${w}: missing "${k}"`);
  need(arr(t.how).length, `${w}: missing "how"`);
  const det = arr(t.details).map(d => `<li>${inline(d)}</li>`).join(''), src = sources(t.sources, w), deep = deeper(t, w);
  if (built(t)) { need(deep, `${w}: needs "deeper", the technical layer below the summary`); need(hasDiagram(t) || t.noDiagram, `${w}: needs a diagram, or "noDiagram" with the reason one would not help`); }
  return `<article class="card find" id="${id(t.id, w)}"><div class="row"><h3>${esc(t.title)}</h3>${claim(t, w)}</div>
<p>${inline(t.what)}</p><ul>${arr(t.how).map(h => `<li>${inline(h)}</li>`).join('')}</ul><p><strong>Why:</strong> ${inline(t.why)}</p>${diagrams(t.diagrams, w)}
${det || src || deep ? `<details class="tech"><summary>Go deeper: technical detail</summary>${deep}${det || src ? `<div class="deep"><h4>Also worth knowing</h4>${det ? `<ul>${det}</ul>` : ''}${src}</div>` : ''}</details>` : ''}</article>`;
}).join('');

let mods = '';
if (arr(c.modules).length) {
  const known = new Set(c.modules.map(m => m.id)), edges = [];
  c.modules.forEach(m => arr(m.uses).forEach(u => { need(known.has(u), `module ${m.id}: uses unknown module "${u}"`); edges.push([u, m.id]); }));
  const g = graph(c.modules.map(m => ({ id: m.id, href: m.id, kicker: m.kind ?? '', label: m.label ?? m.id, sub: m.short ?? '' })), edges, 'Modules and what uses them');
  need(!g.cycles.length, `modules: dependency loop through ${g.cycles.join(', ')}`);
  mods = `<section id="modules"><h2>What it’s made of</h2><p class="mute">Arrows run from a module to the ones that use it. Indirect links are left out. Select a module for details.</p>${g.svg}
${c.modules.map(m => `<details class="item find" id="${id(m.id, `module ${m.id}`)}"><summary>${esc(m.label ?? m.id)}</summary><p>${inline(m.what)}</p>${arr(m.uses).length ? `<p class="small">Uses: ${m.uses.map(u => `<a href="#${esc(u)}">${esc(u)}</a>`).join(', ')}</p>` : ''}${need(arr(m.sources).length, `module ${m.id}: needs a source`) && sources(m.sources, `module ${m.id}`)}${diagrams(m.diagrams, `module ${m.id}`)}${deeper(m, `module ${m.id}`)}</details>`).join('')}</section>`;
}

const scen = arr(c.scenarios).map((s, n) => {
  const w = `scenario ${s.id ?? n + 1}`;
  need(arr(s.actors).length > 1 && arr(s.steps).length, `${w}: needs two or more actors, and steps`);
  if (!arr(s.steps).length) return '';
  s.steps.forEach((t, i) => { for (const k of ['label', 'text']) need(t[k], `${w} step ${i + 1}: missing "${k}"`); need((t.label ?? '').length <= 48, `${w} step ${i + 1}: label is over 48 characters`); need(arr(s.actors).includes(t.from) && arr(s.actors).includes(t.to), `${w} step ${i + 1}: "from" and "to" must be listed in actors`); need(arr(t.sources).length || t.outside, `${w} step ${i + 1}: needs a source, or "outside": true if it happens outside this code`); });
  return `<article class="card scen find" id="${id(s.id, w)}"><div class="row"><h3>${esc(s.title)}</h3>${claim(s, w)}<span class="tag">${s.observed ? 'Observed run' : 'Illustration, not a recorded run'}</span></div><p>${inline(s.intro)}</p>${sources(s.sources, w) && `<details class="tech"><summary>Evidence</summary>${sources(s.sources, w)}</details>`}
${arr(s.actors).length > 1 && s.steps.every(t => s.actors.includes(t.from) && s.actors.includes(t.to) && t.label) ? sequence(s) : ''}<div class="player js-only"><button type="button" data-go="-1">Back</button><button type="button" class="main" data-go="1">Next step</button><button type="button" data-go="0">Reset</button><button type="button" class="big" data-title="${esc(s.title)}">Enlarge</button><span class="mute small" role="status"></span></div>
<ol class="steps">${s.steps.map((t, i) => `<li data-i="${i}"><strong>${i + 1}. ${esc(t.label)}</strong><div>${inline(t.text)}</div>${t.changes || t.result ? `<dl>${t.changes ? `<dt>What changes</dt><dd>${inline(t.changes)}</dd>` : ''}${t.result ? `<dt>Result</dt><dd>${inline(t.result)}</dd>` : ''}</dl>` : ''}${arr(t.sources).length ? `<details class="tech small"><summary>Source</summary>${sources(t.sources, `${w} step ${i + 1}`)}</details>` : '<p class="small mute">Happens outside this code.</p>'}</li>`).join('')}</ol></article>`;
}).join('');

const trouble = arr(c.troubleshooting).map((t, i) => {
  const w = `troubleshooting ${i + 1}`; need(t.symptom && t.cause && t.fix, `${w}: needs symptom, cause and fix`); need(arr(t.sources).length, `${w}: needs a source`);
  return `<tr class="find"><td>${inline(t.symptom)}</td><td>${inline(t.cause)}</td><td>${inline(t.fix)}<details class="tech small"><summary>Source</summary>${sources(t.sources, w)}</details></td></tr>`;
}).join('');
const gloss = arr(c.glossary).map(g => `<dt class="find">${esc(g.term)}</dt><dd>${inline(g.meaning)}</dd>`).join('');
const gaps = arr(c.gaps).map(g => `<li>${inline(g)}</li>`).join('');
const nav = [['overview', 'Overview', overview], ['topics', 'What it does', topics], ['scenarios', 'Walkthroughs', scen], ['modules', 'Modules', mods], ['trouble', 'When it goes wrong', trouble], ['glossary', 'Glossary', gloss], ['gaps', 'Not covered', gaps]].filter(x => x[2]);
nav.forEach(n => need(!ids.has(n[0]), `id "${n[0]}" is reserved`));

const body = `<header class="top"><h1>${esc(c.title)}</h1><p class="lead">${inline(c.summary)}</p>
<p class="small mute">Documented against <code>${esc(snap.branch)}</code> at <code>${esc(snap.sha)}</code>, built ${esc(snap.when)}. The build confirms that every cited line exists at that commit. It can’t confirm the explanation is right.</p></header>
<nav class="bar" aria-label="Sections">${nav.map(n => `<a href="#${n[0]}">${n[1]}</a>`).join('')}</nav>
<div class="tools js-only"><input id="q" type="search" placeholder="Search this guide" aria-label="Search this guide"><button id="depth" type="button" aria-pressed="false">Show technical detail</button></div><p id="hits" class="small mute" role="status"></p>
<main>${overview}${topics ? `<section id="topics"><h2>What it does</h2><p class="mute">Each part starts with the short version. Open “Go deeper” for the technical one.</p><div class="jump">${c.topics.map(t => `<a href="#${esc(t.id)}">${esc(t.title)}</a>`).join('')}</div>${topics}</section>` : ''}${scen ? `<section id="scenarios"><h2>Walkthroughs</h2>${scen}</section>` : ''}${mods}
${trouble ? `<section id="trouble"><h2>When it goes wrong</h2><div class="card table"><table><thead><tr><th>What you see</th><th>Why</th><th>What to do</th></tr></thead><tbody>${trouble}</tbody></table></div></section>` : ''}
${gloss ? `<section id="glossary"><h2>Glossary</h2><div class="card"><dl class="gloss">${gloss}</dl></div></section>` : ''}
${gaps ? `<section id="gaps"><h2>Not covered</h2><div class="card"><ul>${gaps}</ul></div></section>` : ''}</main>`;

const script = `
const q=document.getElementById('q'),hits=document.getElementById('hits'),depth=document.getElementById('depth');
const run=()=>{const s=q.value.trim().toLowerCase();let n=0;$$('.find').forEach(e=>{const d=e.tagName==='DT'?e.nextElementSibling:null,ok=!s||(e.textContent+(d?d.textContent:'')).toLowerCase().includes(s);e.hidden=!ok;if(d)d.hidden=!ok;if(ok)n++});$$('main>section').forEach(x=>x.hidden=!!s&&!x.querySelector('.find:not([hidden])'));hits.textContent=s?n+(n===1?' match':' matches'):''};
q.oninput=run;window.clearFilters=()=>{q.value='';run()};
depth.onclick=()=>{const on=depth.getAttribute('aria-pressed')!=='true';depth.setAttribute('aria-pressed',on);depth.textContent=on?'Hide technical detail':'Show technical detail';const top=$$('.find').find(e=>e.getBoundingClientRect().bottom>90),y=top&&top.getBoundingClientRect().top;$$('details.tech').forEach(d=>d.open=on);if(top)scrollBy({top:top.getBoundingClientRect().top-y,behavior:'instant'})};
$$('.scen').forEach(s=>{const L=$$('ol.steps>li',s),G=$$('svg .step',s),say=s.querySelector('[role=status]'),box=s.querySelector('.scroll');let i=-1;
const show=()=>{L.forEach((l,k)=>k===i?l.setAttribute('aria-current','step'):l.removeAttribute('aria-current'));G.forEach((g,k)=>{g.classList.toggle('cur',k===i);g.classList.toggle('dim',i>=0&&k>i)});say.textContent=i<0?L.length+' steps':'Step '+(i+1)+' of '+L.length+': '+L[i].querySelector('strong').textContent.replace(/^\\d+\\. /,'');s.querySelector('[data-go="-1"]').disabled=i<=0;s.querySelector('[data-go="1"]').disabled=i===L.length-1;if(i>=0){const c=G[i].querySelector('circle').cx.baseVal.value;box.scrollLeft=c-box.clientWidth/2}};
s.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>{const g=+b.dataset.go;i=g?Math.min(L.length-1,Math.max(0,i+g)):-1;show()});show()});`;
const html = page({ title: c.title ?? 'Guide', body, script: script + DIAGRAM_JS, css: DIAGRAM_CSS });
const bad = findSecrets(html);
if (bad.length) errors.push(`content looks like it contains: ${bad.join(', ')}`);
if (/\b[0-9a-f]{64}\b/i.test(JSON.stringify(c))) errors.push('content has a 64-character hex value, which could be a preimage or key. Use a placeholder such as <preimage>');
if (errors.length) { console.error(`build-guide: ${errors.length} problem(s) at ${snap.sha}, nothing written`); errors.forEach(e => console.error(`  - ${e}`)); process.exit(1); }
notes.forEach(n => console.log(`note: ${n}`));
const files = [...cache.keys()].length, drawn = Object.entries(count).map(([k, n]) => `${n} ${k}`).join(', ');
if (!o.out) { console.log(`ok: ${files} cited files match ${snap.branch}@${snap.sha} · diagrams: ${drawn}`); process.exit(0); }
const out = resolve(o.out), rel = relative(repo, out);
if (!rel.startsWith('..')) {
  if (git(repo, 'ls-files', '--', rel)) die(1, `not written. ${rel} is tracked by Git`);
  try { git(repo, 'check-ignore', '-q', rel); } catch { console.log(`note: ${rel} is not ignored by Git, so take care not to commit it`); }
}
mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, html);
console.log(`wrote ${out} (${Math.round(html.length / 1024)} KB)\n${snap.branch}@${snap.sha} · ${files} cited files checked · diagrams: ${drawn}${snap.dirty ? ` · ${snap.dirty} uncommitted path(s) ignored` : ''}`);
