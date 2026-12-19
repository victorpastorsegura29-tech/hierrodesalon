// Código del "service worker": el pequeño programa que el navegador deja
// instalado y que guarda la web en el móvil para que funcione sin cobertura.
//
// Se escribe como texto porque el navegador lo descarga tal cual desde
// /sw.js (ver app/sw.js/route.ts). Cada publicación lleva un sello distinto
// (BUILD_STAMP), así el móvil detecta que hay versión nueva y renueva lo
// guardado; los datos viejos se borran solos.
//
// Cómo funciona:
//  - Al instalarse, descarga las páginas de la lista y todo lo que necesitan
//    (programas, estilos, tipografías e iconos). También sigue los programas
//    que se cargan al usar una herramienta (lector de planos, visor 3D,
//    lector de PDF). Los programas con huella que ya tenía de la versión
//    anterior no los vuelve a descargar: al publicar, solo baja lo cambiado.
//  - Impresos oficiales: no se descargan al instalarse (pesan unos 9 MB entre
//    todas las comunidades). Se guardan los que se usan (Memorias pide los de
//    la comunidad elegida) o todos si se pide en /instalar. Van en una caché
//    aparte que no se borra al publicar, cada uno con la huella de su archivo:
//    solo se renueva el impreso que cambie.
//  - Páginas: primero intenta la red (para tener siempre lo último). Si no
//    hay red, o tarda más de NETWORK_TIMEOUT_MS y ya hay copia, usa la copia.
//  - Programas y estilos con huella (/_next/static): copia guardada primero,
//    porque nunca cambian de contenido sin cambiar de nombre.
//  - Peticiones internas de navegación de Next (RSC): solo red. Si fallan,
//    Next recarga la página entera y esa sí sale de la copia guardada.

import type { FormFingerprints } from "./huellas-impresos";
import { OFFLINE_FALLBACK_PATH, offlineAssets, offlinePages } from "./paginas";

/** Espera máxima a la red antes de tirar de la copia (cobertura muy débil). */
export const NETWORK_TIMEOUT_MS = 3500;

export function buildServiceWorker(buildStamp: string, forms: FormFingerprints = { files: {}, totalBytes: 0 }): string {
  const config = {
    version: buildStamp,
    pages: offlinePages(),
    assets: offlineAssets(),
    forms: forms.files,
    formBytes: forms.totalBytes,
    fallback: OFFLINE_FALLBACK_PATH,
    timeout: NETWORK_TIMEOUT_MS,
  };

  return `// InstalaCalc · service worker (generado, no editar a mano)
"use strict";
const CONFIG = ${JSON.stringify(config)};
const PREFIX = "instalacalc-";
const PAGES_CACHE = PREFIX + "paginas-" + CONFIG.version;
const ASSETS_CACHE = PREFIX + "recursos-" + CONFIG.version;
// Los impresos no van con la versión: se guardan entre publicaciones.
const FORMS_CACHE = PREFIX + "impresos";
const ASSET_PATTERN = /\\/(?:_next\\/static|iconos)\\/[^"'\\s)\\\\]+/g;
// En el CSS las tipografías van con dirección relativa: url(../media/x.woff2)
const FONT_URL_PATTERN = /url\\(\\s*["']?([^"')\\s]+\\.woff2)["']?\\s*\\)/g;
// Dentro de los programas, las piezas que se cargan después van sin "/_next/".
const CHUNK_PATTERN = /static\\/(?:chunks|media)\\/[\\w.\\-]+/g;

function isStaticAsset(url) {
  return url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/iconos/");
}

function isForm(path) {
  return Object.prototype.hasOwnProperty.call(CONFIG.forms, path);
}

// Cada impreso se guarda con su huella en la dirección: /impresos/x.pdf?v=<huella>
function formKey(path) {
  return path + "?v=" + CONFIG.forms[path];
}

async function sha256Hex(buffer) {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// Descarga sin pasar por la caché HTTP del navegador.
async function fetchFresh(path) {
  const response = await fetch(new Request(path, { cache: "reload", credentials: "same-origin" }));
  if (!response.ok) throw new Error(path + " -> " + response.status);
  return response;
}

// Los programas, estilos y tipografías de /_next/static llevan una huella en
// el nombre: si ya están guardados de la versión anterior, se reutilizan.
async function getAsset(path) {
  if (path.startsWith("/_next/static/")) {
    const old = await caches.match(path);
    if (old) return old;
  }
  return fetchFresh(path);
}

async function precache() {
  const pages = await caches.open(PAGES_CACHE);
  const assets = await caches.open(ASSETS_CACHE);
  const found = new Set(["/manifest.webmanifest", "/icon.svg", "/apple-icon.png", ...CONFIG.assets]);

  // Páginas: si una falla no se cancela todo; esa se guardará al visitarla.
  await Promise.all(
    CONFIG.pages.map(async (path) => {
      try {
        const response = await fetchFresh(path);
        const html = await response.clone().text();
        for (const match of html.matchAll(ASSET_PATTERN)) found.add(match[0]);
        await pages.put(path, response);
      } catch (error) {
        console.warn("[sin conexión] no se pudo guardar", path, error);
      }
    }),
  );

  // Las tipografías se piden desde el CSS: se buscan dentro de cada .css.
  const cssFiles = [...found].filter((path) => path.endsWith(".css"));
  await Promise.all(
    cssFiles.map(async (path) => {
      try {
        const css = await (await getAsset(path)).text();
        for (const match of css.matchAll(ASSET_PATTERN)) found.add(match[0]);
        // Todas las fuentes, también las que el navegador aún no ha pedido
        // (JetBrains Mono y los signos de fórmula solo se piden al usarlos).
        for (const match of css.matchAll(FONT_URL_PATTERN)) {
          found.add(new URL(match[1], new URL(path, self.location.origin)).pathname);
        }
      } catch (error) {
        console.warn("[sin conexión] no se pudo leer", path, error);
      }
    }),
  );

  // Programas que cargan otros al usarlos: se siguen hasta no encontrar nuevos.
  const scanned = new Set();
  for (;;) {
    const pending = [...found].filter((path) => /\\.m?js$/.test(path) && path.startsWith("/_next/") && !scanned.has(path));
    if (pending.length === 0) break;
    await Promise.all(
      pending.map(async (path) => {
        scanned.add(path);
        try {
          const response = await getAsset(path);
          const code = await response.clone().text();
          for (const match of code.matchAll(CHUNK_PATTERN)) found.add("/_next/" + match[0]);
          await assets.put(path, response);
        } catch (error) {
          console.warn("[sin conexión] no se pudo guardar", path, error);
        }
      }),
    );
  }

  await Promise.all(
    [...found].filter((path) => !scanned.has(path)).map(async (path) => {
      try {
        await assets.put(path, await getAsset(path));
      } catch (error) {
        console.warn("[sin conexión] no se pudo guardar", path, error);
      }
    }),
  );
}

// Guarda un impreso si aún no está con su huella de ahora. Si hay una copia
// de antes (de otra versión de la web) y su contenido coincide, se reutiliza.
// Con onlyIfKnown solo se descarga si había una copia de antes: es un impreso
// que este dispositivo ya usaba y ha cambiado.
async function saveForm(cache, path, onlyIfKnown) {
  const key = formKey(path);
  if (await cache.match(key)) return true;
  const old = await caches.match(path, { ignoreSearch: true });
  if (old) {
    const body = await old.arrayBuffer();
    if ((await sha256Hex(body)).startsWith(CONFIG.forms[path])) {
      await cache.put(key, new Response(body, { headers: old.headers }));
      return true;
    }
  } else if (onlyIfKnown) {
    return false;
  }
  await cache.put(key, await fetchFresh(path));
  return true;
}

async function keepKnownForms() {
  const cache = await caches.open(FORMS_CACHE);
  for (const path of Object.keys(CONFIG.forms)) {
    try {
      await saveForm(cache, path, true);
    } catch (error) {
      console.warn("[sin conexión] no se pudo renovar", path, error);
    }
  }
}

async function savedForms() {
  const cache = await caches.open(FORMS_CACHE);
  const keys = new Set((await cache.keys()).map((request) => {
    const url = new URL(request.url);
    return url.pathname + url.search;
  }));
  return Object.keys(CONFIG.forms).filter((path) => keys.has(formKey(path))).length;
}

// Guarda los impresos pedidos, de cuatro en cuatro, y avisa a la página de cómo va.
async function saveForms(paths, client) {
  const cache = await caches.open(FORMS_CACHE);
  const pending = paths.slice();
  let failed = 0;
  const report = async (done) => {
    if (client) client.postMessage({ type: "impresos", saved: await savedForms(), total: Object.keys(CONFIG.forms).length, failed, done });
  };
  const worker = async () => {
    for (let path = pending.shift(); path; path = pending.shift()) {
      try {
        await saveForm(cache, path, false);
      } catch (error) {
        failed++;
        console.warn("[sin conexión] no se pudo guardar", path, error);
      }
      await report(false);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  await report(true);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    Promise.all([precache(), keepKnownForms()]).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith(PREFIX) && name !== PAGES_CACHE && name !== ASSETS_CACHE && name !== FORMS_CACHE)
          .map((name) => caches.delete(name)),
      );
      // Impresos que ya no están o que han cambiado: fuera la copia vieja.
      const forms = await caches.open(FORMS_CACHE);
      for (const request of await forms.keys()) {
        const url = new URL(request.url);
        if (!isForm(url.pathname) || url.search !== "?v=" + CONFIG.forms[url.pathname]) await forms.delete(request);
      }
      await self.clients.claim();
    })(),
  );
});

// La página puede preguntar qué versión hay guardada y cuántas páginas e
// impresos, y pedir que se guarden impresos (todos o los de una comunidad).
self.addEventListener("message", (event) => {
  const data = event.data;
  if (data === "estado") {
    event.waitUntil(
      (async () => {
        const pages = await caches.open(PAGES_CACHE);
        const keys = await pages.keys();
        event.source.postMessage({
          type: "estado",
          version: CONFIG.version,
          pages: keys.length,
          total: CONFIG.pages.length,
          forms: { saved: await savedForms(), total: Object.keys(CONFIG.forms).length, bytes: CONFIG.formBytes },
        });
      })(),
    );
    return;
  }
  if (data && data.type === "guardar-impresos") {
    const paths = Array.isArray(data.paths) ? data.paths.filter((path) => typeof path === "string" && isForm(path)) : Object.keys(CONFIG.forms);
    event.waitUntil(saveForms(paths, data.paths ? null : event.source));
  }
});

// Los archivos con huella no cambian de contenido: se buscan sin mirar la
// parte "?..." de la dirección. El arranque de los "workers" de Next lleva su
// configuración ahí y la lee de su propia dirección: si la copia guardada
// conserva la dirección sin "?...", el worker no arranca. Por eso, en ese caso,
// se entrega una respuesta nueva sin dirección y el navegador usa la pedida.
async function cacheFirst(request) {
  const cached = await caches.match(request, { cacheName: ASSETS_CACHE, ignoreSearch: true });
  if (cached) {
    if (cached.url === request.url) return cached;
    return new Response(cached.body, { status: cached.status, statusText: cached.statusText, headers: cached.headers });
  }
  const response = await fetch(request);
  if (response.ok) {
    const copy = response.clone();
    caches.open(ASSETS_CACHE).then((cache) => cache.put(request, copy));
  }
  return response;
}

// Impresos: la copia guardada con su huella de ahora; si no está, de la red,
// y se guarda para la próxima vez (sin cobertura).
async function formFirst(event) {
  const path = new URL(event.request.url).pathname;
  const cache = await caches.open(FORMS_CACHE);
  const cached = await cache.match(formKey(path));
  if (cached) return cached;
  const response = await fetch(event.request);
  if (response.status === 200) {
    const copy = response.clone();
    event.waitUntil(cache.put(formKey(path), copy).catch(() => undefined));
  }
  return response;
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(ASSETS_CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  const network = fetch(request)
    .then((response) => {
      if (response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => undefined);
  return cached || (await network) || Response.error();
}

// Páginas: red primero, copia guardada si no hay red o va muy lenta.
async function networkFirstPage(event) {
  const url = new URL(event.request.url);
  const key = url.pathname;
  const cache = await caches.open(PAGES_CACHE);
  const cached = await cache.match(key);

  const network = fetch(event.request).then((response) => {
    if (response.ok && response.type === "basic") {
      const copy = response.clone();
      event.waitUntil(cache.put(key, copy));
    }
    return response;
  });

  try {
    if (!cached) return await network;
    const timeout = new Promise((resolve) => setTimeout(() => resolve(cached), CONFIG.timeout));
    // Aunque gane la copia, la descarga sigue y actualiza lo guardado.
    event.waitUntil(network.catch(() => undefined));
    return await Promise.race([network.catch(() => cached), timeout]);
  } catch {
    return cached || (await cache.match(CONFIG.fallback)) || Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/sw.js") return;
  // Funciones del servidor (comprobar un informe...): siempre a la red. La
  // caché de recursos no mira la parte "?..." y daría la respuesta de otra
  // petición.
  if (url.pathname.startsWith("/api/")) return;

  // Peticiones internas de Next: se dejan pasar a la red.
  if (request.headers.get("RSC") || url.searchParams.has("_rsc")) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirstPage(event));
    return;
  }
  if (isForm(url.pathname)) {
    event.respondWith(formFirst(event));
    return;
  }
  if (isStaticAsset(url)) {
    event.respondWith(cacheFirst(request));
    return;
  }
  event.respondWith(staleWhileRevalidate(request));
});
`;
}
