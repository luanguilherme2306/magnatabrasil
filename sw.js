/* Magnata Brasil — service worker do app instalável (PWA).
   Objetivo: o jogo abre offline (modo solo) e as atualizações chegam
   quando tem internet. O online (Supabase/PeerJS) nunca passa por cache. */
'use strict';

var CACHE = 'magnata-brasil-v15';
var APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon.svg',
];

/* CDNs do jogo (bibliotecas). Guardar uma cópia ajuda o solo offline,
   mas nunca pode travar o online: se falhar, segue sem cache. */
var CDN_HOSTS = [
  'cdn.jsdelivr.net',
  'unpkg.com',
  'cdnjs.cloudflare.com'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE)
      .then(function (cache) {
        /* cache:'reload' = busca a versão nova na rede, sem cópia
           velha do cache HTTP do navegador. */
        return cache.addAll(APP_SHELL.map(function (u) {
          return new Request(u, { cache: 'reload' });
        }));
      })
      .then(function () { return self.skipWaiting(); })
      .catch(function () { /* sem cache o jogo continua funcionando online */ })
  );
});

/* Botão "Atualizar" do jogo: quando ele manda SKIP_WAITING, a versão
   nova assume na hora (sem esperar fechar o app) e a página recarrega
   uma vez pra aplicar direto. */
self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (names) {
        return Promise.all(names.map(function (name) {
          return name === CACHE ? null : caches.delete(name);
        }));
      })
      .then(function () { return self.clients.claim(); })
      .catch(function () {})
  );
});

function isCdn(url) {
  return CDN_HOSTS.indexOf(url.hostname) !== -1;
}

self.addEventListener('fetch', function (event) {
  var req = event.request;

  /* Só GET entra no cache. POST etc. (online) passa direto. */
  if (req.method !== 'GET') return;

  var url;
  try { url = new URL(req.url); } catch (e) { return; }

  /* Supabase, PeerJS e qualquer outro serviço: rede direto, sem cache.
     (WebSocket nem passa por aqui.) */
  if (url.origin !== self.location.origin && !isCdn(url)) return;

  /* Página do jogo: rede primeiro (atualização chega na hora),
     cache só como reserva quando estiver offline. */
  if (req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('index.html')) {
    event.respondWith(
      /* no-cache: confirma com o servidor se tem versão nova
         (é isso que faz o app instalado atualizar sozinho). */
      fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
        .then(function (res) {
          if (res && res.ok) {
            var copy = res.clone();
            caches.open(CACHE).then(function (cache) { cache.put('./index.html', copy); }).catch(function () {});
          }
          return res;
        })
        .catch(function () {
          return caches.match('./index.html').then(function (hit) {
            return hit || caches.match('./');
          });
        })
    );
    return;
  }

  /* Manifesto e ícone (mesma origem, sem versão no nome): rede
     primeiro, cache só de reserva — senão o app fica com ícone/
     manifesto velhos. Bibliotecas de CDN têm versão na URL:
     cache primeiro e atualiza a cópia em segundo plano. */
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
        .then(function (res) {
          if (res && res.ok) {
            var copy = res.clone();
            caches.open(CACHE).then(function (cache) { cache.put(req, copy); }).catch(function () {});
          }
          return res;
        })
        .catch(function () { return caches.match(req); })
    );
    return;
  }
  event.respondWith(
    caches.match(req).then(function (hit) {
      var network = fetch(req).then(function (res) {
        if (res && (res.ok || res.type === 'opaque')) {
          var copy = res.clone();
          caches.open(CACHE).then(function (cache) { cache.put(req, copy); }).catch(function () {});
        }
        return res;
      }).catch(function () { return hit; });
      return hit || network;
    })
  );
});
