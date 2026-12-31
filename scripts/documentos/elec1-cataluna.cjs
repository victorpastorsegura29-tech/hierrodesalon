/* eslint-disable @typescript-eslint/no-require-imports */
// Prepara el fondo del certificado de Cataluña (ELEC-1), que se publica como
// un formulario XFA dinámico: el PDF no trae hojas dibujadas, solo la
// descripción del formulario, y los lectores normales enseñan «Please wait».
// Se dibuja con pdf.js en Chromium, como lo haría Firefox, y se imprime a PDF.
// Con --casillas escribe además la posición de cada casilla, en puntos.
//
// Uso:  node scripts/documentos/elec1-cataluna.cjs elec1.pdf salida.pdf [--casillas]
//
// El PDF es un archivo descargado: el formulario se dibuja con sus programas
// (JavaScript) desactivados y sin acceso a la red.
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const [input, output] = process.argv.slice(2);
const PDFJS = path.join(__dirname, "../../node_modules/pdfjs-dist");
const ORIGIN = "http://impreso.invalid/";
// El formulario pide Arial y, si no la encuentra, saldría con Times: Liberation Sans tiene sus mismas medidas
const PAGE = `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="pdfjs/web/pdf_viewer.css">
<style>body{margin:0}@page{margin:0}.hoja{position:relative;break-after:page;overflow:hidden}.hoja *{font-family:"Liberation Sans"!important}
.xfaTextfield,.xfaSelect,textarea{background:none!important}</style><div id="r" class="pdfViewer"></div>
<script type="module">
import * as pdfjs from "./pdfjs/build/pdf.mjs";
pdfjs.GlobalWorkerOptions.workerSrc = "./pdfjs/build/pdf.worker.mjs";
const doc = await pdfjs.getDocument({ url: "impreso.pdf", enableXfa: true, enableScripting: false, standardFontDataUrl: "./pdfjs/standard_fonts/" }).promise;
const scale = 96 / 72;
for (let n = 1; n <= doc.numPages; n += 1) {
  const page = await doc.getPage(n);
  const viewport = page.getViewport({ scale });
  const sheet = document.createElement("div");
  sheet.className = "hoja";
  sheet.style.cssText = \`width:\${viewport.width}px;height:\${viewport.height}px;--scale-factor:\${scale};--total-scale-factor:\${scale}\`;
  document.getElementById("r").append(sheet);
  const layer = document.createElement("div");
  sheet.append(layer);
  pdfjs.XfaLayer.render({ viewport: viewport.clone({ dontFlip: true }), div: layer, xfaHtml: await page.getXfa(), annotationStorage: doc.annotationStorage, linkService: { addLinkAttributes() {} }, intent: "print" });
}
window.listo = doc.numPages;
</script>`;

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.on("pageerror", (error) => console.error(error.message));
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (!url.startsWith(ORIGIN)) return route.abort();
    const name = decodeURIComponent(new URL(url).pathname.slice(1));
    if (name === "") return route.fulfill({ contentType: "text/html", body: PAGE });
    if (name === "impreso.pdf") return route.fulfill({ contentType: "application/pdf", body: fs.readFileSync(input) });
    const file = path.join(PDFJS, name.replace(/^pdfjs\//, ""));
    if (!name.startsWith("pdfjs/") || !file.startsWith(PDFJS) || !fs.existsSync(file)) return route.fulfill({ status: 404 });
    return route.fulfill({ contentType: name.endsWith(".css") ? "text/css" : name.endsWith(".mjs") ? "text/javascript" : "application/octet-stream", body: fs.readFileSync(file) });
  });
  await page.goto(ORIGIN);
  await page.waitForFunction("window.listo", undefined, { timeout: 30000 });
  await page.waitForTimeout(500);
  // Dos párrafos de la hoja 2 tocan la raya de al lado con el alto de renglón del navegador: se arriman lo justo
  await page.evaluate(() => {
    const smallest = (start) => [...document.querySelectorAll(".hoja *")].filter((node) => node.textContent.trim().startsWith(start)).at(-1);
    const text = smallest("d'acord amb les prescripcions");
    text.parentElement.style.lineHeight = "14.6px";
    const notes = smallest("1. Aquest certificat empara").parentElement;
    notes.style.position = "relative";
    notes.style.top = "3px";
  });
  await page.pdf({ path: output, width: "8.264in", height: "11.681in", printBackground: true });
  if (process.argv.includes("--casillas")) {
    const fields = await page.evaluate(() =>
      [...document.querySelectorAll("input,select,textarea")].map((field) => {
        const sheets = [...document.querySelectorAll(".hoja")];
        const sheet = field.closest(".hoja");
        const top = sheet.getBoundingClientRect();
        const box = field.getBoundingClientRect();
        const pt = (value) => Math.round(value * 7.5) / 10;
        const options = field.tagName === "SELECT" ? [...field.options].map((option) => option.text).join(" / ") : "";
        return [sheets.indexOf(sheet) + 1, field.type, field.getAttribute("aria-label") ?? "", pt(box.x - top.x), pt(box.y - top.y), pt(box.width), pt(box.height), options].join(" | ");
      }),
    );
    console.log(fields.join("\n"));
  }
  await browser.close();
})();
