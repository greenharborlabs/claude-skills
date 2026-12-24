#!/usr/bin/env node
// Builds a read-only feature dashboard from Markdown. Facts come only from the files named on the command line.
//   node build-dashboard.mjs --repo <dir> [--tasks tasks.md] [--spec spec.md] [--record keel/x.md] --out <file.html>
// Exit: 0 written, 1 refused (secret found or output is tracked by Git), 2 bad input.
import { readFileSync, writeFileSync, mkdirSync, realpathSync } from 'node:fs';
import { dirname, resolve, relative, basename } from 'node:path';
import { parseArgs } from 'node:util';
import { esc, inline, git, snapshot, findSecrets, graph } from './page.mjs';
import { page } from './theme.mjs';

const die = (code, msg) => { console.error(`build-dashboard: ${msg}`); process.exit(code); };
let o;
try {
  o = parseArgs({ options: Object.fromEntries(['repo', 'tasks', 'spec', 'record', 'out', 'title'].map(k => [k, { type: 'string' }])) }).values;
} catch (e) { die(2, e.message); }
if (!o.out || !(o.tasks || o.record || o.spec)) die(2, 'need --out and at least one of --tasks, --spec, --record');
const repo = realpathSync(resolve(o.repo ?? '.'));
let snap;
try { snap = snapshot(repo); } catch { die(2, `${repo} is not a Git repository with a commit`); }

function load(p) {
  if (!p) return null;
  const abs = resolve(repo, p), rel = relative(repo, abs);
  if (rel.startsWith('..')) die(2, `${p} is outside the repository`);
  let text;
  try { text = readFileSync(abs, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/[\u2028\u2029]/g, ' '); } catch { die(2, `cannot read ${p}`); }
  // Blank out fenced examples but keep line numbers.
  let fence = false;
  const lines = text.split('\n').map(l => { if (/^\s*(```|~~~)/.test(l)) { fence = !fence; return ''; } return fence ? '' : l; });
  return { rel, lines, last: git(repo, 'log', '-1', '--format=%h, %cs', '--', rel) || 'never committed', changed: !!git(repo, 'status', '--porcelain', '--', rel) };
}
const src = { tasks: load(o.tasks), spec: load(o.spec), record: load(o.record) };
const notes = []; // disagreements and gaps found while reading

// ---------- checkbox lists ----------
const REQ = /\b(?:FR|NFR|SC)-\d+\b/g, RESULT = /`(pass|fail|incomplete|blocked|skipped)`/;
function readTasks(f, from = 0, to = f.lines.length) {
  const out = []; let phase = null, section = '', cur = null;
  for (let i = from; i < to; i++) {
    const l = f.lines[i]; let m;
    if ((m = l.match(/^##\s+(.+?)\s*$/))) { phase = { name: m[1], line: i + 1 }; section = ''; cur = null; continue; }
    if ((m = l.match(/^###\s+(.+?)\s*$/))) { section = m[1]; cur = null; continue; }
    if ((m = l.match(/^\s*[-*]\s+\[([ xX])\]\s+(.+?)\s*$/))) {
      let rest = m[2], id = null, story = null, par = false, t;
      if ((t = rest.match(/^\**([A-Z]{1,4}-?\d+[a-z]?)\**[:.]?\s+(.*)$/))) { id = t[1]; rest = t[2]; }
      while ((t = rest.match(/^\[(P|US\d+)\]\s*(.*)$/))) { if (t[1] === 'P') par = true; else story = t[1]; rest = t[2]; }
      cur = { id, done: m[1] !== ' ', story, par, text: rest, phase, section, line: i + 1, file: f };
      out.push(cur); continue;
    }
    if (cur && /^\s{2,}\S/.test(l)) cur.text += ' ' + l.trim(); else cur = null;
  }
  for (const t of out) { t.result = t.text.match(RESULT)?.[1] ?? null; t.reqs = [...new Set(t.text.match(REQ) ?? [])]; }
  return out;
}
const h2 = (f, name) => {
  const i = f.lines.findIndex(l => new RegExp(`^##\\s+${name}\\s*$`, 'i').test(l));
  if (i < 0) return null;
  let j = f.lines.findIndex((l, k) => k > i && /^##\s/.test(l)); if (j < 0) j = f.lines.length;
  return { from: i, to: j, line: i + 1, text: f.lines.slice(i + 1, j).join('\n').trim() };
};

const recordTasks = src.record && h2(src.record, 'Tasks') ? (({ from, to }) => readTasks(src.record, from, to))(h2(src.record, 'Tasks')) : [];
const tasks = src.tasks ? readTasks(src.tasks) : recordTasks;
const count = new Map(); tasks.forEach(t => t.id && count.set(t.id, (count.get(t.id) ?? 0) + 1));
const dupes = [...count].filter(([, n]) => n > 1).map(([id]) => id);
if (dupes.length) notes.push(['conflict', `Duplicate task IDs: ${dupes.map(d => `${d} (lines ${tasks.filter(t => t.id === d).map(t => t.line).join(', ')})`).join('; ')}. The task total is withheld until this is fixed.`]);
const byId = new Map(tasks.filter(t => t.id && !dupes.includes(t.id)).map(t => [t.id, t]));
const prefixes = new Set([...byId.keys()].map(i => i.replace(/\d.*/, '')));
const expand = text => { // T001, T001–T004
  const ids = new Set();
  for (const m of text.matchAll(/\b([A-Z]{1,4}-?)(\d+)([a-z]?)(?:\s*(?:[–—-]|through|to)\s*\1?(\d+))?\b/g)) {
    if (!prefixes.has(m[1])) continue;
    ids.add(m[1] + m[2] + m[3]);
    if (m[4]) for (let n = +m[2] + 1; n <= +m[4] && n - m[2] < 200; n++) { const id = m[1] + String(n).padStart(m[2].length, '0'); if (byId.has(id) || n === +m[4]) ids.add(id); }
  }
  return ids;
};
const missing = new Set();
for (const t of tasks) { t.refs = [...expand(t.text)].filter(r => r !== t.id); t.refs.forEach(r => byId.has(r) || dupes.includes(r) || missing.add(`${r} (mentioned on line ${t.line})`)); }
if (missing.size) notes.push(['gap', `Tasks mention IDs that are not in the list: ${[...missing].join(', ')}.`]);
const noId = tasks.filter(t => !t.id).length;
if (src.tasks && noId) notes.push(['gap', `${noId} checkbox line(s) have no task ID. They are counted, and shown by line number.`]);

// ---------- phases ----------
const phases = [...new Map(tasks.filter(t => t.phase).map(t => [t.phase.line, t.phase])).values()].map((p, i) => {
  const list = tasks.filter(t => t.phase === p), m = p.name.match(/^Phase\s+(\d+)\s*[:—–-]\s*(.*)$/i);
  const end = src.tasks ? src.tasks.lines.findIndex((l, k) => k >= p.line && /^##\s/.test(l)) : -1;
  const block = src.tasks ? src.tasks.lines.slice(p.line, end < 0 ? undefined : end) : [];
  const field = k => block.find(l => l.startsWith(`**${k}**:`))?.replace(/^\*\*.+?\*\*:\s*/, '');
  return { ...p, key: `p${i}`, num: m?.[1] ?? null, short: (m?.[2] ?? p.name).replace(/\s*\(Priority:.*$/i, '').replace(/[^\p{L}\p{N}\p{P}\s]/gu, '').trim(),
    list, done: list.filter(t => t.done).length, story: p.name.match(/User Story (\d+)/i)?.[1] ?? null,
    why: field('Purpose') ?? field('Goal'), test: field('Independent Test'), checkpoint: field('Checkpoint') };
});
// Dependencies come only from "**Name (Phase N)**: Depends on X" lines, and only from the clause straight after that wording,
// so "Depends on Setup - BLOCKS all user stories" yields Setup alone.
const edges = [];
if (src.tasks) src.tasks.lines.forEach((l, i) => {
  const m = l.match(/^\s*-\s+\*\*(.+?)\*\*:\s*(.+)$/); if (!m) return;
  const c = m[2].match(/\b(?:depends (?:only )?on|requires|blocked by|can start after)\s+(.+)$/i); if (!c) return;
  const num = m[1].match(/Phase\s+(\d+)/i)?.[1], us = m[1].match(/(?:US|User Story )(\d+)/i)?.[1];
  const me = phases.find(p => num ? p.num === num : us && p.story === us); if (!me) return;
  me.dep = { text: m[2], line: i + 1 };
  const s = c[1].replace(/\([^)]*\)/g, ' ').split(/\s[-–—]\s|;|\.(?:\s|$)|\b(?:and|but) (?:it )?can\b|\bbecause\b|\b(?:and )?blocks\b/i)[0]
    .replace(/\bUser Story (\d+)/gi, 'US$1')
    .replace(/\bUS(\d+)\s*[-–—]\s*US(\d+)\b/g, (_, a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, k) => 'US' + (+a + k)).join(' '));
  const need = new Set();
  for (const p of phases) {
    if (p === me) continue;
    if (p.num && new RegExp(`\\bPhase\\s+${p.num}\\b`, 'i').test(s)) need.add(p);
    if (p.story && (new RegExp(`\\bUS${p.story}\\b`).test(s) || /\ball\b[^.]*\bstories\b/i.test(s))) need.add(p);
    if (/^setup/i.test(p.short) && /\bsetup\b/i.test(s)) need.add(p);
    if (/^foundation/i.test(p.short) && /\bfoundation(al)?\b/i.test(s)) need.add(p);
  }
  expand(s).forEach(id => { const p = phases.find(q => q.list.includes(byId.get(id))); if (p && p !== me) need.add(p); });
  need.forEach(p => edges.some(e => e[0] === p.key && e[1] === me.key) || edges.push([p.key, me.key]));
});
for (const p of phases) {
  const pre = edges.filter(e => e[1] === p.key).map(e => phases.find(q => q.key === e[0]));
  p.open = pre.filter(q => q.done < q.list.length);
  p.state = p.done === p.list.length ? ['All tasks checked', 'good'] : p.done ? ['In progress', 'active'] : p.open.length ? ['Waiting on earlier phase', ''] : edges.length ? ['Ready to start', 'active'] : ['Not started', ''];
  if (p.done && p.open.length) notes.push(['conflict', `"${p.short}" has checked tasks, but it depends on ${p.open.map(q => `"${q.short}"`).join(', ')}, which still has open tasks.`]);
}

// ---------- spec ----------
const reqs = [], stories = [];
if (src.spec) src.spec.lines.forEach((l, i) => {
  let m = l.match(/^\s*[-*]\s+\*\*((?:FR|NFR)-\d+)\*\*:?\s*(.+)$/);
  if (m) reqs.push({ id: m[1], text: m[2], line: i + 1 });
  if ((m = l.match(/^###\s+User Story (\d+)\s*[-–—:]\s*(.+?)\s*(?:\(Priority:\s*(P\d)\))?\s*\W*$/i))) {
    const rest = src.spec.lines.slice(i + 1), end = rest.findIndex(x => /^#{1,3}\s/.test(x)), b = rest.slice(0, end < 0 ? undefined : end);
    stories.push({ n: m[1], title: m[2], pri: m[3], line: i + 1, text: b.find(x => x.trim() && !x.startsWith('**')) ?? '', why: b.find(x => /^\*\*Why this priority/i.test(x))?.replace(/^\*\*.+?\*\*:?\s*/, '') });
  }
});
const evidence = [...new Set([...tasks, ...recordTasks])];
for (const r of reqs) {
  r.tasks = evidence.filter(t => t.reqs.includes(r.id));
  const res = r.tasks.map(t => t.result).filter(Boolean);
  r.state = !r.tasks.length ? 'no link' : !res.length ? 'no recorded check' : r.tasks.every(t => t.done && t.result === 'pass') ? 'pass recorded' : 'incomplete';
}
const checked = reqs.filter(r => r.tasks.some(t => t.result));
const linked = reqs.filter(r => r.tasks.length), passed = reqs.filter(r => r.state === 'pass recorded');

// ---------- Keel record ----------
let rec = null;
if (src.record) {
  const f = src.record, field = n => f.lines.find(l => l.startsWith(n + ':'))?.slice(n.length + 1).trim();
  rec = { status: field('Status') ?? 'not recorded', base: field('Base revision') ?? 'not recorded', next: h2(f, 'Next action'), goal: h2(f, 'Goal'), decisions: h2(f, 'Decisions'), outcome: h2(f, 'Outcome'), attempts: [] };
  const rv = h2(f, 'Review');
  if (rv) for (let i = rv.from; i < rv.to; i++) {
    const v = f.lines[i].match(/^\W*Verdict:\W*(\w+)/i); if (!v) continue;
    let k = i; while (k > rv.from && !/^###\s/.test(f.lines[k])) k--;
    const end = f.lines.findIndex((l, n) => n > i && /^###\s/.test(l));
    rec.attempts.push({ name: k > rv.from ? f.lines[k].replace(/^###\s+/, '') : `Review ${rec.attempts.length + 1}`, verdict: v[1].toLowerCase(), line: i + 1, body: f.lines.slice(k + 1, end < 0 ? rv.to : Math.min(end, rv.to)).join('\n') });
  }
  if (/^closed/i.test(rec.status) && tasks.some(t => !t.done)) notes.push(['conflict', `The Keel record is closed, but ${tasks.filter(t => !t.done).length} task(s) are still open.`]);
}
for (const f of Object.values(src)) if (f?.changed) notes.push(['gap', `${f.rel} has uncommitted changes, so this page shows text that is not in ${snap.sha}.`]);

// ---------- implementation log ----------
const log = [], logSec = src.record && h2(src.record, 'Implementation log');
if (logSec) {
  const L = src.record.lines; let e = null;
  for (let i = logSec.from + 1; i < logSec.to; i++) {
    const m = L[i].match(/^###\s+(.+?)\s*$/);
    if (!m) { e?.body.push(L[i]); continue; }
    const date = m[1].match(/\d{4}-\d\d-\d\d(?!.*\d{4}-\d\d-\d\d)/)?.[0] ?? '';
    const kind = /^Decision\b/i.test(m[1]) ? 'Decision' : /review|approval|remediation/i.test(m[1]) ? 'Review' : 'Work';
    log.push(e = { name: m[1].replace(/\s+—\s+[^—]*\d{4}-\d\d-\d\d$/, '').replace(/^Decision:\s*(.)/i, (_, c) => c.toUpperCase()), date, kind, line: i + 1, body: [] });
  }
}

// ---------- render ----------
const pct = (a, b) => b ? Math.round(a / b * 100) : 0;
const bar = (a, b) => `<svg class="barx" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect class="bg" width="100" height="6"/><rect class="fg" width="${pct(a, b)}" height="6"/></svg>`;
const linkIds = h => h.replace(/\b[A-Z]{1,4}-?\d+[a-z]?\b/g, id => byId.has(id) ? `<a href="#t-${id}" title="${byId.get(id).done ? 'Checked' : 'Open'}">${id}</a>` : id);
const rich = s => linkIds(inline(s));
// Block Markdown the records use: headings, tables, lists and paragraphs.
function blocks(text) {
  const out = []; let list = null, para = [], table = [];
  const cells = r => r.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));
  const flush = () => {
    if (para.length) out.push(`<p>${rich(para.join(' '))}</p>`);
    if (list) out.push(`<ul>${list.map(x => `<li>${rich(x)}</li>`).join('')}</ul>`);
    if (table.length) {
      const rows = table.map(cells), head = rows[1]?.every(c => /^:?-+:?$/.test(c));
      const tr = (r, t) => `<tr>${r.map(c => `<${t}>${rich(c)}</${t}>`).join('')}</tr>`;
      out.push(`<div class="table"><table>${head ? `<thead>${tr(rows[0], 'th')}</thead>` : ''}<tbody>${rows.slice(head ? 2 : 0).map(r => tr(r, 'td')).join('')}</tbody></table></div>`);
    }
    list = null; para = []; table = [];
  };
  for (const l of text.split('\n')) {
    let m;
    if (!l.trim()) { if (!list) flush(); else list.gap = true; }
    else if ((m = l.match(/^#{3,6}\s+(.+)$/))) { flush(); out.push(`<h4>${rich(m[1])}</h4>`); }
    else if (/^\s*\|/.test(l)) { if (!table.length) flush(); table.push(l); }
    else if ((m = l.match(/^\s*(?:[-*]|(\d+\.))\s+(.+)$/))) { if (!list) { flush(); list = []; } list.push((m[1] ? m[1] + ' ' : '') + m[2]); list.gap = false; }
    else if (list && (!list.gap || /^\s{2,}/.test(l))) { list[list.length - 1] += ' ' + l.trim(); list.gap = false; }
    else { if (list || table.length) flush(); para.push(l.trim()); }
  }
  flush(); return out.join('');
}
const tag = (t, c = '') => `<span class="tag ${c}">${esc(t)}</span>`;
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
const where = (f, n) => `<span class="src" title="${esc(f.rel)}:${n}">${esc(basename(f.rel).length > 24 ? 'line' : basename(f.rel))} ${n}</span>`;
const badResult = r => r === 'pass' ? 'good' : 'bad';
const stat = (name, val, sub, b = '') => `<div><h3>${name}</h3><div class="num">${val}</div>${b}<p>${sub}</p></div>`;
const T = tasks.length, dn = tasks.filter(t => t.done).length;
const title = o.title ?? (src.spec ?? src.tasks ?? src.record).lines.find(l => /^#\s/.test(l))?.replace(/^#\s+(?:(?:Feature Specification|Tasks):\s*)?/, '') ?? basename(repo);
const taskRow = t => `<li id="${esc(t.id && byId.has(t.id) ? 't-' + t.id : 'l-' + t.line)}" class="task ${t.done ? 'done' : ''}" data-done="${t.done ? 1 : 0}" data-story="${esc(t.story ?? '')}"><span class="id">${esc(t.id ?? '–')}</span>
<div class="body">${inline(t.text)}${t.refs.length || t.par || t.story ? `<div class="small mute">${[t.story ? esc(t.story) : '', t.par ? 'Can run in parallel' : '', t.refs.length ? `Mentions ${t.refs.map(r => byId.has(r) ? `<a href="#t-${esc(r)}">${esc(r)}</a> (${byId.get(r).done ? 'checked' : 'open'})` : `${esc(r)} (${dupes.includes(r) ? 'ambiguous' : 'not found'})`).join(', ')}` : ''].filter(Boolean).join(' · ')}</div>` : ''}</div>
<div class="right">${tag(t.done ? 'Checked' : 'Open', t.done ? 'good' : '')}${t.result ? tag('Check: ' + t.result, badResult(t.result)) : ''}${where(t.file, t.line)}</div></li>`;
if (phases.length > 1 && graph(phases.map(p => ({ id: p.key, href: p.key, label: p.short, sub: '' })), edges, '').cycles.length) notes.push(['conflict', 'The phase dependencies contain a loop, so the order is not reliable.']);
const absent = [];
if (!src.tasks) absent.push(src.record ? 'Task list: none supplied, so the Keel record’s own task lines are used.' : 'Task list: none supplied.');
if (!src.spec) absent.push('Requirements: no spec supplied.');
else if (reqs.length && linked.length < reqs.length) absent.push(`Requirement links: ${reqs.length - linked.length} of ${reqs.length} requirements are not named by any task or Keel check.`);
if (!src.record) absent.push('Reviews and decisions: no Keel record supplied.');
absent.push('Risks and security controls: this tool does not read an inventory, so treat both as unknown, not as zero.');

const phaseName = p => p.story ? `US${p.story}: ${p.short.replace(/^User Story \d+\s*[-–—:]\s*/i, '')}` : p.short;
const phaseShort = p => p.num ? `Phase ${p.num}` : phaseName(p);
// Lead with the sentences that ask for something. The full text always follows.
const sentences = (rec?.next?.text ?? '').split(/(?<=[.!?])\s+(?=[A-Z`])/).map(s => s.trim()).filter(Boolean);
const asks = sentences.filter(s => /^(?:continue|start|begin|run|next|finish|resolve|decide|wait|do not|don't|preserve|keep|review|implement|fix|ask)\b/i.test(s) || /\bmust\b/i.test(s));
const conflicts = notes.filter(n => n[0] === 'conflict'), last = rec?.attempts.at(-1);
const nav = [['now', 'Status'], phases.length > 1 && ['phases', 'Phases', phases.length], T && ['tasks', 'Tasks', dupes.length ? '' : `${dn}/${T}`], stories.length && ['stories', 'User stories', stories.length], reqs.length && ['reqs', 'Requirements', reqs.length], rec && ['record', 'Reviews', rec.attempts.length], log.length && ['log', 'Decisions and log', log.length], ['sources', 'Sources and gaps']].filter(Boolean);
const body = `<div class="shell"><div class="side"><strong>${esc(title)}</strong><nav aria-label="Sections">${nav.map(([id, n, c]) => `<a href="#${id}"><span>${n}</span>${c ? `<span class="count">${c}</span>` : ''}</a>`).join('')}</nav></div>
<main class="page"><section id="now"><h1>${esc(title)}</h1>
<dl class="meta"><div><dt>Branch</dt><dd>${esc(snap.branch)}</dd></div><div><dt>Commit</dt><dd>${esc(snap.sha)}</dd></div><div><dt>Built</dt><dd>${esc(snap.when)}</dd></div>${snap.dirty ? `<div><dt>Uncommitted paths</dt><dd>${snap.dirty}</dd></div>` : ''}</dl>
<div class="stats">
${stat('Tasks checked', !T ? 'Unknown' : dupes.length ? 'Withheld' : `${dn} / ${T}`, !T ? 'No task lines found.' : dupes.length ? 'Duplicate IDs make the total unreliable.' : `${pct(dn, T)}%. Checked means marked done, not verified.`, T && !dupes.length ? bar(dn, T) : '')}
${stat('Requirements passed', !checked.length ? 'Unknown' : `${passed.length} / ${reqs.length}`, !reqs.length ? 'No requirement list was found.' : !checked.length ? `${linked.length} of ${reqs.length} are named by a task. None has a recorded check.` : `${linked.length} of ${reqs.length} are linked to tasks. A pass may be out of date.`, checked.length ? bar(passed.length, reqs.length) : '')}
${stat('Latest review verdict', last ? esc(cap(last.verdict)) : 'Unknown', last ? `${esc(last.name)} of ${rec.attempts.length}. Covers only the scope it named.${log.some(e => e.kind === 'Review') ? ' <a href="#log">The log</a> holds other reviews.' : ''}` : 'No review verdict was found.')}
${stat('Keel record', rec ? esc(cap(rec.status)) : 'Unknown', rec ? `Base revision ${esc(rec.base.slice(0, 12))}` : 'No record supplied.')}
</div>
${conflicts.length ? `<div class="panel warn"><h3>Sources disagree</h3><ul>${conflicts.map(n => `<li>${esc(n[1])}</li>`).join('')}</ul></div>` : ''}
${rec?.next?.text ? `<div class="panel"><div class="head"><h3>Next action</h3>${where(src.record, rec.next.line)}</div>${asks.length && asks.length < sentences.length ? `<ul class="todo">${asks.map(s => `<li>${rich(s)}</li>`).join('')}</ul><details><summary>Read the full entry</summary>${blocks(rec.next.text)}</details>` : blocks(rec.next.text)}</div>` : ''}
</section>
${phases.length > 1 ? `<section id="phases"><h2>Phases</h2><p class="intro">${edges.length ? 'Order and dependencies as written in the task list. Select a phase to see its tasks.' : 'The task list states no dependencies between phases. Select a phase to see its tasks.'}</p><div class="list">${phases.map(p => { const pre = edges.filter(e => e[1] === p.key).map(e => phaseShort(phases.find(q => q.key === e[0]))); return `<a class="ph" href="#${p.key}"><span class="n">${esc(p.num ?? '–')}</span><span><b>${esc(phaseName(p))}</b>${pre.length ? `<span class="dep">After ${esc(pre.join(', '))}</span>` : ''}</span>${bar(p.done, p.list.length)}<span class="c">${p.done}/${p.list.length}</span><span class="st">${tag(p.state[0], p.state[1])}</span></a>`; }).join('')}</div></section>` : ''}
${T ? `<section id="tasks"><h2>Tasks</h2><div class="tools js-only"><input id="q" type="search" placeholder="Search tasks, files or IDs" aria-label="Search tasks"><select id="st" aria-label="Status"><option value="">Open and checked</option><option value="0">Open only</option><option value="1">Checked only</option></select>${tasks.some(t => t.story) ? `<select id="us" aria-label="User story"><option value="">All stories</option>${[...new Set(tasks.map(t => t.story).filter(Boolean))].sort().map(s => `<option>${esc(s)}</option>`).join('')}</select>` : ''}<button id="clear" type="button">Clear</button></div><p id="hits" class="small mute" role="status"></p>
<div class="list">${(phases.length ? phases : [{ key: 'p0', short: 'Tasks', list: tasks, done: dn, state: ['', ''] }]).map(p => { const facts = [['Goal', p.why && inline(p.why)], ['Order', p.dep && inline(p.dep.text)], ['Test', p.test && inline(p.test)], ['Done when', p.checkpoint && inline(p.checkpoint)]].filter(x => x[1]); return `<details class="item phase" id="${p.key}" ${p.state[1] === 'active' || phases.length < 2 ? 'open' : ''}><summary><span class="grow">${p.num ? `Phase ${esc(p.num)} · ` : ''}${esc(phaseName(p))}</span><span class="date">${p.done}/${p.list.length}</span>${p.state[0] ? tag(p.state[0], p.state[1]) : ''}</summary>
<div class="in">${facts.length ? `<dl class="facts">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>` : ''}<ul class="rows">${p.list.map(taskRow).join('')}</ul></div></details>`; }).join('')}</div></section>` : ''}
${stories.length ? `<section id="stories"><h2>User stories</h2><p class="intro">What each part delivers and why it comes in this order, from the spec.</p><div class="cols">${stories.map(s => { const l = tasks.filter(t => t.story === 'US' + s.n); return `<div class="panel"><div class="head"><h3>US${esc(s.n)}: ${esc(s.title)}</h3>${s.pri ? tag(s.pri) : ''}</div><p>${inline(s.text)}</p>${s.why ? `<p class="mute">${inline(s.why)}</p>` : ''}<p class="small mute">${l.length ? `${l.filter(t => t.done).length} of ${l.length} tagged tasks checked` : 'No task is tagged with this story'} · ${where(src.spec, s.line)}</p></div>`; }).join('')}</div></section>` : ''}
${reqs.length ? `<section id="reqs"><h2>Requirements</h2><p class="intro">A requirement is linked only where a task or Keel check names its ID.</p><div class="list"><details class="item"><summary><span class="grow">All ${reqs.length} requirements</span><span class="date">${linked.length} linked</span></summary><div class="in"><ul class="rows">${reqs.map(r => `<li id="r-${esc(r.id)}"><span class="id">${esc(r.id)}</span><div class="body">${inline(r.text)}${r.tasks.length ? `<div class="small mute">Named by ${r.tasks.map(t => `${t.id && byId.get(t.id) === t ? `<a href="#t-${esc(t.id)}">${esc(t.id)}</a>` : `${esc(t.file.rel)}:${t.line}`} (${t.done ? 'checked' : 'open'}, ${t.result ?? 'no result'})`).join(', ')}</div>` : ''}</div><div class="right">${tag({ 'no link': 'Not linked', 'no recorded check': 'No check recorded', 'pass recorded': 'Pass recorded', incomplete: 'Check not passing' }[r.state], { 'pass recorded': 'good', incomplete: 'bad' }[r.state])}${where(src.spec, r.line)}</div></li>`).join('')}</ul></div></details></div></section>` : ''}
${rec ? `<section id="record"><h2>Reviews</h2><p class="intro">Entries in the Keel record that carry a verdict, newest first. Each covers only the scope and revision it names.</p>
${rec.attempts.length ? `<div class="list">${rec.attempts.slice().reverse().map(a => `<details class="item"><summary><span class="grow">${esc(a.name)}</span>${tag(cap(a.verdict), badResult(a.verdict))}${where(src.record, a.line)}</summary><div class="in">${blocks(a.body)}</div></details>`).join('')}</div>` : '<p>No review verdict was found.</p>'}
<h3>Plan of record</h3><div class="list">${[['Goal', rec.goal], ['Decisions made in the plan', rec.decisions], ['Outcome', rec.outcome]].filter(x => x[1]?.text).map(([n, s]) => `<details class="item"><summary><span class="grow">${n}</span>${where(src.record, s.line)}</summary><div class="in">${blocks(s.text)}</div></details>`).join('')}
${src.tasks && recordTasks.length ? `<details class="item"><summary><span class="grow">Keel scope items</span><span class="date">${recordTasks.filter(t => t.done).length}/${recordTasks.length}</span></summary><div class="in"><p class="small mute">The record’s own checkboxes. They are not in the task total.</p><ul class="rows">${recordTasks.map(t => `<li><span class="id">${esc(t.id ?? '–')}</span><div class="body">${inline(t.text)}</div><div class="right">${tag(t.done ? 'Checked' : 'Open', t.done ? 'good' : '')}${t.result ? tag('Check: ' + t.result, badResult(t.result)) : ''}${where(t.file, t.line)}</div></li>`).join('')}</ul></div></details>` : ''}</div></section>` : ''}
${log.length ? `<section id="log"><h2>Decisions and log</h2><p class="intro">The Keel record’s implementation log, newest first. Types are read from each entry’s heading.</p><div class="tools js-only" role="group" aria-label="Filter the log">${['All', 'Decision', 'Review', 'Work'].map((k, i) => `<button type="button" class="kind" data-kind="${i ? k : ''}" aria-pressed="${!i}">${{ All: 'All', Decision: 'Decisions', Review: 'Reviews', Work: 'Work' }[k]} ${i ? log.filter(e => e.kind === k).length : log.length}</button>`).join('')}</div>
<div class="list">${log.slice().reverse().map(e => `<details class="item entry" id="log-${e.line}" data-kind="${e.kind}"><summary><span class="grow">${inline(e.name)}</span>${tag(e.kind)}<span class="date">${e.date}</span></summary><div class="in">${blocks(e.body.join('\n'))}<p>${where(src.record, e.line)}</p></div></details>`).join('')}</div></section>` : ''}
<section id="sources"><h2>Sources and gaps</h2><p class="intro">This page is a snapshot and can’t see later changes. Rebuild it to refresh. Line numbers refer to these files.</p><div class="panel"><div class="table"><table><thead><tr><th>File</th><th>Last commit</th></tr></thead><tbody>${Object.values(src).filter(Boolean).map(f => `<tr><td><code>${esc(f.rel)}</code></td><td>${esc(f.last)}${f.changed ? ' ' + tag('Uncommitted changes', 'bad') : ''}</td></tr>`).join('')}</tbody></table></div></div>
<div class="panel"><h3>What this page can’t tell you</h3><ul>${[...notes.filter(n => n[0] === 'gap').map(n => n[1]), ...absent].map(x => `<li>${esc(x)}</li>`).join('')}</ul></div></section></main></div>`;

const script = `
const q=document.getElementById('q');if(q){const st=document.getElementById('st'),us=document.getElementById('us'),hits=document.getElementById('hits'),was=new Map($$('.phase').map(d=>[d,d.open]));
const run=()=>{const s=q.value.trim().toLowerCase(),on=!!(s||st.value||(us&&us.value));let n=0;
$$('.task').forEach(t=>{const ok=(!s||t.textContent.toLowerCase().includes(s))&&(!st.value||t.dataset.done===st.value)&&(!us||!us.value||t.dataset.story===us.value);t.hidden=!ok;if(ok)n++});
$$('.phase').forEach(d=>{const any=!!d.querySelector('.task:not([hidden])');d.hidden=on&&!any;d.open=on?any:was.get(d)});hits.textContent=on?n+' of ${T} tasks shown':''};
q.oninput=st.onchange=run;if(us)us.onchange=run;window.clearFilters=()=>{q.value='';st.value='';if(us)us.value='';run()};document.getElementById('clear').onclick=window.clearFilters}
$$('.kind').forEach(b=>b.onclick=()=>{$$('.kind').forEach(x=>x.setAttribute('aria-pressed',x===b));$$('.entry').forEach(e=>e.hidden=!!b.dataset.kind&&e.dataset.kind!==b.dataset.kind)});
const cf=window.clearFilters;window.clearFilters=()=>{if(cf)cf();const all=document.querySelector('.kind');if(all)all.click()};`;
const html = page({ title: `${title} · dashboard`, body, script });

const out = resolve(o.out), bad = findSecrets(html);
if (bad.length) die(1, `not written. The sources contain something that looks like: ${bad.join(', ')}`);
const outRel = relative(repo, out);
if (!outRel.startsWith('..')) {
  if (git(repo, 'ls-files', '--', outRel)) die(1, `not written. ${outRel} is tracked by Git`);
  try { git(repo, 'check-ignore', '-q', outRel); } catch { console.log(`note: ${outRel} is not ignored by Git, so take care not to commit it`); }
}
mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, html);
console.log(`wrote ${out} (${Math.round(html.length / 1024)} KB)\n${snap.branch}@${snap.sha} · tasks ${dn}/${T} · requirements linked ${linked.length}/${reqs.length} · reviews ${rec?.attempts.length ?? 0}`);
for (const [k, n] of notes) console.log(`${k}: ${n}`);
