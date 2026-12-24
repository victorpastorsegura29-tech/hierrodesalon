// El cuadro en tres dimensiones: dónde va cada pieza, en milímetros.
//
// Función pura que pasa del modelo del cuadro a la caja con sus filas de
// carril, los aparatos puestos en sus módulos, las bornas, la pletina de
// tierra y los tubos por los que salen los circuitos. Los cables los traza
// `recorrido3d.ts` y el dibujo está en `app/cuadro/en-3d`.
//
// Ejes: x a la derecha, y hacia arriba y z hacia quien mira. El origen está en
// el centro del borde de abajo de la caja, sobre la pared. Las medidas de los
// aparatos son las de carril DIN de 35 mm (módulo de 18 mm y ventana de 45 mm);
// las de la caja, las habituales de una de superficie, sin copiar ningún modelo.

import { DEVICES, type Role } from "./aparatos";
import { recommendEnclosure } from "./material";
import type { Device, FieldItem, Panel, PanelCircuit } from "./modelo";

export type Point3 = readonly [x: number, y: number, z: number];

export const MM = {
  /** Módulo de carril. */
  module: 18,
  /** Alto del carril DIN. */
  railHeight: 35,
  /** Alto de la ventana de la tapa, por la que asoman los aparatos. */
  window: 45,
  deviceHeight: 84,
  /** De una fila de carril a la siguiente. */
  rowPitch: 150,
  /** Grueso de la caja. */
  wall: 2.5,
  /** Caras, medidas desde la pared: carril, hombros del aparato, frontal, palanca, tapa y puerta. */
  railFront: 18,
  shoulder: 62,
  nose: 78,
  lever: 88,
  cover: 66,
  door: 97,
  depth: 100,
  /** Boca de los tubos y puntas de los conductores que esperan en ellos. */
  tubeMouth: 12,
  stub: 27,
  stubEarth: 37,
  /** Pletina de tierra. */
  barBottom: 60,
  barHeight: 11,
  barBack: 22,
  barFront: 33,
  /** Sitio para los cables entre la pletina y la última fila, y encima de la primera. */
  bottomBand: 56,
  topBand: 52,
  /** De la punta de los conductores de la llegada al borde de arriba de la caja. */
  arrival: 26,
  /** Hueco entre la caja y la primera columna de tubos: por ahí baja la tierra de la llegada. */
  margin: 10,
  /** El mismo hueco cuando también bajan por ese lado los puentes entre diferenciales y circuitos de otras filas. */
  wideMargin: 24,
} as const;

/** Planos (z) por los que entran y salen los cables de cada borna. */
export const PLANE = {
  /** Los que cuelgan de una borna que mira abajo. */
  down: 46,
  /** Los que entran en una borna que mira arriba. */
  up: 39,
  /** Los de tierra, detrás. */
  earth: 27.6,
} as const;

export interface Enclosure3D {
  /** Medidas por fuera. */
  width: number;
  height: number;
  depth: number;
  /** Borde interior. */
  left: number;
  right: number;
  bottom: number;
  top: number;
  rows: number;
  perRow: number;
  /** Es una de las cajas habituales de la lista de material; si no, un armario a medida. */
  usual: boolean;
}

export interface Row3D {
  /** Centro del carril. */
  y: number;
  x0: number;
  x1: number;
  /** Tramos sin aparatos: llevan tapa ciega y dejan paso a los cables. */
  free: Array<readonly [number, number]>;
}

export interface Device3D {
  device: Device;
  row: number;
  /** Primer módulo que ocupa en su fila. */
  slot: number;
  modules: number;
  x0: number;
  x1: number;
  /** Centro del aparato (el del carril). */
  y: number;
}

/** Tubo por el que sale un circuito o que va a un elemento de la obra. */
export interface Outlet3D {
  id: string;
  kind: "circuit" | "push" | "lamp";
  x: number;
  circuit: PanelCircuit | null;
  field: FieldItem | null;
  name: string;
  use: string;
  /** Lado por el que le llegan los cables si su PIA está en una fila de arriba. */
  from: "left" | "right" | "above";
}

export type TerminalKind = "device" | "arrival" | "outlet" | "bar";

export interface Terminal3D {
  id: string;
  role: Role;
  kind: TerminalKind;
  /** Por dónde entra el cable. */
  mouth: Point3;
  /** Hacia dónde sale el cable: 1 arriba, -1 abajo. */
  dir: 1 | -1;
  /** Dónde se toca y se marca: el tornillo o la punta del conductor. */
  face: Point3;
  /** Banda de cables a la que da: 0 encima de la primera fila, 1 debajo de ella... */
  band: number;
  /** Ancho que tiene el cable en la borna, para no dibujarlo más grueso de lo que cabe. */
  room: number;
  /** En los tubos de los circuitos de las filas de arriba, el lado por el que bajan sus cables. */
  via: "left" | "right" | null;
}

export interface Bar3D {
  x0: number;
  x1: number;
  bottom: number;
  top: number;
  back: number;
  front: number;
}

/** Sitio libre para cables entre dos filas. */
export interface Band3D {
  bottom: number;
  top: number;
}

export interface Scene3D {
  box: Enclosure3D;
  rows: Row3D[];
  devices: Device3D[];
  outlets: Outlet3D[];
  bar: Bar3D;
  /** Tubo de la derivación individual. */
  arrival: { x: number; y: number };
  terminals: Record<string, Terminal3D>;
  bands: Band3D[];
}

/** Módulos de carril de un aparato; el PIA de 1P+N los tiene de uno y de dos. */
export function modulesOf(device: Device, breakerModules: 1 | 2): number {
  return device.kind === "pia" ? breakerModules : DEVICES[device.kind].modules;
}

/** Grupo con el que va un aparato: su diferencial, o el ejemplo con el que se añadió. */
const groupOf = (device: Device) => (device.group === "extra" ? `extra-${device.kit ?? device.id}` : device.group);

/**
 * Reparte los aparatos en las filas de la caja. Busca filas parecidas de
 * llenas y prefiere cambiar de fila entre grupos; si hay que partir uno, justo
 * detrás del diferencial. El orden de los aparatos no cambia nunca.
 */
function packRows(devices: readonly Device[], widths: readonly number[], rowCount: number, perRow: number): number[][] {
  const count = devices.length;
  const target = widths.reduce((sum, width) => sum + width, 0) / rowCount;
  const breakCost = (index: number) => {
    if (index === 0 || index === count || groupOf(devices[index - 1]) !== groupOf(devices[index])) return 0;
    return devices[index - 1].kind === "id" ? 0.12 : 0.2;
  };
  // best[r][i]: lo mejor que se puede hacer con los i primeros aparatos en r filas
  const best: number[][] = [Array.from({ length: count + 1 }, (_, index) => (index === 0 ? 0 : Infinity))];
  const from: number[][] = [[]];
  for (let row = 1; row <= rowCount; row++) {
    best[row] = Array.from({ length: count + 1 }, () => Infinity);
    from[row] = Array.from({ length: count + 1 }, () => 0);
    for (let end = 0; end <= count; end++) {
      let fill = 0;
      for (let start = end; start >= 0; start--) {
        if (start < end) fill += widths[start];
        if (fill > perRow) break;
        const cost = best[row - 1][start] + ((fill - target) / perRow) ** 2 + (start < end ? breakCost(start) : 0) + (start === end && end < count ? 1 : 0);
        if (cost < best[row][end] - 1e-9) {
          best[row][end] = cost;
          from[row][end] = start;
        }
      }
    }
  }
  const rows: number[][] = [];
  let end = count;
  for (let row = rowCount; row >= 1; row--) {
    const start = from[row][end];
    rows.unshift(Array.from({ length: end - start }, (_, index) => start + index));
    end = start;
  }
  return rows;
}

/** Caja que se dibuja: la que recomienda la lista de material o, si no hay una habitual, un armario a medida. */
function chooseEnclosure(panel: Panel, breakerModules: 1 | 2): { rows: number; perRow: number; usual: boolean } {
  const advice = recommendEnclosure(panel, breakerModules);
  if (advice.box) return { rows: advice.box.rows, perRow: advice.box.perRow, usual: true };
  const perRow = advice.needed <= 144 ? 24 : 36;
  return { rows: Math.ceil(advice.needed / perRow), perRow, usual: false };
}

interface Pending {
  id: string;
  kind: Outlet3D["kind"];
  circuit: PanelCircuit | null;
  field: FieldItem | null;
  name: string;
  use: string;
}

/** Columnas donde poner una lista de tubos sin cambiar su orden, cada uno lo más cerca posible de lo suyo. `null` si no caben. */
function fitInOrder(targets: ReadonlyArray<{ x: number; from: number }>, columns: readonly number[]): number[] | null {
  // cost[i][j]: los i primeros tubos en las j primeras columnas
  const cost: number[][] = [columns.map(() => 0)];
  cost[0].push(0);
  for (let item = 1; item <= targets.length; item++) {
    cost[item] = [Infinity];
    for (let column = 1; column <= columns.length; column++) {
      const x = columns[column - 1];
      const { x: wanted, from } = targets[item - 1];
      const here = x >= from ? cost[item - 1][column - 1] + Math.abs(x - wanted) : Infinity;
      cost[item][column] = Math.min(cost[item][column - 1], here);
    }
  }
  if (cost[targets.length][columns.length] === Infinity) return null;
  const out: number[] = [];
  let column = columns.length;
  for (let item = targets.length; item >= 1; item--) {
    while (cost[item][column - 1] === cost[item][column]) column--;
    out.unshift(columns[column - 1]);
    column--;
  }
  return out;
}

/**
 * Coloca los tubos de salida para que los cables queden peinados: los de la
 * última fila, justo debajo de su PIA; los de las filas de arriba bajan por el
 * sitio libre de la derecha y, si no caben, por el lateral izquierdo (cuanto
 * más arriba está la fila, más por fuera). Devuelve también las columnas de
 * tubos que hacen falta a cada lado de los carriles.
 */
function placeOutlets(panel: Panel, rows: ReadonlyArray<readonly Device3D[]>, rowLeft: number, perRow: number): { outlets: Outlet3D[]; side: number } {
  const last = rows.length - 1;
  const { module } = MM;
  const centreOf = (item: Device3D) => (item.x0 + item.x1) / 2;
  const pending = (item: Device3D, row: number) => {
    const circuit = item.device.circuit as PanelCircuit;
    const outlet: Pending = { id: `O-${circuit.id}`, kind: "circuit", circuit, field: null, name: circuit.name, use: circuit.use };
    return { outlet, x: centreOf(item), row };
  };
  const circuits = rows.map((row, index) => row.filter((item) => item.device.circuit).map((item) => pending(item, index)));
  const placed: Outlet3D[] = circuits[last].map(({ outlet, x }) => ({ ...outlet, x, from: "above" as const }));
  // Primera x sin aparatos en ninguna de las filas de debajo: por ahí se baja recto
  const clear = rows.map((_, index) => Math.max(rowLeft, ...rows.slice(index + 1).flatMap((row) => row.map((item) => item.x1))));
  const loose = panel.field.map((item, index) => {
    const outlet: Pending = { id: item.id, kind: item.kind === "push" ? "push" : "lamp", circuit: null, field: item, name: item.name, use: item.kind === "push" ? "Pulsador" : "Punto de luz" };
    // Cerca de los aparatos de su ejemplo
    const kin = rows.flat().filter((device) => device.device.extra && device.device.kit === item.kit);
    const x = kin.length ? kin.reduce((sum, device) => sum + centreOf(device), 0) / kin.length : rowLeft + (perRow * module) / 2;
    return { outlet, x: x + index * 0.01, from: -Infinity };
  });
  loose.sort((a, b) => a.x - b.x);
  const half = Math.max(0, ...rows[last].filter((item) => item.device.circuit).map((item) => ((item.modules - 1) * module) / 4));

  for (let side = rows.length > 1 ? 3 : 2; ; side++) {
    const columns = Array.from({ length: perRow + side * 2 }, (_, index) => rowLeft + (index - side + 0.5) * module).filter((x) => !placed.some((outlet) => Math.abs(outlet.x - x) < module + half - 0.1));
    const first = placed.length ? Math.min(...placed.map((outlet) => outlet.x)) : clear[last - 1] ?? rowLeft;
    const left = columns.filter((x) => x < Math.min(first, clear[0]));
    let toRight: Array<{ outlet: Pending; x: number; from: number }> = [];
    let toLeft: Array<{ outlet: Pending; x: number }> = [];
    let right: number[] = [];
    let fits = true;
    // De la fila más baja a la más alta: cada una, por fuera de la anterior
    for (let row = last - 1; row >= 0 && fits; row--) {
      const mine = circuits[row].map(({ outlet, x }) => ({ outlet, x, from: clear[row] }));
      // Los que no quepan a la derecha son los de la izquierda de la fila
      for (let cut = 0; ; cut++) {
        const tried = [...toRight, ...mine.slice(cut)];
        const spots = fitInOrder(tried, columns);
        if (spots && (cut === 0 || cut === mine.length || toLeft.length + cut <= left.length)) {
          if (toLeft.length + cut > left.length) fits = false;
          // Media fila a cada lado solo si no cabe entera a la izquierda
          const whole = cut > 0 && toLeft.length + mine.length <= left.length;
          toLeft = [...(whole ? mine : mine.slice(0, cut)), ...toLeft];
          if (!whole) {
            toRight = tried;
            right = spots;
          }
          break;
        }
        if (cut === mine.length) {
          fits = false;
          break;
        }
      }
    }
    if (!fits) continue;
    const outlets: Outlet3D[] = [
      ...toLeft.map(({ outlet }, index) => ({ ...outlet, x: left[index], from: "left" as const })),
      ...placed,
      ...toRight.map(({ outlet }, index) => ({ ...outlet, x: right[index], from: "right" as const })),
    ];
    const used = new Set(outlets.map((outlet) => outlet.x));
    const spots = fitInOrder(
      loose,
      columns.filter((x) => !used.has(x)),
    );
    if (!spots) continue;
    loose.forEach(({ outlet }, index) => outlets.push({ ...outlet, x: spots[index], from: "above" }));
    return { outlets: outlets.sort((a, b) => a.x - b.x), side };
  }
}

/** Lo que hay que ensanchar la caja para que quepan sus cables (lo calcula `buildPanel3D`). */
export interface Slack {
  /** De cada banda, a lo alto. */
  bands: readonly number[];
  /** De cada lateral. */
  side: number;
}

/** Coloca la caja, los aparatos, las bornas y los tubos. */
export function buildScene(panel: Panel, breakerModules: 1 | 2 = 1, slack: Slack = { bands: [], side: 0 }): Scene3D {
  const { module, deviceHeight, rowPitch, wall } = MM;
  const extra = slack.bands;
  const { rows: rowCount, perRow, usual } = chooseEnclosure(panel, breakerModules);
  const widths = panel.devices.map((device) => modulesOf(device, breakerModules));
  const packed = packRows(panel.devices, widths, rowCount, perRow);
  const rowLeft = (-perRow * module) / 2;
  const lastRow = MM.barBottom + MM.barHeight + MM.bottomBand + (extra[rowCount] ?? 0) + deviceHeight / 2;
  /** Altura de una fila: la última, sobre la pletina; las demás, cada una sobre la siguiente. */
  const rowY = (row: number): number => (row === rowCount - 1 ? lastRow : rowY(row + 1) + rowPitch + (extra[row + 1] ?? 0));

  const boundaries = (indexes: readonly number[]) => indexes.filter((index, order) => order > 0 && groupOf(panel.devices[indexes[order - 1]]) !== groupOf(panel.devices[index])).length;
  const rows: Row3D[] = [];
  const placed: Device3D[][] = packed.map((indexes, row) => {
    const y = rowY(row);
    let spare = perRow - indexes.reduce((sum, index) => sum + widths[index], 0);
    let slot = 0;
    const items: Device3D[] = [];
    const free: Array<readonly [number, number]> = [];
    indexes.forEach((index, order) => {
      const device = panel.devices[index];
      // Un hueco entre grupos, si sobra sitio: se distinguen de un vistazo y dejan paso a los cables. El del IGA es
      // doble si se puede: por él pasan los que van al diferencial y los que salen de él
      if (order > 0 && spare > 0 && groupOf(panel.devices[indexes[order - 1]]) !== groupOf(device)) {
        const wide = panel.devices[indexes[order - 1]].kind === "iga" && spare > boundaries(indexes) ? 2 : 1;
        free.push([rowLeft + slot * module, rowLeft + (slot + wide) * module]);
        slot += wide;
        spare -= wide;
      }
      items.push({ device, row, slot, modules: widths[index], x0: rowLeft + slot * module, x1: rowLeft + (slot + widths[index]) * module, y });
      slot += widths[index];
    });
    if (slot < perRow) free.push([rowLeft + slot * module, rowLeft + perRow * module]);
    rows.push({ y, x0: rowLeft, x1: rowLeft + perRow * module, free });
    return items;
  });

  const { outlets, side } = placeOutlets(panel, placed, rowLeft, perRow);
  const right = -rowLeft + side * module + (outlets.some((outlet) => outlet.from === "left") ? MM.wideMargin : MM.margin) + slack.side;
  const firstTop = rows[0].y + deviceHeight / 2;
  const arrivalTip = firstTop + MM.topBand + (extra[0] ?? 0);
  const top = arrivalTip + MM.arrival;
  const box: Enclosure3D = {
    width: (right + wall) * 2,
    height: top + wall * 2,
    depth: MM.depth,
    left: -right,
    right,
    bottom: 0,
    top,
    rows: rowCount,
    perRow,
    usual,
  };

  const bands: Band3D[] = [];
  bands.push({ bottom: firstTop, top: arrivalTip });
  for (let row = 1; row < rowCount; row++) bands.push({ bottom: rows[row].y + deviceHeight / 2, top: rows[row - 1].y - deviceHeight / 2 });
  bands.push({ bottom: MM.stubEarth, top: rows[rowCount - 1].y - deviceHeight / 2 });

  // ----- Bornas -----
  const terminals: Record<string, Terminal3D> = {};
  const devices = placed.flat();
  for (const item of devices) {
    const spec = DEVICES[item.device.kind];
    const width = item.x1 - item.x0;
    for (const [list, dir] of [
      [spec.top, 1],
      [spec.bottom, -1],
    ] as const) {
      const spots = list.map((terminal) => item.x0 + width * terminal.x);
      const room = spots.length > 1 ? Math.min(...spots.slice(1).map((x, index) => x - spots[index])) : width;
      list.forEach((terminal, index) => {
        const id = `${item.device.id}.${terminal.key}`;
        const x = spots[index];
        terminals[id] = {
          id,
          role: terminal.role,
          kind: "device",
          mouth: [x, item.y + (dir * deviceHeight) / 2, dir > 0 ? PLANE.up : PLANE.down],
          dir,
          face: [x, item.y + dir * (deviceHeight / 2 - 8.5), MM.shoulder],
          band: dir > 0 ? item.row : item.row + 1,
          room,
          via: null,
        };
      });
    }
  }
  const main = devices[0];
  const arrivalX = (main.x0 + main.x1) / 2;
  const bottomBand = rowCount;
  const arrival = (id: string, role: Role, x: number, z: number) => {
    terminals[id] = { id, role, kind: "arrival", mouth: [x, arrivalTip, z], dir: -1, face: [x, arrivalTip + 3, z], band: 0, room: 18, via: null };
  };
  arrival("S.L", "L", terminals["IGA.Lt"].mouth[0], PLANE.up);
  arrival("S.N", "N", terminals["IGA.Nt"].mouth[0], PLANE.up);
  arrival("S.PE", "PE", arrivalX, PLANE.earth);

  const bar: Bar3D = { x0: 0, x1: 0, bottom: MM.barBottom, top: MM.barBottom + MM.barHeight, back: MM.barBack, front: MM.barFront };
  const hole = (id: string, x: number) => {
    terminals[id] = { id, role: "PE", kind: "bar", mouth: [x, bar.bottom, PLANE.earth], dir: -1, face: [x, (bar.bottom + bar.top) / 2, bar.front], band: bottomBand, room: 8, via: null };
  };
  const spread = (item: Outlet3D) => {
    const own = item.circuit && item.from === "above" ? devices.find((device) => device.device.circuit === item.circuit) : undefined;
    // Las puntas quedan debajo de las bornas de su PIA: el cable baja recto
    return own ? (terminals[`${own.device.id}.Nb`].mouth[0] - terminals[`${own.device.id}.Lb`].mouth[0]) / 2 : 4.14;
  };
  for (const outlet of outlets) {
    const half = spread(outlet);
    const via = outlet.from === "above" ? null : outlet.from;
    const stub = (key: string, role: Role, x: number, y: number, z: number) => {
      const id = `${outlet.id}.${key}`;
      terminals[id] = { id, role, kind: "outlet", mouth: [x, y, z], dir: 1, face: [x, y - 3, z], band: bottomBand, room: 8.28, via };
    };
    if (outlet.kind === "push") {
      stub("a", "L", outlet.x - half, MM.stub, PLANE.up);
      stub("b", "L", outlet.x + half, MM.stub, PLANE.up);
      continue;
    }
    stub("L", "L", outlet.x - half, MM.stub, PLANE.up);
    stub("N", "N", outlet.x + half, MM.stub, PLANE.up);
    stub("PE", "PE", outlet.x, MM.stubEarth, PLANE.earth);
    hole(`TB.${outlet.circuit?.id ?? outlet.id}`, outlet.x);
  }
  // El agujero de la llegada, a la izquierda de los demás y sin que lo tape la fase del primer tubo
  const holed = outlets.filter((outlet) => outlet.kind !== "push");
  const firstHole = holed.length ? holed[0].x - spread(holed[0]) - 4.86 : rowLeft + module / 2;
  hole("TB.0", firstHole);
  bar.x0 = firstHole - 6;
  bar.x1 = (holed.length ? holed[holed.length - 1].x : firstHole) + 7;

  return { box, rows, devices, outlets, bar, arrival: { x: arrivalX, y: arrivalTip }, terminals, bands };
}
