// Builds public/user-manual/index.html (a single self-contained page) from scripts/manual-content.mjs.
//   node scripts/build-manual.mjs
import fs from 'node:fs';
import { ROLES, INTRO, PAGES, WORKFLOWS, FAQ, VIDEOS } from './manual-content.mjs';

const OUT = 'public/user-manual';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`(.+?)`/g, '<code>$1</code>');
const jpg = (f) => `img/${f.replace(/\.png$/, '.jpg')}`;
const hasVideo = (n) => fs.existsSync(`${OUT}/video/${n}.mp4`);

function block(b) {
  switch (b.t) {
    case 'p': return `<p>${inline(b.v)}</p>`;
    case 'h': return `<h4>${inline(b.v)}</h4>`;
    case 'ul': return `<ul>${b.v.map((x) => `<li>${inline(x)}</li>`).join('')}</ul>`;
    case 'ol': return `<ol class="steps">${b.v.map((x) => `<li>${inline(x)}</li>`).join('')}</ol>`;
    case 'tip': return `<div class="callout tip"><b>Tip</b> ${inline(b.v)}</div>`;
    case 'warn': return `<div class="callout warn"><b>Note</b> ${inline(b.v)}</div>`;
    case 'kv': return `<table class="kv"><tbody>${b.v.map(([k, v]) => `<tr><th>${inline(k)}</th><td>${inline(v)}</td></tr>`).join('')}</tbody></table>`;
    case 'video': return hasVideo(b.v) ? `<figure class="video"><video controls preload="metadata" poster="" src="video/${b.v}.mp4"></video><figcaption>▶ ${esc(b.title)} (with voice narration)</figcaption></figure>` : '';
    default: return '';
  }
}
const shot = (img, cap) => `<figure class="shot"><a href="${jpg(img)}" target="_blank" rel="noopener"><img loading="lazy" src="${jpg(img)}" alt="${esc(cap || '')}"></a>${cap ? `<figcaption>${esc(cap)}</figcaption>` : ''}</figure>`;

function section(s, level = 3, label = '') {
  return `<section class="topic" id="${s.id}">
  <h${level}>${label ? `<small>${esc(label)}</small>` : ''}${esc(s.title)}</h${level}>
  ${s.img ? shot(s.img, `${s.title} page`) : ''}
  ${(s.blocks || []).map(block).join('\n')}
  ${(s.extra || []).map((e) => shot(e.img, e.cap)).join('')}
</section>`;
}

const toc = [];
let body = '';

body += `<section class="hero" id="top">
  <img class="logo" src="logo.svg" alt="MarsLab RMT">
  <h1>RMT User Manual</h1>
  <p class="lead">Renewal Management Tool by MarsLab: a complete, step-by-step guide to every page, with screenshots and videos from a practice workspace.</p>
  <div class="roles">${ROLES.map((r) => `<a class="role-card" href="#role-${r.id}" style="--c:${r.color}"><b>${esc(r.name)}</b><span>${esc(r.tag)}</span><em>${esc(r.blurb)}</em></a>`).join('')}</div>
  <p class="how">Choose your role above, or use the contents on the left. Press <kbd>/</kbd> to search. Use the <b>Print / Save as PDF</b> button for a paper copy.</p>
</section>`;

toc.push({ id: 'part-start', title: 'Getting started', items: INTRO.map((s) => ({ id: s.id, title: s.title })) });
body += `<div class="part" id="part-start"><h2>Getting started</h2>${INTRO.map((s, i) => section(s, 3, `${i + 1}`)).join('')}</div>`;

for (const r of ROLES) {
  const pages = PAGES[r.id] || [];
  toc.push({ id: `role-${r.id}`, title: r.name, items: pages.map((s) => ({ id: s.id, title: s.nav || s.title })), color: r.color });
  body += `<div class="part" id="role-${r.id}" style="--c:${r.color}"><h2><span class="dot"></span>${esc(r.name)} <small>${esc(r.tag)}</small></h2><p class="part-blurb">${esc(r.blurb)}</p>${pages.map((s) => section(s, 3)).join('')}</div>`;
}

toc.push({ id: 'part-flows', title: 'How do I…?', items: WORKFLOWS.map((s) => ({ id: s.id, title: s.title })) });
body += `<div class="part" id="part-flows"><h2>How do I…?</h2>${WORKFLOWS.map((s) => section(s)).join('')}</div>`;

const vids = VIDEOS.filter(([n]) => hasVideo(n));
if (vids.length) {
  toc.push({ id: 'part-videos', title: 'Video library', items: [] });
  body += `<div class="part" id="part-videos"><h2>Video library</h2><p>Short screen recordings with voice narration, made in the practice workspace. Turn your sound on.</p><div class="vgrid">${vids.map(([n, t, who]) => `<figure class="video"><video controls preload="metadata" src="video/${n}.mp4"></video><figcaption><b>${esc(t)}</b><br><span>${esc(who)}</span></figcaption></figure>`).join('')}</div></div>`;
}

toc.push({ id: 'part-faq', title: 'Questions & answers', items: [] });
body += `<div class="part" id="part-faq"><h2>Questions &amp; answers</h2>${FAQ.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${inline(a)}</p></details>`).join('')}</div>`;

const nav = toc.map((t) => `<div class="navgrp"><a class="navhead" href="#${t.id}" ${t.color ? `style="--c:${t.color}"` : ''}>${esc(t.title)}</a>${t.items.map((i) => `<a class="navitem" href="#${i.id}">${esc(i.title)}</a>`).join('')}</div>`).join('');

const css = `
:root{--bg:#f7f4fa;--card:#fff;--ink:#1d1230;--mut:#6b6280;--line:#e6dfee;--brand:#7a2a86;--brand2:#a855b5;--soft:#f3e9f6;--ok:#0f766e;--warn:#b45309}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--bg:#120c1c;--card:#1b1328;--ink:#f1eaf8;--mut:#a79bbd;--line:#2f2342;--soft:#2a1c3a}}
:root[data-theme=dark]{--bg:#120c1c;--card:#1b1328;--ink:#f1eaf8;--mut:#a79bbd;--line:#2f2342;--soft:#2a1c3a}
*{box-sizing:border-box}html{scroll-behavior:smooth;scroll-padding-top:72px}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.65 Outfit,Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
header.bar{position:sticky;top:0;z-index:30;display:flex;gap:12px;align-items:center;padding:10px 20px;background:color-mix(in srgb,var(--card) 92%,transparent);backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
header.bar b{font-size:17px}header.bar .sp{flex:1}
header.bar input{width:min(360px,40vw);padding:8px 12px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink);font:inherit;font-size:14px}
button.btn{padding:8px 14px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--ink);font:600 13px inherit;cursor:pointer}
button.btn.pri{background:var(--brand);color:#fff;border-color:var(--brand)}
#menu{display:none}
.layout{display:grid;grid-template-columns:290px minmax(0,1fr);max-width:1500px;margin:0 auto}
aside.toc{position:sticky;top:57px;align-self:start;height:calc(100vh - 57px);overflow:auto;padding:18px 14px 40px 20px;border-right:1px solid var(--line)}
.navgrp{margin-bottom:14px}.navhead{display:block;font-weight:700;color:var(--ink);text-decoration:none;padding:5px 8px;border-left:3px solid var(--c,var(--brand));margin-bottom:2px}
.navitem{display:block;color:var(--mut);text-decoration:none;font-size:14px;padding:3px 8px 3px 14px;border-radius:6px}
.navitem:hover,.navitem.on{background:var(--soft);color:var(--ink)}
main{padding:34px clamp(18px,4vw,56px) 80px;min-width:0}
.logo{height:54px;width:auto;display:block}.hero{padding:10px 0 30px;border-bottom:1px solid var(--line);margin-bottom:30px}
.hero h1{font-size:clamp(32px,5vw,50px);line-height:1.1;margin:.2em 0}.lead{font-size:19px;color:var(--mut);max-width:760px}
.roles{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:14px;margin:26px 0}
.role-card{display:flex;flex-direction:column;gap:2px;padding:16px;border-radius:16px;background:var(--card);border:1px solid var(--line);border-top:4px solid var(--c);text-decoration:none;color:var(--ink);transition:.15s}
.role-card:hover{transform:translateY(-3px);box-shadow:0 10px 30px -12px var(--c)}.role-card b{font-size:18px}.role-card span{font-size:12px;font-weight:700;color:var(--c);text-transform:uppercase;letter-spacing:.06em}.role-card em{font-style:normal;color:var(--mut);font-size:14px;margin-top:6px}
.how{color:var(--mut);font-size:14px}kbd{border:1px solid var(--line);border-bottom-width:2px;border-radius:5px;padding:0 6px;background:var(--card)}
.part{margin-bottom:60px}.part>h2{font-size:30px;margin:0 0 6px;padding-top:10px;display:flex;align-items:center;gap:10px;flex-wrap:wrap}.part>h2 small{font-size:12px;font-weight:700;color:var(--c,var(--brand));text-transform:uppercase;letter-spacing:.07em;border:1px solid currentColor;border-radius:99px;padding:2px 10px}
.dot{width:14px;height:14px;border-radius:50%;background:var(--c)}.part-blurb{color:var(--mut);margin-top:0}
.topic{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:22px clamp(16px,3vw,32px);margin:18px 0}
.topic h3{margin:0 0 12px;font-size:24px}.topic h3 small{display:inline-grid;place-items:center;min-width:28px;height:28px;margin-right:10px;border-radius:50%;background:var(--soft);color:var(--brand);font-size:14px;vertical-align:middle}
.topic h4{margin:22px 0 6px;font-size:16px;color:var(--c,var(--brand))}
figure{margin:16px 0}.shot img{width:100%;height:auto;border-radius:12px;border:1px solid var(--line);box-shadow:0 8px 28px -16px rgba(60,20,80,.5);display:block}
figcaption{font-size:13px;color:var(--mut);margin-top:6px;text-align:center}
.video video{width:100%;max-width:880px;border-radius:12px;border:1px solid var(--line);background:#000;display:block;margin:auto}
.vgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:18px}
ol.steps{counter-reset:s;list-style:none;padding:0}ol.steps li{counter-increment:s;position:relative;padding:8px 0 8px 44px;margin:0}
ol.steps li:before{content:counter(s);position:absolute;left:0;top:6px;width:30px;height:30px;border-radius:50%;background:var(--brand);color:#fff;font-weight:700;display:grid;place-items:center;font-size:14px}
ul{padding-left:22px}li{margin:4px 0}
code{background:var(--soft);padding:1px 6px;border-radius:5px;font-size:.9em}
table.kv{border-collapse:collapse;width:100%;font-size:15px}table.kv th,table.kv td{border-top:1px solid var(--line);padding:9px 10px;text-align:left;vertical-align:top}table.kv th{width:30%;color:var(--brand)}table.kv tr:first-child th,table.kv tr:first-child td{border-top:0}
.callout{border-radius:12px;padding:11px 14px;margin:14px 0;font-size:15px}.callout.tip{background:#e8f6f1;border:1px solid #bfe6d8;color:#0b4f46}.callout.warn{background:#fdf1e3;border:1px solid #f1d2a8;color:#7a3f06}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]) .callout.tip{background:#0f2a26;border-color:#1c5a50;color:#a9e6d8}:root:not([data-theme=light]) .callout.warn{background:#2e1f0e;border-color:#6b4519;color:#f2cf9f}}
details{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px 16px;margin:10px 0}summary{cursor:pointer;font-weight:600}details p{margin:.6em 0 0;color:var(--mut)}
mark.hit{background:#ffe38a;color:#000;border-radius:3px}
@media (max-width:980px){.layout{grid-template-columns:1fr}aside.toc{position:fixed;inset:57px 0 0 0;height:auto;z-index:25;background:var(--bg);transform:translateX(-100%);transition:.2s}aside.toc.open{transform:none}#menu{display:inline-block}}
@media print{header.bar,aside.toc,.hero .how{display:none}.layout{display:block}main{padding:0}.topic{break-inside:avoid;border:0;box-shadow:none;padding:6px 0}.part{break-before:page}.video,.vgrid{display:none}body{background:#fff;color:#000;font-size:12pt}.shot img{max-height:420px;object-fit:contain}}
`;

const js = `
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
$('#menu').onclick=()=>$('aside.toc').classList.toggle('open');
$$('aside.toc a').forEach(a=>a.addEventListener('click',()=>$('aside.toc').classList.remove('open')));
$('#theme').onclick=()=>{const d=document.documentElement;const dark=d.dataset.theme?d.dataset.theme==='dark':matchMedia('(prefers-color-scheme:dark)').matches;d.dataset.theme=dark?'light':'dark';try{localStorage.setItem('rmt-manual-theme',d.dataset.theme)}catch(e){}};
document.documentElement.dataset.theme='light';try{const t=localStorage.getItem('rmt-manual-theme');if(t)document.documentElement.dataset.theme=t}catch(e){}
$('#print').onclick=()=>print();
// search
const topics=$$('.topic'),parts=$$('.part');
function clear(){$$('mark.hit').forEach(m=>m.replaceWith(document.createTextNode(m.textContent)));$('main').normalize()}
$('#q').addEventListener('input',e=>{const q=e.target.value.trim().toLowerCase();clear();
 topics.forEach(t=>{t.style.display=!q||t.textContent.toLowerCase().includes(q)?'':'none'});
 parts.forEach(p=>{p.style.display=!q||$$('.topic',p).some(t=>t.style.display!=='none')||!$('.topic',p)?'':'none'});
 $('.hero').style.display=q?'none':'';
 if(q.length>2){topics.filter(t=>t.style.display!=='none').slice(0,25).forEach(t=>{const w=document.createTreeWalker(t,NodeFilter.SHOW_TEXT);const hits=[];while(w.nextNode()){const n=w.currentNode;const i=n.nodeValue.toLowerCase().indexOf(q);if(i>=0&&n.parentElement.tagName!=='SCRIPT')hits.push([n,i])}hits.slice(0,3).forEach(([n,i])=>{const r=document.createRange();r.setStart(n,i);r.setEnd(n,i+q.length);const m=document.createElement('mark');m.className='hit';r.surroundContents(m)})})}
});
document.addEventListener('keydown',e=>{if(e.key==='/'&&document.activeElement.tagName!=='INPUT'){e.preventDefault();$('#q').focus()}});
// highlight current section in the contents
const links=new Map($$('aside.toc .navitem').map(a=>[a.getAttribute('href').slice(1),a]));
const io=new IntersectionObserver(es=>es.forEach(en=>{if(en.isIntersecting){links.forEach(l=>l.classList.remove('on'));const l=links.get(en.target.id);if(l){l.classList.add('on');l.scrollIntoView({block:'nearest'})}}}),{rootMargin:'-20% 0px -70% 0px'});
topics.forEach(t=>io.observe(t));
`;

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>RMT User Manual — MarsLab</title><meta name="description" content="Complete user manual for MarsLab Renewal Management Tool, with screenshots and videos.">
<link rel="icon" href="logo.svg"><link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>${css}</style></head><body>
<header class="bar"><button class="btn" id="menu">☰ Contents</button><b>RMT User Manual</b><span class="sp"></span><input id="q" type="search" placeholder="Search the manual…  ( / )" aria-label="Search"><button class="btn" id="theme">Light / Dark</button><button class="btn pri" id="print">Print / Save as PDF</button></header>
<div class="layout"><aside class="toc">${nav}</aside><main>${body}<p style="color:var(--mut);font-size:13px;margin-top:60px">MarsLab Renewal Management Tool · User Manual · generated ${new Date().toLocaleDateString('en-IN')}</p></main></div>
<script>${js}</script></body></html>`;

fs.writeFileSync(`${OUT}/index.html`, html);
if (fs.existsSync('public/Marslab_RLogo_Alpha_BG.svg')) fs.copyFileSync('public/Marslab_RLogo_Alpha_BG.svg', `${OUT}/logo.svg`);
console.log(`Wrote ${OUT}/index.html (${Math.round(html.length / 1024)} KB), ${vids.length} videos linked.`);
