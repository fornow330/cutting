const CACHE = 'gz-2f0f74df8f';
const CORE = ['./','./index.html','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png'];
self.addEventListener('install', function(e){
  e.waitUntil(caches.open(CACHE).then(function(c){ return c.addAll(CORE); }).catch(function(){}).then(function(){ return self.skipWaiting(); }));
});
self.addEventListener('activate', function(e){
  e.waitUntil(caches.keys().then(function(ks){
    return Promise.all(ks.filter(function(k){ return k !== CACHE && k.indexOf('gz-') === 0; }).map(function(k){ return caches.delete(k); }));
  }).then(function(){ return self.clients.claim(); }));
});
self.addEventListener('fetch', function(e){
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  var isChunk = url.pathname.indexOf('/chunks/') >= 0;
  var isDoc = req.mode === 'navigate' || url.pathname.endsWith('/index.html');
  if (!isChunk && !isDoc) return;
  e.respondWith(
    fetch(req).then(function(res){
      if (res && res.ok){ var copy = res.clone(); caches.open(CACHE).then(function(c){ c.put(req, copy); }); return res; }
      /* GitHub Pages 偶发 503 / upstream connect error 时 fetch 仍会 resolve。
         以前只在网络 reject 才回缓存，503 会原样透传，玩家看到“进不去”。
         网络返回非 2xx 也先回缓存，缓存没有再回原始错误。 */
      return caches.match(req, {ignoreSearch: isChunk}).then(function(hit){
        if (hit) return hit;
        if (isDoc) return caches.match('./index.html').then(function(doc){ return doc || res; });
        return res;
      });
    }).catch(function(){
      return caches.match(req, {ignoreSearch: isChunk}).then(function(hit){ return hit || caches.match('./index.html'); });
    })
  );
});
