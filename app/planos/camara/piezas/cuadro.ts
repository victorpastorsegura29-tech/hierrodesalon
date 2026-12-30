// El cuadro para verlo con la cámara: el mismo de /cuadro (con sus aparatos, sus
// calibres y las etiquetas de cada circuito), cerrado y a tamaño real.

import * as THREE from "three";
import { buildCover, buildDoor, buildShut, controlsOf, dialGeometry, FINISH, LEVER, LEVER_AXIS_Z, leverGeometry, pilotGeometry, testGeometry, UNIT } from "@/app/cuadro/en-3d/piezas";
import { buildPrints, type Prints } from "@/app/cuadro/en-3d/rotulos";
import { MM, type Scene3D } from "@/lib/cuadro/escena3d";
import type { Panel } from "@/lib/cuadro/modelo";
import type { CameraMesh, CameraPicture } from "@/lib/planos/camara/usdz";
import { MeshCollector } from "./mallas";

/** Unidades del dibujo del cuadro (100 mm) a metros. */
const TO_METERS = 0.001 / UNIT;
/** Píxeles del dibujo de los rótulos: se leen a un palmo y el archivo no pesa. */
const PRINT_BUDGET = 2_000_000;
/** Lo que se separa cada rótulo de la cara en la que va impreso. */
const LIFT_M = 0.0001;

const toBlob = (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Sin dibujo"))), "image/png"));

/**
 * Los rótulos sobre el color del plástico: sin partes transparentes, que en los
 * visores de realidad aumentada se ordenan mal con el cristal de la puerta.
 */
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

/** El cuadro con el centro de su espalda en el origen, mirando hacia +Z. */
export async function panelMeshes(scene: Scene3D, panel: Panel, name: string): Promise<CameraMesh[]> {
  const { box } = scene;
  const middle = ((box.top + box.bottom) / 2) * UNIT;
  const base = new THREE.Matrix4().makeScale(TO_METERS, TO_METERS, TO_METERS).multiply(new THREE.Matrix4().makeTranslation(0, -middle, 0));
  const at = (x: number, y: number, z: number, turnX = 0) => base.clone().multiply(new THREE.Matrix4().makeTranslation(x * UNIT, y * UNIT, z * UNIT)).multiply(new THREE.Matrix4().makeRotationX(turnX));
  const out = new MeshCollector();
  out.add(buildShut(scene), base);
  out.add(buildCover(scene), base);
  const controls = controlsOf(scene);
  for (const spot of controls.levers) out.add(leverGeometry(spot.shape), at(spot.x, spot.y, LEVER_AXIS_Z, LEVER.up), { tint: FINISH.lever.color });
  for (const spot of controls.tests) out.add(testGeometry(), at(spot.x, spot.y, MM.nose));
  for (const spot of controls.dials) out.add(dialGeometry(), at(spot.x, spot.y, MM.nose));
  for (const spot of controls.pilots) out.add(pilotGeometry(), at(spot.x, spot.y, MM.nose));

  const prints = buildPrints(scene, panel, name, PRINT_BUDGET, 1);
  const picture = await opaquePrints(prints);
  const shift = -middle * TO_METERS;
  // De cada aparato, el frontal: los hombros quedan debajo de la tapa.
  const faces = quadsOf(prints.devices).filter((_, i) => i % 3 === 0);
  const edge = 0.0007;
  for (const { rect, z, uv } of faces) {
    const du = ((uv[2] - uv[0]) * edge) / (rect[2] - rect[0]);
    out.print(picture, [rect[0] + edge, rect[1] + shift, rect[2] - edge, rect[3] + shift], z + LIFT_M, [uv[0] + du, uv[1], uv[2] - du, uv[3]], { roughness: FINISH.device.rough });
  }
  for (const { rect, z, uv } of quadsOf(prints.cover)) out.print(picture, [rect[0], rect[1] + shift, rect[2], rect[3] + shift], z + LIFT_M, uv, { roughness: 0.55 });

  const door = buildDoor(scene);
  const hinged = base.clone().multiply(new THREE.Matrix4().makeTranslation(door.hinge * UNIT, 0, 0));
  out.add(door.frame, hinged);
  out.add(door.glass, hinged, { opacity: 0.34 });
  for (const item of [prints.texture, prints.devices, prints.cover]) item.dispose();
  return out.done();
}
