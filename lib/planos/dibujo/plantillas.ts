// Viviendas de partida: distribuciones corrientes para no empezar de cero. Las
// medidas son de criterio; están para cambiarlas por las de la obra.

import { addOpening } from "./huecos";
import { addRoom, rectangleOutline } from "./estancias";
import { newDrawing, type DrawnOpeningKind, type DrawnRoomKind, type PlanDrawing } from "./modelo";
import { edgesOf } from "./paredes";

type Side = "top" | "right" | "bottom" | "left";

interface TemplateRoom {
  key: string;
  kind: DrawnRoomKind;
  name?: string;
  /** Esquina de arriba a la izquierda, ancho y alto, en metros. */
  box: readonly [number, number, number, number];
}

interface TemplateOpening {
  kind: DrawnOpeningKind;
  room: string;
  side: Side;
  /** Centro del hueco en el plano: la X en las paredes de arriba y abajo, la Y en las de los lados. */
  at: number;
  width?: number;
  hinge?: "start" | "end";
  swing?: "in" | "out";
}

export interface DrawingTemplate {
  id: string;
  name: string;
  /** Qué lleva, en una línea. */
  summary: string;
  rooms: ReadonlyArray<TemplateRoom>;
  openings: ReadonlyArray<TemplateOpening>;
}

export const DRAWING_TEMPLATES: ReadonlyArray<DrawingTemplate> = [
  {
    id: "estudio",
    name: "Estudio",
    summary: "Salón con cocina abierta y baño",
    rooms: [
      { key: "living", kind: "living", box: [0, 0, 4.4, 4.6] },
      { key: "kitchen", kind: "kitchen", box: [4.5, 0, 2.2, 2.7] },
      { key: "bath", kind: "bathroom", box: [4.5, 2.8, 2.2, 1.8] },
    ],
    openings: [
      { kind: "entrance", room: "living", side: "bottom", at: 3.7 },
      { kind: "open", room: "living", side: "right", at: 1.35, width: 2.5 },
      { kind: "door", room: "bath", side: "left", at: 3.35, width: 0.7 },
      { kind: "balcony", room: "living", side: "top", at: 1.9, width: 2 },
      { kind: "window", room: "kitchen", side: "top", at: 5.6, width: 1 },
    ],
  },
  {
    id: "piso-1",
    name: "Piso de 1 dormitorio",
    summary: "Salón, cocina, baño y recibidor",
    rooms: [
      { key: "kitchen", kind: "kitchen", box: [0, 0, 2.3, 2.9] },
      { key: "hall", kind: "hall", box: [0, 3, 2.3, 2.2] },
      { key: "bath", kind: "bathroom", box: [0, 5.3, 2.3, 1.9] },
      { key: "living", kind: "living", box: [2.4, 0, 4.3, 4.1] },
      { key: "bedroom", kind: "bedroom", name: "Dormitorio", box: [2.4, 4.2, 4.3, 3] },
    ],
    openings: [
      { kind: "entrance", room: "hall", side: "left", at: 4.5 },
      { kind: "door", room: "kitchen", side: "bottom", at: 1.75, width: 0.8 },
      { kind: "door", room: "living", side: "left", at: 3.5, width: 0.8 },
      { kind: "door", room: "bedroom", side: "left", at: 4.75, width: 0.8 },
      { kind: "door", room: "bath", side: "top", at: 1.75, width: 0.7 },
      { kind: "window", room: "kitchen", side: "top", at: 1.15, width: 1 },
      { kind: "balcony", room: "living", side: "top", at: 4.55, width: 1.8 },
      { kind: "window", room: "bedroom", side: "right", at: 5.7, width: 1.4 },
    ],
  },
  {
    id: "piso-2",
    name: "Piso de 2 dormitorios",
    summary: "Salón con terraza, cocina, baño y pasillo",
    rooms: [
      { key: "kitchen", kind: "kitchen", box: [0, 0, 2.6, 3.7] },
      { key: "living", kind: "living", box: [2.7, 0, 5.4, 3.7] },
      { key: "hall", kind: "hall", box: [0, 3.8, 2.6, 1.2] },
      { key: "corridor", kind: "corridor", box: [2.7, 3.8, 5.4, 1.2] },
      { key: "bath", kind: "bathroom", box: [0, 5.1, 1.8, 2.8] },
      { key: "bedroom2", kind: "bedroom", name: "Dormitorio 2", box: [1.9, 5.1, 2.8, 2.8] },
      { key: "bedroom1", kind: "bedroom", name: "Dormitorio 1", box: [4.8, 5.1, 3.3, 2.8] },
      { key: "terrace", kind: "terrace", box: [3.2, -1.65, 4.4, 1.4] },
    ],
    openings: [
      { kind: "entrance", room: "hall", side: "left", at: 4.4 },
      { kind: "open", room: "hall", side: "right", at: 4.4, width: 1.2 },
      { kind: "door", room: "kitchen", side: "bottom", at: 2, width: 0.8 },
      { kind: "door", room: "living", side: "bottom", at: 3.4, width: 0.8 },
      { kind: "door", room: "bath", side: "top", at: 1.2, width: 0.7 },
      { kind: "door", room: "bedroom2", side: "top", at: 4.1, width: 0.8 },
      { kind: "door", room: "bedroom1", side: "top", at: 7.4, width: 0.8 },
      { kind: "window", room: "kitchen", side: "top", at: 1.3, width: 1.2 },
      { kind: "balcony", room: "living", side: "top", at: 5.4, width: 2.4 },
      { kind: "window", room: "bath", side: "bottom", at: 0.9, width: 0.6 },
      { kind: "window", room: "bedroom2", side: "bottom", at: 3.3, width: 1.2 },
      { kind: "window", room: "bedroom1", side: "bottom", at: 6.45, width: 1.4 },
    ],
  },
  {
    id: "piso-3",
    name: "Piso de 3 dormitorios",
    summary: "Salón con terraza, cocina, dos baños y pasillo",
    rooms: [
      { key: "kitchen", kind: "kitchen", box: [0, 0, 2.6, 3.8] },
      { key: "living", kind: "living", box: [2.7, 0, 5, 3.8] },
      { key: "bedroom1", kind: "bedroom", name: "Dormitorio 1", box: [7.8, 0, 3.2, 3.8] },
      { key: "hall", kind: "hall", box: [0, 3.9, 2.6, 1.2] },
      { key: "corridor", kind: "corridor", box: [2.7, 3.9, 8.3, 1.2] },
      { key: "bath1", kind: "bathroom", name: "Baño 1", box: [0, 5.2, 1.8, 2.8] },
      { key: "bedroom2", kind: "bedroom", name: "Dormitorio 2", box: [1.9, 5.2, 3.2, 2.8] },
      { key: "bath2", kind: "bathroom", name: "Baño 2", box: [5.2, 5.2, 1.8, 2.8] },
      { key: "bedroom3", kind: "bedroom", name: "Dormitorio 3", box: [7.1, 5.2, 3.9, 2.8] },
      { key: "terrace", kind: "terrace", box: [3, -1.65, 4.4, 1.4] },
    ],
    openings: [
      { kind: "entrance", room: "hall", side: "left", at: 4.5 },
      { kind: "open", room: "hall", side: "right", at: 4.5, width: 1.2 },
      { kind: "door", room: "kitchen", side: "bottom", at: 2, width: 0.8 },
      { kind: "door", room: "living", side: "bottom", at: 3.4, width: 0.8 },
      { kind: "door", room: "bedroom1", side: "bottom", at: 8.5, width: 0.8 },
      { kind: "door", room: "bath1", side: "top", at: 1.2, width: 0.7 },
      { kind: "door", room: "bedroom2", side: "top", at: 4.4, width: 0.8 },
      { kind: "door", room: "bath2", side: "top", at: 6.4, width: 0.7 },
      { kind: "door", room: "bedroom3", side: "top", at: 7.8, width: 0.8 },
      { kind: "window", room: "kitchen", side: "top", at: 1.3, width: 1.2 },
      { kind: "balcony", room: "living", side: "top", at: 5.2, width: 2.4 },
      { kind: "window", room: "bedroom1", side: "top", at: 9.4, width: 1.4 },
      { kind: "window", room: "bath1", side: "bottom", at: 0.9, width: 0.6 },
      { kind: "window", room: "bedroom2", side: "bottom", at: 3.5, width: 1.2 },
      { kind: "window", room: "bath2", side: "bottom", at: 6.1, width: 0.6 },
      { kind: "window", room: "bedroom3", side: "bottom", at: 9.05, width: 1.4 },
    ],
  },
];

const SIDES: ReadonlyArray<Side> = ["top", "right", "bottom", "left"];

/** Dibujo nuevo con la distribución de una plantilla: estancias, puertas y ventanas, sin mecanismos. */
export function drawingFromTemplate(template: DrawingTemplate, id: string, name: string, now: Date): PlanDrawing {
  let drawing = newDrawing(id, name, now);
  const ids = new Map<string, string>();
  for (const { key, kind, name: roomName, box } of template.rooms) {
    const added = addRoom(drawing, kind, rectangleOutline(...box), roomName);
    drawing = added.drawing;
    ids.set(key, added.room.id);
  }
  for (const { kind, room: key, side, at, width, hinge, swing } of template.openings) {
    const room = drawing.rooms.find((item) => item.id === ids.get(key))!;
    const edge = edgesOf(room)[SIDES.indexOf(side)];
    // Las paredes van en el sentido de las agujas del reloj: las de abajo y la izquierda se miden al revés.
    const along = side === "top" ? at - edge.a.x : side === "right" ? at - edge.a.y : side === "bottom" ? edge.a.x - at : edge.a.y - at;
    const added = addOpening(drawing, kind, edge, along, { width });
    if (!added) continue;
    drawing = hinge || swing ? { ...added.drawing, openings: added.drawing.openings.map((item) => (item.id === added.opening.id ? { ...item, ...(hinge ? { hinge } : {}), ...(swing ? { swing } : {}) } : item)) } : added.drawing;
  }
  return drawing;
}
