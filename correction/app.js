'use strict';
{
const $=id=>document.getElementById(id), NS='http://www.w3.org/2000/svg';
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const clone=o=>JSON.parse(JSON.stringify(o)), fr=n=>String(+n.toFixed(2)).replace('.',',');
const el=(n,a={},...k)=>{const e=document.createElementNS(NS,n);for(const i in a)if(a[i]!=null)e.setAttribute(i,a[i]);e.append(...k);return e};
const H=(n,p={},...k)=>{const e=Object.assign(document.createElement(n),p);e.append(...k);return e};
const FONT={main:"'Patrick Hand',cursive",sans:'Helvetica,Arial,Arimo,sans-serif',serif:"'Times New Roman',Times,Tinos,serif",mono:"'Courier New',Courier,Cousine,monospace"};
const S={srcs:[],imgs:{},pages:[],anns:[],tool:'sel',color:'#cf1f2b',sw:1.8,z:1,fit:true,sel:null,arm:null,undo:[],redo:[],dirty:false,sample:false};
let tipT;const tip=(m,ms=4200)=>{$('tip').textContent=m;$('tip').hidden=false;clearTimeout(tipT);if(ms)tipT=setTimeout(()=>$('tip').hidden=true,ms)};
const ask=(m,y='Continuer')=>new Promise(r=>{$('ask-m').textContent=m;$('ask-y').textContent=y;const d=$('d-ask');d.returnValue='no';d.onclose=()=>r(d.returnValue==='yes');d.showModal()});

/* ---- stockage local ---- */
const idb=new Promise(r=>{try{const q=indexedDB.open('correction-copies',1);q.onupgradeneeded=()=>{q.result.createObjectStore('lib');q.result.createObjectStore('work')};q.onsuccess=()=>r(q.result);q.onerror=()=>r(null)}catch{r(null)}});
const idbDo=async(st,mode,f)=>{const d=await idb;if(!d)return null;return new Promise(r=>{try{const q=f(d.transaction(st,mode).objectStore(st));q.onsuccess=()=>r(q.result);q.onerror=()=>r(null)}catch{r(null)}})};

/* ---- rendu de texte + LaTeX ---- */
const cache=new Map(), RS=4;
const mathReady=async()=>{for(let i=0;i<150&&!window.MathJax?.tex2svgPromise;i++)await new Promise(r=>setTimeout(r,100));return !!window.MathJax?.tex2svgPromise};
async function mathTok(tex,size,color){
  if(!await mathReady())return null;
  const s=(await MathJax.tex2svgPromise(tex,{display:false})).querySelector('svg'),v=s.viewBox.baseVal,k=size/1000;
  const w=v.width*k,h=v.height*k,asc=-v.y*k;
  s.setAttribute('width',w*RS);s.setAttribute('height',h*RS);s.setAttribute('color',color);s.removeAttribute('style');
  const im=new Image();im.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(s));
  await im.decode();return{im,w,h,asc,desc:h-asc};
}
function renderText(a){
  const key=JSON.stringify([a.text,a.size,a.color,a.font,a.bold,a.italic,a.wrap,a.box]);
  if(!cache.has(key)){const p=renderText0(a);cache.set(key,p);p.catch(()=>cache.delete(key))}
  return cache.get(key);
}
async function renderText0(a){
  const f=`${a.italic?'italic ':''}${a.bold?'bold ':''}${a.size}px ${FONT[a.font]||FONT.main}`;
  if(a.font==='main')await Promise.race([document.fonts.load(f,a.text).catch(()=>0),new Promise(r=>setTimeout(r,3000))]);
  const m=document.createElement('canvas').getContext('2d');m.font=f;
  const lines=[];
  for(const raw of a.text.split('\n')){
    let ln=[],w=0;const flush=()=>{lines.push(ln);ln=[];w=0};
    for(const part of raw.split(/(\$[^$]+\$)/)){
      if(!part)continue;
      let toks;
      if(/^\$[^$]+\$$/.test(part)){const t=await mathTok(part.slice(1,-1),a.size*(a.font==='main'?.95:1),a.color);toks=[t||{s:part,w:m.measureText(part).width}]}
      else toks=part.split(/(?<= )/).map(s=>({s,w:m.measureText(s).width}));
      for(const t of toks){const tw=t.s?m.measureText(t.s.trimEnd()).width:t.w;if(a.wrap&&w&&w+tw>a.wrap)flush();t.x=w;w+=t.w;ln.push(t)}
    }
    flush();
  }
  const pad=a.box?a.size*.45:0;let y=pad,W=4;
  for(const l of lines){l.asc=a.size*.95;l.desc=a.size*.27;for(const t of l){if(t.im){l.asc=Math.max(l.asc,t.asc+a.size*.12);l.desc=Math.max(l.desc,t.desc+a.size*.12)}W=Math.max(W,t.x+t.w)}l.y=y+l.asc;y+=l.asc+l.desc}
  const w=W+pad*2+(a.italic?a.size*.15:0),h=y+pad,c=document.createElement('canvas');
  const k=Math.min(RS,6000/Math.max(w,h));c.width=Math.ceil(w*k);c.height=Math.ceil(h*k);
  const g=c.getContext('2d');g.scale(k,k);
  if(a.box){g.fillStyle='#fff';g.fillRect(0,0,w,h);g.strokeStyle=a.color;g.lineWidth=.9;g.strokeRect(.5,.5,w-1,h-1)}
  g.font=f;g.fillStyle=a.color;g.textBaseline='alphabetic';
  for(const l of lines)for(const t of l)t.im?g.drawImage(t.im,pad+t.x,l.y-t.asc,t.w,t.h):g.fillText(t.s,pad+t.x,l.y);
  return{c,w,h,asc:lines[0].y,url:c.toDataURL('image/png')};
}

/* ---- documents ---- */
pdfjsLib.GlobalWorkerOptions.workerSrc='lib/pdf.worker.min.js';
const openPdf=b=>pdfjsLib.getDocument({data:b.slice(),isEvalSupported:false,verbosity:0}).promise;
async function toPdfBytes(files){ // PDF tel quel ; photos -> pages
  const one=files.length===1&&(files[0].type==='application/pdf'||/\.pdf$/i.test(files[0].name));
  if(one)return new Uint8Array(await files[0].arrayBuffer());
  const out=await PDFLib.PDFDocument.create();
  for(const f of files){
    if(f.type==='application/pdf'||/\.pdf$/i.test(f.name)){const d=await PDFLib.PDFDocument.load(await f.arrayBuffer());(await out.copyPages(d,d.getPageIndices())).forEach(p=>out.addPage(p));continue}
    const u=URL.createObjectURL(f),im=new Image();im.src=u;
    try{await im.decode()}catch{throw Error(`« ${f.name} » est dans un format d'image que ce navigateur ne lit pas. Convertissez-la en JPG.`)}
    const k=Math.min(1,2400/Math.max(im.naturalWidth,im.naturalHeight)),c=document.createElement('canvas');c.width=im.naturalWidth*k;c.height=im.naturalHeight*k;
    const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(im,0,0,c.width,c.height);URL.revokeObjectURL(u);
    const j=await out.embedJpg(await (await new Promise(r=>c.toBlob(r,'image/jpeg',.86))).arrayBuffer());
    const q=595/Math.min(c.width,c.height);out.addPage([c.width*q,c.height*q]).drawImage(j,{x:0,y:0,width:c.width*q,height:c.height*q});
  }
  return out.save();
}
async function addSrc(bytes){
  const doc=await openPdf(bytes),i=S.srcs.length;S.srcs.push({bytes,doc});const ps=[];
  for(let n=1;n<=doc.numPages;n++){const v=(await doc.getPage(n)).getViewport({scale:1});ps.push({id:uid(),src:i,n,rot:0,mr:0,W:v.width,H:v.height})}
  return ps;
}
const vpOf=async(p,scale=1)=>{const pg=await S.srcs[p.src].doc.getPage(p.n);return{pg,vp:pg.getViewport({scale,rotation:(pg.rotate+p.rot)%360})}};
async function openFiles(files){
  if(!files.length)return;
  if(S.dirty&&!await ask('Une correction est en cours et n\'a pas été téléchargée. Ouvrir une autre copie la remplacera.','Remplacer'))return;
  tip('Ouverture…',0);
  try{const b=await toPdfBytes([...files]);const old=S.srcs;S.srcs=[];let ps;try{ps=await addSrc(b)}catch(e){S.srcs=old;throw e}
    Object.assign(S,{pages:ps,anns:[],imgs:{},undo:[],redo:[],sel:null,dirty:false,sample:false,fit:true});$('nom').value=files[0].name.replace(/\.[^.]+$/,'')+' corrigé';build();$('desk').scrollTop=0;persist();tip('Copie ouverte. Elle reste dans votre navigateur.');
  }catch(e){tip(e.name==='PasswordException'?'Ce PDF est protégé par un mot de passe : enregistrez-en une version sans protection.':e.name==='InvalidPDFException'?'Ce fichier n\'est pas un PDF lisible.':e.message,8000)}
}

/* ---- historique ---- */
const snap=()=>JSON.stringify({pages:S.pages,anns:S.anns});
function push(){S.undo.push(snap());if(S.undo.length>80)S.undo.shift();S.redo=[];changed()}
let perT;function changed(){S.dirty=true;S.sample=false;$('undo').disabled=!S.undo.length;$('redo').disabled=!S.redo.length;clearTimeout(perT);perT=setTimeout(persist,900)}
async function persist(){if(S.sample||!S.srcs.length)return;await idbDo('work','readwrite',s=>s.put({srcs:S.srcs.map(x=>x.bytes),imgs:Object.fromEntries(Object.entries(S.imgs).map(([k,v])=>[k,{bytes:v.bytes,w:v.w,h:v.h}])),pages:S.pages,anns:S.anns,nom:$('nom').value,dirty:S.dirty},'cur'))}
function hist(a,b){if(!S[a].length)return;S[b].push(snap());Object.assign(S,JSON.parse(S[a].pop()));S.sel=null;changed();build()}
$('undo').onclick=()=>hist('undo','redo');$('redo').onclick=()=>hist('redo','undo');

/* ---- géométrie ---- */
function bbox(a){
  if(a.pts2){const xs=a.pts2.map(p=>p[0]),ys=a.pts2.map(p=>p[1]),m=a.sw/2+2,x=Math.min(...xs)-m,y=Math.min(...ys)-m;return{x,y,w:Math.max(...xs)+m-x,h:Math.max(...ys)+m-y}}
  return{x:a.x,y:a.y,w:a.w||10,h:a.h||10};
}
function move(a,dx,dy){if(a.pts2)a.pts2=a.pts2.map(([x,y])=>[x+dx,y+dy]);else{a.x+=dx;a.y+=dy}}
const r1=n=>+n.toFixed(2);
function pathOf(a){
  const p=a.pts2;
  if(a.type==='arrow'){const[[x,y],[X,Y]]=p,t=Math.atan2(Y-y,X-x),L=6+a.sw*3,q=s=>`${r1(X-L*Math.cos(t+s))} ${r1(Y-L*Math.sin(t+s))}`;return`M${r1(x)} ${r1(y)}L${r1(X)} ${r1(Y)}M${q(.5)}L${r1(X)} ${r1(Y)}L${q(-.5)}`}
  if(a.type==='oval'){const rx=a.w/2,ry=a.h/2,k=.5523,x=a.x,y=a.y,c=x+rx,d=y+ry;return`M${r1(x)} ${r1(d)}C${r1(x)} ${r1(d-ry*k)} ${r1(c-rx*k)} ${r1(y)} ${r1(c)} ${r1(y)}C${r1(c+rx*k)} ${r1(y)} ${r1(x+a.w)} ${r1(d-ry*k)} ${r1(x+a.w)} ${r1(d)}C${r1(x+a.w)} ${r1(d+ry*k)} ${r1(c+rx*k)} ${r1(y+a.h)} ${r1(c)} ${r1(y+a.h)}C${r1(c-rx*k)} ${r1(y+a.h)} ${r1(x)} ${r1(d+ry*k)} ${r1(x)} ${r1(d)}Z`}
  if(a.type==='rect'||a.type==='cover')return rectP(a);
  if(p.length<3){const q=p[1]||[p[0][0]+.1,p[0][1]];return`M${r1(p[0][0])} ${r1(p[0][1])}L${r1(q[0])} ${r1(q[1])}`}
  let d=`M${r1(p[0][0])} ${r1(p[0][1])}`;for(let i=1;i<p.length-1;i++)d+=`Q${r1(p[i][0])} ${r1(p[i][1])} ${r1((p[i][0]+p[i+1][0])/2)} ${r1((p[i][1]+p[i+1][1])/2)}`;
  return d+`L${r1(p.at(-1)[0])} ${r1(p.at(-1)[1])}`;
}
const rectP=a=>`M${r1(a.x)} ${r1(a.y)}L${r1(a.x+a.w)} ${r1(a.y)}L${r1(a.x+a.w)} ${r1(a.y+a.h)}L${r1(a.x)} ${r1(a.y+a.h)}Z`;

/* ---- affichage ---- */
const dom={};let io;
const btn=(t,f,title)=>H('button',{type:'button',textContent:t,onclick:f,title:title||''});
function build(){
  const D=$('desk'),st=D.scrollTop,sl=D.scrollLeft;io?.disconnect();for(const k in dom)delete dom[k];D.textContent='';
  if(S.fit){const w=Math.max(...S.pages.map(p=>p.W+p.mr),1);S.z=Math.max(.25,Math.min(1.7,(D.clientWidth-40)/w))}
  $('zf').textContent=Math.round(S.z*100)+' %';
  io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting)paint(e.target.dataset.id)}),{root:D,rootMargin:'600px'});
  S.pages.forEach((p,i)=>{
    const cv=H('canvas'),svg=el('svg',{viewBox:`0 0 ${p.W+p.mr} ${p.H}`}),cov=el('g'),sg=el('g'),an=el('g'),ui=el('g');svg.append(cov,sg,an,ui);
    const sh=H('div',{className:'sheet'},cv,svg);sh.style.cssText=`width:${(p.W+p.mr)*S.z}px;height:${p.H*S.z}px`;
    const bar=H('div',{className:'ph'},H('b',{textContent:`Page ${i+1} sur ${S.pages.length}`}),
      btn(p.mr?'Retirer la marge':'Ajouter une marge',()=>{push();p.mr=p.mr?0:200;S.fit=true;build()},'Élargit la feuille à droite pour y placer du cours'),
      btn('Tourner',()=>rotate(p),'Tourner de 90°'),btn('Page blanche',()=>{push();S.pages.splice(i+1,0,{id:uid(),src:-1,n:0,rot:0,mr:0,W:595.28,H:841.89});build()},'Insérer une page blanche après'));
    if(i)bar.append(btn('Monter',()=>{push();S.pages.splice(i-1,0,S.pages.splice(i,1)[0]);build()}));
    if(S.pages.length>1)bar.append(btn('Supprimer',()=>{push();S.pages.splice(i,1);S.anns=S.anns.filter(a=>a.p!==p.id);build();tip('Page supprimée. Annuler la remet.')}));
    const w=H('section',{className:'pg'},bar,sh);w.dataset.id=p.id;bar.style.maxWidth=sh.style.width;
    dom[p.id]={p,cv,svg,cov,sg,an,ui,sh,w};bind(dom[p.id]);D.append(w);io.observe(w);draw(p.id);
  });
  D.scrollTop=st;D.scrollLeft=sl;mode();total();$('undo').disabled=!S.undo.length;$('redo').disabled=!S.redo.length;
}
async function paint(id){
  const d=dom[id];if(!d||d.done)return;d.done=true;const p=d.p;
  if(p.src>=0)try{
    const k=S.z*Math.min(2.5,devicePixelRatio||1),{pg,vp}=await vpOf(p,k);
    d.cv.width=vp.width;d.cv.height=vp.height;d.cv.style.width=p.W*S.z+'px';d.cv.style.height=p.H*S.z+'px';
    await pg.render({canvasContext:d.cv.getContext('2d',{willReadFrequently:true}),viewport:vp}).promise;d.k=k;d.ready=true;
    if(S.tool==='edit')segUi(d);
  }catch(e){d.done=false;console.warn(e)}
}
async function draw(id){
  const d=dom[id];if(!d)return;const tk=d.tk=(d.tk||0)+1,list=S.anns.filter(a=>a.p===id),C=[],A=[];
  for(const a of list){
    const g=el('g',{class:'an'+(['text','img','edit'].includes(a.type)?' mv':''),'data-id':a.id});
    if(a.type==='edit')C.push(el('path',{d:rectP(a.cover),fill:a.bg}));
    if(a.type==='text'||a.type==='edit'){
      if(a.text){const r=await renderText(a);a.w=r.w;a.h=r.h;if(d.tk!==tk)return;g.append(el('image',{href:r.url,x:a.x,y:a.y,width:r.w,height:r.h,preserveAspectRatio:'none'}))}
      else{a.x=a.cover.x;a.y=a.cover.y;a.w=a.cover.w;a.h=a.cover.h}
      g.append(el('rect',{x:a.x,y:a.y,width:a.w,height:a.h,fill:'transparent'}));
    }else if(a.type==='img'){const im=S.imgs[a.key];if(im)g.append(el('image',{href:im.url,x:a.x,y:a.y,width:a.w,height:a.h,preserveAspectRatio:'none'}))}
    else if(a.type==='cover')g.append(el('path',{d:pathOf(a),fill:'#fff'}));
    else{const P=pathOf(a),hl=a.type==='hl';g.append(el('path',{d:P,fill:'none',stroke:a.color,'stroke-width':a.sw,'stroke-linecap':'round','stroke-linejoin':'round',opacity:hl?.4:null,style:hl?'mix-blend-mode:multiply':null}),el('path',{d:P,fill:'none',stroke:'transparent','stroke-width':Math.max(12,a.sw)}))}
    A.push(g);
  }
  if(d.tk!==tk)return;d.cov.replaceChildren(...C);d.an.replaceChildren(...A);selUi(d);
}
function selUi(d){
  d.sh.querySelector('.ctx')?.remove();d.ui.textContent='';
  const a=S.anns.find(x=>x.id===S.sel);if(!a||a.p!==d.p.id)return;const b=bbox(a),u=1/S.z;
  d.ui.append(el('rect',{x:b.x-3*u,y:b.y-3*u,width:b.w+6*u,height:b.h+6*u,fill:'none',stroke:'#2742b0','stroke-width':1.5*u,'stroke-dasharray':`${5*u} ${3*u}`,'pointer-events':'none'}));
  if(!a.pts2&&a.type!=='edit'){const h=el('circle',{cx:b.x+b.w+3*u,cy:b.y+b.h+3*u,r:8*u,fill:'#2742b0',stroke:'#fff','stroke-width':2*u,style:'cursor:nwse-resize;touch-action:none'});h.dataset.h=1;d.ui.append(h)}
  const c=H('div',{className:'ctx'});
  if(a.type==='text'||a.type==='edit')c.append(btn('Modifier',()=>editAnn(a)));
  if(a.type!=='edit')c.append(btn('Dupliquer',()=>{push();const n={...clone(a),id:uid()};move(n,12,12);S.anns.push(n);S.sel=n.id;draw(a.p);total()}));
  c.append(btn('Supprimer',()=>del(a)));d.sh.append(c);
  const top=b.y*S.z-8,W=(d.p.W+d.p.mr)*S.z;c.style.top=(top<44?(b.y+b.h)*S.z+56:top)+'px';c.style.left=Math.max(0,Math.min(b.x*S.z,W-c.offsetWidth))+'px';
}
function del(a){push();S.anns=S.anns.filter(x=>x.id!==a.id);if(S.sel===a.id)S.sel=null;draw(a.p);total()}
function select(id){const o=S.anns.find(a=>a.id===S.sel);S.sel=id;const n=S.anns.find(a=>a.id===id);if(o&&dom[o.p])selUi(dom[o.p]);if(n&&dom[n.p])selUi(dom[n.p])}
function rotate(p){
  if(p.mr)return tip('Retirez d\'abord la marge de cette page pour la tourner.');
  push();const Hh=p.H,f=([x,y])=>[Hh-y,x];
  if(S.anns.some(a=>a.p===p.id&&a.type==='edit'))tip('Les textes modifiés de cette page ont été retirés : refaites-les après la rotation.');
  S.anns=S.anns.filter(a=>a.p!==p.id||a.type!=='edit');
  for(const a of S.anns)if(a.p===p.id){if(a.pts2)a.pts2=a.pts2.map(f);else{const[cx,cy]=f([a.x+a.w/2,a.y+a.h/2]);if(['rect','oval','cover'].includes(a.type))[a.w,a.h]=[a.h,a.w];a.x=cx-a.w/2;a.y=cy-a.h/2}}
  p.rot=(p.rot+90)%360;[p.W,p.H]=[p.H,p.W];build();
}

/* ---- outils ---- */
const I={sel:'<path d="m5 3 14 8-6 2-2 6z"/>',edit:'<path d="M4 6h10M4 11h7M4 16h5M13 20l1-4 6-6 3 3-6 6z"/>',txt:'<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',pen:'<path d="m4 20 1-5L16 4l4 4L9 19z"/>',hl:'<path d="m9 11 6 6M6 14l9-10 6 6-10 9H6zM3 21h8"/>',arrow:'<path d="M4 20 20 4M10 4h10v10"/>',oval:'<ellipse cx="12" cy="12" rx="9" ry="6"/>',rect:'<rect x="4" y="6" width="16" height="12"/>',cover:'<path d="M4 15 13 6l6 6-8 8H7zM11 20h9"/>',gom:'<path d="M6 7h12M10 7V4h4v3M7 7l1 13h8l1-13"/>'};
const TOOLS=[['sel','Déplacer'],['edit','Modifier le texte'],['txt','Écrire'],['pen','Stylo'],['hl','Surligner'],['arrow','Flèche'],['oval','Entourer'],['rect','Cadre'],['cover','Effacer en blanc'],['gom','Supprimer une annotation']];
const HELP={edit:'Cliquez sur un texte encadré pour le réécrire. Faites glisser un texte déjà modifié pour le déplacer.',txt:'Cliquez sur la copie à l\'endroit où écrire.',cover:'Tracez un rectangle sur ce qu\'il faut masquer.',gom:'Cliquez sur l\'annotation à retirer.'};
for(const[k,n]of TOOLS){const b=H('button',{id:'t-'+k,title:n});b.setAttribute('aria-label',n);b.innerHTML=`<svg viewBox="0 0 24 24">${I[k]}</svg>`;if(['sel','edit','txt','pen'].includes(k))b.append(H('span',{className:'t',textContent:n}));b.onclick=()=>setTool(k);$('tl').append(b)}
for(const c of['#cf1f2b','#1f3fbf','#0d7a43','#1c1c1c','#ffd400']){const b=H('button',{title:'Couleur'});b.setAttribute('aria-label','Couleur '+({'#cf1f2b':'rouge','#1f3fbf':'bleue','#0d7a43':'verte','#1c1c1c':'noire','#ffd400':'jaune'}[c]));b.dataset.c=c;const i=H('i');i.style.background=c;b.append(i);b.onclick=()=>{S.color=c;const a=S.anns.find(x=>x.id===S.sel);if(a?.color){push();a.color=c;draw(a.p)}mode()};$('cols').append(b)}
$('sw').onchange=e=>{S.sw=+e.target.value;const a=S.anns.find(x=>x.id===S.sel);if(a?.sw){push();a.sw=S.sw*(a.type==='hl'?7:1);draw(a.p)}};
function setTool(t){S.tool=t;S.arm=null;select(null);mode();for(const k in dom){dom[k].ui.textContent=dom[k].sg.textContent='';if(t==='edit'&&dom[k].ready)segUi(dom[k])}if(HELP[t])tip(HELP[t]);else $('tip').hidden=true;if(t==='edit')checkText()}
function mode(){for(const[k]of TOOLS)$('t-'+k).setAttribute('aria-pressed',!S.arm&&S.tool===k);document.querySelectorAll('#cols button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.c===S.color));$('desk').className=S.arm||!['sel','edit','gom'].includes(S.tool)?'draw':S.tool==='sel'?'sel-m':S.tool==='gom'?'gom':'ed';document.querySelectorAll('.on').forEach(x=>x.classList.remove('on'));if(S.arm?.el?.isConnected)S.arm.el.classList.add('on')}
function arm(make,e){setTool('sel');S.arm={make,el:e};mode();tip('Cliquez sur la copie pour placer l\'annotation.');if(innerWidth<=820)libShow(false)}

function bind(d){
  const svg=d.svg,pid=d.p.id,pt=e=>{const r=svg.getBoundingClientRect();return[(e.clientX-r.left)/S.z,(e.clientY-r.top)/S.z]};
  let act=null;
  svg.onpointerdown=e=>{
    if(e.button)return;const[x,y]=pt(e),g=e.target.closest('.an'),a=g&&S.anns.find(q=>q.id===g.dataset.id);
    const T=S.tool,grab=a&&['text','img','edit'].includes(a.type);
    if(grab&&(S.arm||T==='txt'||T==='edit')){e.preventDefault();act={k:'mv',a,o:clone(a),x,y,tap:S.arm?()=>place(pid,x,y):a.type==='img'?null:()=>editAnn(a)};try{svg.setPointerCapture(e.pointerId)}catch{}return}
    if(S.arm){e.preventDefault();place(pid,x,y);return}
    if(T==='txt'){e.preventDefault();textDlg({h:'Écrire sur la copie',a:{text:'',size:17,font:'main',color:S.color,wrap:Math.round(Math.max(80,d.p.W+d.p.mr-x-15))}},v=>{push();const n={...v,id:uid(),p:pid,type:'text',x,y:y-v.size*.6};S.anns.push(n);setTool('sel');S.sel=n.id;draw(pid)});return}
    if(T==='edit')return;
    if(T==='gom'){if(a)del(a);act={k:'gom'};return}
    if(T==='sel'){
      if(e.target.dataset.h){const s=S.anns.find(q=>q.id===S.sel);act={k:'rs',a:s,o:clone(s),x,y}}
      else if(a){if(S.sel!==a.id)select(a.id);act={k:'mv',a,o:clone(a),x,y}}
      else{select(null);return}
    }else{
      e.preventDefault();const n={id:uid(),p:pid,type:T,color:S.color,sw:T==='hl'?S.sw*7:S.sw};
      if(T==='hl'&&S.color==='#cf1f2b')n.color='#ffd400';
      if(['pen','hl','arrow'].includes(T))n.pts2=T==='arrow'?[[x,y],[x,y]]:[[x,y]];else Object.assign(n,{x,y,w:0,h:0});
      act={k:'dr',a:n,x,y,live:el('path',T==='cover'?{fill:'#fff',stroke:'#999','stroke-width':.5}:{fill:'none',stroke:n.color,'stroke-width':n.sw,'stroke-linecap':'round','stroke-linejoin':'round',opacity:T==='hl'?.4:1})};d.ui.append(act.live);
    }
    try{svg.setPointerCapture(e.pointerId)}catch{}
  };
  svg.onpointermove=e=>{
    if(!act)return;const[x,y]=pt(e),dx=x-act.x,dy=y-act.y,a=act.a;
    if(act.k==='gom'){const g=document.elementFromPoint(e.clientX,e.clientY)?.closest?.('.an'),q=g&&S.anns.find(z=>z.id===g.dataset.id);if(q)del(q);return}
    if(act.k==='dr'){
      if(a.type==='arrow')a.pts2[1]=[x,y];
      else if(a.pts2){for(const q of e.getCoalescedEvents?.().length?e.getCoalescedEvents():[e]){const p=pt(q),l=a.pts2.at(-1);if(Math.hypot(p[0]-l[0],p[1]-l[1])>.7)a.pts2.push(p)}}
      else Object.assign(a,{x:Math.min(x,act.x),y:Math.min(y,act.y),w:Math.abs(dx),h:Math.abs(dy)});
      act.live.setAttribute('d',pathOf(a));return;
    }
    if(!act.on){if(Math.hypot(dx,dy)*S.z<3)return;act.on=true;push()}
    if(act.k==='mv'){Object.assign(a,clone(act.o));move(a,dx,dy);draw(pid)}
    else if(a.type==='text'){const k=Math.max(.2,(act.o.w+dx)/act.o.w);a.size=r1(Math.min(90,Math.max(4,act.o.size*k)));if(a.wrap)a.wrap=act.o.wrap*a.size/act.o.size;draw(pid)}
    else if(a.type==='img'){a.w=Math.max(15,act.o.w+dx);a.h=act.o.h*a.w/act.o.w;draw(pid)}
    else{a.w=Math.max(5,act.o.w+dx);a.h=Math.max(5,act.o.h+dy);draw(pid)}
  };
  svg.onpointerup=svg.onpointercancel=()=>{
    if(!act)return;const q=act;act=null;
    if(q.tap&&!q.on)return q.tap();if(q.k==='mv'&&q.on&&S.tool==='edit')segUi(d);
    if(q.k==='dr'){q.live.remove();const a=q.a;if(a.type==='arrow'&&Math.hypot(a.pts2[1][0]-a.pts2[0][0],a.pts2[1][1]-a.pts2[0][1])<4||!a.pts2&&(a.w<3||a.h<3))return;push();S.anns.push(a);draw(pid)}
  };
  svg.ondblclick=e=>{const g=e.target.closest('.an'),a=g&&S.anns.find(q=>q.id===g.dataset.id);if(a&&S.tool==='sel'&&(a.type==='text'||a.type==='edit'))editAnn(a)};
}
async function place(pid,x,y){
  const m=S.arm;if(!m)return;const n=await m.make(dom[pid].p);if(!n||!dom[pid])return;push();
  const P=dom[pid].p;if(n.type==='text'){const r=await renderText(n);n.w=r.w;n.h=r.h;y-=n.h/2}
  Object.assign(n,{id:uid(),p:pid,x:Math.max(2,Math.min(x,P.W+P.mr-n.w-2)),y:Math.max(2,y)});S.anns.push(n);
  if(!m.keep&&!m.el?.dataset.keep){S.arm=null;S.sel=n.id;mode();$('tip').hidden=true}draw(pid);total();
}
function editAnn(a){
  if(a.type==='edit')return textDlg({h:'Modifier le texte du PDF',a,edit:true},v=>{push();applyEdit(a,v)});
  textDlg({h:'Modifier l\'annotation',a},v=>{push();Object.assign(a,v);if(a.pts!=null){const n=parseFloat(a.text.replace(',','.'));a.pts=isFinite(n)?n:undefined}draw(a.p);total()});
}

/* ---- dialogue texte ---- */
function textDlg(o,ok){
  const d=$('d-text'),a=o.a;$('dt-h').textContent=o.h;$('dt-meta').hidden=!o.meta;$('dt-nom').value=o.meta?.name||'';$('dt-cat').value=o.meta?.cat||'';
  const noText=!!o.noText;for(const i of['dt-l','pv'])$(i).hidden=noText;$('dt-s').closest('.row').hidden=$('dt-b').closest('.row').hidden=noText;
  $('dt-v').value=a.text||'';$('dt-s').value=a.size||17;$('dt-f').value=a.font||'main';$('dt-c').value=a.color||S.color;$('dt-w').value=a.wrap?Math.round(a.wrap):'';$('dt-b').checked=!!a.bold;$('dt-x').checked=!!a.box;
  $('dt-wl').hidden=$('dt-xl').hidden=!!o.edit;$('dt-del').hidden=$('dt-al').hidden=!o.edit;$('dt-a').value=a.align||'left';
  const val=()=>({text:$('dt-v').value.replace(/\s+$/,''),size:Math.max(4,Math.min(90,+$('dt-s').value||17)),font:$('dt-f').value,color:$('dt-c').value,bold:$('dt-b').checked,italic:!!a.italic,...(o.edit?{align:$('dt-a').value}:{wrap:+$('dt-w').value||0,box:$('dt-x').checked})});
  let n=0,t;const pv=()=>{clearTimeout(t);t=setTimeout(async()=>{const k=++n,v=val();if(!v.text){$('pv').textContent='L\'aperçu s\'affiche ici.';$('pv').style.color='#666';return}try{const r=await renderText(v);if(k===n){const im=new Image(r.w*1.3,r.h*1.3);im.alt='Aperçu';im.src=r.url;$('pv').replaceChildren(im)}}catch{}},150)};
  d.oninput=pv;pv();
  const done=v=>{d.close('ok');ok(v,{name:$('dt-nom').value.trim(),cat:$('dt-cat').value.trim()})};
  $('dt-ok').onclick=()=>{const v=val();if(!noText&&!v.text&&!o.edit){$('dt-v').focus();return}done(v)};
  $('dt-del').onclick=()=>done({...val(),text:''});
  $('dt-v').onkeydown=e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();$('dt-ok').click()}};
  d.showModal();(noText?$('dt-nom'):$('dt-v')).focus();
}

/* ---- modification du texte existant ---- */
const MATH=/CM(MI|SY|EX|BSY|MIB)|MSAM|MSBM|Math|Symbol|esint|stmary|rsfs|eufm/i;
async function segs(d){
  if(d.segs)return d.segs;const{pg,vp}=await vpOf(d.p),tc=await pg.getTextContent(),out=[];let l=null;
  for(const it of tc.items){
    if(!it.str)continue;const t=pdfjsLib.Util.transform(vp.transform,it.transform),size=Math.hypot(t[2],t[3]);
    if(Math.abs(Math.atan2(t[1],t[0]))>.02||size<2){l=null;continue}
    const x=t[4],base=t[5],w=it.width;let fn='';try{fn=pg.commonObjs.has(it.fontName)?pg.commonObjs.get(it.fontName).name||'':''}catch{}
    const fam=tc.styles[it.fontName]?.fontFamily||'',math=MATH.test(fn),blank=!it.str.trim();
    if(blank&&w>size*.85){l=null;continue}
    const gap=l?x-(l.x+l.w):0,j=l&&Math.abs(l.base-base)<1.2&&gap<size*.9&&gap>-size*.4&&(blank||!math&&!l.math&&size/l.size>.85&&size/l.size<1.18);
    if(j){if(gap>l.size*.15&&!/\s$/.test(l.str)&&!blank)l.str+=' ';l.str+=it.str;l.w=Math.max(l.w,x+w-l.x);continue}
    if(blank)continue;
    l={x,base,w,size,str:it.str,math,bold:/bold|black|CMBX|SFBX|heavy|demi/i.test(fn),italic:/ital|obli|CMTI|SFTI/i.test(fn),font:/Courier|Mono|CMTT|Consol/i.test(fn)||!fn&&fam==='monospace'?'mono':/Arial|Helvet|Sans|Calibri|Verdana|CMSS/i.test(fn)?'sans':/Times|Serif|Roman|^(\w+\+)?(CM|SFR|LMR)|Georgia|Garamond|Cambria/i.test(fn)||fam==='serif'?'serif':'sans'};out.push(l);
  }
  for(const s of out){s.str=s.str.trimEnd();const mid=o=>o.x+o.w/2;const cm=out.filter(o=>o!==s&&Math.abs(mid(o)-mid(s))<1.5&&Math.abs(o.x-s.x)>2&&Math.abs(o.base-s.base)>2).length,lm=out.filter(o=>o!==s&&Math.abs(o.x-s.x)<1&&Math.abs(mid(o)-mid(s))>1.5).length;s.align=cm&&cm>=lm?'center':'left';s.avail=d.p.W-8-s.x;for(const o of out)if(o!==s&&Math.abs(o.base-s.base)<s.size*.6&&o.x>=s.x+s.w-2)s.avail=Math.min(s.avail,o.x-s.x-2);s.avail=Math.max(s.avail,s.w)}
  return d.segs=out;
}
async function segUi(d){
  if(d.p.src<0)return;const L=await segs(d);if(S.tool!=='edit')return;d.sg.textContent='';
  const used=S.anns.filter(a=>a.p===d.p.id&&a.type==='edit');
  for(const s of L){const u=used.find(a=>Math.abs(a.seg[0]-s.x)<.5&&Math.abs(a.seg[1]-s.base)<.5);
    if(u)continue;const r=el('rect',{class:'seg',x:s.x-1,y:s.base-s.size*.9,width:s.w+2,height:s.size*1.15});r.append(el('title',{},'Modifier : '+s.str));
    r.onclick=()=>startEdit(d,s);d.sg.append(r)}
}
async function checkText(){let n=0,any=false;for(const k in dom)if(dom[k].p.src>=0){any=true;n+=(await segs(dom[k])).length;if(n)break}if(any&&!n)tip('Cette copie est une photo ou un scan : il n\'y a pas de texte à modifier. Masquez avec « Effacer en blanc », puis écrivez par-dessus.',9000)}
function sample(d,s){
  const k=d.k,x=Math.max(0,Math.floor((s.x-1)*k)),y=Math.max(0,Math.floor((s.base-s.size*.85)*k)),w=Math.max(1,Math.min(d.cv.width-x,Math.ceil((s.w+2)*k))),h=Math.max(1,Math.min(d.cv.height-y,Math.ceil(s.size*1.05*k)));
  const D=d.cv.getContext('2d').getImageData(x,y,w,h).data,m=new Map();for(let i=0;i<D.length;i+=4){const c=D[i]<<16|D[i+1]<<8|D[i+2];m.set(c,(m.get(c)||0)+1)}
  let bg=0xffffff,b=0;for(const[c,n]of m)if(n>b){b=n;bg=c}
  const dist=c=>Math.abs((c>>16)-(bg>>16))+Math.abs((c>>8&255)-(bg>>8&255))+Math.abs((c&255)-(bg&255));let col=0,q=-1;for(const c of m.keys()){const z=dist(c);if(z>q){q=z;col=c}}
  // place libre jusqu'au trait ou au changement de fond le plus proche
  const R=d.cv.getContext('2d').getImageData(0,y,d.cv.width,h).data,W=d.cv.width,bar=c=>{for(let j=0;j<h;j++){const i=(j*W+c)*4;if(dist(R[i]<<16|R[i+1]<<8|R[i+2])<24)return false}return true};
  let hi=x+w,lo=x;while(hi<W&&!bar(hi))hi++;while(lo>0&&!bar(lo))lo--;
  const right=Math.min(s.x+s.avail,hi/k-2),left=lo/k+2;
  const hx=c=>'#'+c.toString(16).padStart(6,'0');return{bg:hx(bg),color:hx(col),left:lo?left:8,right:Math.max(right,s.x+s.w)};
}
function startEdit(d,s){
  if(!d.ready)return;const{bg,color,left,right}=sample(d,s);
  const a={id:uid(),p:d.p.id,type:'edit',seg:[s.x,s.base],left,right,align:s.align,bg,cover:{x:s.x-.6,y:s.base-s.size*.88,w:s.w+1.2,h:s.size*1.12},x:s.x,w:s.w,base:s.base,text:s.str,size:r1(s.size),color,font:s.font,bold:s.bold,italic:s.italic};
  textDlg({h:'Modifier le texte du PDF',a,edit:true},v=>{if(v.text===s.str&&['size','font','color','bold','align'].every(k=>v[k]===a[k]))return;push();S.anns.push(a);applyEdit(a,v,true)});
}
async function applyEdit(a,v,fresh){
  const oy=fresh||a.asc==null?0:a.y+a.asc-a.base,cx=a.x+a.w/2;Object.assign(a,v);
  if(a.text){
    const c=a.align==='center';let r=await renderText(a),av=a.right==null?a.avail:c?2*Math.min(cx-a.left,a.right-cx):a.right-a.x;
    if(!(av>a.size))av=dom[a.p].p.W-a.x-8;
    if(r.w>av+1&&!a.text.includes('\n')){a.size=r1(a.size*av/r.w);r=await renderText(a);tip('Texte plus long que la place disponible : la taille a été réduite pour tenir dans la ligne ou la case. Pour garder la taille, passez à la ligne avec Entrée.')}
    if(c)a.x=cx-r.w/2;a.w=r.w;a.h=r.h;a.asc=r.asc;a.y=a.base-r.asc+oy;
  }else a.asc=null;
  await draw(a.p);if(S.tool==='edit'&&dom[a.p])segUi(dom[a.p]);
}

/* ---- barème ---- */
const ptTotal=()=>S.anns.reduce((s,a)=>s+(a.pts||0),0);
function total(){$('ptv').textContent=fr(ptTotal())}
$('note').onclick=()=>{const p=S.pages[0];if(!p)return;push();const t=`${fr(ptTotal())} / ${$('max').value||20}`,o=S.anns.find(a=>a.note);if(o){o.text=t;draw(o.p)}else S.anns.push({id:uid(),p:p.id,type:'text',note:true,text:t,size:30,font:'main',color:'#cf1f2b',box:true,x:p.W-130,y:22});draw(p.id);dom[p.id].w.scrollIntoView({block:'start'})};
for(const t of['✓','✗','Bien','Très bien','À justifier','Revoir le cours','Erreur de calcul','Incomplet','+0,25','+0,5','+1','+2']){const b=H('button',{textContent:t});b.dataset.keep=1;b.onclick=()=>{const pts=t[0]==='+'?parseFloat(t.slice(1).replace(',','.')):undefined;arm(()=>({type:'text',text:t,size:/[✓✗]/.test(t)?26:19,font:'main',color:S.color==='#ffd400'?'#cf1f2b':S.color,pts}),b);tip('Cliquez sur la copie, autant de fois que nécessaire. Faites glisser une annotation pour la déplacer. Échap pour arrêter.')};$('chips').append(b)}

/* ---- bibliothèque ---- */
const EX=[{id:'ex1',name:'Signe du discriminant',cat:'Second degré',kind:'text',ex:1,text:'Soit $\\Delta=b^2-4ac$.\nSi $\\Delta>0$, deux racines :\n$x_1=\\dfrac{-b-\\sqrt{\\Delta}}{2a}$ et $x_2=\\dfrac{-b+\\sqrt{\\Delta}}{2a}$'},{id:'ex2',name:'Dérivée d\'un produit',cat:'Dérivation',kind:'text',ex:1,text:'Dérivée d\'un produit :\n$(uv)\'=u\'v+uv\'$'},{id:'ex3',name:'Limites et exponentielle',cat:'Limites',kind:'text',ex:1,text:'Croissance comparée :\n$\\lim\\limits_{x\\to+\\infty}\\dfrac{\\text{e}^x}{x}=+\\infty$'}];
const LT={size:13,font:'sans',color:'#1f3fbf',box:true,wrap:260};
let lib=[],db=null,as=null;
const urls={};
const getBlob=async it=>it.blob||(it.blob=await fetch('/_blob/'+it.asset).then(r=>{if(!r.ok)throw Error('Extrait introuvable.');return r.blob()}));
async function putItem(it){
  const{blob,url,...row}=it;
  if(db&&as){try{if(blob&&!row.asset){row.asset=it.asset=(await as.upload(blob,{type:blob.type})).id}
    await db.doc('lib/'+it.id).set(JSON.parse(JSON.stringify(row)));}catch(e){tip('Enregistrement impossible : '+(e.message||e.code),8000);throw e}}
  else await idbDo('lib','readwrite',s=>s.put(it,it.id));
  const i=lib.findIndex(x=>x.id===it.id);i<0?lib.push(it):lib[i]=it;showLib();
}
async function delItem(it){
  if(!await ask(`Supprimer « ${it.name} » de vos cours ? Les copies déjà corrigées ne changent pas.`,'Supprimer'))return;
  try{if(db){await db.doc('lib/'+it.id).delete();if(it.asset&&as)await as.delete(it.asset).catch(()=>0)}else await idbDo('lib','readwrite',s=>s.delete(it.id));lib=lib.filter(x=>x.id!==it.id);showLib()}catch(e){tip('Suppression impossible : '+(e.message||e.code))}
}
function showLib(){
  const q=$('q').value.toLowerCase(),box=$('items');box.textContent='';const L=(lib.length?lib:EX).filter(i=>(i.name+' '+(i.cat||'')+' '+(i.text||'')).toLowerCase().includes(q));
  $('lib-s').textContent=lib.length?'Choisissez un extrait, puis cliquez sur la copie.':'Trois exemples pour essayer. Ils disparaissent dès que vous ajoutez votre premier cours.';
  const cats=[...new Set(L.map(i=>i.cat||'Sans chapitre'))].sort((a,b)=>a.localeCompare(b,'fr',{numeric:true}));$('cats').replaceChildren(...[...new Set(lib.map(i=>i.cat).filter(Boolean))].map(c=>H('option',{value:c})));
  for(const c of cats){box.append(H('div',{className:'cat',textContent:c}));
    for(const it of L.filter(i=>(i.cat||'Sans chapitre')===c)){
      const w=H('div',{className:'it'}),b=H('button',{},it.name);
      if(it.kind==='pdf')b.append(H('small',{textContent:`PDF entier, ${it.np} page${it.np>1?'s':''} : s'insère après la page affichée`}));
      else{const im=H('img',{alt:''});b.append(im);if(it.kind==='img'){im.src=it.blob?(urls[it.id]??=URL.createObjectURL(it.blob)):'/_blob/'+it.asset}else renderText({...LT,text:it.text,...it.st}).then(r=>{im.src=r.url;im.width=Math.min(250,r.w)}).catch(()=>0)}
      b.onclick=()=>useItem(it,w);w.append(b);
      if(!it.ex)w.append(H('div',{className:'ia'},btn('Modifier',()=>editItem(it)),btn('Supprimer',()=>delItem(it))));box.append(w)}}
  if(!L.length)box.append(H('p',{textContent:'Aucun cours ne correspond.'}));
}
function curPage(){const r=$('desk').getBoundingClientRect(),m=r.top+r.height/2;let b=0,q=1e9;S.pages.forEach((p,i)=>{const e=dom[p.id].w.getBoundingClientRect(),z=m<e.top?e.top-m:m>e.bottom?m-e.bottom:0;if(z<q){q=z;b=i}});return b}
async function useItem(it,w){
  try{
    if(it.kind==='pdf'){const i=curPage(),ps=await addSrc(new Uint8Array(await(await getBlob(it)).arrayBuffer()));push();S.pages.splice(i+1,0,...ps);build();dom[ps[0].id].w.scrollIntoView();tip(`${ps.length} page${ps.length>1?'s':''} de cours insérée${ps.length>1?'s':''}.`);return}
    if(it.kind==='text')return arm(p=>({type:'text',...LT,...it.st,text:it.text,wrap:p.mr?p.mr-16:(it.st?.wrap??LT.wrap)}),w);
    const b=await getBlob(it),bytes=new Uint8Array(await b.arrayBuffer());
    arm(p=>{S.imgs[it.id]??={bytes,w:it.w,h:it.h,url:URL.createObjectURL(b)};const W=Math.min(it.w,p.mr?p.mr-12:p.W*.7);return{type:'img',key:it.id,w:W,h:it.h*W/it.w}},w);
  }catch(e){tip('Cet extrait n\'a pas pu être chargé. '+(e.message||''),7000)}
}
const editItem=it=>textDlg({h:'Modifier cette partie de cours',meta:it,noText:it.kind!=='text',a:{...LT,...it.st,text:it.text}},(v,m)=>{const n={...it,name:m.name||it.name,cat:m.cat};if(it.kind==='text'){const{text,...st}=v;n.text=text;n.st=st}putItem(n).catch(()=>0)});
$('add-t').onclick=()=>textDlg({h:'Nouvelle partie de cours',meta:{},a:{...LT,text:''}},(v,m)=>{const{text,...st}=v;putItem({id:uid(),name:m.name||text.split('\n')[0].replace(/\$/g,'').slice(0,40),cat:m.cat,kind:'text',text,st,t:Date.now()}).catch(()=>0)});
$('q').oninput=showLib;
const libShow=v=>{$('lib').hidden=!v;$('lib-t').setAttribute('aria-expanded',v);if(S.fit&&innerWidth>820&&S.pages.length)build()};
$('lib-t').onclick=()=>libShow($('lib').hidden);
/* découpe */
let cr=null;
$('add-f').onclick=()=>$('f-lib').click();
$('f-lib').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;try{const b=await toPdfBytes([f]);cr={bytes:b,doc:await openPdf(b),n:1,name:f.name.replace(/\.[^.]+$/,'')};$('c-nom').value='';$('c-m').textContent='';$('d-crop').showModal();cropShow()}catch(x){tip('Fichier illisible : '+x.message,7000)}};
async function cropShow(){
  const pg=await cr.doc.getPage(cr.n),v1=pg.getViewport({scale:1}),z=Math.max(.5,Math.min(1.5,($('cw').clientWidth-20)/v1.width)),dp=Math.min(2,devicePixelRatio||1),v=pg.getViewport({scale:z*dp}),c=$('cc');
  cr.z=z;cr.box=null;$('cr').hidden=true;c.width=v.width;c.height=v.height;c.style.width=v.width/dp+'px';c.style.height=v.height/dp+'px';$('c-n').textContent=`Page ${cr.n} sur ${cr.doc.numPages}`;$('c-p').disabled=cr.n<2;$('c-s').disabled=cr.n>=cr.doc.numPages;
  await pg.render({canvasContext:c.getContext('2d'),viewport:v}).promise;
}
$('c-p').onclick=()=>{if(cr.n>1){cr.n--;cropShow()}};$('c-s').onclick=()=>{if(cr.n<cr.doc.numPages){cr.n++;cropShow()}};$('c-x').onclick=()=>$('d-crop').close();
{let o=null;const cb=$('cb'),pt=e=>{const r=cb.getBoundingClientRect();return[Math.max(0,Math.min(r.width,e.clientX-r.left)),Math.max(0,Math.min(r.height,e.clientY-r.top))]};
cb.onpointerdown=e=>{e.preventDefault();o=pt(e);cb.setPointerCapture(e.pointerId)};
cb.onpointermove=e=>{if(!o)return;const p=pt(e),b={x:Math.min(p[0],o[0]),y:Math.min(p[1],o[1]),w:Math.abs(p[0]-o[0]),h:Math.abs(p[1]-o[1])};cr.box=b;const s=$('cr');s.hidden=false;s.style.cssText=`left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px`};
cb.onpointerup=cb.onpointercancel=()=>o=null}
$('c-ok').onclick=async()=>{
  const b=cr.box;if(!b||b.w<8||b.h<8){$('c-m').textContent='Tracez d\'abord un cadre sur la page.';return}
  $('c-ok').disabled=true;try{
  const pg=await cr.doc.getPage(cr.n),w=b.w/cr.z,h=b.h/cr.z,k=Math.min(4,3500/Math.max(w,h)),c=document.createElement('canvas');c.width=Math.round(w*k);c.height=Math.round(h*k);
  await pg.render({canvasContext:c.getContext('2d'),viewport:pg.getViewport({scale:k,offsetX:-b.x/cr.z*k,offsetY:-b.y/cr.z*k})}).promise;
  // retire le blanc autour de l'extrait
  const D=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let X0=c.width,Y0=c.height,X1=-1,Y1=-1;
  for(let y=0,i=0;y<c.height;y++)for(let x=0;x<c.width;x++,i+=4)if(D[i]<245||D[i+1]<245||D[i+2]<245){if(x<X0)X0=x;if(x>X1)X1=x;if(y<Y0)Y0=y;if(y>Y1)Y1=y}
  if(X1<0){$('c-m').textContent='Ce cadre est vide. Tracez-le autour du texte.';$('c-ok').disabled=false;return}
  const m=Math.round(4*k);X0=Math.max(0,X0-m);Y0=Math.max(0,Y0-m);X1=Math.min(c.width,X1+m);Y1=Math.min(c.height,Y1+m);
  const t=document.createElement('canvas');t.width=X1-X0;t.height=Y1-Y0;t.getContext('2d').drawImage(c,-X0,-Y0);
  const blob=await new Promise(r=>t.toBlob(r,'image/png')),name=$('c-nom').value.trim()||`${cr.name}, page ${cr.n}`;
  await putItem({id:uid(),name,cat:$('c-cat').value.trim(),kind:'img',w:t.width/k,h:t.height/k,blob,t:Date.now()});$('c-m').textContent=`« ${name} » est enregistré. Tracez un autre cadre ou fermez.`;$('c-nom').value='';$('cr').hidden=true;cr.box=null;
  }catch(e){$('c-m').textContent='Enregistrement impossible : '+(e.message||e.code)}$('c-ok').disabled=false;
};
$('c-all').onclick=async()=>{try{await putItem({id:uid(),name:$('c-nom').value.trim()||cr.name,cat:$('c-cat').value.trim(),kind:'pdf',np:cr.doc.numPages,blob:new Blob([cr.bytes],{type:'application/pdf'}),t:Date.now()});$('d-crop').close();tip('PDF enregistré dans vos cours.')}catch(e){$('c-m').textContent='Enregistrement impossible : '+(e.message||e.code)}};

/* ---- export ---- */
async function exportPdf(){
  const{PDFDocument,StandardFonts:F,degrees,rgb}=PDFLib,out=await PDFDocument.create(),L={},fonts={},imgs={};
  const RGB=h=>rgb(...[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255)),png=async c=>out.embedPng(await(await new Promise(r=>c.toBlob(r,'image/png'))).arrayBuffer());
  const stdF={sans:['Helvetica','HelveticaBold','HelveticaOblique','HelveticaBoldOblique'],serif:['TimesRoman','TimesRomanBold','TimesRomanItalic','TimesRomanBoldItalic'],mono:['Courier','CourierBold','CourierOblique','CourierBoldOblique']};
  const src=async i=>{if(!(i in L)){try{const d=await PDFDocument.load(S.srcs[i].bytes,{ignoreEncryption:true});L[i]=d.isEncrypted?null:d}catch{L[i]=null}}return L[i]};
  for(const p of S.pages){
    let pg,R=0,cv=(x,y)=>[x,p.H-y];const sd=p.src>=0?await src(p.src):null;
    if(sd){[pg]=await out.copyPages(sd,[p.n-1]);out.addPage(pg);const{vp}=await vpOf(p);R=vp.rotation;cv=(x,y)=>vp.convertToPdfPoint(x,y);pg.setRotation(degrees(R));
      if(p.mr){const a=cv(0,0),b=cv(p.W+p.mr,p.H),x=Math.min(a[0],b[0]),y=Math.min(a[1],b[1]),w=Math.abs(a[0]-b[0]),h=Math.abs(a[1]-b[1]);pg.setMediaBox(x,y,w,h);pg.setCropBox(x,y,w,h)}}
    else{pg=out.addPage([p.W+p.mr,p.H]);if(p.src>=0){const{pg:q,vp}=await vpOf(p,2.5),c=document.createElement('canvas');c.width=vp.width;c.height=vp.height;await q.render({canvasContext:c.getContext('2d'),viewport:vp}).promise;const j=await out.embedJpg(await(await new Promise(r=>c.toBlob(r,'image/jpeg',.9))).arrayBuffer());pg.drawImage(j,{x:0,y:0,width:p.W,height:p.H})}}
    const O=cv(0,0),rot=degrees(R),path=(d,o)=>pg.drawSvgPath(d,{x:O[0],y:O[1],rotate:rot,...o});
    const image=(im,x,y,w,h)=>{const q=cv(x,y+h);pg.drawImage(im,{x:q[0],y:q[1],width:w,height:h,rotate:rot})};
    const list=S.anns.filter(a=>a.p===p.id);
    for(const a of list)if(a.type==='edit')path(rectP(a.cover),{color:RGB(a.bg)});
    for(const a of list){
      if(a.type==='text'||a.type==='edit'){
        if(!a.text)continue;const r=await renderText(a);
        if(a.type==='edit'&&!/\$[^$]+\$/.test(a.text)&&stdF[a.font]){
          const k=stdF[a.font][(a.bold?1:0)+(a.italic?2:0)];fonts[k]??=await out.embedFont(F[k]);let ok=true;try{fonts[k].encodeText(a.text.replace(/\n/g,''))}catch{ok=false}
          if(ok){a.text.split('\n').forEach((t,i)=>{const q=cv(a.x,a.y+r.asc+i*a.size*1.22);pg.drawText(t,{x:q[0],y:q[1],size:a.size,font:fonts[k],color:RGB(a.color),rotate:rot})});continue}
        }
        image(await png(r.c),a.x,a.y,r.w,r.h);
      }else if(a.type==='img'){const im=S.imgs[a.key];if(im){imgs[a.key]??=await out.embedPng(im.bytes);image(imgs[a.key],a.x,a.y,a.w,a.h)}}
      else if(a.type==='cover')path(pathOf(a),{color:rgb(1,1,1)});
      else path(pathOf(a),{borderColor:RGB(a.color),borderWidth:a.sw,borderLineCap:1,...(a.type==='hl'?{borderOpacity:.4,blendMode:'Multiply'}:{})});
    }
  }
  out.setTitle($('nom').value);return out.save();
}
$('save').onclick=async()=>{
  const b=$('save');b.disabled=true;b.textContent='Préparation…';
  try{const bytes=await exportPdf(),name=($('nom').value.trim()||'Copie corrigée').replace(/[\\/:*?"<>|]/g,' ')+'.pdf',blob=new Blob([bytes],{type:'application/pdf'});
    if(window.claude?.use){const dl=await claude.use('downloads');if(!dl)throw Error('Le téléchargement n\'est pas disponible dans cette vue. Ouvrez la page en plein écran sur claude.ai.');await dl.save({filename:name,data:blob})}
    else{const u=URL.createObjectURL(blob),l=H('a',{href:u,download:name});document.body.append(l);l.click();l.remove();setTimeout(()=>URL.revokeObjectURL(u),30000)}
    S.dirty=false;persist();tip('PDF corrigé enregistré.');
  }catch(e){if(e?.code!=='declined')tip('Téléchargement impossible : '+(e.message||e.code),9000)}
  b.disabled=false;b.textContent='Télécharger';
};

/* ---- divers ---- */
$('open').onclick=()=>$('f-open').click();$('f-open').onchange=e=>{const f=[...e.target.files];e.target.value='';openFiles(f)};
addEventListener('dragover',e=>e.preventDefault());addEventListener('drop',e=>{e.preventDefault();if(e.dataTransfer.files.length&&!document.querySelector('dialog[open]'))openFiles([...e.dataTransfer.files])});
const zoom=z=>{const D=$('desk'),k=z/S.z,t=D.scrollTop;S.fit=false;S.z=Math.max(.25,Math.min(3,z));build();D.scrollTop=t*k};
$('zi').onclick=()=>zoom(S.z*1.2);$('zo').onclick=()=>zoom(S.z/1.2);$('zf').onclick=()=>{S.fit=true;build()};
$('nom').onchange=()=>{if(!S.sample)persist()};
addEventListener('keydown',e=>{
  if(e.target.matches('input,textarea,select')||document.querySelector('dialog[open]'))return;const k=e.key.toLowerCase();
  if((e.ctrlKey||e.metaKey)&&k==='z'){e.preventDefault();e.shiftKey?hist('redo','undo'):hist('undo','redo')}
  else if((e.ctrlKey||e.metaKey)&&k==='y'){e.preventDefault();hist('redo','undo')}
  else if(k==='escape')setTool('sel');
  else if(S.sel&&k.startsWith('arrow')){e.preventDefault();const a=S.anns.find(x=>x.id===S.sel),q=e.shiftKey?10:1;if(a){push();move(a,k==='arrowleft'?-q:k==='arrowright'?q:0,k==='arrowup'?-q:k==='arrowdown'?q:0);draw(a.p)}}
  else if((k==='delete'||k==='backspace')&&S.sel){e.preventDefault();const a=S.anns.find(x=>x.id===S.sel);if(a)del(a)}
});
let rw=innerWidth,rt;addEventListener('resize',()=>{if(innerWidth===rw)return;rw=innerWidth;clearTimeout(rt);rt=setTimeout(()=>{if(S.fit&&S.pages.length)build()},200)});

async function exemple(){
  const{PDFDocument,StandardFonts:F,rgb}=PDFLib,d=await PDFDocument.create(),p=d.addPage([595.28,841.89]),f=await d.embedFont(F.Helvetica),b=await d.embedFont(F.HelveticaBold);d.setTitle('Copie d\'exemple');
  for(let y=100;y<800;y+=24)p.drawLine({start:{x:0,y},end:{x:595,y},thickness:.4,color:rgb(.8,.84,.95)});p.drawLine({start:{x:70,y:0},end:{x:70,y:842},thickness:.8,color:rgb(.95,.6,.65)});
  const T=(t,y,o={})=>p.drawText(t,{x:84,y,size:13,font:f,color:rgb(.1,.13,.35),...o});
  T("Copie d'exemple - Exercices à rendre",775,{font:b,size:16});T('Exercice 1 : résoudre x² - 5x + 6 = 0',727,{font:b});T('On calcule le discriminant : (-5)² - 4 × 1 × 6 = 25 - 24 = 1',703);T('Il est positif donc il y a deux solutions.',679);T('x = (5 - 1) / 2 = 2   ou   x = (5 + 1) / 2 = 3',655);
  T('Exercice 2 : dériver f(x) = (3x + 1)(x² - 4)',583,{font:b});T('La dérivée de 3x + 1 est 3 et la dérivée de x² - 4 est 2x.',559);T("Donc f'(x) = 3 × 2x = 6x",535);
  const ps=await addSrc(await d.save()),P=ps[0];P.mr=200;S.pages=ps;const A=(o)=>S.anns.push({id:uid(),p:P.id,...o}),t=(text,x,y,o={})=>A({type:'text',text,x,y,size:20,font:'main',color:'#cf1f2b',...o});
  t('✓',380,166,{size:26});t('+1',410,168,{pts:1});A({type:'oval',color:'#cf1f2b',sw:1.8,x:146,y:290,w:116,h:24});A({type:'arrow',color:'#cf1f2b',sw:1.8,pts2:[[603,318],[268,303]]});t('Revoir le cours',290,318);
  t("Dérivée d'un produit :\n$(uv)'=u'v+uv'$\n$f'(x)=3(x^2-4)+(3x+1)\\times 2x$\n$f'(x)=9x^2+2x-12$",606,270,{...LT,size:11.5,wrap:0});S.sample=true;
}
(async()=>{
  showLib();if(innerWidth<=820)libShow(false);
  try{const w=await idbDo('work','readonly',s=>s.get('cur'));
    if(w?.srcs?.length){for(const b of w.srcs)S.srcs.push({bytes:b,doc:await openPdf(b)});for(const k in w.imgs)S.imgs[k]={...w.imgs[k],url:URL.createObjectURL(new Blob([w.imgs[k].bytes]))};S.pages=w.pages;S.anns=w.anns;S.dirty=w.dirty;$('nom').value=w.nom;tip('Votre dernière correction a été rouverte.')}else await exemple();
  }catch(e){console.warn(e);S.srcs=[];S.anns=[];try{await exemple()}catch(x){$('desk').textContent='L\'éditeur n\'a pas pu démarrer : '+x.message;return}}
  build();
  lib=(await idbDo('lib','readonly',s=>s.getAll()))||[];showLib();
  if(window.claude?.use){const[D,A]=await Promise.all([claude.use('db'),claude.use('assets')]);
    if(D&&A){const loc=lib.slice();db=D;as=A;
      db.collection('lib').onSnapshot(s=>{const old=new Map(lib.map(i=>[i.id,i]));lib=s.docs.map(x=>{const r={...x.data(),id:x.id},o=old.get(x.id);if(o?.blob&&o.asset===r.asset)r.blob=o.blob;return r});showLib()},e=>tip('Vos cours n\'ont pas pu être chargés : '+(e.message||e.code),8000));
      for(const it of loc)try{await putItem(it);await idbDo('lib','readwrite',s=>s.delete(it.id))}catch{break}}}
})();
/* ---- application de bureau ---- */
function appIcon(){
  const c=H('canvas',{width:256,height:256}),g=c.getContext('2d');
  g.fillStyle='#f2cd74';g.beginPath();g.roundRect?g.roundRect(8,8,240,240,54):g.rect(8,8,240,240);g.fill();
  g.fillStyle='#fff';g.fillRect(62,44,132,168);g.strokeStyle='#c3cdf0';g.lineWidth=5;for(let y=78;y<200;y+=26){g.beginPath();g.moveTo(76,y);g.lineTo(180,y);g.stroke()}
  g.strokeStyle='#cf1f2b';g.lineWidth=24;g.lineCap=g.lineJoin='round';g.beginPath();g.moveTo(88,140);g.lineTo(124,178);g.lineTo(206,78);g.stroke();return c.toDataURL('image/png');
}
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>0);
navigator.storage?.persist?.().catch(()=>0);
let ip=null;addEventListener('beforeinstallprompt',e=>{e.preventDefault();ip=e;$('inst').hidden=false});
$('inst').onclick=async()=>{if(!ip)return;ip.prompt();await ip.userChoice;ip=null;$('inst').hidden=true};
addEventListener('appinstalled',()=>{$('inst').hidden=true;tip('Application installée. Vous la trouverez avec vos applications.')});
window.__icon=appIcon;
if(location.hash==='#test')window.__t={S,exportPdf,build,openFiles,setTool,segs,dom,renderText};
}
