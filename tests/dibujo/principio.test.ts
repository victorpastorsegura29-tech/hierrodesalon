// El principio de un plano, que es cuando se decide si esto es cómodo: el papel en
// blanco, la primera estancia, las que se llevan a su lado y lo que se ve
// mientras tanto. Y llevar puertas y mecanismos desde la fila de botones.

import { describe, expect, it } from "vitest";
import { dragTarget, grabs, pickTarget, roomAround, selectionBox, type Scene } from "@/app/planos/dibujar/tocar";
import { edgePull, fitView, insetsOf, isInView, keepInSight, onPaper, panBy, reachesRuler, scaleBar, toScreen, underControls, viewAfterDrop, viewAround, viewToShow, type Size, type View } from "@/app/planos/dibujar/vista";
import { placeMissing } from "@/lib/planos/dibujo/colocar";
import { checkDrawing } from "@/lib/planos/dibujo/comprobar";
import { crowdedBy, snapRoom } from "@/lib/planos/dibujo/encajar";
import { addRoom, moveRoom, outlineForNew, rectangleOutline, SHEET_CENTRE } from "@/lib/planos/dibujo/estancias";
import { boxOf, distance, growBox, overlapDepth, type Box, type Vec } from "@/lib/planos/dibujo/geometria";
import { newDrawing, ROOM_KIND_ORDER, ROOM_KINDS, type DrawnRoomKind, type PlanDrawing } from "@/lib/planos/dibujo/modelo";
import { DRAWING_TEMPLATES, drawingFromTemplate } from "@/lib/planos/dibujo/plantillas";
import { spotOf } from "@/lib/planos/dibujo/puntos";
import { between, pick, randomFrom, type Random } from "./aleatorio";

const now = new Date("2026-01-01T00:00:00Z");
const blank = (): PlanDrawing => newDrawing("x", "Mi plano", now);
const underlay = { imageId: "f", width: 1600, height: 1200, metersPerPixel: 0.01, x: 4, y: -3, opacity: 0.5 };

const phone: Size = { width: 390, height: 320 };
const smallPhone: Size = { width: 375, height: 228 };
const computer: Size = { width: 992, height: 764 };
const screens = [phone, smallPhone, computer];
const CONTROLS = 3;

const centreOf = (box: Box): Vec => ({ x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 });
const planOf = (drawing: PlanDrawing): Box => growBox(boxOf(drawing.rooms.flatMap((room) => room.vertices)), drawing.walls.outer);
/** Se ve entera, a falta de un píxel. */
const seen = (view: View, box: Box, size: Size): boolean => isInView(view, box, size, { top: 0, right: 0, bottom: 0, left: 0 });
const covered = (view: View, box: Box, size: Size): boolean => underControls(toScreen(view, { x: box.maxX, y: box.maxY }), size, CONTROLS);

const sceneOf = (drawing: PlanDrawing, extra: Partial<Scene> = {}): Scene => ({ drawing, view: { k: 40, x: 0, y: 0 }, step: "rooms", selection: null, tool: null, magnet: null, whole: true, ...extra });
/** Añade una estancia donde la pone el botón. */
const withRoom = (drawing: PlanDrawing, kind: DrawnRoomKind, nextTo?: string) => addRoom(drawing, kind, outlineForNew(drawing, kind, nextTo));

describe("lo que se ve del papel", () => {
  it("con una estancia sola queda papel alrededor, y una planta grande se encuadra tal cual", () => {
    for (const size of screens) {
      const alone = planOf(withRoom(blank(), "bathroom").drawing);
      const paper = onPaper(alone, size);
      expect(distance(centreOf(paper), centreOf(alone))).toBeLessThan(1e-9);
      expect(paper.maxX - paper.minX).toBeGreaterThanOrEqual(8);
      expect(paper.maxY - paper.minY).toBeGreaterThanOrEqual(6);
      const large = { minX: 0, minY: 0, maxX: 20, maxY: 15 };
      expect(onPaper(large, size)).toEqual(large);
    }
  });

  it("la escala no da un salto al poner la primera ni la segunda", () => {
    for (const size of screens) {
      const scale = (drawing: PlanDrawing): number => fitView(onPaper(drawing.rooms.length > 0 ? planOf(drawing) : { minX: 0, minY: 0, maxX: 0, maxY: 0 }, size), size, insetsOf(size, false, CONTROLS)).k;
      const one = withRoom(blank(), "living").drawing;
      expect(scale(one)).toBeCloseTo(scale(blank()), 9);
      expect(scale(withRoom(one, "kitchen").drawing)).toBeCloseTo(scale(blank()), 0);
    }
  });

  it("los márgenes dejan sitio a la barra de arriba y a los botones de acercar", () => {
    for (const size of screens) {
      const box = { minX: 0, minY: 0, maxX: 30, maxY: 22 };
      for (const bar of [false, true]) {
        for (const controls of [0, 3, 4]) {
          const insets = insetsOf(size, bar, controls);
          expect(covered(fitView(box, size, insets), box, size) && controls > 0).toBe(false);
          expect(insets.top > insetsOf(size, false, controls).top).toBe(bar);
        }
      }
    }
    // Sin los botones, el plano llega más a la derecha.
    expect(insetsOf(phone, false, 0).right).toBeLessThan(insetsOf(phone, false, 3).right);
    expect(underControls({ x: 389, y: 319 }, phone, 0)).toBe(false);
    expect(underControls({ x: 380, y: 300 }, phone, 3)).toBe(true);
    expect(underControls({ x: 200, y: 300 }, phone, 3)).toBe(false);
    expect(underControls({ x: 380, y: 100 }, phone, 3)).toBe(false);
  });

  it("lo que ya se ve no mueve el plano; lo que no, enseña el plano entero, salvo trabajando de cerca", () => {
    const box = { minX: 0, minY: 0, maxX: 9, maxY: 7 };
    const insets = insetsOf(phone, false, CONTROLS);
    const whole = fitView(box, phone, insets);
    expect(viewToShow(whole, { minX: 1, minY: 1, maxX: 4, maxY: 4 }, whole, phone, insets)).toBe(whole);
    const aside = panBy(whole, 260, 0);
    expect(viewToShow(aside, { minX: 5, minY: 1, maxX: 9, maxY: 4 }, whole, phone, insets)).toBe(whole);
    // De cerca no se pierde el zoom: se corre lo justo.
    const close: View = { k: whole.k * 5, x: 0, y: 0 };
    const socket = { minX: 6, minY: 5, maxX: 6, maxY: 5 };
    const moved = viewToShow(close, socket, whole, phone, insets);
    expect(moved.k).toBe(close.k);
    expect(isInView(moved, socket, phone, insets)).toBe(true);
  });

  it("la barra de escala se aparta si el plano llega hasta ella", () => {
    const box = { minX: 0, minY: 0, maxX: 9, maxY: 7 };
    const view = fitView(box, phone, insetsOf(phone, false, CONTROLS));
    const away = panBy(view, 0, -80);
    expect(reachesRuler(away, box, phone)).toBe(false);
    expect(reachesRuler(panBy(view, 0, 40), box, phone)).toBe(true);
    expect(reachesRuler(panBy(view, scaleBar(view.k).pixels + 40, 40), box, phone)).toBe(false);
  });
});

describe("lo que se ve al soltar", () => {
  const roomBox = (random: Random): Box => {
    const [x, y, w, h] = [between(random, -6, 10), between(random, -6, 8), between(random, 1.2, 6), between(random, 1.2, 6)];
    return { minX: x, minY: y, maxX: x + w, maxY: y + h };
  };
  const both = (a: Box, b: Box): Box => ({ minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY), maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY) });

  it("la pieza queda entera a la vista y libre de los botones; y si antes se veía todo, todo se sigue viendo", () => {
    const random = randomFrom(2412);
    for (let turn = 0; turn < 600; turn++) {
      const size = pick(random, screens);
      const [rest, piece] = [roomBox(random), roomBox(random)];
      const plan = both(rest, piece);
      const view = panBy(fitView(onPaper(rest, size), size, insetsOf(size, false, CONTROLS)), between(random, -60, 60), between(random, -60, 60));
      const all = viewAfterDrop(view, piece, plan, size, CONTROLS);
      expect(seen(all, plan, size), `vuelta ${turn}: el plano`).toBe(true);
      expect(covered(all, piece, size), `vuelta ${turn}: los botones`).toBe(false);
      const only = viewAfterDrop(view, piece, null, size, CONTROLS);
      expect(only.k).toBe(view.k);
      const long = { x: (piece.maxX - piece.minX) * view.k, y: (piece.maxY - piece.minY) * view.k };
      if (long.x < size.width - 80 && long.y < size.height - 20) {
        expect(seen(only, piece, size), `vuelta ${turn}: la pieza`).toBe(true);
        expect(covered(only, piece, size), `vuelta ${turn}: la pieza y los botones`).toBe(false);
      }
    }
  });

  it("si lo que se suelta ya se ve bien, el plano no se mueve ni un píxel, y al elegirlo después tampoco", () => {
    const random = randomFrom(99);
    let still = 0;
    for (let turn = 0; turn < 400; turn++) {
      const size = pick(random, screens);
      const piece = roomBox(random);
      const view = fitView(onPaper({ minX: 0, minY: 0, maxX: 4.5, maxY: 4.2 }, size), size, insetsOf(size, false, CONTROLS));
      const dropped = viewAfterDrop(view, piece, null, size, CONTROLS);
      if (dropped === view) still++;
      // Elegir lo que se acaba de soltar no lo corre: los márgenes son los mismos.
      if (seen(dropped, piece, size) && !covered(dropped, piece, size)) expect(distance(toScreen(viewAround(dropped, piece, size, false, CONTROLS), centreOf(piece)), toScreen(dropped, centreOf(piece)))).toBeLessThan(1);
    }
    expect(still).toBeGreaterThan(60);
  });

  it("con la barra de medir puesta, lo elegido queda por debajo de ella", () => {
    for (const size of [phone, smallPhone]) {
      const room = withRoom(blank(), "living");
      const box = selectionBox(room.drawing, { type: "room", id: room.room.id })!;
      const view = fitView(onPaper(box, size), size, insetsOf(size, false, 0));
      const moved = viewAround(view, box, size, true, 0);
      expect(toScreen(moved, { x: box.minX, y: box.minY }).y).toBeGreaterThanOrEqual(72);
      expect(seen(moved, box, size)).toBe(true);
    }
  });
});

describe("el papel se corre al llegar al borde", () => {
  it("solo hacia el borde al que se ha ido el dedo, y más deprisa cuanto más cerca", () => {
    const middle = { x: 195, y: 160 };
    expect(edgePull(middle, middle, phone, true)).toEqual({ x: 0, y: 0 });
    const right = (x: number): number => edgePull({ x, y: 160 }, middle, phone, true).x;
    expect(right(340)).toBe(0);
    expect(right(370)).toBeLessThan(0);
    expect(right(385)).toBeLessThan(right(370));
    expect(edgePull({ x: 5, y: 5 }, middle, phone, true).x).toBeGreaterThan(0);
    expect(edgePull({ x: 5, y: 5 }, middle, phone, true).y).toBeGreaterThan(0);
    // Cogida ya pegada al borde: quieta, o yéndose hacia dentro, no corre nada.
    expect(edgePull({ x: 380, y: 160 }, { x: 380, y: 160 }, phone, true).x).toBe(0);
    expect(edgePull({ x: 372, y: 160 }, { x: 384, y: 160 }, phone, true).x).toBe(0);
  });

  it("lo que ya estaba no se pierde de vista por mucho que se insista", () => {
    const box = { minX: 0, minY: 0, maxX: 5, maxY: 4.7 };
    let view = fitView(onPaper(box, phone), phone, insetsOf(phone, false, CONTROLS));
    const keep = { x: phone.width * 0.3, y: phone.height * 0.3 };
    for (let step = 0; step < 200; step++) view = keepInSight(panBy(view, -8, -8), box, phone, keep);
    const corner = toScreen(view, { x: box.maxX, y: box.maxY });
    expect(corner.x).toBeCloseTo(keep.x, 6);
    expect(corner.y).toBeCloseTo(keep.y, 6);
  });
});

describe("la primera estancia", () => {
  it("en blanco, el dedo dibuja el salón desde cualquier sitio, sin elegir nada antes", () => {
    const scene = sceneOf(blank());
    for (const at of [{ x: 5, y: 5 }, { x: 195, y: 160 }, { x: 380, y: 310 }]) {
      const target = pickTarget(scene, at, true, 0.3);
      expect(target).toEqual({ type: "draw", kind: "living" });
      expect(grabs(scene, target, true)).toBe(true);
    }
    // Ni con una hoja debajo sin elegir estancia, ni en los otros pasos, ni con algo ya puesto.
    expect(pickTarget(sceneOf({ ...blank(), underlay }), { x: 195, y: 160 }, true, 0.3)).toEqual({ type: "empty" });
    expect(pickTarget(sceneOf(blank(), { step: "openings" }), { x: 195, y: 160 }, true, 0.3)).toEqual({ type: "empty" });
    expect(pickTarget(sceneOf(withRoom(blank(), "bathroom").drawing), { x: 5, y: 310 }, true, 0.3)).toEqual({ type: "empty" });
  });

  it("con el botón sale en el centro del papel, sea cual sea; al calcar, en el centro de la hoja", () => {
    for (const kind of ROOM_KIND_ORDER) {
      const centre = centreOf(boxOf(withRoom(blank(), kind).room.vertices));
      expect(distance(centre, SHEET_CENTRE), kind).toBeLessThan(0.002);
      const traced = centreOf(boxOf(withRoom({ ...blank(), underlay }, kind).room.vertices));
      expect(distance(traced, { x: 4 + 8, y: -3 + 6 }), kind).toBeLessThan(0.002);
    }
  });

  it("de un toque sale con su medida corriente alrededor del dedo", () => {
    for (const kind of ROOM_KIND_ORDER) {
      const box = boxOf(roomAround(blank(), kind, { x: 3.21, y: 1.07 }).room.vertices);
      expect(distance(centreOf(box), { x: 3.21, y: 1.07 }), kind).toBeLessThan(0.002);
      expect([box.maxX - box.minX, box.maxY - box.minY].map((side) => Math.round(side * 1000) / 1000), kind).toEqual([...ROOM_KINDS[kind].size]);
    }
  });

  it("se ve desde el primer momento que se está dibujando, y crece hacia donde va el dedo", () => {
    const scene = sceneOf(blank());
    const from = { x: 200, y: 160 };
    for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const early = dragTarget(scene, { type: "draw", kind: "living" }, from, { x: from.x + dx * 6, y: from.y + dy * 6 }, true)!;
      expect(early.small).toBe(true);
      expect(early.drawing.rooms).toHaveLength(1);
      const centre = toScreen(scene.view, centreOf(boxOf(early.drawing.rooms[0].vertices)));
      expect(Math.sign(centre.x - from.x)).toBe(dx);
      expect(Math.sign(centre.y - from.y)).toBe(dy);
      const done = dragTarget(scene, { type: "draw", kind: "living" }, from, { x: from.x + dx * 150, y: from.y + dy * 120 }, true)!;
      expect(done.small).toBe(false);
    }
    // Un barrido de lado no llega a ser una estancia.
    expect(dragTarget(scene, { type: "draw", kind: "living" }, from, { x: 330, y: 163 }, true)!.small).toBe(true);
  });

  it("la segunda se pone en el mismo sitio esté donde esté la primera", () => {
    const random = randomFrom(7);
    for (const kind of ROOM_KIND_ORDER) {
      const first = withRoom(blank(), "living");
      const spot = centreOf(boxOf(withRoom(first.drawing, kind, first.room.id).room.vertices));
      for (let turn = 0; turn < 8; turn++) {
        const by = { x: Math.round(between(random, -9, 9) * 1000) / 1000, y: Math.round(between(random, -9, 9) * 1000) / 1000 };
        const moved = moveRoom(first.drawing, first.room.id, by);
        const other = centreOf(boxOf(withRoom(moved, kind, first.room.id).room.vertices));
        expect(distance(other, { x: spot.x + by.x, y: spot.y + by.y }), `${kind} ${by.x} ${by.y}`).toBeLessThan(0.002);
      }
    }
  });
});

describe("arrastrar estancias", () => {
  it("con el plano entero a la vista, el dedo coge la que toca sin elegirla antes", () => {
    const { drawing, room } = withRoom(blank(), "living");
    const target = { type: "room", id: room.id } as const;
    expect(grabs(sceneOf(drawing), target, true)).toBe(true);
    expect(grabs(sceneOf(drawing, { whole: false }), target, true)).toBe(false);
    // En los demás pasos no se mueven estancias, y con una herramienta en la mano tampoco.
    expect(grabs(sceneOf(drawing, { step: "openings" }), target, true)).toBe(false);
    expect(grabs(sceneOf(drawing, { tool: { type: "pillar" } }), target, true)).toBe(false);
  });

  it("si se suelta un poco encima de otra, se pone a su lado con su tabique", () => {
    const first = withRoom(blank(), "living");
    const { drawing, room } = addRoom(first.drawing, "kitchen", rectangleOutline(20, 0, 2.6, 3.4));
    const wall = drawing.walls.inner;
    // Medio metro dentro del salón, por su derecha.
    const { shift, guides } = snapRoom(drawing, room, { x: 4 - 20, y: 0.4 }, 0.05);
    const box = boxOf(moveRoom(drawing, room.id, shift).rooms[1].vertices);
    expect(box.minX).toBeCloseTo(4.5 + wall, 3);
    expect(box.minY).toBeCloseTo(0.4, 3);
    expect(guides.length).toBeGreaterThan(0);
    // Casi en el centro de la otra será a propósito: se queda ahí, y ya se avisa.
    const over = snapRoom(drawing, room, { x: 1 - 20, y: 0.4 }, 0.05).shift;
    expect(boxOf(moveRoom(drawing, room.id, over).rooms[1].vertices).minX).toBeCloseTo(1, 1);
    expect(crowdedBy(moveRoom(drawing, room.id, over).rooms[1], [drawing.rooms[0]]).map((item) => item.name)).toEqual(["Salón"]);
  });

  it("soltada donde sea en una casa cualquiera, o queda bien puesta o estaba muy encima de otra", () => {
    let [beside, over] = [0, 0];
    for (let seed = 1; seed <= 80; seed++) {
      const random = randomFrom(seed * 313);
      let drawing = blank();
      for (let index = 0, count = 2 + Math.floor(random() * 5); index < count; index++) drawing = withRoom(drawing, pick(random, ROOM_KIND_ORDER)).drawing;
      const plan = planOf(drawing);
      const [width, height] = [between(random, 1.2, 4.5), between(random, 1.2, 4.5)];
      const added = addRoom(drawing, pick(random, ROOM_KIND_ORDER), rectangleOutline(40, 40, width, height));
      for (let turn = 0; turn < 12; turn++) {
        const corner = { x: between(random, plan.minX - width - 1, plan.maxX + 1), y: between(random, plan.minY - height - 1, plan.maxY + 1) };
        const wanted = { x: corner.x - 40, y: corner.y - 40 };
        const { shift } = snapRoom(added.drawing, added.room, wanted, 0.2);
        const placed = moveRoom(added.drawing, added.room.id, shift);
        const room = placed.rooms.find((item) => item.id === added.room.id)!;
        const others = placed.rooms.filter((item) => item.id !== room.id);
        // Nunca se va a la otra punta: como mucho, lo que se saca de encima más lo que encaja.
        expect(distance(shift, wanted), `semilla ${seed}`).toBeLessThan(1.5 * Math.SQRT2 + 1);
        if (crowdedBy(room, others).length === 0) beside++;
        else {
          over++;
          const asked = { ...room, vertices: added.room.vertices.map((vertex) => ({ ...vertex, x: vertex.x + wanted.x, y: vertex.y + wanted.y })) };
          expect(Math.max(...others.map((other) => overlapDepth(asked.vertices, other.vertices))), `semilla ${seed}`).toBeGreaterThan(0.1);
        }
      }
    }
    expect(beside).toBeGreaterThan(over * 1.5);
  });
});

describe("llevar puertas y mecanismos desde la fila", () => {
  const pair = (() => {
    const living = withRoom(blank(), "living");
    return withRoom(living.drawing, "kitchen", living.room.id).drawing;
  })();
  const [living] = pair.rooms;
  const box = boxOf(living.vertices);
  const put = (drawing: PlanDrawing, fixture: { type: "opening"; kind: "door" | "window" | "entrance" } | { type: "point"; block: string }, p: Vec, step: Scene["step"] = "openings") => {
    const scene = sceneOf(drawing, { step });
    const at = toScreen(scene.view, p);
    return dragTarget(scene, { type: "put", fixture }, at, at, true);
  };

  it("la puerta va en la pared que tiene más cerca y se ve ya en su sitio", () => {
    const middle = (box.minY + box.maxY) / 2;
    const result = put(pair, { type: "opening", kind: "door" }, { x: box.maxX - 0.2, y: middle })!;
    expect(result.drawing.openings).toHaveLength(1);
    const { room, spot } = { room: result.drawing.openings[0].roomId, spot: selectionBox(result.drawing, result.selection)! };
    expect(room).toBe(living.id);
    expect(centreOf(spot).x).toBeGreaterThan(box.maxX - 0.01);
    expect(Math.abs(centreOf(spot).y - middle)).toBeLessThan(0.3);
    // En medio de la nada, no se pone.
    expect(put(pair, { type: "opening", kind: "door" }, { x: box.minX - 4, y: box.minY - 4 })).toBeNull();
    // Una ventana no va en un tabique, y en una pared de fuera sí.
    expect(put(pair, { type: "opening", kind: "window" }, { x: (box.minX + box.maxX) / 2, y: box.minY + 0.1 })!.drawing.openings[0].kind).toBe("window");
  });

  it("el enchufe va en la pared y la luz en el techo, encajada en el centro si está cerca", () => {
    const socket = { type: "point", block: "IC_ELEC_BASE_16A" } as const;
    const light = { type: "point", block: "IC_ELEC_PUNTO_LUZ" } as const;
    const onWall = put(pair, socket, { x: box.minX + 0.3, y: box.minY + 1.3 }, "points")!;
    expect(onWall.drawing.points[0].edge).toBeDefined();
    expect(put(pair, socket, { x: box.minX - 5, y: box.minY - 5 }, "points")).toBeNull();
    const centre = centreOf(box);
    const snapped = put(pair, light, { x: centre.x + 0.15, y: centre.y - 0.1 }, "points")!;
    expect(distance(spotOf(snapped.drawing, snapped.drawing.points[0])!.position, centre)).toBeLessThan(0.002);
    expect(snapped.guides).toHaveLength(2);
    const free = put(pair, light, { x: centre.x + 1, y: centre.y - 0.9 }, "points")!;
    expect(distance(spotOf(free.drawing, free.drawing.points[0])!.position, { x: centre.x + 1, y: centre.y - 0.9 })).toBeLessThan(0.002);
    expect(free.guides).toEqual([]);
    expect(put(pair, light, { x: box.minX - 1.5, y: centre.y }, "points")).toBeNull();
  });

  it("en ningún sitio deja nada mal puesto ni toca lo que ya había", () => {
    const homes = DRAWING_TEMPLATES.map((template) => placeMissing(drawingFromTemplate(template, template.id, template.name, now)));
    const fixtures = [
      { type: "opening", kind: "door" },
      { type: "opening", kind: "window" },
      { type: "opening", kind: "entrance" },
      { type: "point", block: "IC_ELEC_BASE_16A" },
      { type: "point", block: "IC_ELEC_PUNTO_LUZ" },
      { type: "point", block: "IC_ELEC_CUADRO_GENERAL" },
    ] as const;
    let done = 0;
    for (const home of homes) {
      const random = randomFrom(home.points.length);
      const plan = planOf(home);
      const before = new Set(checkDrawing(home).map((issue) => issue.id));
      for (let turn = 0; turn < 60; turn++) {
        const fixture = pick(random, fixtures);
        const result = put(home, fixture, { x: between(random, plan.minX - 1, plan.maxX + 1), y: between(random, plan.minY - 1, plan.maxY + 1) }, fixture.type === "opening" ? "openings" : "points");
        if (!result) continue;
        done++;
        expect(result.drawing.rooms).toBe(home.rooms);
        expect(result.drawing.openings.slice(0, home.openings.length)).toEqual(home.openings);
        expect(result.drawing.points.slice(0, home.points.length)).toEqual(home.points);
        expect(checkDrawing(result.drawing).filter((issue) => issue.tone === "bad" && !before.has(issue.id))).toEqual([]);
      }
    }
    expect(done).toBeGreaterThan(homes.length * 25);
  });
});
