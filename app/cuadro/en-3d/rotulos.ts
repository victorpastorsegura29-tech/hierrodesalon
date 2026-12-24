// Lo que va impreso en el cuadro: el nombre y el calibre de cada aparato, la
// letra de cada borna, las etiquetas de los circuitos en la tapa y la placa del
// instalador. Se pinta una vez en un lienzo y se reparte por las caras.

import * as THREE from "three";
import { DEVICES } from "@/lib/cuadro/aparatos";
import { MM, type Device3D, type Scene3D } from "@/lib/cuadro/escena3d";
import type { Panel } from "@/lib/cuadro/modelo";
import { clipText, wrapText } from "@/app/planos/visor/texto-lienzo";
import { RIM, UNIT } from "./piezas";

const INK = "#15191a";
const SOFT = "#5a625d";

/** Un recorte del lienzo, en milímetros. */
interface Cell {
  width: number;
  height: number;
  paint: (context: CanvasRenderingContext2D) => void;
  x: number;
  y: number;
}

/** Reparte los recortes en baldas. Devuelve lo que ocupan. */
export function packShelves(cells: Array<Pick<Cell, "width" | "height" | "x" | "y">>, width: number): number {
  const order = [...cells].sort((a, b) => b.height - a.height || b.width - a.width);
  let x = 0;
  let y = 0;
  let shelf = 0;
  for (const cell of order) {
    if (x > 0 && x + cell.width > width) {
      x = 0;
      y += shelf + 1;
      shelf = 0;
    }
    cell.x = x;
    cell.y = y;
    x += cell.width + 1;
    shelf = Math.max(shelf, cell.height);
  }
  return y + shelf;
}

const familyOf = (name: string, fallback: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

interface Fonts {
  display: string;
  mono: string;
}

/** Texto centrado que se encoge si no cabe. */
function fitText(context: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, width: number, font: (size: number) => string) {
  context.font = font(size);
  const measured = context.measureText(text).width;
  if (measured > width) context.font = font((size * width) / measured);
  context.fillText(text, x, y);
}

/** Etiqueta de tinta con el nombre del aparato: no se confunde con el calibre, que va impreso debajo. */
function sticker(context: CanvasRenderingContext2D, text: string, x: number, y: number, width: number, fonts: Fonts) {
  context.fillStyle = INK;
  context.beginPath();
  context.roundRect(x - width / 2, y - 4, width, 8, 1.1);
  context.fill();
  context.fillStyle = "#ffffff";
  fitText(context, text, x, y + 0.25, 7.2, width - 2, (size) => `800 ${size}px ${fonts.display}`);
}

/** Pinta el frontal de un aparato. El origen es su centro y la y va hacia abajo. */
function paintDevice(context: CanvasRenderingContext2D, item: Device3D, panel: Panel, fonts: Fonts) {
  const { device } = item;
  const width = item.x1 - item.x0;
  const quarter = width / 4;
  const spec = DEVICES[device.kind];
  const display = (weight: number) => (size: number) => `${weight} ${size}px ${fonts.display}`;
  const mono = (weight: number) => (size: number) => `${weight} ${size}px ${fonts.mono}`;
  context.textAlign = "center";
  context.textBaseline = "middle";

  // Letra de cada borna, entre el tornillo y el frontal
  context.fillStyle = INK;
  for (const [list, side] of [
    [spec.top, -1],
    [spec.bottom, 1],
  ] as const)
    for (const terminal of list) fitText(context, terminal.label, width * (terminal.x - 0.5), side * 26.9, 3.6, 7.4, mono(700));

  const top = -16;
  const second = -8.4;
  const below = 17.6;
  const mark = (text: string, x: number, y: number, size: number, room: number, color = INK, font = display(700)) => {
    context.fillStyle = color;
    fitText(context, text, x, y, size, room, font);
  };

  if (device.kind === "iga") {
    sticker(context, device.name, -quarter + 0.3, top, 15.6, fonts);
    mark(`${device.ratingA} A`, quarter - 0.3, top + 0.2, 7.4, 15.4, INK, display(800));
    mark("Interruptor general", 0, second, 3.1, 32, SOFT, display(600));
    trippers(context, -5.5, below);
    mark("230 V", 6.5, below, 3.1, 14, SOFT, mono(600));
  } else if (device.kind === "id") {
    sticker(context, device.name, -quarter + 0.3, top, 15.6, fonts);
    mark(`${device.ratingA} A`, quarter - 0.3, top + 0.2, 7.4, 15.4, INK, display(800));
    mark("30 mA", quarter - 0.3, second + 1.2, 5, 15.2, INK, display(700));
    mark("Diferencial", -quarter + 0.3, second, 3.1, 15.4, SOFT, display(600));
    if (device.rcdClass === "A") classA(context, quarter - 0.4, 1.6);
    toroid(context, -quarter + 0.6, below);
  } else if (device.kind === "pia") {
    sticker(context, device.name, 0, top, Math.min(15.8, width - 1.6), fonts);
    mark(`C${device.ratingA}`, 0, second, 6.4, 15, INK, display(800));
    trippers(context, 0, below);
  } else if (device.kind === "tele") {
    sticker(context, device.name, 0, top, 15.6, fonts);
    mark("Telerruptor", 0, second, 2.9, 15.6, SOFT, display(600));
  } else if (device.kind === "mint") {
    sticker(context, device.name, 0, top, 15.6, fonts);
    mark(device.seconds >= 60 && device.seconds % 60 === 0 ? `${device.seconds / 60} min` : `${device.seconds} s`, 0, second, 5, 15.4, INK, display(700));
    // Escala de la ruleta
    context.strokeStyle = SOFT;
    context.lineWidth = 0.4;
    for (let step = 0; step <= 8; step++) {
      const angle = ((step / 8) * 270 - 135) * (Math.PI / 180);
      context.beginPath();
      context.moveTo(Math.sin(angle) * 6.3, 4 - Math.cos(angle) * 6.3);
      context.lineTo(Math.sin(angle) * 7.6, 4 - Math.cos(angle) * 7.6);
      context.stroke();
    }
  } else {
    const contactor = device.kind === "cont";
    sticker(context, device.name, contactor ? -quarter + 0.3 : 0, top, 15.6, fonts);
    if (contactor) mark("Contactor", quarter - 0.3, top, 3.6, 15.6, SOFT, display(600));
    else mark("Relé", 0, second, 3.4, 15.4, SOFT, display(600));
    coilAndContacts(context, 0, 1.4, contactor ? 2 : 1);
  }
  void panel;
}

const pen = (context: CanvasRenderingContext2D, color = SOFT, width = 0.42) => {
  context.strokeStyle = color;
  context.lineWidth = width;
  context.lineCap = "round";
  context.lineJoin = "round";
};

/** Dibujo del disparo térmico (escalón) y del magnético (arco), como los que llevan impresos. */
function trippers(context: CanvasRenderingContext2D, x: number, y: number) {
  pen(context);
  context.beginPath();
  context.moveTo(x - 6, y);
  context.lineTo(x - 4, y);
  context.lineTo(x - 4, y - 1.9);
  context.lineTo(x - 1.4, y - 1.9);
  context.lineTo(x - 1.4, y);
  context.lineTo(x + 0.8, y);
  context.arc(x + 2.5, y, 1.7, Math.PI, 0);
  context.lineTo(x + 6, y);
  context.stroke();
}

/** Toroidal del diferencial: los dos conductores por dentro de un aro. */
function toroid(context: CanvasRenderingContext2D, x: number, y: number) {
  pen(context);
  context.beginPath();
  context.ellipse(x, y, 4.6, 1.5, 0, 0, Math.PI * 2);
  context.stroke();
  context.beginPath();
  for (const side of [-1.3, 1.3]) {
    context.moveTo(x + side, y - 3);
    context.lineTo(x + side, y + 3);
  }
  context.stroke();
}

/** Símbolo de clase A: onda entera y medias ondas. */
function classA(context: CanvasRenderingContext2D, x: number, y: number) {
  pen(context, INK, 0.4);
  context.strokeRect(x - 6, y - 3.6, 12, 7.2);
  context.beginPath();
  for (let step = 0; step <= 24; step++) {
    const at = step / 24;
    context[step === 0 ? "moveTo" : "lineTo"](x - 4.6 + at * 9.2, y - 1.5 - Math.sin(at * Math.PI * 2) * 1.3);
  }
  for (const from of [-4.6, 0]) {
    for (let step = 0; step <= 12; step++) context[step === 0 && from < 0 ? "moveTo" : "lineTo"](x + from + (step / 12) * 3, y + 2.5 - Math.sin((step / 12) * Math.PI) * 1.9);
    context.lineTo(x + from + 4.6, y + 2.5);
  }
  context.stroke();
}

/** Bobina y contactos abiertos de un relé o un contactor. */
function coilAndContacts(context: CanvasRenderingContext2D, x: number, y: number, poles: number) {
  pen(context, INK, 0.45);
  const left = x - 3.4 - (poles - 1) * 2.4;
  context.strokeRect(left - 2.4, y - 1.6, 4.8, 3.2);
  context.beginPath();
  context.moveTo(left, y - 5);
  context.lineTo(left, y - 1.6);
  context.moveTo(left, y + 1.6);
  context.lineTo(left, y + 5);
  for (let pole = 0; pole < poles; pole++) {
    const at = left + 7 + pole * 4.8;
    context.moveTo(at, y - 5);
    context.lineTo(at, y - 1.8);
    context.moveTo(at, y + 5);
    context.lineTo(at, y + 1.8);
    context.lineTo(at - 2, y - 1.6);
  }
  context.stroke();
  context.setLineDash([0.8, 0.7]);
  context.beginPath();
  context.moveTo(left + 2.4, y);
  context.lineTo(left + 6 + (poles - 1) * 4.8, y);
  context.stroke();
  context.setLineDash([]);
}

/** Alto de la tira de etiquetas de la tapa. */
const STRIP = 15;

/** Tira de etiquetas de una fila: el nombre de cada circuito y para qué es. */
function paintStrip(context: CanvasRenderingContext2D, items: readonly Device3D[], x0: number, width: number, fonts: Fonts) {
  context.fillStyle = "#ffffff";
  context.strokeStyle = "#b9bfb8";
  context.lineWidth = 0.25;
  context.beginPath();
  context.roundRect(0.2, 0.2, width - 0.4, STRIP - 0.4, 0.8);
  context.fill();
  context.stroke();
  context.textAlign = "center";
  context.textBaseline = "alphabetic";
  for (const item of items) {
    const { device } = item;
    const [left, right] = [item.x0 - x0, item.x1 - x0];
    const middle = (left + right) / 2;
    const room = right - left - 1.6;
    context.strokeStyle = "#d3d7d1";
    context.beginPath();
    for (const x of [left, right]) {
      context.moveTo(x, 1.4);
      context.lineTo(x, STRIP - 1.4);
    }
    context.stroke();
    context.fillStyle = INK;
    fitText(context, device.name, middle, 5.9, 5, room, (size) => `800 ${size}px ${fonts.display}`);
    const use = device.circuit?.use ?? (device.kind === "iga" ? "General" : device.kind === "id" ? "Diferencial" : DEVICES[device.kind].name);
    context.font = `500 2.55px ${fonts.display}`;
    context.fillStyle = "#3a413d";
    wrapText(use, room, 3, (text) => context.measureText(text).width).forEach((line, at) => context.fillText(line, middle, 8.9 + at * 2.6));
  }
}

const PLACARD = { width: 92, height: 31 } as const;

/** Placa que tiene que poner el instalador (ITC-BT-26, apdo. 5): el nombre y la fecha se dejan en blanco. */
function paintPlacard(context: CanvasRenderingContext2D, name: string, panel: Panel, fonts: Fonts) {
  const { width, height } = PLACARD;
  context.fillStyle = "#eef0eb";
  context.strokeStyle = "#8d948e";
  context.lineWidth = 0.4;
  context.beginPath();
  context.roundRect(0.4, 0.4, width - 0.8, height - 0.8, 2);
  context.fill();
  context.stroke();
  context.textBaseline = "alphabetic";
  context.textAlign = "left";
  context.fillStyle = INK;
  const display = (weight: number, size: number) => {
    context.font = `${weight} ${size}px ${fonts.display}`;
  };
  display(800, 5.4);
  context.fillText(clipText(name, width - 12, (text) => context.measureText(text).width), 6, 8.6);
  display(600, 3.7);
  context.fillStyle = "#3a413d";
  context.fillText(`Interruptor general de ${panel.setup.mainBreakerA} A · 230 V`, 6, 14.4);
  context.strokeStyle = "#8d948e";
  context.lineWidth = 0.3;
  for (const [label, y] of [
    ["Instalador", 20.8],
    ["Fecha", 26.6],
  ] as const) {
    context.fillText(label, 6, y);
    context.beginPath();
    context.moveTo(27, y + 0.4);
    context.lineTo(width - 6, y + 0.4);
    context.stroke();
  }
}

/** Malla de recortes: cada uno, un rectángulo de cara a quien mira. */
class Quads {
  private positions: number[] = [];
  private uvs: number[] = [];
  private index: number[] = [];

  add(x0: number, y0: number, x1: number, y1: number, z: number, uv: readonly [u0: number, v0: number, u1: number, v1: number]) {
    const at = this.positions.length / 3;
    for (const [x, y] of [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ])
      this.positions.push(x * UNIT, y * UNIT, z * UNIT);
    const [u0, v0, u1, v1] = uv;
    this.uvs.push(u0, v0, u1, v0, u1, v1, u0, v1);
    this.index.push(at, at + 1, at + 2, at, at + 2, at + 3);
  }

  geometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(this.positions.map((_, at) => (at % 3 === 2 ? 1 : 0)), 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.setIndex(this.index);
    return geometry;
  }
}

export interface Prints {
  texture: THREE.CanvasTexture;
  devices: THREE.BufferGeometry;
  cover: THREE.BufferGeometry;
}

/** Pinta todos los rótulos. `budget`: píxeles que puede ocupar el lienzo. */
export function buildPrints(scene: Scene3D, panel: Panel, name: string, budget: number, anisotropy: number): Prints {
  const fonts: Fonts = { display: familyOf("--font-display", "Arial, sans-serif"), mono: familyOf("--font-mono", "monospace") };
  const { deviceHeight } = MM;
  const deviceCells = scene.devices.map((item): Cell & { item: Device3D } => ({
    item,
    width: item.x1 - item.x0,
    height: deviceHeight,
    x: 0,
    y: 0,
    paint: (context) => {
      context.translate((item.x1 - item.x0) / 2, deviceHeight / 2);
      paintDevice(context, item, panel, fonts);
    },
  }));
  const stripCells = scene.rows.flatMap((row, at) => {
    const items = scene.devices.filter((item) => item.row === at);
    if (items.length === 0) return [];
    const [x0, x1] = [items[0].x0, items[items.length - 1].x1];
    const cell: Cell & { x0: number; top: number } = { x0, top: row.y - MM.window / 2 - RIM - 2.4, width: x1 - x0, height: STRIP, x: 0, y: 0, paint: (context) => paintStrip(context, items, x0, x1 - x0, fonts) };
    return [cell];
  });
  const placard: Cell = { ...PLACARD, x: 0, y: 0, paint: (context) => paintPlacard(context, name, panel, fonts) };
  const cells: Cell[] = [...deviceCells, ...stripCells, placard];

  const area = cells.reduce((sum, cell) => sum + (cell.width + 1) * (cell.height + 1), 0) * 1.12;
  const widest = Math.max(...cells.map((cell) => cell.width));
  const width = Math.max(widest, Math.sqrt(area * 1.4));
  const height = packShelves(cells, width);
  const density = Math.min(12, Math.sqrt(budget / (width * height)), 4096 / width, 4096 / height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * density);
  canvas.height = Math.ceil(height * density);
  const context = canvas.getContext("2d");
  if (context) {
    // Archivo, algo estrecha: como en el resto de la web
    if ("fontStretch" in context) context.fontStretch = "semi-condensed";
    for (const cell of cells) {
      context.save();
      context.scale(density, density);
      context.translate(cell.x, cell.y);
      context.beginPath();
      context.rect(0, 0, cell.width, cell.height);
      context.clip();
      cell.paint(context);
      context.restore();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;

  const [w, h] = [canvas.width / density, canvas.height / density];
  /** Trozo de un recorte: `from` y `to`, medidos desde su borde de arriba. */
  const uv = (cell: Cell, from = 0, to = cell.height): readonly [number, number, number, number] => [cell.x / w, 1 - (cell.y + to) / h, (cell.x + cell.width) / w, 1 - (cell.y + from) / h];
  const devices = new Quads();
  const half = deviceHeight / 2;
  const nose = MM.window / 2 - 2.1;
  const shoulder = [MM.window / 2 + 1.6, half - 1.6] as const;
  for (const cell of deviceCells) {
    const { item } = cell;
    devices.add(item.x0, item.y - nose, item.x1, item.y + nose, MM.nose + 0.03, uv(cell, half - nose, half + nose));
    devices.add(item.x0, item.y + shoulder[0], item.x1, item.y + shoulder[1], MM.shoulder + 0.03, uv(cell, half - shoulder[1], half - shoulder[0]));
    devices.add(item.x0, item.y - shoulder[1], item.x1, item.y - shoulder[0], MM.shoulder + 0.03, uv(cell, half + shoulder[0], half + shoulder[1]));
  }
  const cover = new Quads();
  const front = MM.cover + 3.4 + 0.04;
  for (const cell of stripCells) cover.add(cell.x0, cell.top - STRIP, cell.x0 + cell.width, cell.top, front, uv(cell));
  const last = scene.rows[scene.rows.length - 1];
  const placardTop = last.y - MM.window / 2 - RIM - 2.4 - STRIP - 13;
  cover.add(-PLACARD.width / 2, placardTop - PLACARD.height, PLACARD.width / 2, placardTop, front, uv(placard));
  return { texture, devices: devices.geometry(), cover: cover.geometry() };
}
