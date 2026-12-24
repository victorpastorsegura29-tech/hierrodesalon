// Estado del editor: el dibujo con su historia de cambios, el paso en el que se
// está, lo elegido y la herramienta cogida.

import { commit, redo, settle, startHistory, undo, type History } from "@/lib/planos/dibujo/historia";
import type { DrawnOpeningKind, DrawnRoomKind, PlanDrawing } from "@/lib/planos/dibujo/modelo";

export type Step = "rooms" | "openings" | "points" | "result";

/** Lo elegido en el plano. */
export type Selection = { type: "room" | "opening" | "point"; id: string } | null;

/** Lo que va en una pared o en el techo. */
export type Fixture = { type: "opening"; kind: DrawnOpeningKind } | { type: "point"; block: string };
/** Lo que se pone en el plano desde las filas de botones. */
export type Piece = { type: "room"; kind: DrawnRoomKind } | Fixture;

/** Lo que se hace al tocar o arrastrar sobre el plano. */
export type Tool =
  /** Dibujar una estancia de esquina a esquina, o ir tocando dónde va cada puerta o mecanismo. */
  | Piece
  /** Quitarle una esquina a la estancia elegida, sacarle un pilar o mover sus esquinas. */
  | { type: "notch" }
  | { type: "pillar" }
  | { type: "corners"; vertex: string | null }
  /** Mover la imagen que se calca. */
  | { type: "underlay" };

/** Lo que toca hacer con la primera estancia recién puesta. */
export const FIRST_ROOM_HINT = "Toca una medida para poner la tuya.";

export interface EditorState {
  history: History;
  step: Step;
  selection: Selection;
  tool: Tool | null;
}

export type EditorAction =
  /** Cambio terminado. Con la misma `mark` que el anterior, los dos se deshacen juntos. */
  | { type: "commit"; drawing: PlanDrawing; mark?: string; select?: Selection; tool?: Tool | null }
  | { type: "select"; selection: Selection }
  | { type: "step"; step: Step; selection?: Selection }
  | { type: "tool"; tool: Tool | null }
  | { type: "settle" }
  | { type: "undo" }
  | { type: "redo" };

export const startEditor = (drawing: PlanDrawing): EditorState => ({ history: startHistory(drawing), step: "rooms", selection: null, tool: null });

/** Herramientas que trabajan sobre la estancia elegida. */
export const worksOnRoom = (tool: Tool | null): boolean => tool?.type === "notch" || tool?.type === "pillar" || tool?.type === "corners";

/** Quita la selección de lo que ya no está. */
function alive(drawing: PlanDrawing, selection: Selection): Selection {
  if (!selection) return null;
  const list = selection.type === "room" ? drawing.rooms : selection.type === "opening" ? drawing.openings : drawing.points;
  return list.some((item) => item.id === selection.id) ? selection : null;
}

const sameSelection = (a: Selection, b: Selection): boolean => a?.type === b?.type && a?.id === b?.id;

/** Sin estancia elegida, las herramientas que trabajan sobre ella se sueltan. */
function tidy(state: EditorState): EditorState {
  return worksOnRoom(state.tool) && state.selection?.type !== "room" ? { ...state, tool: null } : state;
}

const withHistory = (state: EditorState, history: History): EditorState => (history === state.history ? state : tidy({ ...state, history, selection: alive(history.present, state.selection) }));

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case "commit": {
      const next = withHistory(state, commit(state.history, action.drawing, action.mark ?? null));
      const tool = action.tool === undefined ? next.tool : action.tool;
      const selection = action.select === undefined ? next.selection : alive(next.history.present, action.select);
      return tool === next.tool && sameSelection(selection, next.selection) ? next : tidy({ ...next, tool, selection });
    }
    case "select":
      if (sameSelection(action.selection, state.selection)) return state;
      return { ...state, history: settle(state.history), selection: action.selection, tool: worksOnRoom(state.tool) ? null : state.tool };
    case "step":
      return state.step === action.step && action.selection === undefined ? state : { ...state, history: settle(state.history), step: action.step, selection: action.selection ?? null, tool: null };
    case "tool":
      return tidy({ ...state, history: settle(state.history), tool: action.tool, selection: action.tool && !worksOnRoom(action.tool) ? null : state.selection });
    case "settle":
      return withHistory(state, settle(state.history));
    case "undo":
      return withHistory(state, undo(state.history));
    case "redo":
      return withHistory(state, redo(state.history));
  }
}
