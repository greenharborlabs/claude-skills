// Look and behaviour of the feature dashboard only. page.mjs stays identical to greenharbor-project-guide's copy.
import { createHash } from 'node:crypto';
import { esc } from './page.mjs';

const CSS = `
:root{color-scheme:light dark;--bg:#f6f7f8;--card:#fff;--ink:#16202a;--mute:#5a6773;--line:#dfe3e7;--fog:#eceff1;--sea:#0b6b61;--sea2:#e0f0ed;--amber:#8f4a06;--amber2:#fcefdc;--red:#a82a2a;--red2:#fbe6e6}
@media(prefers-color-scheme:dark){:root{--bg:#0f1418;--card:#171e24;--ink:#e6eaed;--mute:#9aa7b1;--line:#2a343c;--fog:#222b32;--sea:#62c9b9;--sea2:#17352f;--amber:#f3b36b;--amber2:#3b2a15;--red:#f29a9a;--red2:#402020}}
*{box-sizing:border-box}html{scroll-behavior:smooth;scroll-padding-top:24px}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;overflow-wrap:break-word}
a{color:var(--sea);text-decoration-thickness:1px;text-underline-offset:2px}
:focus-visible{outline:2px solid var(--sea);outline-offset:2px}
.shell{display:grid;grid-template-columns:232px minmax(0,1fr);max-width:1320px;margin:auto}
.side{position:sticky;top:0;align-self:start;height:100vh;overflow-y:auto;padding:36px 20px;border-right:1px solid var(--line)}
.side strong{display:block;line-height:1.35;margin-bottom:22px}
.side nav a{display:flex;justify-content:space-between;gap:8px;padding:7px 10px;margin:1px 0;border-radius:6px;color:var(--mute);text-decoration:none}
.side nav a:hover{color:var(--ink);background:var(--fog)}.side nav a[aria-current]{color:var(--ink);background:var(--fog);font-weight:600}
.side .count{font-size:12.5px;font-weight:400;font-variant-numeric:tabular-nums}
.page{padding:36px 44px 96px;min-width:0}
h1{font-size:30px;line-height:1.2;letter-spacing:-.015em;margin:0 0 14px;max-width:30ch;text-wrap:balance}
h2{font-size:21px;line-height:1.3;letter-spacing:-.01em;margin:60px 0 6px}h3{font-size:15px;line-height:1.4;margin:0 0 6px}h4{font-size:14px;margin:16px 0 4px}
p{margin:0 0 10px;max-width:76ch}.intro{color:var(--mute);margin-bottom:16px}
.mute,.src{color:var(--mute)}.small{font-size:13.5px}.src{font-size:12.5px;white-space:nowrap}
code{font:.87em ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--fog);padding:.1em .35em;border-radius:4px;overflow-wrap:anywhere}
.meta{display:flex;flex-wrap:wrap;gap:4px 24px;margin:0;font-size:13.5px}.meta div{display:flex;gap:7px}.meta dt{color:var(--mute)}.meta dd{margin:0}
.panel{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:20px 22px;margin:16px 0}
.panel>:last-child{margin-bottom:0}.warn{background:var(--amber2);border-color:transparent}
.todo{margin:0 0 12px;padding-left:20px}.todo li{margin:6px 0;max-width:80ch}
.panel details{border-top:1px solid var(--line);padding-top:12px;margin-top:14px}.panel summary{color:var(--mute);font-size:13.5px}.panel details p{margin-top:10px}
.stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));background:var(--card);border:1px solid var(--line);border-radius:8px;margin:20px 0}
.stats>div{padding:18px 20px;border-left:1px solid var(--line)}.stats>div:first-child{border-left:0}
.stats h3{font-size:13.5px;font-weight:500;color:var(--mute);margin:0}.stats p{margin:6px 0 0;font-size:13px;color:var(--mute)}
.num{font-size:27px;line-height:1.35;font-weight:600;font-variant-numeric:tabular-nums;letter-spacing:-.02em}
.barx{display:block;width:100%;height:6px;border-radius:3px}.barx .bg{fill:var(--fog)}.barx .fg{fill:var(--sea)}.stats .barx{margin:8px 0}
.tag{display:inline-block;font-size:12.5px;line-height:1.5;font-weight:500;padding:1px 8px;border-radius:5px;background:var(--fog);color:var(--mute);white-space:nowrap}
.tag.good{background:var(--sea2);color:var(--sea)}.tag.active{background:var(--amber2);color:var(--amber)}.tag.bad{background:var(--red2);color:var(--red)}
.list{background:var(--card);border:1px solid var(--line);border-radius:8px;margin:16px 0;overflow:hidden}
.list>*+*{border-top:1px solid var(--line)}
.ph{display:grid;grid-template-columns:28px minmax(0,1fr) 150px 58px 178px;gap:16px;align-items:center;padding:13px 20px;color:inherit;text-decoration:none}
a.ph:hover{background:var(--fog)}.ph .n{color:var(--mute);font-variant-numeric:tabular-nums}.ph b{font-weight:600}.ph .dep{display:block;font-size:13px;color:var(--mute)}.ph .c{text-align:right;font-variant-numeric:tabular-nums}
summary{cursor:pointer;list-style:none}summary::-webkit-details-marker{display:none}
summary::before{content:"";display:inline-block;width:6px;height:6px;border:solid var(--mute);border-width:0 1.5px 1.5px 0;transform:rotate(-45deg);margin:0 10px 2px 2px;flex:none}
details[open]>summary::before{transform:rotate(45deg)}
.item>summary{display:flex;align-items:baseline;gap:4px 10px;padding:13px 20px;font-weight:600}.item>summary:hover{background:var(--fog)}
.item>summary::before{align-self:center;margin:0}.item>summary .grow{flex:1;min-width:0}.item>summary .src,.item>summary .date{font-weight:400}
.date{font-size:13px;color:var(--mute);font-variant-numeric:tabular-nums;white-space:nowrap}
.in{padding:4px 20px 18px 36px}
.facts{display:grid;grid-template-columns:110px minmax(0,1fr);gap:6px 16px;margin:0 0 16px;font-size:14px}.facts dt{color:var(--mute)}.facts dd{margin:0;max-width:76ch}
ul.rows{list-style:none;margin:0;padding:0}ul.rows>li{display:grid;grid-template-columns:64px minmax(0,1fr) auto;gap:4px 16px;border-top:1px solid var(--line);padding:12px 0}
.in>ul.rows:first-child>li:first-child{border-top:0}
.id{font-weight:600;font-variant-numeric:tabular-nums}.body{max-width:82ch}.body .small{margin-top:5px}.right{display:flex;flex-direction:column;align-items:flex-end;gap:4px}
.done .body{color:var(--mute)}:target:not(section){box-shadow:inset 3px 0 var(--sea)}ul.rows>li:target{padding-left:12px}
.cols{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin:16px 0}.cols .panel{margin:0}
.panel .head{display:flex;justify-content:space-between;align-items:baseline;gap:12px}
.tools{display:flex;flex-wrap:wrap;gap:10px;margin:14px 0}.tools input{flex:1 1 240px}
input,select,button{font:inherit;color:inherit;background:var(--card);border:1px solid var(--line);border-radius:6px;padding:7px 12px;min-height:40px}
input::placeholder{color:var(--mute)}button{cursor:pointer}button:hover,select:hover,input:hover{border-color:var(--mute)}button[aria-pressed=true]{background:var(--ink);color:var(--bg);border-color:var(--ink)}
.table{overflow-x:auto;margin:10px 0}table{border-collapse:collapse;width:100%;font-size:14px}th,td{text-align:left;vertical-align:top;border-bottom:1px solid var(--line);padding:8px 16px 8px 0}th{color:var(--mute);font-weight:500}tr:last-child td{border-bottom:0}.in td{min-width:110px}
.in ul:not(.rows),.panel ul:not(.todo){padding-left:20px;margin:0 0 12px}.in li,.panel li{margin:4px 0}.in ul:not(.rows) li{max-width:82ch}ul.rows>li{margin:0!important}
.js-only{display:none}.js .js-only{display:flex}[hidden]{display:none!important}
@media(max-width:960px){.shell{display:block}.side{position:sticky;height:auto;z-index:2;background:var(--bg);border:0;border-bottom:1px solid var(--line);padding:8px 16px}.side strong{display:none}.side nav{display:flex;overflow-x:auto}.side nav a{white-space:nowrap}.side .count{display:none}html{scroll-padding-top:64px}.page{padding:28px 20px 72px}.stats{grid-template-columns:repeat(2,minmax(0,1fr))}.stats>div:nth-child(3){border-left:0}.stats>div:nth-child(n+3){border-top:1px solid var(--line)}.cols{grid-template-columns:minmax(0,1fr)}}
@media(max-width:680px){h1{font-size:25px}.ph{grid-template-columns:20px minmax(0,1fr) auto;gap:6px 12px;padding:12px 14px}.ph .barx{display:none}.ph .st{grid-column:2/-1}.item>summary{flex-wrap:wrap;padding:12px 14px}.item>summary .grow{flex:1 1 70%}.in{padding:4px 14px 16px}.facts{grid-template-columns:minmax(0,1fr)}.facts dd{margin-bottom:8px}ul.rows>li{grid-template-columns:minmax(0,1fr) auto}ul.rows .body{grid-column:1/-1;grid-row:2}.stats>div{padding:14px}.num{font-size:22px}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
@media print{.side,.tools{display:none!important}.shell{display:block}.page{padding:0}.list{overflow:visible}ul.rows>li,.panel{break-inside:avoid}}`;

const JS = `
document.documentElement.classList.add('js');
const $$=(s,r=document)=>[...r.querySelectorAll(s)];
function reveal(){let e;try{e=document.getElementById(decodeURIComponent(location.hash.slice(1)))}catch{return}if(!e)return;const h=e.closest('[hidden]');if(h&&window.clearFilters)window.clearFilters();for(let p=e;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;e.scrollIntoView()}
addEventListener('hashchange',reveal);
document.addEventListener('click',e=>{const a=e.target.closest('a[href^="#"]');if(a&&a.hash===location.hash)reveal()});
const links=$$('.side nav a'),secs=links.map(a=>document.getElementById(a.hash.slice(1)));
const spy=()=>{let c=0;secs.forEach((s,i)=>{if(s.getBoundingClientRect().top<innerHeight*.3)c=i});if(innerHeight+scrollY>=document.documentElement.scrollHeight-4)c=secs.length-1;links.forEach((a,i)=>i===c?a.setAttribute('aria-current','true'):a.removeAttribute('aria-current'))};
addEventListener('scroll',spy,{passive:true});addEventListener('resize',spy);spy();
let shut=[];addEventListener('beforeprint',()=>{shut=$$('details:not([open])');shut.forEach(d=>d.open=true)});addEventListener('afterprint',()=>shut.forEach(d=>d.open=false));
`;

export function page({ title, body, script }) {
  const js = `(()=>{'use strict';${JS}${script}\nif(location.hash)reveal();})();`;
  const h = s => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${h(js)}; style-src ${h(CSS)}; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">
<title>${esc(title)}</title><style>${CSS}</style></head>
<body>${body}<script>${js}</script></body></html>
`;
}
