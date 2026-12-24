/* eslint-disable @typescript-eslint/no-require-imports */
// Genera la imagen al compartir (1200 × 630) de cada calculadora, herramienta y
// guía, con el mismo estilo que app/opengraph-image.png: fondo tinta con
// rejilla, símbolo y nombre, el titular de la página y sus normas.
//
//   npx next build
//   node scripts/og/generar-og.cjs
//   npx next build   (otra vez, para que la web publique las imágenes nuevas)
//
// Para una sola página: node scripts/og/generar-og.cjs /planos/dibujar
//
// Lee el titular (h1) y la etiqueta de norma de cada página ya compilada en
// out/, así que nunca hay un texto escrito dos veces. Escribe:
//  - calculadoras y herramientas: app/<ruta>/opengraph-image.png y su .alt.txt
//    (Next.js las pone solas en las etiquetas og:image y twitter:image);
//  - guías: public/og/guias/<slug>.png (las enlaza app/guias/[slug]/page.tsx).
// Hay que volver a lanzarlo al crear una página o cambiar su titular o su
// norma. tests/base/imagenes-compartir.test.ts avisa si falta alguna.
//
// Usa Playwright (como las pruebas de tests/navegador) y sharp, que viene con
// Next.js, para dejar los PNG en paleta y que pesen poco.

const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const sharp = require("sharp");

const ROOT = path.resolve(__dirname, "../..");
const OUT = path.join(ROOT, "out");

const INK = "#0E1110";
const PAPER = "#F4F5F0";
const FLUOR = "#D7F53B";

/** Herramientas que no están en /electricidad ni en /ict. */
const TOOLS = ["/planos", "/planos/dibujar", "/planos/bloques", "/documentos", "/presupuesto", "/cuadro", "/acta-pruebas", "/partes"];

/** Páginas con su archivo compilado y dónde va su imagen. */
function pages() {
  const list = [];
  for (const folder of ["electricidad", "ict"]) {
    for (const file of fs.readdirSync(path.join(OUT, folder)).filter((name) => name.endsWith(".html"))) {
      const route = `/${folder}/${file.replace(/\.html$/, "")}`;
      list.push({ route, html: path.join(OUT, `${route}.html`), image: path.join(ROOT, "app", route, "opengraph-image.png") });
    }
  }
  for (const route of TOOLS) {
    list.push({ route, html: path.join(OUT, `${route}.html`), image: path.join(ROOT, "app", route, "opengraph-image.png") });
  }
  for (const file of fs.readdirSync(path.join(OUT, "guias")).filter((name) => name.endsWith(".html"))) {
    const slug = file.replace(/\.html$/, "");
    list.push({ route: `/guias/${slug}`, html: path.join(OUT, "guias", file), image: path.join(ROOT, "public", "og", "guias", `${slug}.png`), guide: true });
  }
  return list;
}

const decode = (text) =>
  text
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

/** Titular y norma de una página compilada. */
function readPage(file) {
  const html = fs.readFileSync(file, "utf8");
  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html);
  if (!h1) throw new Error(`Sin <h1>: ${file}`);
  const norm = /Norma de referencia: <\/span>([^<]+)</.exec(html);
  // Un titular muy corto («Presupuesto») dice poco al compartir: entonces vale el <title>
  const heading = decode(h1[1]);
  const tag = /<title>([^<]*)<\/title>/.exec(html);
  const title = heading.length < 20 && tag ? decode(tag[1]).replace(/ \| InstalaCalc$/, "") : heading;
  return { title, norm: norm ? decode(norm[1]) : null };
}

/** Símbolo de la marca en negativo (caja flúor), como en app/opengraph-image.png. */
const SYMBOL = `<svg viewBox="0 0 64 64" width="84" height="84" aria-hidden="true">
  <clipPath id="caja"><rect width="64" height="64" rx="14"/></clipPath>
  <g clip-path="url(#caja)">
    <rect width="64" height="64" fill="${FLUOR}"/>
    <g fill="none" stroke="${INK}" stroke-width="9" stroke-linecap="round">
      <path d="M-8 40H21"/><path d="M21 40 40.92 23.29"/><path d="M47 40H72"/>
    </g>
    <circle cx="47" cy="40" r="7" fill="${INK}"/>
  </g>
</svg>`;

const escape = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const fontUrl = (name) => `file://${path.join(ROOT, "app", "fonts", name)}`;

function pageHtml({ title, norm }) {
  // Hasta cuatro trozos de la norma («REBT», «ITC-BT-19»...): solo los que
  // nombran una norma, no los textos como «Fórmulas generales».
  const chips = norm ? norm.split(" · ").filter((part) => /\d|REBT|ICT/.test(part)).slice(0, 4) : [];
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>
@font-face { font-family: Archivo; src: url(${fontUrl("archivo-latin.woff2")}) format("woff2"); font-weight: 500 900; font-stretch: 85% 100%; }
@font-face { font-family: Mono; src: url(${fontUrl("jetbrains-mono-latin.woff2")}) format("woff2"); font-weight: 100 800; }
@font-face { font-family: Mono; src: url(${fontUrl("jetbrains-mono-tecnico.woff2")}) format("woff2"); font-weight: 100 800; }
* { margin: 0; box-sizing: border-box; }
html, body { width: 1200px; height: 630px; }
body {
  background-color: ${INK};
  background-image: linear-gradient(rgba(244,245,240,.055) 1px, transparent 1px), linear-gradient(90deg, rgba(244,245,240,.055) 1px, transparent 1px);
  background-size: 40px 40px; background-position: -1px -1px;
  color: ${PAPER}; font-family: Archivo, sans-serif; padding: 72px 80px 72px;
  display: flex; flex-direction: column;
}
.brand { display: flex; align-items: center; gap: 22px; font-weight: 800; font-size: 54px; letter-spacing: -0.02em; font-stretch: 92%; }
h1 { margin-top: auto; font-weight: 800; font-stretch: 88%; line-height: 1.02; letter-spacing: -0.03em; max-width: 1040px; text-wrap: balance; }
.foot { margin-top: auto; padding-top: 40px; display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; font-family: Mono, monospace; }
.chips { display: flex; flex-wrap: wrap; gap: 14px; max-width: 760px; }
.chip { border: 1.5px solid rgba(244,245,240,.25); padding: 12px 16px; font-size: 22px; letter-spacing: .06em; text-transform: uppercase; color: rgba(244,245,240,.8); white-space: nowrap; }
.url { color: ${FLUOR}; font-size: 26px; white-space: nowrap; }
</style></head><body>
<div class="brand">${SYMBOL}<span>InstalaCalc</span></div>
<h1 id="titulo">${escape(title)}</h1>
<div class="foot"><div class="chips">${chips.map((chip) => `<span class="chip">${escape(chip)}</span>`).join("")}</div><span class="url">instalacalc.es</span></div>
</body></html>`;
}

(async () => {
  if (!fs.existsSync(OUT)) throw new Error("Falta out/: lanza antes «npx next build».");
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  const wanted = process.argv.slice(2);
  for (const entry of pages().filter(({ route }) => wanted.length === 0 || wanted.includes(route))) {
    const data = readPage(entry.html);
    await page.setContent(pageHtml(data), { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    // Titular lo más grande posible sin pasar de tres líneas ni salirse
    await page.evaluate(() => {
      const title = document.getElementById("titulo");
      for (let size = 76; size >= 44; size -= 2) {
        title.style.fontSize = `${size}px`;
        const lines = Math.round(title.getBoundingClientRect().height / (size * 1.02));
        if (lines <= 3 && document.body.scrollHeight <= 630) break;
      }
    });
    const png = await page.screenshot({ type: "png" });
    fs.mkdirSync(path.dirname(entry.image), { recursive: true });
    await sharp(png).png({ palette: true, quality: 95, compressionLevel: 9 }).toFile(entry.image);
    if (!entry.guide) fs.writeFileSync(entry.image.replace(/\.png$/, ".alt.txt"), `${data.title} · InstalaCalc`);
    console.log(`${path.relative(ROOT, entry.image)}  ${data.title}${data.norm ? `  [${data.norm}]` : ""}`);
  }
  await browser.close();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
