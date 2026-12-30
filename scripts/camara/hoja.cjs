/* eslint-disable @typescript-eslint/no-require-imports */
// Hace la hoja que se pega en la pared para colocar la instalación con la
// cámara: el PDF que se imprime (public/planos/hoja-camara.pdf) y el dibujo que
// el móvil tiene que buscar (app/planos/camara/hoja-camara.png). Salen del mismo
// dibujo y tienen que ser siempre la misma pareja: una hoja ya impresa deja de
// servir si se cambia el dibujo o sus medidas (app/planos/camara/hoja.json).
//
//   node scripts/camara/hoja.cjs
//
// El dibujo son triángulos y manchas al azar (siempre los mismos: la semilla es
// fija), en blanco, negro y grises para que valga cualquier impresora. La
// cámara necesita muchas esquinas con contraste, que no se repitan y que no sean
// iguales dándole la vuelta.

const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const sharp = require("sharp");

const ROOT = path.resolve(__dirname, "../..");
const SHEET = require(path.join(ROOT, "app/planos/camara/hoja.json"));
const PNG = path.join(ROOT, "app/planos/camara/hoja-camara.png");
const PDF = path.join(ROOT, "public/planos/hoja-camara.pdf");
/** Puntos de la imagen por milímetro. */
const PX_PER_MM = 6;

function randomizer(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** El dibujo, en milímetros. */
function drawing() {
  const { widthMm: width, heightMm: height } = SHEET;
  const random = randomizer(20261230);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const TONES = ["#000000", "#1f1f1f", "#5a5a5a", "#9a9a9a", "#d8d8d8", "#ffffff", "#ffffff", "#000000"];
  const shapes = [];
  const text = (value) => value.toFixed(2);
  // Retícula movida al azar y cada casilla partida en dos triángulos.
  const [columns, rows] = [13, 14];
  const [stepX, stepY] = [width / columns, height / rows];
  const nodes = Array.from({ length: rows + 1 }, (_, row) =>
    Array.from({ length: columns + 1 }, (_, column) => [
      column === 0 || column === columns ? column * stepX : (column + (random() - 0.5) * 0.85) * stepX,
      row === 0 || row === rows ? row * stepY : (row + (random() - 0.5) * 0.85) * stepY,
    ]),
  );
  let last = "";
  const triangle = (...corners) => {
    let tone = pick(TONES);
    while (tone === last) tone = pick(TONES);
    last = tone;
    shapes.push(`<path d="M${corners.map(([x, y]) => `${text(x)} ${text(y)}`).join("L")}Z" fill="${tone}" stroke="${tone}" stroke-width="0.1"/>`);
  };
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const [a, b, c, d] = [nodes[row][column], nodes[row][column + 1], nodes[row + 1][column + 1], nodes[row + 1][column]];
      if (random() < 0.5) {
        triangle(a, b, c);
        triangle(a, c, d);
      } else {
        triangle(a, b, d);
        triangle(b, c, d);
      }
    }
  }
  // Encima, manchas de varios tamaños: las grandes se ven de lejos y las pequeñas de cerca.
  const blot = (size) => {
    const x = size + random() * (width - 2 * size);
    const y = size + random() * (height - 2 * size);
    const [fill, line] = random() < 0.5 ? ["#000000", "#ffffff"] : ["#ffffff", "#000000"];
    const turn = (random() * 90).toFixed(1);
    const shape =
      random() < 0.4
        ? `<circle r="${text(size)}"/>`
        : `<rect x="${text(-size)}" y="${text(-size * 0.55)}" width="${text(2 * size)}" height="${text(1.1 * size)}"/>`;
    shapes.push(`<g transform="translate(${text(x)} ${text(y)}) rotate(${turn})" fill="${fill}" stroke="${line}" stroke-width="${text(Math.max(0.6, size * 0.14))}">${shape}</g>`);
  };
  for (const [count, size] of [[5, 19], [12, 9], [36, 3.6], [60, 1.6]]) for (let i = 0; i < count; i++) blot(size * (0.75 + random() * 0.5));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" style="display:block;width:100%;height:100%"><rect width="${width}" height="${height}" fill="#fff"/>${shapes.join("")}</svg>`;
}

const font = (name) => `data:font/woff2;base64,${fs.readFileSync(path.join(ROOT, "app/fonts", name)).toString("base64")}`;

function page(svg) {
  const { paperWidthMm, paperHeightMm, widthMm, heightMm, topMm } = SHEET;
  const left = (paperWidthMm - widthMm) / 2;
  const middle = topMm + heightMm / 2;
  const symbol = fs.readFileSync(path.join(ROOT, "public/logo-simbolo.svg"), "utf8");
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Hoja para ver la instalación con la cámara</title><style>
@font-face{font-family:Archivo;src:url(${font("archivo-latin.woff2")}) format("woff2");font-weight:100 900}
@font-face{font-family:Atkinson;src:url(${font("atkinson-next-latin.woff2")}) format("woff2");font-weight:200 800}
@page{size:${paperWidthMm}mm ${paperHeightMm}mm;margin:0}
*{box-sizing:border-box;margin:0}
body{position:relative;width:${paperWidthMm}mm;height:${paperHeightMm}mm;overflow:hidden;background:#fff;color:#000;font:11pt/1.35 Atkinson,sans-serif}
.dibujo{position:absolute;left:${left}mm;top:${topMm}mm;width:${widthMm}mm;height:${heightMm}mm}
.lado{position:absolute;width:8mm;border-top:0.35mm solid #000;top:${middle}mm}
.alto{position:absolute;height:8mm;border-left:0.35mm solid #000;left:${paperWidthMm / 2}mm}
.pie{position:absolute;left:${left}mm;top:${topMm + heightMm + 5}mm;width:${widthMm}mm;display:grid;grid-template-columns:1fr 104mm;gap:8mm}
h1{white-space:nowrap;font:800 12.5pt/1.1 Archivo,sans-serif;margin-bottom:2mm}
ol{padding-left:5mm}li{margin-bottom:1mm}
.arriba{display:flex;align-items:center;gap:3mm;font:800 20pt/1 Archivo,sans-serif}
.regla{position:relative;width:100mm;height:6mm;margin-top:3mm;border:solid #000;border-width:0 0.35mm 0.35mm}
.regla i{position:absolute;bottom:0;width:0;height:3mm;border-left:0.25mm solid #000}
.marcaweb{display:flex;align-items:center;gap:2mm;margin-top:7mm;font-weight:700}.marcaweb svg{width:8mm;height:8mm}
</style></head><body>
<div class="dibujo">${svg}</div>
<div class="lado" style="left:3mm"></div><div class="lado" style="right:3mm"></div>
<div class="alto" style="top:4mm"></div><div class="alto" style="bottom:5mm"></div>
<div class="pie">
<div><p class="arriba"><svg width="11mm" height="13mm" viewBox="0 0 11 13"><path d="M5.5 0 11 6H7.5V13H3.5V6H0Z"/></svg>ARRIBA</p>
<p style="margin-top:3mm">Las rayas de los bordes marcan el centro del dibujo.</p>
<p class="marcaweb">${symbol}instalacalc.es</p></div>
<div><h1>Hoja para ver la instalación con la cámara</h1>
<ol><li>Imprímela al 100 %, sin «ajustar a la página».</li><li>Pégala lisa y a nivel, donde te diga la web.</li><li>Vale la misma para todos tus planos.</li></ol>
<div class="regla">${Array.from({ length: 9 }, (_, i) => `<i style="left:${(i + 1) * 10}mm"></i>`).join("")}</div>
<p style="font-size:9.5pt;margin-top:1mm">Esta regla tiene que medir 10 cm justos.</p></div>
</div></body></html>`;
}

async function main() {
  const svg = drawing();
  const browser = await chromium.launch();
  try {
    const tab = await browser.newPage({ viewport: { width: SHEET.widthMm * PX_PER_MM, height: SHEET.heightMm * PX_PER_MM } });
    await tab.setContent(`<style>*{margin:0}body{width:100vw;height:100vh}</style>${svg}`);
    await sharp(await tab.screenshot()).greyscale().png({ palette: true, colours: 16, compressionLevel: 9 }).toFile(PNG);
    await tab.setContent(page(svg));
    await tab.evaluate(() => document.fonts.ready);
    fs.mkdirSync(path.dirname(PDF), { recursive: true });
    await tab.pdf({ path: PDF, preferCSSPageSize: true, printBackground: true });
  } finally {
    await browser.close();
  }
  for (const file of [PNG, PDF]) console.log(path.relative(ROOT, file), `${Math.round(fs.statSync(file).size / 1024)} KB`);
}

main();
