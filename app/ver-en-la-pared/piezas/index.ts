// Una pieza entera, lista para el visor o para la cámara: su dibujo en mallas,
// en metros, con el centro de la espalda en el origen y mirando hacia +Z, más
// la sombra que deja en la pared.

import type { PieceChoice } from "@/lib/pared/catalogo";
import type { PanelModel } from "@/lib/pared/cuadro";
import type { CameraMesh } from "@/lib/pared/usdz";
import { airMeshes } from "./aire";
import { chargerMeshes } from "./cargador";
import { panelMeshes } from "./cuadro";
import { mechanismMeshes } from "./mecanismos";
import { radiatorMeshes } from "./radiador";
import { wallShadow } from "./sombra";
import { thermostatMeshes } from "./termostato";

function draw(choice: PieceChoice, panelOf: () => PanelModel): Promise<CameraMesh[]> {
  switch (choice.kind) {
    case "mechanisms":
      return mechanismMeshes(choice.items, choice.finish);
    case "panel":
      return panelMeshes(panelOf(), choice);
    case "air":
      return airMeshes(choice.airCm * 10);
    case "radiator":
      return radiatorMeshes(choice.elements);
    case "thermostat":
      return thermostatMeshes();
    case "charger":
      return chargerMeshes();
  }
}

/** `panelOf` solo se llama si lo que se va a ver es un cuadro. */
export async function pieceMeshes(choice: PieceChoice, panelOf: () => PanelModel): Promise<CameraMesh[]> {
  const meshes = await draw(choice, panelOf);
  const shadow = await wallShadow(meshes);
  return shadow ? [...meshes, shadow] : meshes;
}

/** Lo que ocupa una pieza en la pared, en metros, desde el punto por el que se cuelga. Sin contar la sombra. */
export interface PieceBox {
  left: number;
  right: number;
  bottom: number;
  top: number;
  /** Lo que sale de la pared. */
  depth: number;
}

export function boxOf(meshes: readonly CameraMesh[]): PieceBox {
  const box: PieceBox = { left: Infinity, right: -Infinity, bottom: Infinity, top: -Infinity, depth: 0 };
  for (const { positions, picture } of meshes) {
    if (picture?.shadow) continue;
    for (let at = 0; at < positions.length; at += 3) {
      box.left = Math.min(box.left, positions[at]);
      box.right = Math.max(box.right, positions[at]);
      box.bottom = Math.min(box.bottom, positions[at + 1]);
      box.top = Math.max(box.top, positions[at + 1]);
      box.depth = Math.max(box.depth, positions[at + 2]);
    }
  }
  return box;
}
