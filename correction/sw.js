const C='correction-v1',F=["./", "index.html", "app.js", "manifest.webmanifest", "icon-192.png", "icon-512.png", "lib/figtree-latin-400-normal.woff2", "lib/figtree-latin-600-normal.woff2", "lib/figtree-latin-700-normal.woff2", "lib/patrick-hand-latin-400-normal.woff2", "lib/pdf-lib.min.js", "lib/pdf.min.js", "lib/pdf.worker.min.js", "lib/tex-svg.js"];
addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F)).then(()=>skipWaiting())));
addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n.startsWith('correction-')&&n!==C).map(n=>caches.delete(n)))).then(()=>clients.claim())));
// réseau d'abord (mises à jour), copie locale sans Internet
addEventListener('fetch',e=>{if(e.request.method!=='GET'||new URL(e.request.url).origin!==location.origin)return;
e.respondWith(fetch(e.request).then(r=>{if(r.ok){const k=r.clone();caches.open(C).then(c=>c.put(e.request,k))}return r}).catch(()=>caches.match(e.request,{ignoreSearch:true})))});
