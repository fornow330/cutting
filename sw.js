const CACHE = 'gz-e39ee84aa7';
const CORE = ['./','./index.html','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png'];
self.addEventListener('install', function(e){
  e.waitUntil(caches.open(CACHE).then(function(c){ return c.addAll(CORE); }).catch(function(){}).then(function(){ return self.skipWaiting(); }));
});
self.addEventListener('activate', function(e){
  e.waitUntil(caches.keys().then(function(ks){
    return Promise.all(ks.filter(function(k){ return k !== CACHE && k.indexOf('gz-') === 0; }).map(function(k){ return caches.delete(k); }));
  }).then(function(){ return self.clients.claim(); }));
});
function netFetch(req, ms){
  /* 网络既可能返回 503，也可能一直挂住不回：给导航/分片一个上限，
     超时按网络失败处理，交给下面的缓存回退，别让首屏无限转圈。 */
  return new Promise(function(resolve, reject){
    var done = false;
    var timer = setTimeout(function(){ done = true; reject(new Error('sw network timeout')); }, ms);
    fetch(req).then(function(r){ if (done) return; done = true; clearTimeout(timer); resolve(r); },
                    function(e){ if (done) return; done = true; clearTimeout(timer); reject(e); });
  });
}
self.addEventListener('fetch', function(e){
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  var isChunk = url.pathname.indexOf('/chunks/') >= 0;
  var isDoc = req.mode === 'navigate' || url.pathname.endsWith('/index.html');
  if (!isChunk && !isDoc) return;
  e.respondWith(
    netFetch(req, isDoc ? 6000 : 12000).then(function(res){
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
