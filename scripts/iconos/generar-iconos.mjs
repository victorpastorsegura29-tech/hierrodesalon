// Genera los iconos PNG de la app a partir del símbolo de la marca.
//
//   node scripts/iconos/generar-iconos.mjs
//
// Escribe app/apple-icon.png y public/iconos/icon-192.png, icon-512.png e
// icon-maskable-512.png. Usa `sharp`, que ya viene instalado con Next.js.
// Si cambia el símbolo, cambia también components/layout/logo.tsx,
// app/icon.svg y public/logo-simbolo.svg, que llevan las mismas medidas.

import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const INK = "#0E1110";
const PAPER = "#F4F5F0";
const FLUOR = "#D7F53B";

// Símbolo sobre una rejilla de 64: línea en y = 40, bisagra en (21, 40),
// cuchilla de 26 abierta 40° y punto de contacto en (47, 40) de radio 7.
const GRID = 64;
const LINE_Y = 40;
const HINGE_X = 21;
const CONTACT_X = 47;
const BLADE_END = [40.92, 23.29];
const STROKE = 9;
const DOT_RADIUS = 7;

/**
 * Dibuja el símbolo como SVG.
 * - `scale`: tamaño del símbolo dentro del icono (1 = ocupa todo). La línea
 *   sigue siempre hasta los bordes.
 * - `radius`: radio de la caja en unidades de la rejilla (0 = a sangre).
 */
function symbolSvg({ size, scale = 1, radius = 0 }) {
  const at = (value) => (GRID - GRID * scale) / 2 + value * scale;
  const round = (value) => Math.round(value * 100) / 100;
  const y = round(at(LINE_Y));
  const hinge = round(at(HINGE_X));
  const contact = round(at(CONTACT_X));
  const blade = BLADE_END.map((value) => round(at(value)));
  const box = radius
    ? `<clipPath id="caja"><rect width="${GRID}" height="${GRID}" rx="${radius}"/></clipPath>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${GRID} ${GRID}">
  ${box}
  <g${radius ? ' clip-path="url(#caja)"' : ""}>
    <rect width="${GRID}" height="${GRID}" fill="${INK}"/>
    <g fill="none" stroke="${PAPER}" stroke-width="${round(STROKE * scale)}" stroke-linecap="round">
      <path d="M-8 ${y}H${hinge}"/>
      <path d="M${hinge} ${y} ${blade[0]} ${blade[1]}"/>
      <path d="M${contact} ${y}H${GRID + 8}"/>
    </g>
    <circle cx="${contact}" cy="${y}" r="${round(DOT_RADIUS * scale)}" fill="${FLUOR}"/>
  </g>
</svg>`;
}

const icons = [
  // iPhone: a sangre y sin transparencia; el sistema recorta las esquinas.
  { file: "app/apple-icon.png", size: 180, opaque: true },
  // Android y escritorio: caja redondeada con las esquinas transparentes.
  { file: "public/iconos/icon-192.png", size: 192, radius: 14 },
  { file: "public/iconos/icon-512.png", size: 512, radius: 14 },
  // Adaptable: a sangre y con el símbolo al 80 %, para que quepa en cualquier
  // recorte (círculo, gota, cuadrado redondeado).
  { file: "public/iconos/icon-maskable-512.png", size: 512, scale: 0.8, opaque: true },
];

for (const icon of icons) {
  const target = path.join(ROOT, icon.file);
  await mkdir(path.dirname(target), { recursive: true });
  let image = sharp(Buffer.from(symbolSvg(icon)), { density: 72 * (icon.size / GRID) * 2 }).resize(icon.size, icon.size);
  if (icon.opaque) image = image.flatten({ background: INK });
  await image.png({ compressionLevel: 9 }).toFile(target);
  console.log(`${icon.file}: ${icon.size} px`);
}
