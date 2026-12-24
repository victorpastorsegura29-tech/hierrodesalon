// El esquema del cuadro: cabe en el ancho que haya, cada salida queda debajo de
// su automático y ningún cable tapa una borna, un aparato, un rótulo ni a otro
// cable. Se mira con las plantillas de la web, con ejemplos añadidos, con
// aparatos sueltos y con cuadros al azar, en anchos de móvil y de ordenador.

import { describe, expect, it } from "vitest";
import { DEVICES } from "@/lib/cuadro/aparatos";
import { addKit, autoWire } from "@/lib/cuadro/cablear";
import { setupOf } from "@/lib/cuadro/diseno";
import { layoutPanel, MIN_WIDTH, nameWidth, nearestWire, placeTags, roundedLine, SCHEME, strokeOf, TAG_HEIGHT, type PanelLayout, type WireTrace } from "@/lib/cuadro/disposicion";
import { buildPanel, type ExtraItem, type Panel } from "@/lib/cuadro/modelo";
import { setupFromPremises, type PremisesInput } from "@/lib/cuadro/origen";
import { TEMPLATES } from "@/lib/cuadro/plantillas";
import type { Wire } from "@/lib/cuadro/red";
import { captionWidth } from "@/lib/cuadro/renglones";

/** De un móvil pequeño a un ordenador. */
const WIDTHS = [MIN_WIDTH, 302, 332, 480, 666, 738, 1018];

interface Case {
  name: string;
  panel: Panel;
  extras: ExtraItem[];
}

function withKits(name: string, panel: Panel): Case[] {
  const stairs = addKit(panel, [], [], "esc", 0);
  const both = addKit(stairs.panel, stairs.extras, [], "tel", stairs.seq);
  return [
    { name, panel, extras: [] },
    { name: `${name} con escalera`, panel: stairs.panel, extras: stairs.extras },
    { name: `${name} con dos ejemplos`, panel: both.panel, extras: both.extras },
  ];
}

const USES = ["Alumbrado", "Alumbrado de emergencia", "Tomas de corriente", "Climatización", "Lavavajillas industrial", "Central de alarma", "Termo"];
function premises(count: number): PremisesInput {
  return { mainBreakerA: 63, rcdRatingA: null, circuits: Array.from({ length: count }, (_, index) => ({ id: `L${index + 1}`, use: USES[index % USES.length], breakerA: [10, 16, 25, 40][index % 4], sectionMm2: [1.5, 2.5, 6, 10][index % 4] })) };
}

const loose: ExtraItem[] = (["cont", "rele", "tele", "mint", "id", "pia", "push", "push", "lamp", "lamp", "lamp"] as const).map((kind, index) => ({ id: `X${index + 1}`, kind }));
const CASES: Case[] = [
  ...TEMPLATES.flatMap((template) => withKits(template.name, buildPanel(setupOf(template.build()), []))),
  { name: "un circuito", panel: buildPanel(setupFromPremises(premises(1)), []), extras: [] },
  { name: "40 circuitos", panel: buildPanel(setupFromPremises(premises(40)), []), extras: [] },
  { name: "aparatos sueltos", panel: buildPanel(setupFromPremises(premises(4)), loose), extras: loose },
];

type Box = readonly [x0: number, y0: number, x1: number, y1: number];
interface Segment {
  wire: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  half: number;
}

const segmentsOf = (traces: ReadonlyArray<WireTrace | null>): Segment[] =>
  traces.flatMap((trace, wire) =>
    (trace?.line ?? []).slice(1).map(([x, y], index) => {
      const [px, py] = trace!.line[index];
      return { wire, x0: Math.min(x, px), y0: Math.min(y, py), x1: Math.max(x, px), y1: Math.max(y, py), half: trace!.width / 2 };
    }),
  );
const crosses = (segment: Segment, [x0, y0, x1, y1]: Box) => segment.x1 + segment.half > x0 && segment.x0 - segment.half < x1 && segment.y1 + segment.half > y0 && segment.y0 - segment.half < y1;

const arrivalEnd = ({ arrival: { textX, text } }: PanelLayout) => textX + Math.max(nameWidth(text[0]), captionWidth(text[1]));

/** Lo que no puede tapar un cable: el frontal de los aparatos y los rótulos de la llegada y de las salidas. */
function forbidden(layout: PanelLayout): Array<{ what: string; box: Box }> {
  const { deviceHeight, inset, nameDrop, captionDrop, captionLine } = SCHEME;
  return [
    ...layout.devices.map(({ device, x, y, w }) => ({ what: device.name, box: [x, y + inset + 9, x + w, y + deviceHeight - inset - 9] as const })),
    { what: "rótulo de la llegada", box: [layout.arrival.textX, layout.arrival.y, arrivalEnd(layout), layout.arrival.y + SCHEME.arrivalHeight] },
    ...layout.outlets.flatMap(({ id, x, y, caption }) =>
      caption.map((line, index) => ({ what: `rótulo de ${id}`, box: [x - captionWidth(line) / 2, y + (index === 0 ? nameDrop - 10 : captionDrop + index * captionLine - 9), x + captionWidth(line) / 2, y + captionDrop + index * captionLine + 2] as const })),
    ),
  ];
}

/** Lo que está mal en un esquema, con sus cables puestos. */
function faults({ panel, extras }: Case, width: number, wires: readonly Wire[] = autoWire(panel, extras)): string[] {
  const out: string[] = [];
  const layout = layoutPanel(panel, extras, width);
  const traces = layout.route(wires);
  if (layout.width * layout.scale > width + 0.5) out.push(`se sale por la derecha: ${layout.width * layout.scale}`);
  if (layout.scale < 1) out.push("se encoge");
  if (arrivalEnd(layout) > layout.width - 6) out.push("el rótulo de la llegada se sale");
  const points = Object.entries(layout.points);
  for (const id of Object.keys(panel.terminals)) if (!layout.points[id]) out.push(`${id} sin sitio`);
  for (const [id, { x, y }] of points) if (x < 8 || y < 8 || x > layout.width - 8 || y > layout.height - 8) out.push(`${id} fuera del marco`);
  points.forEach(([id, a], index) => {
    for (const [other, b] of points.slice(index + 1)) if (Math.hypot(a.x - b.x, a.y - b.y) < SCHEME.terminal * 2 - 0.5) out.push(`${id} pisa ${other}`);
  });
  const name = (index: number) => `${wires[index].a}→${wires[index].b}`;
  traces.forEach((trace, index) => {
    if (!trace) return out.push(`${name(index)} sin trazar`);
    const { line } = trace;
    const ends = [
      [line[0], layout.points[wires[index].a]],
      [line[line.length - 1], layout.points[wires[index].b]],
    ] as const;
    for (const [[x, y], point] of ends) if (Math.abs(x - point.x) > 7 || y !== point.y) out.push(`${name(index)} no llega a su borna`);
    if (line.slice(1).some(([x, y], order) => x !== line[order][0] && y !== line[order][1])) out.push(`${name(index)} va en diagonal`);
    if (/NaN|undefined/.test(trace.d)) out.push(`${name(index)}: ${trace.d}`);
  });
  const segments = segmentsOf(traces);
  const areas = forbidden(layout);
  for (const segment of segments) {
    if (segment.x0 < 3 || segment.y0 < 3 || segment.x1 > layout.width - 3 || segment.y1 > layout.height - 3) out.push(`${name(segment.wire)} se sale del marco`);
    for (const { what, box } of areas) if (crosses(segment, box)) out.push(`${name(segment.wire)} tapa ${what}`);
    for (const [id, { x, y, kind }] of points) {
      if (id === wires[segment.wire].a || id === wires[segment.wire].b) continue;
      const r = kind === "bar" ? 7.2 : SCHEME.terminal;
      if (crosses(segment, [x - r, y - r, x + r, y + r])) out.push(`${name(segment.wire)} tapa la borna ${id}`);
    }
  }
  segments.forEach((a, index) => {
    for (const b of segments.slice(index + 1)) {
      if (a.wire === b.wire) continue;
      const upright = a.x0 === a.x1 && b.x0 === b.x1;
      const flat = a.y0 === a.y1 && b.y0 === b.y1;
      if (!upright && !flat) continue;
      const apart = (upright ? Math.abs(a.x0 - b.x0) : Math.abs(a.y0 - b.y0)) - a.half - b.half;
      const along = upright ? Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) : Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      if (apart < -0.05 && along > 2) out.push(`${name(a.wire)} y ${name(b.wire)} se pisan ${along.toFixed(0)} px`);
    }
  });
  return [...new Set(out)];
}

describe("esquema del cuadro", () => {
  it.each(CASES)("$name: cabe y no se tapa nada", (item) => {
    const report = WIDTHS.flatMap((width) => faults(item, width).map((fault) => `${width}: ${fault}`));
    expect(report).toEqual([]);
  });

  it.each(CASES)("$name: cada salida, debajo de su automático y con el cable recto", ({ panel, extras }) => {
    const wires = autoWire(panel, extras);
    for (const width of WIDTHS) {
      const layout = layoutPanel(panel, extras, width);
      const traces = layout.route(wires);
      for (const { circuit, x, y, w } of layout.outlets) {
        if (!circuit) continue;
        const above = layout.devices.find(({ device }) => device.circuit === circuit)!;
        expect(Math.abs(above.x + above.w / 2 - x)).toBeLessThan(0.01);
        expect(y).toBeGreaterThan(above.y + SCHEME.deviceHeight);
        // Ninguna otra pieza entre un automático y su salida
        expect(layout.devices.filter((other) => other.y > above.y && other.y < y && other.x < x + w / 2 && other.x + other.w > x - w / 2)).toEqual([]);
        for (const [from, to] of [["Lb", "L"], ["Nb", "N"]]) {
          const index = wires.findIndex((wire) => wire.a === `P-${circuit.id}.${from}` && wire.b === `O-${circuit.id}.${to}`);
          expect(index, `${circuit.id}.${to}`).toBeGreaterThanOrEqual(0);
          const { line } = traces[index]!;
          expect(new Set(line.map(([px]) => px.toFixed(1))).size, `${circuit.id}.${to} a ${width}`).toBe(1);
        }
      }
    }
  });

  it.each(CASES)("$name: los rótulos se leen y no se pisan", ({ panel, extras }) => {
    for (const width of WIDTHS) {
      const { outlets } = layoutPanel(panel, extras, width);
      outlets.forEach((outlet, index) => {
        const { id, caption, x, w } = outlet;
        expect(caption.length, id).toBeGreaterThan(0);
        expect(caption.some((line) => line.endsWith("…")), `${caption.join(" ")} a ${width}`).toBe(false);
        for (const line of caption) expect(captionWidth(line), `«${line}» a ${width}`).toBeLessThanOrEqual((w - 2) * 1.14 + 0.01);
        for (const other of outlets.slice(index + 1)) if (other.y === outlet.y) expect(Math.abs(other.x - x), `${id} y ${other.id} a ${width}`).toBeGreaterThanOrEqual((w + other.w) / 2 - 0.01);
      });
    }
  });

  it("los cables no se mueven según se van poniendo", () => {
    const { panel, extras } = CASES[1];
    const wires = autoWire(panel, extras);
    const layout = layoutPanel(panel, extras, 666);
    const all = layout.route(wires).map((trace) => trace!.d);
    for (const count of [1, 5, 12, wires.length - 1]) expect(layout.route(wires.slice(0, count)).map((trace) => trace!.d)).toEqual(all.slice(0, count));
    // Da igual por qué borna se empiece
    const [first] = wires;
    expect(layout.route([{ a: first.b, b: first.a }])[0]!.line).toEqual([...layout.route([first])[0]!.line].reverse());
  });

  it("más ancho no es peor: ni más alto ni con más filas", () => {
    for (const { name, panel, extras } of CASES) {
      const rows = [332, 480, 666, 1018].map((width) => layoutPanel(panel, extras, width).rails.length);
      expect([...rows].sort((a, b) => b - a), name).toEqual(rows);
    }
  });

  it("con menos ancho del que hace falta, se encoge entero", () => {
    const { panel } = CASES[0];
    const layout = layoutPanel(panel, [], 220);
    expect(layout.scale).toBeLessThan(1);
    expect(layout.width * layout.scale).toBeLessThanOrEqual(220.01);
  });
});

/** Números al azar que se repiten con la misma semilla. */
function random(seed: number): () => number {
  let state = seed + 0x6d2b79f5;
  return () => {
    state = Math.imul(state ^ (state >>> 15), state | 1);
    state ^= state + Math.imul(state ^ (state >>> 7), state | 61);
    return ((state ^ (state >>> 14)) >>> 0) / 4294967296;
  };
}

const LOOSE_KINDS = ["cont", "rele", "tele", "mint", "id", "pia", "push", "lamp"] as const;

/** Cuadro inventado: circuitos, calibres, secciones, ejemplos y aparatos sueltos al azar. */
function randomCase(seed: number): Case {
  const next = random(seed);
  const pick = <T,>(items: readonly T[]) => items[Math.floor(next() * items.length)];
  const circuits = Array.from({ length: 1 + Math.floor(next() * (next() < 0.2 ? 40 : 14)) }, (_, index) => ({ id: `L${index + 1}`, use: pick(USES), breakerA: pick([6, 10, 16, 20, 25, 32, 40, 50, 63]), sectionMm2: pick([1.5, 2.5, 4, 6, 10, 16]) }));
  const base = setupFromPremises({ mainBreakerA: pick([25, 40, 63]), rcdRatingA: null, circuits });
  let panel = buildPanel(base, []);
  let extras: ExtraItem[] = [];
  let seq = 0;
  for (let kits = Math.floor(next() * 3); kits > 0; kits--) {
    const kit = addKit(panel, extras, [], pick(["esc", "tel"] as const), seq);
    panel = kit.panel;
    extras = kit.extras;
    seq = kit.seq;
  }
  const more = Array.from({ length: next() < 0.4 ? 1 + Math.floor(next() * 8) : 0 }, (_, index) => ({ id: `X${seq + index + 1}`, kind: pick(LOOSE_KINDS) }));
  extras = [...extras, ...more];
  return { name: `semilla ${seed}`, panel: buildPanel(base, extras), extras };
}

describe("cables puestos a mano", () => {
  it("llegan a sus bornas rectos y sin salirse, se unan las que se unan", () => {
    for (let seed = 0; seed < 120; seed++) {
      const { panel, extras, name } = randomCase(seed);
      const next = random(seed + 5000);
      const layout = layoutPanel(panel, extras, MIN_WIDTH + ((seed * 53) % 790));
      const ids = Object.keys(layout.points);
      const plan = autoWire(panel, extras);
      const wires: Wire[] = [
        ...plan.slice(0, Math.floor(next() * plan.length)),
        ...Array.from({ length: 12 }, (): Wire => {
          const a = ids[Math.floor(next() * ids.length)];
          return { a, b: ids.filter((id) => id !== a)[Math.floor(next() * (ids.length - 1))], color: "L" };
        }),
      ];
      layout.route(wires).forEach((trace, index) => {
        const { a, b } = wires[index];
        const label = `${name}: ${a}→${b}`;
        expect(trace, label).not.toBeNull();
        const { line, d } = trace!;
        expect(/NaN|undefined/.test(d), label).toBe(false);
        expect([line[0][1], line[line.length - 1][1]], label).toEqual([layout.points[a].y, layout.points[b].y]);
        expect(Math.abs(line[0][0] - layout.points[a].x), label).toBeLessThan(SCHEME.terminal + 1.6);
        expect(Math.abs(line[line.length - 1][0] - layout.points[b].x), label).toBeLessThan(SCHEME.terminal + 1.6);
        line.slice(1).forEach(([x, y], order) => expect(x === line[order][0] || y === line[order][1], `${label} en diagonal`).toBe(true));
        for (const [x, y] of line) expect(x > 0 && y > 0 && x < layout.width && y < layout.height, `${label} se sale por ${x.toFixed(0)}, ${y.toFixed(0)}`).toBe(true);
      });
    }
  });
});

describe("cuadros al azar", () => {
  const from = Number(process.env.CUADROS_DESDE ?? 0);
  const to = Number(process.env.CUADROS_HASTA ?? 60);
  it(`del ${from} al ${to}: nada se tapa`, { timeout: 600_000 }, () => {
    const report: string[] = [];
    for (let seed = from; seed < to; seed++) {
      const item = randomCase(seed);
      const width = MIN_WIDTH + ((seed * 37) % 790);
      report.push(...faults(item, width).map((fault) => `${item.name} a ${width}: ${fault}`));
    }
    expect(report).toEqual([]);
  });
});

describe("tocar un cable", () => {
  const { panel, extras } = CASES[2];
  const wires = autoWire(panel, extras);
  const layout = layoutPanel(panel, extras, 332);
  const traces = layout.route(wires);

  it("se elige el que se ha tocado, aunque haya otro al lado", () => {
    traces.forEach((trace, index) => {
      const { line } = trace!;
      for (const [order, [x, y]] of line.slice(1).entries()) {
        const [px, py] = line[order];
        if (Math.hypot(x - px, y - py) < 20) continue;
        const [mx, my] = [(x + px) / 2, (y + py) / 2];
        const crossing = traces.some((other, at) => at !== index && other!.line.slice(1).some(([x1, y1], step) => {
          const [x0, y0] = other!.line[step];
          return Math.min(x0, x1) - 4 < mx && Math.max(x0, x1) + 4 > mx && Math.min(y0, y1) - 4 < my && Math.max(y0, y1) + 4 > my;
        }));
        if (!crossing) expect(nearestWire(traces, mx + 0.5, my + 0.5, 11), `${wires[index].a}→${wires[index].b}`).toBe(index);
      }
    });
  });

  it("lejos de todos no se elige ninguno, y los que no se han podido trazar no cuentan", () => {
    expect(nearestWire(traces, -50, -50, 11)).toBe(-1);
    expect(nearestWire([], 10, 10, 11)).toBe(-1);
    const [x, y] = traces[0]!.line[0];
    expect(nearestWire([null, traces[0]], x, y, 11)).toBe(1);
  });
});

describe("etiquetas del cable elegido", () => {
  it.each(CASES)("$name: dicen adónde va cada punta sin tapar bornas ni pisarse", ({ panel, extras }) => {
    for (const width of [332, 738]) {
      const layout = layoutPanel(panel, extras, width);
      const terminals = Object.entries(layout.points);
      for (const wire of autoWire(panel, extras)) {
        const ends = [[wire.a, wire.b], [wire.b, wire.a]].map(([id, other]) => ({ id, earth: panel.terminals[id].role === "PE", width: captionWidth(`a ${panel.terminals[other].short}`) * 1.12 + 12 }));
        const boxes = placeTags(layout, ends).map(({ x, y }, index): Box => [x - ends[index].width / 2, y - TAG_HEIGHT / 2, x + ends[index].width / 2, y + TAG_HEIGHT / 2]);
        const label = `${wire.a}→${wire.b} a ${width}`;
        for (const [x0, y0, x1, y1] of boxes) {
          expect(x0 >= 2 && y0 >= 2 && x1 <= layout.width - 2 && y1 <= layout.height - 2, `${label}: dentro del marco`).toBe(true);
          const covered = terminals.filter(([, { x, y }]) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1)) <= SCHEME.terminal - 3).map(([id]) => id);
          expect(covered, `${label}: tapa bornas`).toEqual([]);
        }
        const [a, b] = boxes;
        expect(a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3], `${label}: se pisan`).toBe(false);
      }
    }
  });
});

describe("trazo de un cable", () => {
  it("dobla con los codos redondeados y no más de lo que mide cada tramo", () => {
    expect(roundedLine([[0, 0], [0, 40], [30, 40]], 6)).toBe("M0 0L0 34Q0 40 6 40L30 40");
    // Entre dos codos seguidos se reparte lo que hay
    expect(roundedLine([[0, 0], [0, 10], [4, 10], [4, 40]], 6)).toBe("M0 0L0 8Q0 10 2 10L2 10Q4 10 4 12L4 40");
  });

  it("sin codos donde sigue recto ni donde no hay tramo", () => {
    expect(roundedLine([[5, 0], [5, 20], [5, 20], [5, 50]], 6)).toBe("M5 0L5 50");
  });

  it("más grueso cuanta más sección, con un tope", () => {
    const widths = [1.5, 2.5, 4, 6, 10, 16, 25].map(strokeOf);
    expect([...widths].sort((a, b) => a - b)).toEqual(widths);
    expect(new Set(widths.slice(0, 6)).size).toBe(6);
    expect(strokeOf(120)).toBe(strokeOf(16));
    // Dos cables juntos caben en la borna que comparten
    expect(strokeOf(16) * 2).toBeLessThan(SCHEME.terminal * 2);
  });
});

describe("bornas para el dedo", () => {
  it("las de un automático quedan más separadas que en el de verdad, y las de dos vecinos no se juntan", () => {
    const { panel } = CASES[0];
    const { points } = layoutPanel(panel, [], 332);
    const breakers = panel.devices.filter((device) => device.kind === "pia");
    for (const { id } of breakers) expect(points[`${id}.Nt`].x - points[`${id}.Lt`].x).toBeGreaterThan(SCHEME.module * (DEVICES.pia.top[1].x - DEVICES.pia.top[0].x));
    for (const [index, { id }] of breakers.slice(1).entries()) {
      const before = points[`${breakers[index].id}.Nt`];
      const next = points[`${id}.Lt`];
      if (before.y === next.y) expect(next.x - before.x).toBeGreaterThan(22);
    }
  });
});
