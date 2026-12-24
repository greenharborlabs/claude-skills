// Shared page builder. greenharbor-feature-dashboard and greenharbor-project-guide each carry an identical copy, so either can be removed alone.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

export const esc = v => String(v ?? '').replace(/[&<>"'\u2028\u2029]/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? ' ');

// Inline Markdown only: code, bold, and links reduced to their label. Everything else stays literal text.
export const inline = v => esc(String(v ?? '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1'))
  .replace(/`([^`]+)`/g, '<code>$1</code>')
  .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

export const git = (cwd, ...a) =>
  execFileSync('git', a, { cwd, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }).replace(/\n$/, '');

export function snapshot(repo) {
  const dirty = git(repo, 'status', '--porcelain').split('\n').filter(Boolean).length;
  return {
    branch: git(repo, 'branch', '--show-current') || '(detached)',
    sha: git(repo, 'rev-parse', '--short', 'HEAD'),
    dirty,
    when: new Date().toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) + ' ' +
      Intl.DateTimeFormat().resolvedOptions().timeZone
  };
}

const SECRETS = [
  ['JWT', /\beyJ[\w-]{8,}\.[\w-]{8,}/],
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY/],
  ['AWS key or ARN', /\bAKIA[0-9A-Z]{16}\b|\barn:aws[a-z-]*:/],
  ['API token', /\b(?:sk|ghp|gho|xox[bp])[-_][\w-]{16,}/],
  ['bearer value', /\bBearer\s+[\w.~+/=-]{20,}/i],
  ['macaroon', /\bAgE[\w+/=-]{24,}|\b0201[0-9a-f]{32,}\b/],
  ['Lightning invoice', /\bln(?:bc|tb|bcrt)\d*[munp]?1[a-z0-9]{40,}/i],
  ['payment preimage', /preimage\W{1,12}[0-9a-f]{64}\b/i]
];
export const findSecrets = text => SECRETS.filter(([, re]) => re.test(text)).map(([n]) => n);

/** Left-to-right layered graph. edges: [prerequisite, dependent]. Indirect edges are not drawn. */
export function graph(nodes, edges, label) {
  const ids = new Set(nodes.map(n => n.id));
  edges = edges.filter(([a, b]) => ids.has(a) && ids.has(b) && a !== b);
  const pre = id => edges.filter(e => e[1] === id).map(e => e[0]);
  const layer = new Map(), cycles = new Set();
  const depth = (id, seen) => {
    if (layer.has(id)) return layer.get(id);
    if (seen.has(id)) { cycles.add(id); return 0; }
    const d = Math.max(-1, ...pre(id).map(p => depth(p, new Set([...seen, id])))) + 1;
    layer.set(id, d);
    return d;
  };
  nodes.forEach(n => depth(n.id, new Set()));
  // Move each node next to its nearest dependent, so arrows rarely pass behind other boxes.
  [...nodes].sort((a, b) => layer.get(b.id) - layer.get(a.id)).forEach(n => {
    const kids = edges.filter(e => e[0] === n.id).map(e => layer.get(e[1]));
    if (kids.length && !cycles.size) layer.set(n.id, Math.max(layer.get(n.id), Math.min(...kids) - 1));
  });
  const reach = (id, dir) => {
    const out = new Set(), q = [id];
    while (q.length) { const c = q.pop(); for (const e of edges) if (e[dir] === c && !out.has(e[1 - dir])) { out.add(e[1 - dir]); q.push(e[1 - dir]); } }
    out.delete(id); return out;
  };
  const drawn = edges.filter(([a, b]) => !edges.some(([x, y]) => x === a && y !== b && reach(y, 0).has(b)));
  const cols = [];
  nodes.forEach(n => (cols[layer.get(n.id)] ??= []).push(n));
  const W = 186, H = 88, GX = 46, GY = 18, P = 20, rows = Math.max(...cols.filter(Boolean).map(c => c.length));
  const pos = new Map();
  cols.forEach((c, x) => c.forEach((n, i) => pos.set(n.id, [P + x * (W + GX), P + (i + (rows - c.length) / 2) * (H + GY)])));
  const w = P * 2 + cols.length * W + (cols.length - 1) * GX, h = P * 2 + rows * H + (rows - 1) * GY;
  const cut = (s, n) => s.length > n ? s.slice(0, n - 1) + '…' : s;
  const two = s => { if (s.length <= 23) return [s]; let i = Math.max(s.lastIndexOf(' ', 22), s.lastIndexOf('-', 21) + 1); if (i < 1) i = 22; return [s.slice(0, i), cut(s.slice(i).trim(), 21)]; };
  // Arrows that skip a column go over the boxes in between, never behind them.
  const route = (a, b) => {
    const [x1, ya] = pos.get(a), [x2, yb] = pos.get(b), y1 = ya + H / 2, y2 = yb + H / 2, s = x1 + W, t = x2 - 2, m = (s + t) / 2;
    const between = cols.slice(layer.get(a) + 1, layer.get(b)).filter(Boolean).flat();
    if (!between.length) return `M${s} ${y1}C${m} ${y1} ${m} ${y2} ${t} ${y2}`;
    const top = Math.min(...between.map(n => pos.get(n.id)[1])) - 10, k = GX / 2;
    return `M${s} ${y1}C${s + k} ${y1} ${s + k} ${top} ${s + GX} ${top}H${x2 - GX}C${x2 - k} ${top} ${x2 - k} ${y2} ${t} ${y2}`;
  };
  return {
    cycles: [...cycles],
    svg: `<div class="scroll" tabindex="0" role="group" aria-label="${esc(label)}"><svg class="graph" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img"><title>${esc(label)}</title>` +
      `<defs><marker id="ar" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L8 4L0 8z" class="ah"/></marker></defs>` +
      drawn.map(([a, b]) => `<path class="edge" data-a="${esc(a)}" data-b="${esc(b)}" marker-end="url(#ar)" d="${route(a, b)}"/>`).join('') +
      nodes.map(n => { const [x, y] = pos.get(n.id); return `<a href="#${esc(n.href)}" class="node ${esc(n.state ?? '')}" data-id="${esc(n.id)}" data-near="${esc([...reach(n.id, 0), ...reach(n.id, 1)].join(' '))}"><title>${esc(n.label)} — ${esc(n.sub)}</title><rect x="${x}" y="${y}" width="${W}" height="${H}" rx="4"/><text class="k" x="${x + 12}" y="${y + 20}">${esc(cut(n.kicker ?? '', 28))}</text>${two(n.label).map((s, i) => `<text class="t" x="${x + 12}" y="${y + 39 + i * 17}">${esc(s)}</text>`).join('')}<text class="s" x="${x + 12}" y="${y + 76}">${esc(cut(n.sub, 30))}</text></a>`; }).join('') +
      '</svg></div>'
  };
}

const CSS = `
:root{color-scheme:light dark;--bg:#f3f6f5;--card:#fff;--ink:#13282c;--mute:#51666a;--line:#cbd7d5;--sea:#0b6e63;--sea2:#d8ebe7;--buoy:#a94307;--buoy2:#fbe6d8;--fog:#e6ecea}
@media(prefers-color-scheme:dark){:root{--bg:#0d191c;--card:#142327;--ink:#e5efed;--mute:#9db1b2;--line:#2c4146;--sea:#67cdbd;--sea2:#17403c;--buoy:#ffac77;--buoy2:#4a2a18;--fog:#1c2f34}}
*{box-sizing:border-box}html{scroll-behavior:smooth;scroll-padding-top:4.5rem}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,sans-serif;overflow-wrap:anywhere}
.wrap{max-width:1120px;margin:auto;padding:0 20px 80px}
header.top{padding:40px 0 22px}h1{font-size:clamp(1.7rem,4vw,2.5rem);line-height:1.12;letter-spacing:-.02em;margin:0 0 12px;max-width:24ch;text-wrap:balance}
h2{font-size:1.35rem;margin:52px 0 6px;letter-spacing:-.01em}h3{font-size:1.05rem;margin:0 0 6px}p{margin:0 0 10px;max-width:72ch}
.lead{font-size:1.1rem}.mute,.src{color:var(--mute)}.small,.src{font-size:.86rem}
code,.src{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}code{font-size:.87em;background:var(--fog);padding:.08em .32em;border-radius:3px}
nav.bar{position:sticky;top:0;z-index:2;background:var(--bg);border-bottom:1px solid var(--line);display:flex;gap:4px 18px;align-items:center;overflow-x:auto;padding:10px 0;white-space:nowrap}
a{color:var(--sea)}nav.bar a{text-decoration:none;padding:4px 0}
:focus-visible{outline:3px solid var(--sea);outline-offset:2px}
.card,details.item{background:var(--card);border:1px solid var(--line);border-radius:6px;padding:16px 18px;margin:12px 0}
.next{border-left:5px solid var(--buoy)}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:12px}.grid .card{margin:0}
.num{font-size:1.75rem;font-weight:650;font-variant-numeric:tabular-nums;letter-spacing:-.02em}
.barx{display:block;width:100%;height:7px;margin:8px 0}.barx .bg{fill:var(--fog)}.barx .fg{fill:var(--sea)}
.tag{display:inline-block;font-size:.78rem;font-weight:600;padding:1px 8px;border-radius:3px;background:var(--fog);color:var(--ink);white-space:nowrap}
.tag.good{background:var(--sea2);color:var(--sea)}.tag.bad{background:var(--buoy2);color:var(--buoy)}
summary{cursor:pointer;font-weight:600}details.item>summary{margin:-6px 0}details[open].item>summary{margin-bottom:10px}
ul.rows{list-style:none;margin:0;padding:0}ul.rows>li{border-top:1px solid var(--line);padding:11px 0}ul.rows>li:first-child{border-top:0}
.row{display:flex;flex-wrap:wrap;gap:5px 9px;align-items:baseline;margin-bottom:3px}
.id{font-family:ui-monospace,Menlo,monospace;font-weight:650}.done .body{color:var(--mute)}:target{box-shadow:0 0 0 3px var(--sea)}
.tools{display:flex;flex-wrap:wrap;gap:10px;margin:14px 0}.tools input{flex:1 1 220px}
input,select,button{font:inherit;color:inherit;background:var(--card);border:1px solid var(--mute);border-radius:4px;padding:8px 11px;min-height:42px}
button{cursor:pointer;font-weight:600}button:hover{border-color:var(--sea)}button.main{background:var(--sea);color:var(--card);border-color:var(--sea)}
.scroll{overflow-x:auto;padding:4px 0 10px}svg{font-family:system-ui,sans-serif}
.node rect{fill:var(--card);stroke:var(--mute);stroke-width:1.3}.node text{fill:var(--ink)}.node .k{font-size:11px;font-weight:650;fill:var(--mute)}.node .t{font-size:14px;font-weight:650}.node .s{font-size:12px;fill:var(--mute)}
.node.good rect{fill:var(--sea2);stroke:var(--sea)}.node.active rect{stroke:var(--buoy);stroke-width:2.5}.node:hover rect,.node:focus rect{stroke-width:3}
.edge{fill:none;stroke:var(--mute);stroke-width:1.5}.ah{fill:var(--mute)}.dim{opacity:.22}
.table{overflow-x:auto}table{border-collapse:collapse;width:100%}th,td{text-align:left;vertical-align:top;border-bottom:1px solid var(--line);padding:9px 14px 9px 0}
.seq .life{stroke:var(--line);stroke-width:1.5}.seq text{fill:var(--ink);font-size:13px}.seq .actor{font-weight:650}.seq .msg{stroke:var(--mute);stroke-width:1.6;fill:none}
.seq .step circle{fill:var(--fog);stroke:var(--mute)}.seq .step.cur circle{fill:var(--sea);stroke:var(--sea)}.seq .step.cur .n{fill:var(--card)}.seq .step.cur .msg{stroke:var(--sea);stroke-width:3}
ol.steps{padding-left:0;list-style:none;margin:0}ol.steps>li{border-left:4px solid var(--line);padding:4px 0 8px 15px;margin:0 0 9px}ol.steps>li[aria-current]{border-color:var(--sea);background:var(--card)}
dl{display:grid;grid-template-columns:max-content 1fr;gap:3px 14px;margin:6px 0}dt{color:var(--mute)}dd{margin:0}dl.gloss dt{color:var(--ink);font-weight:650}
.player{display:flex;gap:9px;flex-wrap:wrap;align-items:center;margin:12px 0}.js-only{display:none}.js .js-only{display:flex}
@media(max-width:600px){dl{grid-template-columns:1fr}dd{margin-bottom:7px}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
@media print{nav.bar,.tools,.player{display:none!important}.card,details.item{break-inside:avoid}}
[hidden]{display:none!important}`;

const COMMON_JS = `
document.documentElement.classList.add('js');
const $$=(s,r=document)=>[...r.querySelectorAll(s)];
function reveal(){let e;try{e=document.getElementById(decodeURIComponent(location.hash.slice(1)))}catch{return}if(!e)return;const h=e.closest('[hidden]');if(h&&window.clearFilters)window.clearFilters();for(let p=e;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;e.scrollIntoView()}
addEventListener('hashchange',reveal);
const near=n=>{const k=n?new Set([n.dataset.id,...n.dataset.near.split(' ')]):null;$$('.node').forEach(x=>x.classList.toggle('dim',!!k&&!k.has(x.dataset.id)));$$('.edge').forEach(x=>x.classList.toggle('dim',!!k&&!(k.has(x.dataset.a)&&k.has(x.dataset.b))))};
$$('.node').forEach(n=>{n.addEventListener('mouseenter',()=>near(n));n.addEventListener('mouseleave',()=>near());n.addEventListener('focus',()=>near(n));n.addEventListener('blur',()=>near())});
$$('.scroll').forEach(s=>{const a=s.querySelector('.node.active rect');if(a)s.scrollLeft=a.x.baseVal.value-s.clientWidth/2+93});
let shut=[];addEventListener('beforeprint',()=>{shut=$$('details:not([open])');shut.forEach(d=>d.open=true)});addEventListener('afterprint',()=>shut.forEach(d=>d.open=false));
`;

export function page({ title, body, script, css = '' }) {
  const style = CSS + css;
  const js = `(()=>{'use strict';${COMMON_JS}${script}\nif(location.hash)reveal();})();`;
  const h = s => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${h(js)}; style-src ${h(style)}; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">
<title>${esc(title)}</title><style>${style}</style></head>
<body><div class="wrap">${body}</div><script>${js}</script></body></html>
`;
}
