// El cuadro para verlo con la cámara: el mismo de /cuadro (con sus aparatos, sus
// calibres y las etiquetas de cada circuito), a tamaño real y tal como queda en
// casa: empotrado, con el marco a ras de la pared, o en su caja de superficie.
//
// Va sin puerta o con la puerta blanca cerrada. Con la de cristal el visor del
// iPhone refleja las luces de la habitación y no se ve lo de dentro.

import * as THREE from "three";
import { buildCase, buildCover, buildFronts, controlsOf, dialGeometry, FINISH, LEVER, LEVER_AXIS_Z, leverGeometry, pilotGeometry, testGeometry, UNIT } from "@/app/cuadro/en-3d/piezas";
import { buildPrints, type Prints } from "@/app/cuadro/en-3d/rotulos";
import type { PieceChoice } from "@/lib/pared/catalogo";
import { buildScene, MM, type Scene3D } from "@/lib/cuadro/escena3d";
import type { Panel } from "@/lib/cuadro/modelo";
import type { CameraMesh, CameraPicture } from "@/lib/pared/usdz";
import { SKIN } from "./acabados";
import { rounded, Shape, slab } from "./formas";
import { MeshCollector } from "./mallas";

/** El cuadro que se enseña y el nombre de su placa. */
export interface PanelModel {
  panel: Panel;
  /** Módulos que ocupa cada PIA de fase y neutro. */
  breakerModules: 1 | 2;
  name: string;
}

/** Unidades del dibujo del cuadro (100 mm) a metros. */
const TO_METERS = 0.001 / UNIT;
/** Píxeles del dibujo de los rótulos: se leen a un palmo y el archivo no pesa. */
const PRINT_BUDGET = 2_000_000;
/** Lo que se separa cada rótulo de la cara en la que va impreso. */
const LIFT_M = 0.0001;

/**
 * Con la cámara no hacen falta los huecos que el dibujo deja para los cables:
 * filas a 125 mm y los márgenes de una caja de verdad, en milímetros.
 */
const CLOSE = { pitch: 125, above: 78, below: 118, side: 34 };
/** Marco de empotrar: lo que se come de pared por cada lado, lo que pisa la tapa y lo que sale. */
const FRAME = { out: 15, over: 4, front: 13, round: 5 };
/** Cara de la tapa en el cuadro empotrado. */
const COVER_FRONT = 7.5;
/** Cara de la tapa en el dibujo del cuadro. */
const DRAWN_COVER_FRONT = MM.cover + 3.4;

/** El mismo cuadro con las filas juntas y centrado en el origen. */
export function tightScene(scene: Scene3D): Scene3D {
  const count = scene.rows.length;
  const height = CLOSE.below + (count - 1) * CLOSE.pitch + CLOSE.above;
  const y = (row: number) => CLOSE.below + (count - 1 - row) * CLOSE.pitch - height / 2;
  return {
    ...scene,
    box: { ...scene.box, left: scene.rows[0].x0 - CLOSE.side, right: scene.rows[0].x1 + CLOSE.side, bottom: -height / 2, top: height / 2 },
    rows: scene.rows.map((row, at) => ({ ...row, y: y(at) })),
    devices: scene.devices.map((item) => ({ ...item, y: y(item.row) })),
  };
}

const toBlob = (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Sin dibujo"))), "image/png"));

/** Los rótulos sobre el color del plástico, sin partes transparentes: con ellas, los bordes de las letras parpadean. */
async function opaquePrints(prints: Prints): Promise<CameraPicture> {
  const source = prints.texture.image as HTMLCanvasElement;
  const canvas = document.createElement("canvas");
  canvas.width = source.width;
  canvas.height = source.height;
  const context = canvas.getContext("2d")!;
  context.fillStyle = FINISH.device.color;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0);
  return { name: "rotulos", png: new Uint8Array(await (await toBlob(canvas)).arrayBuffer()) };
}

/** Los rectángulos de una malla de rótulos (cuatro vértices cada uno), en metros. */
function quadsOf(geometry: THREE.BufferGeometry): Array<{ rect: [number, number, number, number]; z: number; uv: [number, number, number, number] }> {
  const position = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv");
  return Array.from({ length: position.count / 4 }, (_, quad) => {
    const [low, high] = [quad * 4, quad * 4 + 2];
    return {
      rect: [position.getX(low) * TO_METERS, position.getY(low) * TO_METERS, position.getX(high) * TO_METERS, position.getY(high) * TO_METERS],
      z: position.getZ(low) * TO_METERS,
      uv: [uv.getX(low), uv.getY(low), uv.getX(high), uv.getY(high)],
    };
  });
}

/** Las letras de la web tienen que estar cargadas antes de pintar con ellas en un lienzo. */
async function loadFonts() {
  const style = getComputedStyle(document.documentElement);
  await Promise.all(
    [
      ["--font-display", 800],
      ["--font-mono", 700],
    ].map(([family, weight]) => document.fonts.load(`${weight} 20px ${style.getPropertyValue(String(family)).trim() || "sans-serif"}`).catch(() => [])),
  );
}

/** El cuadro con el centro de su espalda en el origen, mirando hacia +Z. Con la puerta cerrada solo se ve la puerta. */
export async function panelMeshes({ panel, breakerModules, name }: PanelModel, { mounting, door }: Pick<PieceChoice, "mounting" | "door">): Promise<CameraMesh[]> {
  const scene = tightScene(buildScene(panel, breakerModules));
  const { box } = scene;
  const flush = mounting === "flush";
  /** Lo que se mete en la pared lo que en el dibujo sobresale. */
  const sink = flush ? COVER_FRONT - DRAWN_COVER_FRONT : 0;
  const base = new THREE.Matrix4().makeScale(TO_METERS, TO_METERS, TO_METERS).multiply(new THREE.Matrix4().makeTranslation(0, 0, sink * UNIT));
  const at = (x: number, y: number, z: number, turnX = 0) => base.clone().multiply(new THREE.Matrix4().makeTranslation(x * UNIT, y * UNIT, z * UNIT)).multiply(new THREE.Matrix4().makeRotationX(turnX));
  const out = new MeshCollector();
  const [width, height] = [box.right - box.left, box.top - box.bottom];
  if (flush) {
    const outer = slab(width + FRAME.out * 2, height + FRAME.out * 2, 13, {}, 8);
    const inner = FRAME.out + FRAME.over;
    const { front, round } = FRAME;
    out.shape(new Shape().sweep(outer, [[1, 0], [0, 1], ...rounded([0, front - round], [round, front], "up", 6), ...rounded([inner - 2, front], [inner, front - 2], "in", 3), [inner, COVER_FRONT - 1]]), SKIN.white);
  } else out.add(buildCase(scene), base);

  if (door) {
    const top = flush ? FRAME.front + 9 : DRAWN_COVER_FRONT + 14;
    const from = flush ? COVER_FRONT : DRAWN_COVER_FRONT - 3;
    const edge = flush ? 1 : -MM.wall;
    out.shape(new Shape().solid(slab(width - edge * 2, height - edge * 2, 9, {}, 6), from, top, 3.2, 5), SKIN.white);
    // Tirador: un rebaje con su lengüeta
    out.shape(new Shape().solid(slab(9, 40, 4, { x: width / 2 - 14 }, 5), top - 0.5, top + 0.15, 0), { color: "#c9c8c3", rough: 0.6 });
    out.shape(new Shape().solid(slab(5, 34, 2.4, { x: width / 2 - 14 }, 5), top, top + 3.4, 1.4), SKIN.white);
    return out.done();
  }

  out.add(buildFronts(scene), base);
  out.add(buildCover(scene), base);
  const controls = controlsOf(scene);
  for (const spot of controls.levers) out.add(leverGeometry(spot.shape), at(spot.x, spot.y, LEVER_AXIS_Z, LEVER.up), { tint: FINISH.lever.color });
  for (const spot of controls.tests) out.add(testGeometry(), at(spot.x, spot.y, MM.nose));
  for (const spot of controls.dials) out.add(dialGeometry(), at(spot.x, spot.y, MM.nose));
  for (const spot of controls.pilots) out.add(pilotGeometry(), at(spot.x, spot.y, MM.nose));

  await loadFonts();
  const prints = buildPrints(scene, panel, name, PRINT_BUDGET, 1);
  const picture = await opaquePrints(prints);
  // De cada aparato, el frontal: los hombros quedan debajo de la tapa.
  const faces = quadsOf(prints.devices).filter((_, i) => i % 3 === 0);
  const edge = 0.0007;
  const deep = sink / 1000;
  for (const { rect, z, uv } of faces) {
    const du = ((uv[2] - uv[0]) * edge) / (rect[2] - rect[0]);
    out.print(picture, [rect[0] + edge, rect[1], rect[2] - edge, rect[3]], z + deep + LIFT_M, [uv[0] + du, uv[1], uv[2] - du, uv[3]], { roughness: 0.6 });
  }
  for (const { rect, z, uv } of quadsOf(prints.cover)) out.print(picture, rect, z + deep + LIFT_M, uv, { roughness: 0.6 });
  for (const item of [prints.texture, prints.devices, prints.cover]) item.dispose();
  return out.done();
}
