// Lo que hace el editor de planos sin pantalla: encuadrar, elegir con el dedo o
// con el ratón, arrastrar, deshacer, colocar estancias nuevas y recordar el cajetín.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { planFileName } from "@/app/planos/dibujar/archivos";
import { shortName } from "@/app/planos/dibujar/capas";
import { forgetTitleBlock, rememberedTitleBlock, rememberTitleBlock, TITLE_BLOCK_STORAGE_KEY } from "@/app/planos/dibujar/cajetin";
import { editorReducer, startEditor, type EditorState } from "@/app/planos/dibujar/estado";
import { summaryOf, usefulArea } from "@/app/planos/dibujar/resumen";
import { dragTarget, grabs, moveOpening, openingSpot, pickTarget, selectionBox, type Scene } from "@/app/planos/dibujar/tocar";
import { bringIntoView, fitView, keepInSight, MAX_K, MIN_K, panBy, resizeView, scaleBar, toScreen, toWorld, zoomAt, type View } from "@/app/planos/dibujar/vista";
import { placeMissing } from "@/lib/planos/dibujo/colocar";
import { checkDrawing } from "@/lib/planos/dibujo/comprobar";
import { addRoom, outlineForNew, renameRoom, roomArea } from "@/lib/planos/dibujo/estancias";
import { boxOf, distance, growBox, innerPoint, overlapDepth, type Box, type Vec } from "@/lib/planos/dibujo/geometria";
import { isBlank } from "@/lib/planos/dibujo/guardar";
import { backingsOf, edgesOf, onEdge } from "@/lib/planos/dibujo/paredes";
import { newDrawing, ROOM_KIND_ORDER, type DrawnRoomKind, type PlanDrawing } from "@/lib/planos/dibujo/modelo";
import { placedOpenings } from "@/lib/planos/dibujo/huecos";
import { DRAWING_TEMPLATES, drawingFromTemplate } from "@/lib/planos/dibujo/plantillas";
import { spotOf } from "@/lib/planos/dibujo/puntos";
import { between, pick, randomFrom } from "./aleatorio";

const now = new Date("2026-01-01T00:00:00Z");
const blank = (): PlanDrawing => newDrawing("x", "Mi plano", now);
const homes = DRAWING_TEMPLATES.map((template) => placeMissing(drawingFromTemplate(template, template.id, template.name, now)));
const piso = homes[2];
const phone = { width: 390, height: 560 };
const insets = { top: 20, right: 20, bottom: 20, left: 20 };
const boxOfDrawing = (drawing: PlanDrawing): Box => boxOf(drawing.rooms.flatMap((room) => room.vertices));

const sceneOf = (drawing: PlanDrawing, extra: Partial<Scene> = {}): Scene => ({ drawing, view: fitView(boxOfDrawing(drawing), phone, insets), step: "rooms", selection: null, tool: null, magnet: null, whole: false, ...extra });

describe("encuadre del lienzo", () => {
  const view: View = { k: 60, x: -1.2, y: 3.4 };

  it("va y vuelve entre el plano y la pantalla", () => {
    const p = { x: 2.345, y: 6.789 };
    const back = toWorld(view, toScreen(view, p));
    expect(back.x).toBeCloseTo(p.x, 9);
    expect(back.y).toBeCloseTo(p.y, 9);
  });

  it("el plano entero cabe dentro de los márgenes, sea como sea", () => {
    for (const drawing of homes) {
      const box = boxOfDrawing(drawing);
      const fitted = fitView(box, phone, insets);
      const [a, b] = [toScreen(fitted, { x: box.minX, y: box.minY }), toScreen(fitted, { x: box.maxX, y: box.maxY })];
      expect(a.x).toBeGreaterThanOrEqual(insets.left - 0.001);
      expect(a.y).toBeGreaterThanOrEqual(insets.top - 0.001);
      expect(b.x).toBeLessThanOrEqual(phone.width - insets.right + 0.001);
      expect(b.y).toBeLessThanOrEqual(phone.height - insets.bottom + 0.001);
    }
  });

  it("al acercar, lo que hay bajo el dedo no se mueve, y hay un tope por los dos lados", () => {
    const at = { x: 130, y: 210 };
    const still = toWorld(view, at);
    const closer = zoomAt(view, at, 1.7);
    expect(distance(toWorld(closer, at), still)).toBeLessThan(1e-9);
    expect(zoomAt(view, at, 1000).k).toBe(MAX_K);
    expect(zoomAt(view, at, 0.0001).k).toBe(MIN_K);
  });

  it("el plano no se puede perder de vista al desplazarlo", () => {
    const box = boxOfDrawing(piso);
    const fitted = fitView(box, phone, insets);
    for (const [dx, dy] of [[5000, 0], [-5000, 0], [0, 5000], [0, -5000]]) {
      const moved = keepInSight(panBy(fitted, dx, dy), box, phone);
      const [a, b] = [toScreen(moved, { x: box.minX, y: box.minY }), toScreen(moved, { x: box.maxX, y: box.maxY })];
      expect(Math.min(b.x, phone.width) - Math.max(a.x, 0)).toBeGreaterThan(60);
      expect(Math.min(b.y, phone.height) - Math.max(a.y, 0)).toBeGreaterThan(60);
    }
  });

  it("trae a la vista lo elegido moviendo lo justo, y al salir el teclado el centro sigue en el centro", () => {
    const box = { minX: 40, minY: 40, maxX: 41, maxY: 41 };
    const moved = bringIntoView(view, box, phone, insets);
    expect(moved.k).toBe(view.k);
    const corner = toScreen(moved, { x: box.maxX, y: box.maxY });
    expect(corner.x).toBeCloseTo(phone.width - insets.right, 6);
    expect(corner.y).toBeCloseTo(phone.height - insets.bottom, 6);
    expect(distance(bringIntoView(moved, box, phone, insets), moved)).toBeLessThan(1e-9);
    const centre = toWorld(view, { x: phone.width / 2, y: phone.height / 2 });
    const short = resizeView(view, phone, { width: 390, height: 300 });
    expect(distance(toWorld(short, { x: 195, y: 150 }), centre)).toBeLessThan(1e-9);
  });

  it("la barra de escala mide lo que dice y no se sale", () => {
    for (let k = 6; k < MAX_K; k *= 1.1) {
      const { metres, pixels } = scaleBar(k);
      expect(pixels).toBeCloseTo(metres * k, 9);
      expect(pixels).toBeGreaterThanOrEqual(56);
      expect(pixels).toBeLessThanOrEqual(160);
    }
  });
});

describe("tocar el plano", () => {
  for (const touch of [true, false]) {
    it(`cada estancia, puerta y mecanismo se coge donde se ve (${touch ? "dedo" : "ratón"})`, () => {
      for (const drawing of homes) {
        const rooms = sceneOf(drawing);
        for (const room of drawing.rooms) expect(pickTarget(rooms, toScreen(rooms.view, innerPoint(room.vertices)), touch, 0.3)).toEqual({ type: "room", id: room.id });
        const openings = sceneOf(drawing, { step: "openings" });
        for (const { opening, inner } of placedOpenings(drawing)) {
          const middle = { x: (inner.a.x + inner.b.x) / 2, y: (inner.a.y + inner.b.y) / 2 };
          expect(pickTarget(openings, toScreen(openings.view, middle), touch, 0.3)).toEqual({ type: "opening", id: opening.id });
        }
        // Con el plano lejos los mecanismos se tapan unos a otros: se acerca para elegirlos, como en la obra.
        const points = sceneOf(drawing, { step: "points" });
        const symbolM = 0.2;
        const near = { ...points, view: { ...points.view, k: 300 } };
        let own = 0;
        for (const point of drawing.points) {
          const spot = spotOf(drawing, point)!;
          const out = point.edge === undefined ? 0 : symbolM / 2;
          const target = pickTarget(near, toScreen(near.view, { x: spot.position.x + spot.facing.x * out, y: spot.position.y + spot.facing.y * out }), touch, symbolM);
          expect(target.type).toBe("point");
          if (target.type === "point" && target.id === point.id) own++;
        }
        expect(own).toBe(drawing.points.length);
      }
    });
  }

  it("fuera del plano no hay nada, y con una estancia por dibujar todo es papel", () => {
    const scene = sceneOf(piso);
    expect(pickTarget(scene, { x: 1, y: 1 }, false, 0.3)).toEqual({ type: "empty" });
    expect(pickTarget({ ...scene, tool: { type: "room", kind: "bedroom" } }, { x: 195, y: 280 }, true, 0.3)).toEqual({ type: "draw", kind: "bedroom" });
  });

  it("con el dedo y sin ver el plano entero, solo se arrastra lo que ya está elegido", () => {
    const scene = sceneOf(piso);
    const id = piso.rooms[0].id;
    expect(grabs(scene, { type: "room", id }, true)).toBe(false);
    expect(grabs({ ...scene, selection: { type: "room", id } }, { type: "room", id }, true)).toBe(true);
    expect(grabs(scene, { type: "room", id }, false)).toBe(true);
    expect(grabs({ ...scene, step: "points" }, { type: "room", id }, false)).toBe(false);
  });

  it("estirar una pared del borde cambia esa estancia lo que se arrastra", () => {
    const room = piso.rooms[0];
    const edge = edgesOf(room).find((item) => backingsOf(piso, item).every((backing) => !backing.other))!;
    const scene = sceneOf(piso, { selection: { type: "room", id: room.id } });
    const from = toScreen(scene.view, onEdge(edge, edge.length / 2));
    expect(pickTarget(scene, from, true, 0.3)).toEqual({ type: "wall", roomId: room.id, edgeId: edge.id });
    // Un metro hacia fuera, sin nada cerca con lo que encajar.
    const at = { x: from.x - edge.n.x * 1.013 * scene.view.k, y: from.y - edge.n.y * 1.013 * scene.view.k };
    const result = dragTarget(scene, { type: "wall", roomId: room.id, edgeId: edge.id }, from, at, true)!;
    const grown = roomArea(result.drawing.rooms[0]) - roomArea(room);
    expect(grown / edge.length).toBeGreaterThan(0.8);
    expect(grown / edge.length).toBeLessThan(1.2);
    expect(result.drawing.rooms.slice(1).map((item) => roomArea(item))).toEqual(piso.rooms.slice(1).map((item) => roomArea(item)));
  });

  it("dibujar de esquina a esquina, en cualquier sentido, da la misma estancia", () => {
    const scene: Scene = { ...sceneOf(piso), drawing: blank(), view: { k: 50, x: 0, y: 0 }, tool: { type: "room", kind: "bedroom" } };
    const [a, b] = [{ x: 60, y: 80 }, { x: 260, y: 230 }];
    const boxes = [[a, b], [b, a], [{ x: a.x, y: b.y }, { x: b.x, y: a.y }]].map(([from, to]) => boxOf(dragTarget(scene, { type: "draw", kind: "bedroom" }, from, to, true)!.drawing.rooms[0].vertices));
    expect(boxes[1]).toEqual(boxes[0]);
    expect(boxes[2]).toEqual(boxes[0]);
    expect(boxes[0].maxX - boxes[0].minX).toBeCloseTo(4, 1);
    expect(dragTarget(scene, { type: "draw", kind: "bedroom" }, a, b, true)!.small).toBe(false);
  });

  it("una puerta arrastrada a cualquier sitio acaba en un muro de verdad o no se mueve", () => {
    for (const drawing of homes) {
      const random = randomFrom(drawing.rooms.length * 31);
      const box = boxOfDrawing(drawing);
      let moved = 0;
      for (const opening of drawing.openings.filter((item) => item.kind !== "open")) {
        for (let turn = 0; turn < 12; turn++) {
          const next = moveOpening(drawing, opening.id, { x: between(random, box.minX - 1, box.maxX + 1), y: between(random, box.minY - 1, box.maxY + 1) }, 0.1);
          if (!next) continue;
          moved++;
          expect(placedOpenings(next)).toHaveLength(drawing.openings.length);
          expect(checkDrawing(next).filter((issue) => issue.id === "lostOpening")).toEqual([]);
        }
      }
      expect(moved).toBeGreaterThan(10);
    }
  });

  it("al tocar dentro de una estancia, la puerta va en una pared suya", () => {
    for (const room of piso.rooms) {
      const [edge] = edgesOf(room);
      const spot = openingSpot(piso, "passage", onEdge(edge, edge.length / 2, 0.25), 0.4);
      if (spot) expect(spot.edge.room.id).toBe(room.id);
    }
  });

  it("de lo elegido se sabe la caja, para traerlo a la vista", () => {
    // La de una estancia, con sus muros.
    expect(selectionBox(piso, { type: "room", id: piso.rooms[0].id })).toEqual(growBox(boxOf(piso.rooms[0].vertices), piso.walls.outer));
    for (const opening of piso.openings) expect(selectionBox(piso, { type: "opening", id: opening.id })).not.toBeNull();
    for (const point of piso.points) expect(selectionBox(piso, { type: "point", id: point.id })).not.toBeNull();
    expect(selectionBox(piso, null)).toBeNull();
    expect(selectionBox(piso, { type: "room", id: "r999" })).toBeNull();
  });
});

describe("pasos del editor", () => {
  const added = (state: EditorState, kind: DrawnRoomKind): EditorState => {
    const next = addRoom(state.history.present, kind, outlineForNew(state.history.present, kind));
    return editorReducer(state, { type: "commit", drawing: next.drawing, select: { type: "room", id: next.room.id } });
  };

  it("al deshacer una estancia nueva se suelta lo elegido y su herramienta", () => {
    let state = added(startEditor(blank()), "living");
    expect(state.selection).not.toBeNull();
    state = editorReducer(state, { type: "tool", tool: { type: "notch" } });
    expect(state.tool).toEqual({ type: "notch" });
    state = editorReducer(state, { type: "undo" });
    expect(state.history.present.rooms).toHaveLength(0);
    expect(state.selection).toBeNull();
    expect(state.tool).toBeNull();
    state = editorReducer(state, { type: "redo" });
    expect(state.history.present.rooms).toHaveLength(1);
  });

  it("una herramienta que trabaja sobre una estancia no se puede coger sin elegirla", () => {
    const state = added(startEditor(blank()), "living");
    const free = editorReducer(state, { type: "select", selection: null });
    expect(editorReducer(free, { type: "tool", tool: { type: "pillar" } }).tool).toBeNull();
    // Coger una puerta suelta la estancia; cambiar de paso lo suelta todo.
    const door = editorReducer(state, { type: "tool", tool: { type: "opening", kind: "door" } });
    expect(door.selection).toBeNull();
    const next = editorReducer(door, { type: "step", step: "points" });
    expect([next.step, next.tool, next.selection]).toEqual(["points", null, null]);
  });

  it("lo que no cambia nada no vuelve a pintar, y al elegir otra cosa se acaba lo que se estaba escribiendo", () => {
    let state = added(startEditor(blank()), "living");
    const { id } = state.history.present.rooms[0];
    expect(editorReducer(state, { type: "select", selection: { type: "room", id } })).toBe(state);
    expect(editorReducer(state, { type: "step", step: "rooms" })).toBe(state);
    const write = (name: string): void => {
      state = editorReducer(state, { type: "commit", drawing: renameRoom(state.history.present, id, name), mark: "nombre" });
    };
    const before = state.history.past.length;
    write("A");
    write("Ab");
    state = editorReducer(state, { type: "select", selection: null });
    write("Abc");
    expect(state.history.past.length).toBe(before + 2);
  });
});

describe("estancias nuevas", () => {
  /** Las dos comparten tabique en el largo de una puerta. */
  const joins = (drawing: PlanDrawing, id: string): boolean => {
    const room = drawing.rooms.find((item) => item.id === id)!;
    return edgesOf(room).some((edge) => backingsOf(drawing, edge).some((backing) => backing.other && backing.to - backing.from >= 0.7));
  };

  it("se ponen pegadas a la casa, sin pisar ninguna y con sitio para una puerta", () => {
    for (let seed = 1; seed <= 60; seed++) {
      const random = randomFrom(seed * 101);
      let drawing = blank();
      const count = 3 + Math.floor(random() * 9);
      for (let index = 0; index < count; index++) {
        const kind = pick(random, ROOM_KIND_ORDER);
        const nextTo = drawing.rooms.length > 0 && random() < 0.6 ? pick(random, drawing.rooms).id : undefined;
        const next = addRoom(drawing, kind, outlineForNew(drawing, kind, nextTo));
        const others = drawing.rooms;
        drawing = next.drawing;
        for (const other of others) expect(overlapDepth(other.vertices, next.room.vertices), `semilla ${seed}: ${other.name} y ${next.room.name}`).toBeLessThan(0.002);
        if (others.length > 0) expect(joins(drawing, next.room.id), `semilla ${seed}: ${next.room.name} suelta`).toBe(true);
      }
      expect(checkDrawing(drawing).filter((issue) => issue.tone === "bad"), `semilla ${seed}`).toEqual([]);
    }
  });
});

describe("resumen, archivos y cajetín", () => {
  const stored = new Map<string, string>();
  beforeEach(() => {
    stored.clear();
    vi.stubGlobal("window", { localStorage: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value) } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("la terraza y el patio no suman en la superficie útil", () => {
    const outline = (x: number): Vec[] => [{ x, y: 0 }, { x: x + 3, y: 0 }, { x: x + 3, y: 2 }, { x, y: 2 }];
    let drawing = blank();
    expect(summaryOf(drawing)).toBe("En blanco");
    expect(isBlank(drawing)).toBe(true);
    drawing = addRoom(drawing, "bedroom", outline(0)).drawing;
    expect(summaryOf(drawing)).toBe("1 estancia, 6,0 m²");
    expect(isBlank(drawing)).toBe(false);
    drawing = addRoom(addRoom(drawing, "terrace", outline(3.1)).drawing, "patio", outline(6.2)).drawing;
    expect(usefulArea(drawing)).toBeCloseTo(6, 9);
    expect(summaryOf(drawing)).toBe("3 estancias, 6,0 m²");
  });

  it("una hoja por calcar no es un plano en blanco aunque no tenga estancias", () => {
    expect(isBlank({ ...blank(), underlay: { imageId: "f", width: 10, height: 10, metersPerPixel: 0.01, x: 0, y: 0, opacity: 0.5 } })).toBe(false);
  });

  it("un nombre largo se acorta sin perder el número", () => {
    expect(["Dormitorio 2", "Habitación 1", "Despacho de Ana", "Salón 2", "Recibidor"].map(shortName)).toEqual(["Dorm. 2", "Hab. 1", "Desp. de Ana", "Salón 2", "Recibidor"]);
  });

  it("los archivos llevan el nombre del plano sin acentos ni signos", () => {
    expect(planFileName("Piso de Ana, 3.º B", "pdf")).toBe("plano-piso-de-ana-3-b.pdf");
    expect(planFileName("Mi plano", "dxf")).toBe("plano.dxf");
    expect(planFileName("Mi plano 2", "dxf", "circuitos")).toBe("plano-2-circuitos.dxf");
    expect(planFileName("¿¡!?", "pdf")).toBe("plano.pdf");
    expect(planFileName("a".repeat(200), "pdf").length).toBeLessThanOrEqual(70);
  });

  it("la empresa y el papel valen para todos los planos; la obra, solo para el suyo", () => {
    expect(rememberedTitleBlock("a")).toEqual({ author: "", paper: "A4", site: "", holder: "" });
    rememberTitleBlock("a", { author: "Instalaciones Prueba", paper: "A3", site: "Calle Uno", holder: "Ana" });
    expect(rememberedTitleBlock("a")).toEqual({ author: "Instalaciones Prueba", paper: "A3", site: "Calle Uno", holder: "Ana" });
    expect(rememberedTitleBlock("b")).toEqual({ author: "Instalaciones Prueba", paper: "A3", site: "", holder: "" });
    forgetTitleBlock("a");
    expect(rememberedTitleBlock("a").holder).toBe("");
    expect(stored.get(TITLE_BLOCK_STORAGE_KEY)).not.toContain("Ana");
    stored.set(TITLE_BLOCK_STORAGE_KEY, "{roto");
    expect(rememberedTitleBlock("a").paper).toBe("A4");
  });
});
