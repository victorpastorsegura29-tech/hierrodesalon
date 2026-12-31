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
//  - La versión nueva solo sustituye a la anterior cuando está entera. Si la
//    descarga se corta, la anterior sigue sirviendo y la próxima vez se sigue
//    desde lo ya bajado. Si lo que falla es siempre el mismo archivo aunque la
//    web responda, a la tercera se instala sin él (y se dice en /instalar).
//  - Impresos oficiales: no se descargan al instalarse (pesan unos 13 MB entre
//    todas las comunidades). Se guardan los que se usan (Memorias pide los de
//    la comunidad elegida) o todos si se pide en /instalar. Van en una caché
//    aparte que no se borra al publicar, cada uno con la huella de su archivo:
//    solo se renueva el impreso que cambie.
//  - Páginas: primero intenta la red (para tener siempre lo último). Si no
//    hay red, o tarda más de NETWORK_TIMEOUT_MS y ya hay copia, usa la copia.
//    La que llega por la red no cambia la copia: puede ser de una versión nueva
//    y, sin sus programas, se abriría sin funcionar. La renueva la instalación.
//  - Programas y estilos con huella (/_next/static): copia guardada primero,
//    porque nunca cambian de contenido sin cambiar de nombre.
//  - Peticiones internas de navegación de Next (RSC): solo red. Si fallan,
//    Next recarga la página entera y esa sí sale de la copia guardada.

import type { FormFingerprints } from "./huellas-impresos";
import { OFFLINE_FALLBACK_PATH, offlineAssets, offlinePages } from "./paginas";

/** Espera máxima a la red antes de tirar de la copia (cobertura muy débil). */
export const NETWORK_TIMEOUT_MS = 3500;
/** Descargas a la vez al instalarse. Pocas: si se corta la red, casi todo lo empezado ya está guardado. */
const PARALLEL_DOWNLOADS = 6;
/** Esperas antes de volver a pedir un archivo que ha fallado. */
const RETRY_WAITS_MS = [1000, 4000];
/** Instalaciones seguidas en las que falla lo mismo, con la web respondiendo, antes de seguir sin ello. */
export const MAX_INSTALL_TRIES = 3;

export function buildServiceWorker(buildStamp: string, forms: FormFingerprints = { files: {}, totalBytes: 0 }): string {
  const config = {
    version: buildStamp,
    pages: offlinePages(),
    assets: offlineAssets(),
    forms: forms.files,
    formBytes: forms.totalBytes,
    fallback: OFFLINE_FALLBACK_PATH,
    timeout: NETWORK_TIMEOUT_MS,
    parallel: PARALLEL_DOWNLOADS,
    waits: RETRY_WAITS_MS,
    tries: MAX_INSTALL_TRIES,
  };

  return `// InstalaCalc · service worker (generado, no editar a mano)
"use strict";
const CONFIG = ${JSON.stringify(config)};
const PREFIX = "instalacalc-";
const PAGES_CACHE = PREFIX + "paginas-" + CONFIG.version;
const ASSETS_CACHE = PREFIX + "recursos-" + CONFIG.version;
// Los impresos no van con la versión: se guardan entre publicaciones.
const FORMS_CACHE = PREFIX + "impresos";
// Lista de lo que tiene que haber en ASSETS_CACHE y lo que no se pudo bajar.
const LIST_KEY = "/_sin-cobertura/lista.json";
const ASSET_PATTERN = /\\/(?:_next\\/static|iconos)\\/[^"'\\s)\\\\]+/g;
// En el CSS las tipografías van con dirección relativa: url(../media/x.woff2)
const FONT_URL_PATTERN = /url\\(\\s*["']?([^"')\\s]+\\.woff2)["']?\\s*\\)/g;
// Dentro de los programas, las piezas que se cargan después van sin "/_next/".
const CHUNK_PATTERN = /static\\/(?:chunks|media)\\/[\\w.\\-]+/g;
// Sin estos una página no funciona; sin una imagen o una letra, sí.
const CODE_PATTERN = /\\.(?:m?js|css)$/;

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

// Una respuesta que no se va a leer sigue ocupando la conexión si no se suelta.
function discard(response) {
  if (response.body) response.body.cancel().catch(() => undefined);
}

// Descarga sin pasar por la caché HTTP del navegador, salvo lo que lleva huella:
// eso no cambia, y la página que se está viendo acaba de bajar una parte.
async function fetchFresh(path) {
  const mode = path.startsWith("/_next/static/") ? "default" : "reload";
  const response = await fetch(new Request(path, { cache: mode, credentials: "same-origin" }));
  if (!response.ok) {
    discard(response);
    throw new Error(path + " -> " + response.status);
  }
  return response;
}

function pathsIn(text, pattern) {
  return [...text.matchAll(pattern)].map((match) => match[0]);
}

// Hace la tarea con cada elemento, unos pocos a la vez. Al primer fallo, para.
async function each(items, task) {
  const queue = [...items];
  const worker = async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
      try {
        await task(item);
      } catch (error) {
        queue.length = 0;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: CONFIG.parallel }, worker));
}

// Guarda un archivo y lo devuelve. No lo descarga si ya está (de un intento
// anterior) o, los de /_next/static, si lo tiene la versión de antes: llevan una
// huella en el nombre. Si la descarga falla, la repite.
async function keep(cache, path) {
  const saved = await cache.match(path);
  if (saved) return saved;
  if (path.startsWith("/_next/static/")) {
    const old = await caches.match(path);
    if (old) {
      await cache.put(path, old.clone());
      return old;
    }
  }
  for (let attempt = 0; ; attempt++) {
    try {
      await cache.put(path, await fetchFresh(path));
      return await cache.match(path);
    } catch (error) {
      if (attempt >= CONFIG.waits.length || error.name === "QuotaExceededError") throw error;
      await new Promise((resolve) => setTimeout(resolve, CONFIG.waits[attempt]));
    }
  }
}

// ¿La web responde y sigue publicada esta versión? Si no, lo que falla no es el archivo.
async function isStillPublished() {
  try {
    return (await (await fetchFresh("/sw.js")).text()).includes(JSON.stringify(CONFIG.version));
  } catch {
    return false;
  }
}

async function readList() {
  const saved = await (await caches.open(ASSETS_CACHE)).match(LIST_KEY);
  return saved ? saved.json() : null;
}

// Cuenta a las páginas abiertas cómo va la instalación (lo enseña /instalar).
async function tellProgress(files) {
  for (const client of await self.clients.matchAll({ includeUncontrolled: true, type: "window" })) {
    client.postMessage({ type: "instalando", files });
  }
}

// Descarga la versión entera. Falla si se corta la red (el navegador conserva la
// versión anterior y lo vuelve a intentar otro día) y lo ya bajado se aprovecha.
async function precache() {
  const pages = await caches.open(PAGES_CACHE);
  const assets = await caches.open(ASSETS_CACHE);
  const found = new Set(["/manifest.webmanifest", "/icon.svg", "/apple-icon.png", ...CONFIG.assets]);
  const missing = [];
  let done = 0;
  await tellProgress(done);

  const save = async (cache, path) => {
    try {
      const response = await keep(cache, path);
      if (++done % 20 === 0) await tellProgress(done);
      return response;
    } catch (error) {
      if (error.name === "QuotaExceededError" || !(await isStillPublished())) throw error;
      console.warn("[sin conexión] no se pudo guardar", path, error);
      missing.push(path);
      return null;
    }
  };

  const pageNeeds = new Map();
  await each(CONFIG.pages, async (path) => {
    const page = await save(pages, path);
    const needs = page ? pathsIn(await page.text(), ASSET_PATTERN) : [];
    pageNeeds.set(path, needs);
    for (const need of needs) found.add(need);
  });

  // Los estilos piden tipografías y los programas cargan otros al usarlos: se
  // siguen hasta no encontrar archivos nuevos.
  const scanned = new Set();
  for (;;) {
    const unread = [...found].filter((path) => CODE_PATTERN.test(path) && path.startsWith("/_next/") && !scanned.has(path));
    if (unread.length === 0) break;
    await each(unread, async (path) => {
      scanned.add(path);
      const file = await save(assets, path);
      if (!file) return;
      const code = await file.text();
      if (!path.endsWith(".css")) {
        for (const need of pathsIn(code, CHUNK_PATTERN)) found.add("/_next/" + need);
        return;
      }
      for (const need of pathsIn(code, ASSET_PATTERN)) found.add(need);
      // Todas las fuentes, también las que el navegador aún no ha pedido
      // (JetBrains Mono y los signos de fórmula solo se piden al usarlos).
      for (const match of code.matchAll(FONT_URL_PATTERN)) {
        found.add(new URL(match[1], new URL(path, self.location.origin)).pathname);
      }
    });
  }

  await each([...found].filter((path) => !scanned.has(path)), (path) => save(assets, path));

  missing.sort();
  const previous = await readList();
  const tries = previous && previous.missing.join() === missing.join() ? previous.tries + 1 : 1;
  await assets.put(LIST_KEY, new Response(JSON.stringify({ files: [...found], missing, tries })));
  if (missing.length === 0) return;

  // Con la web en marcha faltan archivos. Se insiste unas cuantas veces y luego se
  // sigue sin ellos, quitando las páginas que los necesitan para arrancar: mejor
  // «sin conexión» que una calculadora que no calcula. Si los necesitan todas, no.
  const lost = CONFIG.pages.filter((path) => [path, ...pageNeeds.get(path).filter((need) => CODE_PATTERN.test(need))].some((need) => missing.includes(need)));
  if (tries < CONFIG.tries || lost.includes(CONFIG.fallback)) throw new Error("No se han podido guardar: " + missing.join(", "));
  for (const path of lost) await pages.delete(path);
}

// Guarda una página visitada (una guía, por ejemplo) con los programas que
// necesita para arrancar. Si falta alguno, no la guarda.
async function keepVisitedPage(path, response) {
  const assets = await caches.open(ASSETS_CACHE);
  const needs = new Set(pathsIn(await response.clone().text(), ASSET_PATTERN).filter((need) => CODE_PATTERN.test(need)));
  await each(needs, (need) => keep(assets, need));
  await (await caches.open(PAGES_CACHE)).put(path, response);
}

// Qué falta de lo que tendría que estar guardado, mirando lo que hay de verdad.
async function leftToSave() {
  const savedIn = async (name) => new Set((await (await caches.open(name)).keys()).map((request) => new URL(request.url).pathname));
  const [pages, assets, list] = await Promise.all([savedIn(PAGES_CACHE), savedIn(ASSETS_CACHE), readList()]);
  return {
    pages: CONFIG.pages.filter((path) => !pages.has(path)),
    files: list ? list.files.filter((path) => !assets.has(path)) : CONFIG.assets,
  };
}

async function sendStatus(client, { pages, files }) {
  client.postMessage({
    type: "estado",
    version: CONFIG.version,
    pages: CONFIG.pages.length - pages.length,
    total: CONFIG.pages.length,
    missing: files.length,
    forms: { saved: await savedForms(), total: Object.keys(CONFIG.forms).length, bytes: CONFIG.formBytes },
  });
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
        const left = await leftToSave();
        await sendStatus(event.source, left);
        if (left.pages.length === 0 && left.files.length === 0) return;
        // Se instaló sin algún archivo: se prueba otra vez y se vuelve a contestar.
        const assets = await caches.open(ASSETS_CACHE);
        await each(left.files, (path) => keep(assets, path).catch(() => undefined));
        await each(left.pages, async (path) => keepVisitedPage(path, await fetchFresh(path)).catch(() => undefined));
        await sendStatus(event.source, await leftToSave());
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

// Cambia un archivo guardado por el que llega, cuando ha llegado entero: si se
// corta mientras se escribe, el navegador borra también el que había.
async function renew(cache, request, response) {
  const body = await response.arrayBuffer();
  await cache.put(request, new Response(body, { status: response.status, headers: response.headers }));
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(ASSETS_CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  const network = fetch(request)
    .then((response) => {
      if (response.ok) renew(cache, request, response.clone()).catch(() => undefined);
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
    // Si ya hay copia no se toca (ver arriba, «Páginas»).
    if (!cached && response.ok && response.type === "basic") {
      event.waitUntil(keepVisitedPage(key, response.clone()).catch(() => undefined));
    }
    return response;
  });

  try {
    if (!cached) return await network;
    let late = false;
    const timeout = new Promise((resolve) => setTimeout(() => {
      late = true;
      resolve(cached);
    }, CONFIG.timeout));
    network.then((response) => late && discard(response)).catch(() => undefined);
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
