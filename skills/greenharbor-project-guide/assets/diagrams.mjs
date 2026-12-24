// Draws flow, state, ER, class and sequence diagrams as plain SVG. No dependencies, no scripts, no inline styles.
import { esc } from './page.mjs';

const width = (s, size = 13) => [...String(s)].reduce((w, c) => w + (/[A-Z_MW]/.test(c) ? 0.72 : 0.56), 0) * size, mono = s => [...String(s)].length * 7.3;
const wrap = (s, max) => String(s ?? '').split(/\s+/).filter(Boolean).reduce((a, w) => {
  if (a.length && (a.at(-1) + ' ' + w).length <= max) a[a.length - 1] += ' ' + w; else a.push(w);
  return a;
}, []);
const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
const PAGE = 1030;
let serial = 0;

/** Layered layout. nodes: {id,w,h,loop}, edges: {from,to,lw,lh}. Long edges get a lane, so lines never pass behind boxes. */
function layout(nodes, edges, right, gap) {
  const N = new Map(nodes.map(n => [n.id, { n, c: right ? n.h : n.w, r: right ? n.w : n.h, extra: n.loop ?? 0, out: [], in: [] }]));
  const E = edges.filter(e => e.from !== e.to).map(e => ({ e, a: e.from, b: e.to, rev: false }));
  // Break loops by turning back edges round. The arrowhead still points the right way when drawn.
  const seen = new Map();
  const walk = id => { seen.set(id, 1); for (const x of E) if (!x.done && x.a === id) { x.done = true; if (seen.get(x.b) === 1) { [x.a, x.b, x.rev] = [x.b, x.a, true]; } else if (!seen.has(x.b)) walk(x.b); } seen.set(id, 2); };
  nodes.forEach(n => seen.has(n.id) || walk(n.id));
  const rank = new Map(), k = E.some(x => x.e.lw) ? 2 : 1;
  const depth = id => { if (!rank.has(id)) rank.set(id, Math.max(-k, ...E.filter(x => x.b === id).map(x => depth(x.a))) + k); return rank.get(id); };
  nodes.forEach(n => depth(n.id));
  for (const n of nodes) if (!E.some(x => x.b === n.id)) { const t = E.filter(x => x.a === n.id).map(x => rank.get(x.b)); if (t.length) rank.set(n.id, Math.min(...t) - k); }
  const L = [];
  const put = (v, i) => { v.rank = i; (L[i] ??= []).push(v); };
  const order = [], mark = new Set(), visit = id => { if (mark.has(id)) return; mark.add(id); order.push(id); E.filter(x => x.a === id).forEach(x => visit(x.b)); };
  nodes.forEach(n => visit(n.id));
  order.forEach(id => put(N.get(id), rank.get(id)));
  for (const x of E) {
    const a = N.get(x.a), b = N.get(x.b), mid = Math.floor((a.rank + b.rank) / 2);
    x.chain = [a];
    for (let i = a.rank + 1; i < b.rank; i++) {
      const lab = i === mid && x.e.lw, d = { dummy: true, lab, c: lab ? (right ? x.e.lh : x.e.lw) + 8 : 6, r: lab ? (right ? x.e.lw : x.e.lh) : 0, extra: 0, out: [], in: [] };
      put(d, i); x.chain.push(d);
    }
    x.chain.push(b);
    for (let i = 1; i < x.chain.length; i++) { x.chain[i - 1].out.push(x.chain[i]); x.chain[i].in.push(x.chain[i - 1]); }
  }
  for (let i = 0; i < L.length; i++) L[i] ??= [];
  const index = () => L.forEach(l => l.forEach((v, i) => { v.i = i; }));
  const crossings = () => { let t = 0; for (const l of L) { const s = l.flatMap(v => v.out.map(o => [v.i, o.i])); for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) if ((s[i][0] - s[j][0]) * (s[i][1] - s[j][1]) < 0) t++; } return t; };
  index();
  let best = L.map(l => [...l]), low = crossings();
  const keep = () => { index(); const t = crossings(); if (t < low) { low = t; best = L.map(l => [...l]); } };
  for (let s = 0; s < 48 && low; s++) {
    // Half way through, start again from the mirrored order, which can escape a poor first guess.
    if (s === 24) { L.forEach((l, i) => { if (i % 2) l.reverse(); }); index(); }
    const side = s % 2 ? 'out' : 'in', seq = s % 2 ? [...L].reverse() : L;
    for (const l of seq) { l.forEach(v => { v.key = v[side].length ? avg(v[side].map(u => u.i)) : v.i; }); l.sort((p, q) => p.key - q.key || p.i - q.i); l.forEach((v, i) => { v.i = i; }); }
    keep();
    for (const l of L) for (let i = 1; i < l.length; i++) { const was = crossings(); [l[i - 1], l[i]] = [l[i], l[i - 1]]; index(); if (crossings() >= was) { [l[i - 1], l[i]] = [l[i], l[i - 1]]; index(); } }
    keep();
  }
  best.forEach((l, i) => { L[i] = l; }); index();
  // Position across the ranks: pull each item towards its neighbours, with a least-squares fit that keeps the order and spacing.
  const sep = (p, q) => p.c / 2 + p.extra + q.c / 2 + (p.dummy || q.dummy ? 16 : 30);
  const fit = (l, want) => {
    const off = [0]; for (let i = 1; i < l.length; i++) off[i] = off[i - 1] + sep(l[i - 1], l[i]);
    const blocks = [];
    l.forEach((v, i) => { const wt = v.dummy ? 6 : 1; blocks.push({ s: (want[i] - off[i]) * wt, w: wt, n: 1 }); while (blocks.length > 1 && blocks.at(-2).s / blocks.at(-2).w > blocks.at(-1).s / blocks.at(-1).w) { const z = blocks.pop(), y = blocks.at(-1); y.s += z.s; y.w += z.w; y.n += z.n; } });
    let i = 0; for (const b of blocks) for (let j = 0; j < b.n; j++, i++) l[i].x = b.s / b.w + off[i];
  };
  L.forEach(l => fit(l, l.map(() => 0)));
  for (let s = 0; s < 160; s++) for (const l of s % 2 ? [...L].reverse() : L) fit(l, l.map(v => { const u = s > 30 ? [...v.in, ...v.out] : s % 2 ? v.out : v.in; return u.length ? avg(u.map(z => z.x)) : v.x; }));
  // A last pass puts each item under its parents, which leaves straight chains and centred branches.
  for (const l of L) fit(l, l.map(v => v.in.length ? avg(v.in.map(z => z.x)) : v.x));
  let y = 0;
  L.forEach(l => { const r = Math.max(0, ...l.map(v => v.r)); l.forEach(v => { v.y0 = y; v.y1 = y + r; v.y = y + r / 2; }); y += r + gap / k; });
  const all = L.flat(), min = Math.min(...all.map(v => v.x - v.c / 2)), max = Math.max(...all.map(v => v.x + v.c / 2 + v.extra));
  all.forEach(v => { v.x -= min; });
  // Spread the ends of several edges along the side of a box.
  const port = new Map();
  for (const v of N.values()) for (const side of ['out', 'in']) {
    const mine = E.filter(x => (side === 'out' ? x.a : x.b) === v.n.id).map(x => ({ x, at: (side === 'out' ? x.chain[1] : x.chain.at(-2)).x })).sort((p, q) => p.at - q.at);
    const room = v.c / 2 - 16, step = Math.min(26, (2 * room) / Math.max(1, mine.length - 1));
    mine.forEach((m, i) => port.set(m.x.e.key + side, mine.length > 1 ? v.x + (i - (mine.length - 1) / 2) * step : v.n.long ? Math.max(v.x - room, Math.min(v.x + room, m.at)) : v.x));
  }
  const P = (r, c) => right ? [r, c] : [c, r];
  const lines = E.map(x => {
    const pts = [], a = x.chain[0], b = x.chain.at(-1), pa = port.get(x.e.key + 'out'), pb = port.get(x.e.key + 'in');
    const inset = (v, p) => v.n.kind === 'decision' ? Math.abs(p - v.x) / (v.c / 2) * (v.r / 2) : 0;
    x.chain.forEach((v, i) => { const c = v === a ? pa : v === b ? pb : v.x; pts.push(P(v === a ? v.y + v.r / 2 - inset(v, c) : v.y0, c), P(v === b ? v.y - v.r / 2 + inset(v, c) : v.y1, c)); if (i === 0) pts[1] = P(v.y1 + 7, c); if (v === b) pts[pts.length - 2] = P(v.y0 - 13, c); });
    if (x.rev) pts.reverse();
    let d = `M${pts[0].map(Math.round)}`;
    for (let i = 1; i < pts.length; i++) {
      const [p, q] = [pts[i - 1], pts[i]];
      if (i % 2) d += `L${q.map(Math.round)}`; else { const m = right ? [[(p[0] + q[0]) / 2, p[1]], [(p[0] + q[0]) / 2, q[1]]] : [[p[0], (p[1] + q[1]) / 2], [q[0], (p[1] + q[1]) / 2]]; d += `C${m.map(z => z.map(Math.round)).join(' ')} ${q.map(Math.round)}`; }
    }
    const lab = x.chain.find(v => v.lab);
    return { e: x.e, d, at: lab && P(lab.y, lab.x) };
  });
  const box = new Map([...N].map(([id, v]) => { const [cx, cy] = P(v.y, v.x); return [id, { x: cx - v.n.w / 2, y: cy - v.n.h / 2, cx, cy }]; }));
  const depthOf = Math.max(...all.map(v => v.y1));
  return { box, lines, w: right ? depthOf : max - min, h: right ? max - min : depthOf };
}

const ENDS = { '1': 'one', '0..1': 'zero-one', '*': 'zero-many', '1..*': 'one-many' };
const MARK = {
  arrow: ['0 0 10 10', 9, 5, 10, '<path class="fill" d="M0 0L10 5L0 10z"/>'],
  hollow: ['0 0 14 14', 13, 7, 14, '<path class="hollow" d="M1 1L13 7L1 13z"/>'],
  diamond: ['0 0 18 10', 17, 5, 18, '<path class="fill" d="M1 5L9 1L17 5L9 9z"/>'],
  one: ['0 0 20 14', 20, 7, 20, '<path class="ln" d="M12 1V13M16 1V13"/>'],
  'zero-one': ['0 0 20 14', 20, 7, 20, '<circle class="hollow" cx="7" cy="7" r="4"/><path class="ln" d="M15 1V13"/>'],
  'zero-many': ['0 0 20 14', 20, 7, 20, '<circle class="hollow" cx="5" cy="7" r="4"/><path class="ln" d="M9 7L20 1M9 7L20 13"/>'],
  'one-many': ['0 0 20 14', 20, 7, 20, '<path class="ln" d="M7 1V13M9 7L20 1M9 7L20 13"/>']
};
export const CARDINALITY = Object.keys(ENDS), CLASS_EDGES = ['uses', 'has', 'extends', 'implements'];
const marker = (id, name) => { const [vb, x, y, s, body] = MARK[name]; return `<marker id="${id}-${name}" viewBox="${vb}" refX="${x}" refY="${y}" markerWidth="${s}" markerHeight="${vb.split(' ')[3]}" markerUnits="userSpaceOnUse" orient="auto-start-reverse">${body}</marker>`; };
const frame = (title, w, h, defs, body, cls = '') => `<div class="dgbox"><div class="scroll" tabindex="0" role="group" aria-label="Diagram: ${esc(title)}"><svg class="dg ${cls}${w > PAGE && w < PAGE * 1.25 ? ' snug' : ''}" width="${Math.ceil(w)}" height="${Math.ceil(h)}" viewBox="0 0 ${Math.ceil(w)} ${Math.ceil(h)}" role="img"><title>${esc(title)}</title><defs>${defs}</defs>${body}</svg></div></div>`;

const members = n => [arr(n.columns), arr(n.fields), arr(n.methods)].filter(x => x.length);
const arr = v => Array.isArray(v) ? v : [];

function measure(n, type) {
  if (n.kind === 'start') return { ...n, w: 18, h: 18 };
  if (type === 'er' || type === 'class') {
    const cols = arr(n.columns), nw = Math.max(0, ...cols.map(c => mono(c.name)));
    const rows = type === 'er' ? cols.map(c => 34 + nw + 14 + mono(c.type ?? '')) : [...arr(n.fields), ...arr(n.methods)].map(mono);
    const groups = members(n).length, count = members(n).flat().length;
    return { ...n, nw, long: true, w: Math.max(130, width(n.label, 14) * 1.08, width(n.stereotype ?? '', 11), width(n.note ?? '', 11.5), ...rows) + 26, h: (n.stereotype ? 46 : 32) + count * 18 + groups * 10 + (n.note ? 20 : 0) };
  }
  const dia = n.kind === 'decision', lab = wrap(n.label, dia ? 18 : 24), sub = wrap(n.sub, dia ? 20 : 30);
  const w = Math.max(dia ? 90 : 104, ...lab.map(s => width(s, 13.5) * 1.06), ...sub.map(s => width(s, 11.5))) + 28, h = 22 + lab.length * 17 + sub.length * 15;
  return { ...n, lab, sub, w: dia ? w * 1.45 : w, h: dia ? h * 1.6 : h + (n.kind === 'store' ? 14 : 0) };
}

function box(n, b, type) {
  const { x, y, cx, cy } = b, { w, h } = n, r = Math.round;
  if (n.kind === 'start') return `<circle class="dot" cx="${r(cx)}" cy="${r(cy)}" r="8"/>`;
  if (type === 'er' || type === 'class') {
    const top = n.stereotype ? 46 : 32;
    let out = `<rect class="body" x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}" rx="4"/><path class="head" d="M${r(x)} ${r(y + top)}v${4 - top}q0 -4 4 -4h${r(w) - 8}q4 0 4 4v${top - 4}z"/>`;
    if (n.stereotype) out += `<text class="s" text-anchor="middle" x="${r(cx)}" y="${r(y + 17)}">«${esc(n.stereotype)}»</text>`;
    out += `<text class="t" text-anchor="middle" x="${r(cx)}" y="${r(y + top - 11)}">${esc(n.label)}</text>`;
    let yy = y + top;
    members(n).forEach((g, i) => { if (i) out += `<path class="rule" d="M${r(x)} ${r(yy)}h${r(w)}"/>`; yy += 5; for (const m of g) { yy += 18; out += type === 'er' ? `${m.key ? `<text class="key" x="${r(x + 10)}" y="${r(yy - 4)}">${esc(m.key)}</text>` : ''}<text class="m" x="${r(x + 38)}" y="${r(yy - 4)}">${esc(m.name)}</text><text class="m ty" x="${r(x + 38 + n.nw + 14)}" y="${r(yy - 4)}">${esc(m.type ?? '')}</text>` : `<text class="m" x="${r(x + 12)}" y="${r(yy - 4)}">${esc(m)}</text>`; } yy += 5; });
    if (n.note) out += `<text class="s" x="${r(x + 12)}" y="${r(y + h - 8)}">${esc(n.note)}</text>`;
    return out;
  }
  const k = n.kind ?? 'step', a = [x, y, w, h].map(r);
  const shape = k === 'decision' ? `<path class="body" d="M${r(cx)} ${a[1]}L${r(x + w)} ${r(cy)}L${r(cx)} ${r(y + h)}L${a[0]} ${r(cy)}z"/>`
    : k === 'store' ? `<path class="body" d="M${a[0]} ${a[1] + 8}a${w / 2} 8 0 0 1 ${w} 0v${h - 16}a${w / 2} 8 0 0 1 ${-w} 0z"/><path class="rule" d="M${a[0]} ${a[1] + 8}a${w / 2} 8 0 0 0 ${w} 0"/>`
      : `<rect class="body" x="${a[0]}" y="${a[1]}" width="${a[2]}" height="${a[3]}" rx="${k === 'actor' || k === 'end' || type === 'state' ? 16 : 4}"/>`;
  let ty = cy - (n.lab.length * 17 + n.sub.length * 15) / 2 + 13 + (k === 'store' ? 6 : 0);
  return shape + n.lab.map(s => { const o = `<text class="t" text-anchor="middle" x="${r(cx)}" y="${r(ty)}">${esc(s)}</text>`; ty += 17; return o; }).join('') + n.sub.map(s => { const o = `<text class="s" text-anchor="middle" x="${r(cx)}" y="${r(ty - 1)}">${esc(s)}</text>`; ty += 15; return o; }).join('');
}

/** Flow, state, ER and class diagrams. */
export function boxes(d) {
  if (d.direction) return draw(d, d.direction === 'right');
  // No direction given: use the natural one if it fits the page, or whichever comes closer.
  const natural = d.type === 'er' || d.type === 'class', size = s => { const [, w, h] = /width="(\d+)" height="(\d+)"/.exec(s); return Math.max(w / PAGE, h / 1100); };
  const a = draw(d, natural), over = size(a);
  if (over <= 1) return a;
  const b = draw(d, !natural); return size(b) < over ? b : a;
}
function draw(d, right) {
  const uid = `d${++serial}`, P = 14;
  const lab = e => wrap(e.label, right ? 18 : 24);
  const E = d.edges.map((e, i) => { const l = lab(e); return { ...e, key: `${i}`, l, lw: l.length ? Math.max(...l.map(s => width(s, 12))) + 10 : 0, lh: l.length * 14 + 4 }; });
  const nodes = d.nodes.map(n => measure(n, d.type)).map(n => { const s = E.filter(e => e.from === n.id && e.to === n.id); return { ...n, loop: s.length ? (right ? 26 + Math.max(...s.map(e => e.lh)) : 34 + Math.max(...s.map(e => e.lw))) : 0 }; });
  const g = layout(nodes, E, right, d.type === 'er' ? 84 : 58), used = new Set();
  const use = n => { used.add(n); return `url(#${uid}-${n})`; };
  const ends = e => {
    if (d.type === 'er') return `marker-start="${use(ENDS[e.ends[0]])}" marker-end="${use(ENDS[e.ends[1]])}"`;
    if (d.type === 'class') return e.kind === 'has' ? `marker-start="${use('diamond')}"` : `marker-end="${use(e.kind === 'extends' || e.kind === 'implements' ? 'hollow' : 'arrow')}"`;
    return `marker-end="${use('arrow')}"`;
  };
  const cls = e => `line${e.dashed || e.logical || e.kind === 'implements' || (d.type === 'class' && e.kind === 'uses') ? ' dash' : ''}`;
  const text = (e, x, y) => `<rect class="lbg" x="${Math.round(x - e.lw / 2 + 2)}" y="${Math.round(y - e.lh / 2)}" width="${Math.round(e.lw - 4)}" height="${e.lh}" rx="3"/>${e.l.map((s, i) => `<text class="lab" text-anchor="middle" x="${Math.round(x)}" y="${Math.round(y - e.lh / 2 + 13 + i * 14)}">${esc(s)}</text>`).join('')}`;
  let out = '', labels = '';
  for (const l of g.lines) { out += `<path class="${cls(l.e)}" ${ends(l.e)} d="${l.d}"/>`; if (l.at) labels += text(l.e, ...l.at); }
  for (const e of E.filter(x => x.from === x.to)) {
    const b = g.box.get(e.from), n = nodes.find(x => x.id === e.from), R = Math.round;
    if (right) { const y = R(b.y + n.h); out += `<path class="${cls(e)}" ${ends(e)} d="M${R(b.cx - 24)} ${y}v18h48v-18"/>`; labels += text(e, b.cx, y + 22 + e.lh / 2); }
    else { const x = R(b.x + n.w); out += `<path class="${cls(e)}" ${ends(e)} d="M${x} ${R(b.cy - 10)}h22v20h-22"/>`; labels += text(e, x + 28 + e.lw / 2, b.cy); }
  }
  out += nodes.map(n => `<g class="bx ${n.outside ? 'ext ' : ''}${esc(n.kind ?? '')}${n.tone === 'good' ? ' good' : n.tone === 'bad' ? ' bad' : ''}">${box(n, g.box.get(n.id), d.type)}</g>`).join('') + labels;
  return frame(d.title, g.w + P * 2, g.h + P * 2, [...used].map(m => marker(uid, m)).join(''), `<g transform="translate(${P} ${P})">${out}</g>`);
}

/** Sequence diagram. steps: {from,to,label,reply}, frames: {label,from,to} with 1-based step numbers. */
export function sequence(s) {
  const uid = `d${++serial}`, A = s.actors, at = a => A.indexOf(a), gapTo = A.map(() => 150), P = 14;
  const head = A.map(a => { const l = wrap(a, 20); return { l, w: Math.max(84, ...l.map(x => width(x, 13.5) * 1.06)) + 20 }; });
  for (let i = 1; i < A.length; i++) gapTo[i] = Math.max(gapTo[i], (head[i - 1].w + head[i].w) / 2 + 18);
  let tail = head.at(-1).w / 2;
  for (const t of [...s.steps].sort((p, q) => Math.abs(at(p.from) - at(p.to)) - Math.abs(at(q.from) - at(q.to)))) {
    const i = Math.min(at(t.from), at(t.to)), j = Math.max(at(t.from), at(t.to)), w = width(t.label);
    if (i === j) { if (j === A.length - 1) tail = Math.max(tail, w + 58); else gapTo[j + 1] = Math.max(gapTo[j + 1], w + 74); continue; }
    const have = gapTo.slice(i + 1, j + 1).reduce((x, y) => x + y, 0), lack = w + 44 - have;
    if (lack > 0) for (let k = i + 1; k <= j; k++) gapTo[k] += lack / (j - i);
  }
  const frames = arr(s.frames), pad = frames.length ? 22 : 0, X = [];
  A.forEach((_, i) => X.push(i ? X[i - 1] + gapTo[i] : P + head[0].w / 2 + pad));
  const hh = Math.max(...head.map(h => h.l.length)) * 17 + 14, W = X.at(-1) + tail + P + pad, Y = [];
  let y = P + hh + 14;
  s.steps.forEach((_, i) => { y += frames.filter(f => f.from === i + 1).length * 30 + 42; Y.push(y); y += frames.filter(f => f.to === i + 1).length * 16; });
  const H = y + 26, R = Math.round;
  const boxesFor = frames.map((f, k) => {
    const in_ = frames.filter((g, j) => j !== k && g.from >= f.from && g.to <= f.to && (g.from !== f.from || g.to !== f.to || j > k)).length, nest = frames.filter((g, j) => j !== k && f.from >= g.from && f.to <= g.to && (g.from !== f.from || g.to !== f.to || j < k)).length;
    const same = frames.filter((g, j) => g.from === f.from && j > k).length, span = s.steps.slice(f.from - 1, f.to).flatMap(t => [at(t.from), at(t.to)]);
    const loops = s.steps.slice(f.from - 1, f.to).filter(t => t.from === t.to).map(t => X[at(t.to)] + width(t.label) + 54);
    const x0 = X[Math.min(...span)] - 28 + nest * 6, top = Y[f.from - 1] - 58 - same * 30, x1 = Math.min(W - 4 - nest * 6, Math.max(X[Math.max(...span)] + 28 - nest * 6, x0 + width(f.label, 12) + 26, ...loops)), low = Y[f.to - 1] + 18 + (in_ ? 10 : 0);
    return `<rect class="fr" x="${R(x0)}" y="${R(top)}" width="${R(x1 - x0)}" height="${R(low - top)}" rx="4"/><path class="frt" d="M${R(x0)} ${R(top)}h${R(width(f.label, 12) + 18)}v14l-7 7H${R(x0)}z"/><text class="lab" x="${R(x0 + 8)}" y="${R(top + 15)}">${esc(f.label)}</text>`;
  }).join('');
  const heads = A.map((a, i) => `<line class="life" x1="${R(X[i])}" x2="${R(X[i])}" y1="${P + hh}" y2="${R(H - 6)}"/><rect class="body" x="${R(X[i] - head[i].w / 2)}" y="${P}" width="${R(head[i].w)}" height="${hh}" rx="4"/>${head[i].l.map((l, j) => `<text class="t" text-anchor="middle" x="${R(X[i])}" y="${R(P + hh / 2 - head[i].l.length * 8.5 + 13 + j * 17)}">${esc(l)}</text>`).join('')}`).join('');
  const steps = s.steps.map((t, i) => {
    const a = X[at(t.from)], b = X[at(t.to)], yy = Y[i], self = a === b, dir = b > a ? 1 : -1, w = width(t.label);
    const line = self ? `M${R(a + 12)} ${yy - 6}h26v14h-34` : `M${R(a + 12 * dir)} ${yy}H${R(b - 2 * dir)}`;
    const tx = self ? a + 44 : (a + b) / 2;
    return `<g class="step" data-i="${i}"><path class="msg${t.reply ? ' dash' : ''}" marker-end="url(#${uid}-arrow)" d="${line}"/><circle cx="${R(a)}" cy="${yy}" r="11"/><text class="n" text-anchor="middle" x="${R(a)}" y="${yy + 4}">${i + 1}</text>${self ? '' : `<rect class="lbg" x="${R(tx - w / 2 - 2)}" y="${yy - 21}" width="${R(w + 4)}" height="16"/>`}<text class="lab" text-anchor="${self ? 'start' : 'middle'}" x="${R(tx)}" y="${self ? yy + 4 : yy - 8}">${esc(t.label)}</text></g>`;
  }).join('');
  return frame(s.title, W, H, marker(uid, 'arrow'), heads + boxesFor + steps, 'seq');
}

export const LEGEND = {
  flow: 'Rounded boxes are people or end points, diamonds are decisions, cylinders are stored data. A dashed outline means outside this code.',
  state: 'Each box is a state. The dot is where it starts, and each arrow names what causes the change.',
  er: 'Each box is a table. At the end of a line, two bars mean exactly one, a circle and bar mean none or one, and a fork means many. A dashed line is a link the database does not enforce.',
  class: 'A dashed arrow means “uses”, a filled diamond “holds”, a hollow arrowhead “is a kind of”.',
  sequence: 'Read from top to bottom. Dashed arrows are replies. A labelled frame applies to the steps inside it.'
};

export const DIAGRAM_CSS = `
.dgbox{position:relative;border:1px solid var(--line);border-radius:6px;background:var(--card);margin:8px 0}.dgbox .scroll{padding:6px}
svg.dg{display:block;margin:auto}@media(min-width:1000px){.dgbox svg.snug{max-width:100%;height:auto}}
.jump{display:flex;flex-wrap:wrap;gap:4px 18px;margin:8px 0 14px}figure.dgf{margin:18px 0}figure.dgf h4{margin:0 0 4px}figure.dgf .big{min-height:0;padding:3px 10px;font-size:.82rem;margin-left:auto}
h4{font-size:.98rem;margin:20px 0 4px}.deep{border-top:1px solid var(--line);margin-top:16px;padding-top:2px}
.dg text{fill:var(--ink)}.dg .t{font-size:13.5px;font-weight:650}.dg .s{font-size:11.5px;fill:var(--mute)}.dg .lab{font-size:12px}.dg .m{font:12px ui-monospace,SFMono-Regular,Menlo,monospace}.dg .ty{fill:var(--mute)}.dg .key{font-size:10px;font-weight:700;fill:var(--sea)}
.dg .body{fill:var(--card);stroke:var(--mute);stroke-width:1.3}.dg .head{fill:var(--sea2)}.dg .rule{fill:none;stroke:var(--line)}.dg .dot{fill:var(--ink)}
.dg .actor .body,.dg .end .body{fill:var(--sea2);stroke:var(--sea)}.dg .store .body{fill:var(--fog)}.dg .decision .body{stroke:var(--buoy)}.dg .ext .body{stroke-dasharray:5 4}
.dg .good .body{fill:var(--sea2);stroke:var(--sea)}.dg .bad .body{fill:var(--buoy2);stroke:var(--buoy)}
.dg .line,.dg .msg{fill:none;stroke:var(--mute);stroke-width:1.5}.dg .dash{stroke-dasharray:5 4}.dg .fill{fill:var(--mute)}.dg .hollow{fill:var(--card);stroke:var(--mute);stroke-width:1.4}.dg .ln{fill:none;stroke:var(--mute);stroke-width:1.4}.dg .lbg{fill:var(--card)}
.dg .fr{fill:none;stroke:var(--sea)}.dg .frt{fill:var(--sea2);stroke:var(--sea)}.seq .n{font-size:11px!important;font-weight:650}
dialog.zoom{width:97vw;height:95vh;max-width:none;max-height:none;padding:0;border:1px solid var(--mute);border-radius:6px;background:var(--card);color:var(--ink)}
dialog.zoom[open]{display:flex;flex-direction:column}dialog.zoom .bar2{display:flex;gap:10px;align-items:center;padding:8px 14px;border-bottom:1px solid var(--line)}dialog.zoom .bar2 strong{flex:1}
dialog.zoom .view{flex:1;overflow:auto;padding:12px;min-height:0}dialog.zoom .view.fit svg{width:100%;height:100%}
@media print{figure.dgf{break-inside:avoid}svg.dg{max-width:100%;height:auto}figure.dgf .big{display:none!important}}`;

export const DIAGRAM_JS = `
const zoom=document.createElement('dialog');zoom.className='zoom';zoom.innerHTML='<div class="bar2"><strong></strong><button type="button">Actual size</button><button type="button" class="main">Close</button></div><div class="view fit" tabindex="0"></div>';document.body.append(zoom);
const view=zoom.querySelector('.view'),[size,shutz]=zoom.querySelectorAll('button');
const fit=on=>{view.classList.toggle('fit',on);size.textContent=on?'Actual size':'Fit to window'};
size.onclick=()=>fit(!view.classList.contains('fit'));shutz.onclick=()=>zoom.close();zoom.onclick=e=>{if(e.target===zoom)zoom.close()};
$$('button.big').forEach(b=>b.onclick=()=>{const f=b.closest('figure,.scen');zoom.querySelector('strong').textContent=b.dataset.title;view.replaceChildren(f.querySelector('svg.dg').cloneNode(true));fit(true);zoom.showModal()});`;
