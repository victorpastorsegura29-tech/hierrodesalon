// Por dónde va cada cable en el cuadro en tres dimensiones.
//
// Los cables salen rectos de la borna, doblan en el canal que hay entre filas y
// entran rectos en la otra borna. Si las bornas están en filas distintas,
// bajan por un hueco sin aparatos o por el lateral de la caja. Los tramos
// verticales van por delante y los horizontales por detrás: así se cruzan sin
// tocarse, como en un cuadro bien peinado.
//
// El cableado completo del reparto (`autoWire`) tiene su sitio reservado desde
// el principio, elegido para que los cables se crucen lo menos posible. Un
// cable de ese reparto va siempre por el mismo sitio, se ponga cuando se
// ponga. Los demás buscan hueco entre los que ya hay.

import { autoWire } from "./cablear";
import { buildScene, MM, PLANE, type Point3, type Scene3D, type Slack, type Terminal3D } from "./escena3d";
import type { ExtraItem, Panel } from "./modelo";
import type { Wire } from "./red";

/** Tramo recto de un cable. Dos seguidos se juntan en la misma x y la misma y, aunque cambien de plano. */
export interface Run3D {
  from: Point3;
  to: Point3;
}

export interface Route3D {
  runs: Run3D[];
  /** Radio del cable por fuera, en mm. */
  radius: number;
  /** Va por el sitio reservado del reparto. */
  reserved: boolean;
}

/** Planos de los tramos horizontales, del de delante al del fondo. */
const LANE_PLANES = [32, 27.6, 23.2, 18.8, 14.4, 10] as const;
/** Junto a los tubos, el segundo plano es el de las tierras: se salta. */
const EARTH_LANE_PLANES = [32, 23.2, 18.8, 14.4, 10] as const;
/** Planos de los tramos que pasan de una fila a otra. */
const RISER_PLANES = [PLANE.up, PLANE.down, 53, 60] as const;
/** Aire entre dos cables. */
const GAP = 0.5;
/** Lo que puede crecer una banda para que todos sus cables se vean en un solo plano, y cada lateral para que quepan los que bajan. */
const MAX_GROWTH = 100;
const SIDE_STEP = 10;
const MAX_SIDE_GROWTH = 40;
/** Lo que sale recto de la borna antes de doblar. */
const EXIT = 9;

// ---------------------------------------------------------------------------
// Grueso de los cables
// ---------------------------------------------------------------------------

/** Radio por fuera de un cable de cobre con aislamiento de PVC, en mm (medidas habituales redondeadas). */
const RADIUS_BY_SECTION: ReadonlyArray<readonly [sectionMm2: number, radius: number]> = [
  [1.5, 1.45],
  [2.5, 1.75],
  [4, 2.05],
  [6, 2.35],
  [10, 2.8],
  [16, 3.3],
];

/**
 * Sección con la que se dibujan los puentes y la llegada, según el calibre de
 * lo que tienen delante. Solo sirve para el grueso del dibujo: la sección de
 * verdad de esos cables la da su cálculo.
 */
const DRAWN_BY_RATING: ReadonlyArray<readonly [ratingA: number, sectionMm2: number]> = [
  [10, 1.5],
  [16, 2.5],
  [20, 4],
  [32, 6],
  [50, 10],
  [Infinity, 16],
];

const radiusOf = (sectionMm2: number) => (RADIUS_BY_SECTION.find(([section]) => section >= sectionMm2) ?? RADIUS_BY_SECTION[RADIUS_BY_SECTION.length - 1])[1];
const drawnSection = (ratingA: number) => (DRAWN_BY_RATING.find(([rating]) => rating >= ratingA) ?? DRAWN_BY_RATING[DRAWN_BY_RATING.length - 1])[1];

/** Sección de un cable si es de un circuito (la que lleva el circuito); `null` en puentes, llegada y mando. */
export function circuitSection(panel: Panel, wire: Pick<Wire, "a" | "b">): number | null {
  for (const id of [wire.a, wire.b]) {
    const outlet = panel.terminals[id]?.outlet ?? (id.startsWith("TB.") ? id.slice(3) : undefined);
    const circuit = panel.setup.circuits.find((item) => item.id === outlet);
    if (circuit) return circuit.sectionMm2;
  }
  return null;
}

function wireRadius(panel: Panel, scene: Scene3D, wire: Pick<Wire, "a" | "b">): number {
  let section = circuitSection(panel, wire);
  if (section === null) {
    const sections = [wire.a, wire.b].flatMap((id) => {
      const terminal = panel.terminals[id];
      if (!terminal) return [];
      if (terminal.field || id.startsWith("TB.X")) return [1.5];
      const device = panel.devices.find((item) => item.id === terminal.device);
      if (!device) return [drawnSection(panel.setup.mainBreakerA)];
      return device.kind === "iga" || device.kind === "id" || device.kind === "pia" ? (device.kind === "pia" && terminal.side === "top" ? [] : [drawnSection(device.ratingA)]) : [1.5];
    });
    section = sections.length ? Math.min(...sections) : drawnSection(panel.setup.rcdRatingA);
  }
  // En cada borna caben dos cables: ninguno se dibuja más grueso de lo que le toca
  const limit = Math.min(...[wire.a, wire.b].map((id) => scene.terminals[id]).filter((terminal) => terminal !== undefined).map((terminal) => (terminal.kind === "device" ? terminal.room / 4 - 0.12 : 3.6)));
  const alone = circuitSection(panel, wire) !== null && ![wire.a, wire.b].some((id) => panel.terminals[id]?.side === "top");
  return alone ? radiusOf(section) : Math.min(radiusOf(section), limit);
}

// ---------------------------------------------------------------------------
// Piezas del trazado
// ---------------------------------------------------------------------------

/** Canal por el que un cable pasa de una fila a otra: el lateral de la caja o un hueco sin aparatos. */
interface Channel {
  id: string;
  x0: number;
  x1: number;
  /** Lado por el que tiene los aparatos: a los laterales, los bucles se arriman a ellos. */
  inner: "left" | "right" | "both";
}

/** Cómo llega al canal un cable por uno de sus extremos. */
interface Reach {
  region: number;
  /** Banda, para comparar alturas. */
  band: number;
  /** Hacia dónde va el tramo horizontal desde el canal. */
  heading: 1 | -1;
  distance: number;
  /** La borna queda por encima del tramo horizontal. */
  up: boolean;
}

interface Riser {
  key: number;
  channel: Channel;
  radius: number;
  /** `null` si por ese extremo sigue recto hasta la borna. */
  upper: Reach | null;
  lower: Reach | null;
  top: number;
  bottom: number;
  upperBand: number;
  lowerBand: number;
  /** x obligada, si cae justo en la vertical de una borna. */
  fixed: number | null;
  /** Plano obligado (el de la borna en la que cae). */
  fixedPlane: number | null;
  /** Rodea su propia fila (de abajo a arriba): va pegado a los aparatos. */
  loop: boolean;
  x: number;
  plane: number;
}

/** Tramo horizontal de un cable en una banda. */
interface Leg {
  key: number;
  region: number;
  radius: number;
  x1: number;
  x2: number;
  /** En cada extremo, el cable sigue hacia arriba o hacia abajo. */
  up1: boolean;
  up2: boolean;
  gravity: "top" | "middle" | "bottom";
  /** A igualdad de todo lo demás, los neutros van juntos por un lado y las fases por el otro. */
  neutral: boolean;
  y: number;
  plane: number;
}

interface Plan {
  wire: Pick<Wire, "a" | "b">;
  a: Terminal3D;
  b: Terminal3D;
  radius: number;
  /** Desvío de cada punta cuando en la borna hay dos cables. */
  shiftA: number;
  shiftB: number;
  kind: "straight" | "lane" | "riser";
  /** Extremo de arriba y de abajo, si cambia de banda. */
  high: "a" | "b";
  riser: Riser | null;
  legs: Leg[];
}

interface Region {
  bottom: number;
  top: number;
  planes: readonly number[];
}

/** Zonas para los tramos horizontales: una por banda y, al final, la que queda entre los tubos y la pletina. */
function regionsOf(scene: Scene3D): Region[] {
  const last = scene.bands.length - 1;
  return [
    ...scene.bands.map((band, index) => ({ bottom: index === last ? scene.bar.top + 4 : band.bottom + EXIT, top: band.top - EXIT, planes: LANE_PLANES })),
    { bottom: MM.stubEarth + 6, top: scene.bar.bottom - 7.5, planes: EARTH_LANE_PLANES },
  ];
}

/** Los dos aparatos que une un cable, sin las bornas: la fase y el neutro de una pareja dan lo mismo. */
const pairOf = (wire: Pick<Wire, "a" | "b">) =>
  [wire.a, wire.b]
    .map((id) => id.slice(0, id.lastIndexOf(".")))
    .sort()
    .join("|");

const terminalX = (plan: Plan, end: "a" | "b") => (end === "a" ? plan.a.mouth[0] + plan.shiftA : plan.b.mouth[0] + plan.shiftB);

/** Dos bornas enfrentadas en la misma vertical: el cable baja recto. */
function facing(a: Terminal3D, b: Terminal3D): boolean {
  if (a.band !== b.band || a.dir === b.dir || Math.abs(a.mouth[0] - b.mouth[0]) > 0.6) return false;
  const [high, low] = a.dir < 0 ? [a, b] : [b, a];
  return high.mouth[1] > low.mouth[1];
}

class Router {
  private readonly scene: Scene3D;
  private readonly panel: Panel;
  private readonly regions: Region[];
  private readonly earthRegion: number;
  private readonly sides: readonly [Channel, Channel];
  private keys = 0;

  constructor(scene: Scene3D, panel: Panel) {
    this.scene = scene;
    this.panel = panel;
    this.regions = regionsOf(scene);
    this.earthRegion = this.regions.length - 1;
    const row = scene.rows[0];
    this.sides = [
      { id: "left", x0: scene.box.left + 0.8, x1: row.x0 - 2, inner: "right" },
      { id: "right", x0: row.x1 + 2, x1: scene.box.right - 0.8, inner: "left" },
    ];
  }

  /** Canales que unen dos bandas: los laterales y los huecos sin aparatos en todas las filas que se cruzan. */
  private channels(upper: number, lower: number): Channel[] {
    const [leftSide, rightSide] = this.sides;
    let open = this.scene.rows[upper].free.map(([x0, x1]) => [x0, x1] as const);
    for (let row = upper + 1; row < lower; row++) {
      const next = this.scene.rows[row].free;
      open = open.flatMap(([x0, x1]) => next.flatMap(([y0, y1]) => (Math.min(x1, y1) - Math.max(x0, y0) > 8 ? [[Math.max(x0, y0), Math.min(x1, y1)] as const] : [])));
    }
    const out: Channel[] = [leftSide];
    let right: Channel = rightSide;
    for (const [x0, x1] of open) {
      // El hueco del final de la fila y el lateral son el mismo canal
      if (x1 > rightSide.x0 - 4) right = { id: `right:${Math.round(x0)}`, x0: x0 + 1, x1: rightSide.x1, inner: "left" };
      else out.push({ id: `${upper}:${Math.round(x0)}`, x0: x0 + 1, x1: x1 - 1, inner: "both" });
    }
    return [...out, right];
  }

  /** Zona de la banda por la que llega a una borna: a la pletina se entra por debajo. */
  private regionOf(terminal: Terminal3D, other: Terminal3D | null): number {
    if (terminal.kind === "bar" || (other && other.band === terminal.band && other.kind === "bar")) return this.earthRegion;
    // De tubo a tubo, por delante de las tierras y sin subir hasta los aparatos
    if (other && terminal.kind === "outlet" && other.kind === "outlet") return this.earthRegion;
    return terminal.band;
  }

  plan(wire: Pick<Wire, "a" | "b">, radius: number): Plan | null {
    const a = this.scene.terminals[wire.a];
    const b = this.scene.terminals[wire.b];
    if (!a || !b) return null;
    const plan: Plan = { wire, a, b, radius, shiftA: 0, shiftB: 0, kind: a.band !== b.band ? "riser" : facing(a, b) ? "straight" : "lane", high: a.band <= b.band ? "a" : "b", riser: null, legs: [] };
    if (plan.kind === "riser") plan.riser = this.prepareRiser(plan);
    return plan;
  }

  /**
   * Elige el canal de un cable que cambia de banda y prepara sus extremos.
   * `load` es el ancho que ya ocupan los cables de cada canal y `mates`, por
   * dónde va la pareja de cada uno: la fase y el neutro van juntos.
   */
  private prepareRiser(plan: Plan, load: ReadonlyMap<string, number> = new Map(), mates: ReadonlyMap<string, string> = new Map()): Riser {
    const [high, low] = plan.high === "a" ? [plan.a, plan.b] : [plan.b, plan.a];
    const channels = this.channels(high.band, low.band);
    const highX = high.mouth[0];
    const lowX = low.mouth[0];
    const inside = (channel: Channel, x: number) => x >= channel.x0 + plan.radius && x <= channel.x1 - plan.radius;
    const mate = mates.get(pairOf(plan.wire));
    // La tierra de la llegada baja pegada a la caja, sin estorbar entre los aparatos
    const earth = plan.a.role === "PE" && plan.b.role === "PE";
    const via = low.via ?? high.via;
    let best = { cost: Infinity, channel: channels[0], fixed: null as number | null, end: null as "high" | "low" | null };
    for (const channel of channels) {
      // El primero de una pareja mira si caben los dos
      const need = (plan.radius * 2 + GAP) * (mate === undefined && !earth ? 2 : 1);
      const crowd = ((load.get(channel.id) ?? 0) + need) / (channel.x1 - channel.x0);
      // Si una borna mira al canal, el cable entra o sale recto por él
      const straightLow = low.dir > 0 && inside(channel, lowX);
      const straightHigh = high.dir < 0 && inside(channel, highX);
      const x = straightLow ? lowX : straightHigh ? highX : Math.min(channel.x1 - plan.radius, Math.max(channel.x0 + plan.radius, lowX));
      const cost =
        Math.abs(highX - x) + Math.abs(x - lowX) + (crowd > 1 ? 130 * crowd : 14 * crowd) - (straightLow || straightHigh ? 12 : 0) + (mate !== undefined && mate !== channel.id ? 160 : 0) + (earth && channel.inner === "both" ? 400 : 0) + (via !== null && channel.id.split(":")[0] !== via ? 600 : 0);
      if (cost < best.cost) best = { cost, channel, fixed: straightLow ? lowX : straightHigh ? highX : null, end: straightLow ? "low" : straightHigh ? "high" : null };
    }
    const reach = (terminal: Terminal3D, end: "high" | "low"): Reach | null => {
      if (best.end === end) return null;
      const x = terminal.mouth[0];
      const middle = best.fixed ?? (best.channel.x0 + best.channel.x1) / 2;
      return { region: this.regionOf(terminal, null), band: terminal.band, heading: x >= middle ? 1 : -1, distance: Math.abs(x - middle), up: terminal.dir < 0 };
    };
    const upper = reach(high, "high");
    const lower = reach(low, "low");
    const regionHigh = this.regions[upper?.region ?? high.band];
    const regionLow = this.regions[lower?.region ?? low.band];
    const middleOf = (region: Region) => (region.top + region.bottom) / 2;
    return {
      key: this.keys++,
      channel: best.channel,
      radius: plan.radius,
      upper,
      lower,
      top: upper ? (upper.up ? regionHigh.top : middleOf(regionHigh)) : high.mouth[1],
      bottom: lower ? (lower.up && lower.region !== this.earthRegion ? middleOf(regionLow) : regionLow.bottom) : low.mouth[1],
      upperBand: high.band,
      lowerBand: low.band,
      fixed: best.fixed,
      fixedPlane: best.end === "low" ? low.mouth[2] : best.end === "high" ? high.mouth[2] : null,
      loop: low.band === high.band + 1 && upper !== null && lower !== null && !upper.up && lower.up,
      x: best.fixed ?? 0,
      plane: RISER_PLANES[0],
    };
  }

  // ----- Canales -----

  /** Cruces a la vista entre un tramo horizontal que sale de `end` y el tramo vertical de `other`, por el que pasa. */
  private passCost(end: Reach, role: "upper" | "lower", other: Riser): number {
    if (end.band > other.upperBand && end.band < other.lowerBand) return 1;
    const peer = role === "upper" ? other.upper : other.lower;
    const peerBand = role === "upper" ? other.upperBand : other.lowerBand;
    if (peerBand !== end.band) return 0;
    if (!peer) return 1;
    if (peer.heading !== end.heading) return 0.5;
    if (peer.region !== end.region) return role === "lower" && peer.region > end.region ? 1 : 0;
    if (end.up !== peer.up) return end.up === (role === "upper") ? 0 : 1;
    const nearer = end.up === (role === "upper");
    return nearer ? Number(end.distance > peer.distance) : Number(end.distance < peer.distance);
  }

  private crossings(left: Riser, right: Riser): number {
    let cost = 0;
    if (left.upper && left.upper.heading > 0) cost += this.passCost(left.upper, "upper", right);
    if (left.lower && left.lower.heading > 0) cost += this.passCost(left.lower, "lower", right);
    if (right.upper && right.upper.heading < 0) cost += this.passCost(right.upper, "upper", left);
    if (right.lower && right.lower.heading < 0) cost += this.passCost(right.lower, "lower", left);
    return cost;
  }

  /**
   * El tramo vertical de delante vuelve hacia el fondo por un extremo en el que
   * todavía pasa el de detrás: se atravesarían.
   */
  private static pierces(front: Riser, back: Riser): boolean {
    const at = (end: Reach | null) => end !== null && end.band >= back.upperBand && end.band <= back.lowerBand;
    return at(front.upper) || at(front.lower);
  }

  /** Dos tramos verticales se tocan o se atraviesan. `apart` es el aire que queda entre ellos vistos de frente. */
  private static touching(a: Riser, b: Riser, apart: number): boolean {
    if (apart >= GAP - 0.01) return false;
    if (a.plane === b.plane) return true;
    return a.plane > b.plane ? Router.pierces(a, b) : Router.pierces(b, a);
  }

  /** Coloca un tramo vertical en su canal: sin tocar a los demás y con los menos cruces. */
  private placeRiser(riser: Riser, placed: readonly Riser[]): void {
    const others = placed.filter((other) => other !== riser && other.x > riser.channel.x0 - 8 && other.x < riser.channel.x1 + 8 && other.bottom < riser.top && other.top > riser.bottom);
    const { x0, x1 } = riser.channel;
    const candidates = riser.fixed !== null ? [riser.fixed] : Array.from({ length: Math.max(1, Math.floor((x1 - x0 - riser.radius * 2) / 0.5) + 1) }, (_, index) => x0 + riser.radius + index * 0.5);
    const planes = riser.fixedPlane !== null ? [riser.fixedPlane] : RISER_PLANES;
    let best = { cost: Infinity, x: candidates[0], plane: planes[0] as number };
    for (let index = 0; index < planes.length; index++) {
      const plane = planes[index];
      for (const x of candidates) {
        let cost = index * 6;
        const toInner = riser.channel.inner === "right" ? x1 - x : riser.channel.inner === "left" ? x - x0 : 0;
        cost += (riser.loop ? toInner : x1 - x0 - toInner) * (riser.channel.inner === "both" ? 0 : 0.12);
        for (const other of others) {
          const apart = Math.abs(other.x - x) - other.radius - riser.radius;
          if (apart < GAP - 0.01) cost += Router.touching({ ...riser, plane }, other, apart) ? 400 + (GAP - apart) * 40 : 30;
          cost += (other.x < x ? this.crossings(other, riser) : this.crossings(riser, other)) * 7;
          if (cost >= best.cost) break;
        }
        if (cost < best.cost - 1e-9) best = { cost, x, plane };
      }
    }
    riser.x = best.x;
    riser.plane = best.plane;
  }

  /** Reparte los tramos verticales de todos los cables del reparto. */
  private solveRisers(plans: readonly Plan[]): void {
    // Canal de cada uno, contando los que ya van por él
    const load = new Map<string, number>();
    const mates = new Map<string, string>();
    const crossing = plans.filter((plan) => plan.kind === "riser");
    for (const plan of crossing) {
      plan.riser = this.prepareRiser(plan, load, mates);
      const id = plan.riser.channel.id;
      if (plan.riser.fixed === null) load.set(id, (load.get(id) ?? 0) + plan.radius * 2 + GAP);
      mates.set(pairOf(plan.wire), id);
    }
    const risers = crossing.map((plan) => plan.riser as Riser);
    const reach = (riser: Riser) => (riser.upper?.distance ?? 0) + (riser.lower?.distance ?? 0);
    const order = [...risers].sort((a, b) => Number(b.fixed !== null) - Number(a.fixed !== null) || Number(b.loop) - Number(a.loop) || reach(a) - reach(b));
    const placed: Riser[] = [];
    for (const riser of order) {
      this.placeRiser(riser, placed);
      placed.push(riser);
    }
    // Una vuelta más: los primeros se colocaron sin saber dónde irían los últimos
    for (let round = 0; round < 3; round++) for (const riser of order) if (riser.fixed === null) this.placeRiser(riser, placed);
  }

  // ----- Tramos horizontales -----

  /** Tramos horizontales de un cable, con las x ya decididas. */
  private legsOf(plan: Plan): Leg[] {
    const make = (region: number, xa: number, upA: boolean, xb: number, upB: boolean, gravity: Leg["gravity"]): Leg => {
      const swap = xa > xb;
      return { key: this.keys++, region, radius: plan.radius, x1: swap ? xb : xa, x2: swap ? xa : xb, up1: swap ? upB : upA, up2: swap ? upA : upB, gravity, neutral: plan.a.role === "N", y: 0, plane: 0 };
    };
    if (plan.kind === "straight") return [];
    if (plan.kind === "lane") {
      const upA = plan.a.dir < 0;
      const upB = plan.b.dir < 0;
      return [make(this.regionOf(plan.a, plan.b), terminalX(plan, "a"), upA, terminalX(plan, "b"), upB, upA && upB ? "top" : !upA && !upB ? "bottom" : "middle")];
    }
    const riser = plan.riser as Riser;
    const [high, low]: Array<"a" | "b"> = plan.high === "a" ? ["a", "b"] : ["b", "a"];
    const legs: Leg[] = [];
    if (riser.upper) legs.push(make(riser.upper.region, terminalX(plan, high), riser.upper.up, riser.x, false, riser.upper.up ? "top" : "bottom"));
    if (riser.lower) legs.push(make(riser.lower.region, terminalX(plan, low), riser.lower.up, riser.x, true, riser.lower.up ? "top" : "bottom"));
    return legs;
  }

  /** Cruces a la vista si `above` va por encima de `below`. */
  private legCost(above: Leg, below: Leg): number {
    const touch = above.radius + below.radius;
    let cost = 0;
    for (const [x, up] of [
      [above.x1, above.up1],
      [above.x2, above.up2],
    ] as const) {
      if (up) continue;
      if (x > below.x1 + 0.1 && x < below.x2 - 0.1) cost += 1;
      // Dos verticales en la misma x que se pisarían
      for (const [other, otherUp] of [
        [below.x1, below.up1],
        [below.x2, below.up2],
      ] as const)
        if (otherUp && Math.abs(other - x) < touch) cost += 4;
    }
    for (const [x, up] of [
      [below.x1, below.up1],
      [below.x2, below.up2],
    ] as const)
      if (up && x > above.x1 + 0.1 && x < above.x2 - 0.1) cost += 1;
    return cost;
  }

  /** Orden de arriba abajo con los menos cruces: se van cambiando de sitio mientras mejore. */
  private orderLegs(legs: Leg[]): Leg[] {
    const weight = { top: 0, middle: 1, bottom: 2 } as const;
    const span = (leg: Leg) => Math.round((leg.x2 - leg.x1) / 2);
    // Los cortos, pegados a sus bornas; entre iguales, los neutros por dentro
    const near = (a: Leg, b: Leg) => span(a) - span(b) || Number(b.neutral) - Number(a.neutral);
    const order = [...legs].sort((a, b) => weight[a.gravity] - weight[b.gravity] || (a.gravity === "bottom" ? near(b, a) : near(a, b)) || a.key - b.key);
    const cost = new Map<string, number>();
    const between = (above: Leg, below: Leg) => {
      const id = `${above.key}>${below.key}`;
      let value = cost.get(id);
      if (value === undefined) {
        value = this.legCost(above, below);
        cost.set(id, value);
      }
      return value;
    };
    for (let round = 0; round < 8; round++) {
      let moved = false;
      for (const leg of [...order]) {
        const from = order.indexOf(leg);
        let best = { gain: 0.01, to: from };
        let gain = 0;
        for (let to = from - 1; to >= 0; to--) {
          gain += between(order[to], leg) - between(leg, order[to]);
          if (gain > best.gain) best = { gain, to };
        }
        gain = 0;
        for (let to = from + 1; to < order.length; to++) {
          gain += between(leg, order[to]) - between(order[to], leg);
          if (gain > best.gain) best = { gain, to };
        }
        if (best.to !== from) {
          order.splice(from, 1);
          order.splice(best.to, 0, leg);
          moved = true;
        }
      }
      if (!moved) break;
    }
    return order;
  }

  /** Lo que tienen que separarse en altura dos tramos de la misma zona; 0 si no se estorban. */
  private spacing(a: Leg, b: Leg): number {
    const touch = a.radius + b.radius;
    const near = touch + 0.1;
    if (a.x1 - near >= b.x2 || b.x1 - near >= a.x2) return 0;
    if (a.plane === b.plane) return touch + GAP;
    // En planos distintos estorban las puntas del de detrás, que salen hacia delante...
    const [front, back] = a.plane < b.plane ? [a, b] : [b, a];
    if ([back.x1, back.x2].some((x) => x > front.x1 - near && x < front.x2 + near)) return touch + GAP;
    // ... y, si son gruesos, ellos mismos
    const { planes } = this.regions[a.region];
    const depth = planes[front.plane] - planes[back.plane];
    return depth < near ? Math.sqrt(near * near - depth * depth) : 0;
  }

  /** Alturas de los tramos de una zona, respetando su orden. Devuelve lo que sobresale si no caben. */
  private settle(order: readonly Leg[], region: Region): number {
    const { top, bottom } = region;
    const middle = (top + bottom) / 2;
    order.forEach((leg, index) => {
      let y = leg.gravity === "top" ? top : leg.gravity === "bottom" ? bottom : middle;
      for (let above = 0; above < index; above++) {
        const space = this.spacing(leg, order[above]);
        if (space > 0) y = Math.min(y, order[above].y - space);
      }
      leg.y = y;
    });
    for (let index = order.length - 1; index >= 0; index--) {
      const leg = order[index];
      let y = Math.max(leg.y, bottom);
      for (let below = order.length - 1; below > index; below--) {
        const space = this.spacing(leg, order[below]);
        if (space > 0) y = Math.max(y, order[below].y + space);
      }
      leg.y = y;
    }
    return Math.max(0, ...order.map((leg) => leg.y - top));
  }

  /** Alturas y planos de todos los tramos horizontales de una zona. Devuelve lo que le faltaría de alto para ir todos en un plano. */
  private solveRegion(legs: Leg[], region: Region): number {
    if (legs.length === 0) return 0;
    const order = this.orderLegs(legs);
    let over = this.settle(order, region);
    const missing = over;
    // No caben en un plano: los más largos pasan detrás, de uno en uno
    const bySpan = [...order].sort((a, b) => b.x2 - b.x1 - (a.x2 - a.x1));
    for (let plane = 1; plane < region.planes.length && over > 0.01; plane++) {
      for (const leg of bySpan) {
        if (over <= 0.01) break;
        if (leg.plane !== plane - 1) continue;
        leg.plane = plane;
        const next = this.settle(order, region);
        if (next < over - 0.01) over = next;
        else {
          leg.plane = plane - 1;
          over = this.settle(order, region);
        }
      }
    }
    if (over > 0.01) {
      // Un cuadro enorme: se aprietan para que ninguno se salga de su sitio
      const highest = Math.max(...order.map((leg) => leg.y));
      const scale = (region.top - region.bottom) / Math.max(1, highest - region.bottom);
      for (const leg of order) leg.y = region.bottom + (leg.y - region.bottom) * Math.min(1, scale);
    }
    return missing;
  }

  // ----- Puntas -----

  /** Hacia dónde sale un cable de su borna y a qué distancia va, para poner dos en la misma sin que se crucen. */
  private headingAt(plan: Plan, end: "a" | "b"): { side: 1 | -1 | 0; distance: number } {
    const x = (end === "a" ? plan.a : plan.b).mouth[0];
    let target = (end === "a" ? plan.b : plan.a).mouth[0];
    if (plan.riser) {
      const reach = end === plan.high ? plan.riser.upper : plan.riser.lower;
      target = reach ? plan.riser.x : x;
    }
    const delta = target - x;
    return { side: Math.abs(delta) < 0.6 ? 0 : delta > 0 ? 1 : -1, distance: Math.abs(delta) };
  }

  /** Dos cables en una borna van uno al lado del otro: cada uno, por el lado hacia el que sale. */
  private shareTerminals(plans: readonly Plan[]): void {
    const ends = new Map<string, Array<{ plan: Plan; end: "a" | "b" }>>();
    for (const plan of plans) {
      plan.shiftA = 0;
      plan.shiftB = 0;
      for (const end of ["a", "b"] as const) ends.set(plan.wire[end], [...(ends.get(plan.wire[end]) ?? []), { plan, end }]);
    }
    for (const list of ends.values()) {
      if (list.length < 2) continue;
      const rank = ({ plan, end }: { plan: Plan; end: "a" | "b" }) => {
        const { side, distance } = this.headingAt(plan, end);
        // De izquierda a derecha: los que van a la izquierda (el cercano primero) y los que van a la derecha (el lejano primero)
        return side < 0 ? -1e6 + distance : side > 0 ? 1e6 - distance : 0;
      };
      const sorted = [...list].sort((a, b) => rank(a) - rank(b));
      const total = sorted.reduce((sum, item) => sum + item.plan.radius * 2 + 0.2, -0.2);
      let x = -total / 2;
      for (const { plan, end } of sorted) {
        const shift = x + plan.radius;
        if (end === "a") plan.shiftA = shift;
        else plan.shiftB = shift;
        x += plan.radius * 2 + 0.2;
      }
    }
  }

  /** Si el tramo vertical sale recto de una borna con dos cables, se aparta lo mismo que su punta. */
  private static alignRiser(plan: Plan): void {
    const { riser } = plan;
    if (!riser || riser.fixed === null) return;
    const end = riser.upper === null ? plan.high : plan.high === "a" ? "b" : "a";
    riser.x = riser.fixed + (end === "a" ? plan.shiftA : plan.shiftB);
  }

  // ----- Trazado -----

  private runsOf(plan: Plan): Run3D[] {
    const xa = terminalX(plan, "a");
    const xb = terminalX(plan, "b");
    const [, ya, za] = plan.a.mouth;
    const [, yb, zb] = plan.b.mouth;
    if (plan.kind === "straight") return [{ from: [xa, ya, za], to: [xb, yb, zb] }];
    if (plan.kind === "lane") {
      const leg = plan.legs[0];
      const z = this.regions[leg.region].planes[leg.plane];
      return [
        { from: [xa, ya, za], to: [xa, leg.y, za] },
        { from: [xa, leg.y, z], to: [xb, leg.y, z] },
        { from: [xb, leg.y, zb], to: [xb, yb, zb] },
      ];
    }
    const riser = plan.riser as Riser;
    const [high, low]: Array<"a" | "b"> = plan.high === "a" ? ["a", "b"] : ["b", "a"];
    const side = (end: "a" | "b", leg: Leg | null): { runs: Run3D[]; y: number } => {
      const [, y, z] = (end === "a" ? plan.a : plan.b).mouth;
      if (!leg) return { runs: [], y };
      const x = terminalX(plan, end);
      const laneZ = this.regions[leg.region].planes[leg.plane];
      return {
        runs: [
          { from: [x, y, z], to: [x, leg.y, z] },
          { from: [x, leg.y, laneZ], to: [riser.x, leg.y, laneZ] },
        ],
        y: leg.y,
      };
    };
    const legs = [...plan.legs];
    const upper = side(high, riser.upper ? (legs.shift() ?? null) : null);
    const lower = side(low, riser.lower ? (legs.shift() ?? null) : null);
    const down: Run3D[] = [...upper.runs, { from: [riser.x, upper.y, riser.plane], to: [riser.x, lower.y, riser.plane] }, ...lower.runs.map((run) => ({ from: run.to, to: run.from })).reverse()];
    return high === "a" ? down : down.map((run) => ({ from: run.to, to: run.from })).reverse();
  }

  /** Traza el reparto completo de una vez. `missing` es lo que le falta de alto a cada zona y `tight`, si los laterales se quedan estrechos. */
  solve(wires: ReadonlyArray<Pick<Wire, "a" | "b">>): { plans: Plan[]; missing: number[]; tight: boolean } {
    const plans = wires.flatMap((wire) => this.plan(wire, wireRadius(this.panel, this.scene, wire)) ?? []);
    this.solveRisers(plans);
    this.shareTerminals(plans);
    for (const plan of plans) {
      Router.alignRiser(plan);
      plan.legs = this.legsOf(plan);
    }
    const legs = plans.flatMap((plan) => plan.legs);
    const missing = this.regions.map((region, index) =>
      this.solveRegion(
        legs.filter((leg) => leg.region === index),
        region,
      ),
    );
    return { plans, missing, tight: this.isTight(plans) };
  }

  /** Con todo ya en su sitio, algún tramo vertical toca o atraviesa a otro. */
  private isTight(plans: readonly Plan[]): boolean {
    const spans = plans.flatMap((plan) => {
      if (!plan.riser) return [];
      const run = this.runsOf(plan)[(plan.high === "a" ? plan.riser.upper : plan.riser.lower) ? 2 : 0];
      return [{ riser: plan.riser, top: Math.max(run.from[1], run.to[1]) + plan.radius, bottom: Math.min(run.from[1], run.to[1]) - plan.radius }];
    });
    return spans.some((one, index) =>
      spans.slice(index + 1).some((two) => {
        if (Math.abs(one.riser.x - two.riser.x) >= one.riser.radius + two.riser.radius) return false;
        if (one.top <= two.bottom || two.top <= one.bottom) return false;
        if (one.riser.plane === two.riser.plane) return true;
        const [front, back] = one.riser.plane > two.riser.plane ? [one, two] : [two, one];
        // El de delante vuelve hacia el fondo donde todavía pasa el de detrás
        return (front.riser.upper !== null && front.top < back.top + 1) || (front.riser.lower !== null && front.bottom > back.bottom - 1);
      }),
    );
  }

  route(plan: Plan, reserved: boolean): Route3D {
    return { runs: this.runsOf(plan), radius: plan.radius, reserved };
  }

  /** Busca sitio a un cable que no es del reparto, entre los que ya hay puestos. */
  fit(wire: Pick<Wire, "a" | "b">, present: readonly Plan[]): Plan | null {
    const plan = this.plan(wire, wireRadius(this.panel, this.scene, wire));
    if (!plan) return null;
    if (plan.riser) {
      const risers = present.flatMap((other) => (other.riser ? [other.riser] : []));
      const load = new Map<string, number>();
      for (const riser of risers) load.set(riser.channel.id, (load.get(riser.channel.id) ?? 0) + riser.radius * 2 + GAP);
      plan.riser = this.prepareRiser(plan, load);
      this.placeRiser(plan.riser, risers);
    }
    this.shiftBeside(plan, present);
    Router.alignRiser(plan);
    plan.legs = this.legsOf(plan);
    const legs = present.flatMap((other) => other.legs);
    for (const leg of plan.legs) {
      this.placeLeg(
        leg,
        legs.filter((other) => other.region === leg.region),
      );
      legs.push(leg);
    }
    return plan;
  }

  /** En una borna ocupada, el cable nuevo se pone al lado del que ya hay. */
  private shiftBeside(plan: Plan, present: readonly Plan[]): void {
    for (const end of ["a", "b"] as const) {
      const id = plan.wire[end];
      const others = present.flatMap((other) => (other.wire.a === id ? [{ x: other.shiftA, radius: other.radius }] : other.wire.b === id ? [{ x: other.shiftB, radius: other.radius }] : []));
      if (others.length === 0) continue;
      const { side } = this.headingAt(plan, end);
      const right = Math.max(...others.map((other) => other.x + other.radius)) + plan.radius + 0.2;
      const left = Math.min(...others.map((other) => other.x - other.radius)) - plan.radius - 0.2;
      // Por el lado que quede más cerca del centro de la borna; a igualdad, hacia donde va
      const shift = Math.abs(right) < Math.abs(left) - 0.5 ? right : Math.abs(left) < Math.abs(right) - 0.5 ? left : side < 0 ? left : right;
      if (end === "a") plan.shiftA = shift;
      else plan.shiftB = shift;
    }
  }

  private placeLeg(leg: Leg, others: readonly Leg[]): void {
    const region = this.regions[leg.region];
    const wanted = leg.gravity === "top" ? region.top : leg.gravity === "bottom" ? region.bottom : (region.top + region.bottom) / 2;
    let best = { cost: Infinity, y: wanted, plane: 0 };
    for (let plane = 0; plane < region.planes.length; plane++) {
      for (let y = region.bottom; y <= region.top + 0.01; y += 0.5) {
        let cost = plane * 5 + Math.abs(y - wanted) * 0.25;
        const probe = { ...leg, y, plane };
        for (const other of others) {
          const apart = Math.abs(other.y - y) - this.spacing(probe, other);
          if (apart < -0.01) cost += 120 - apart * 10;
          cost += (y > other.y ? this.legCost(probe, other) : this.legCost(other, probe)) * 2;
          if (cost >= best.cost) break;
        }
        if (cost < best.cost - 1e-9) best = { cost, y, plane };
      }
    }
    leg.y = best.y;
    leg.plane = best.plane;
  }
}

/** Identifica un cable por sus dos bornas, vaya en el sentido que vaya. */
export const wireKey = (wire: Pick<Wire, "a" | "b">) => (wire.a < wire.b ? `${wire.a}|${wire.b}` : `${wire.b}|${wire.a}`);

const reversed = (route: Route3D): Route3D => ({ ...route, runs: route.runs.map((run) => ({ from: run.to, to: run.from })).reverse() });

export interface Panel3D {
  scene: Scene3D;
  /** Recorrido de cada cable, en el mismo orden. `null` si alguna de sus bornas no está en el cuadro. */
  route: (wires: ReadonlyArray<Pick<Wire, "a" | "b">>) => Array<Route3D | null>;
}

/**
 * Monta el cuadro en tres dimensiones y reserva el sitio de los cables de su
 * reparto. Si no caben a la vista, la caja se hace un poco más ancha o las
 * filas se separan un poco más.
 */
export function buildPanel3D(panel: Panel, extras: readonly ExtraItem[], breakerModules: 1 | 2 = 1): Panel3D {
  const reference = autoWire(panel, extras);
  const attempt = (slack: Slack) => {
    const scene = buildScene(panel, breakerModules, slack);
    const router = new Router(scene, panel);
    return { slack, scene, router, solved: router.solve(reference) };
  };
  let best = attempt({ bands: [], side: 0 });
  // Primero, el ancho; con los cables ya en su sitio se ve cuánto falta de alto
  for (let side = SIDE_STEP; best.solved.tight && side <= MAX_SIDE_GROWTH; side += SIDE_STEP) best = attempt({ bands: [], side });
  const bands = best.scene.bands.map((_, index) => Math.min(MAX_GROWTH, Math.ceil(best.solved.missing[index])));
  if (bands.some((extra) => extra > 0)) best = attempt({ ...best.slack, bands });
  const { scene, router, solved } = best;
  const reserved = new Map(solved.plans.map((plan) => [wireKey(plan.wire), { plan, route: router.route(plan, true) }]));
  const route: Panel3D["route"] = (wires) => {
    const present: Plan[] = [];
    const out: Array<Route3D | null> = wires.map((wire) => {
      const found = reserved.get(wireKey(wire));
      if (!found) return null;
      present.push(found.plan);
      return found.plan.wire.a === wire.a ? found.route : reversed(found.route);
    });
    // Los que no son del reparto, después y en el orden en que se pusieron
    wires.forEach((wire, index) => {
      if (reserved.has(wireKey(wire))) return;
      const plan = router.fit(wire, present);
      if (!plan) return;
      present.push(plan);
      out[index] = router.route(plan, false);
    });
    return out;
  };
  return { scene, route };
}

// ---------------------------------------------------------------------------
// Curvas
// ---------------------------------------------------------------------------

const mix = (a: Point3, b: Point3, t: number): Point3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const distance = (a: Point3, b: Point3) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);

/** Radio con el que se dobla un cable (los gruesos doblan más abierto). */
const bendOf = (radius: number) => 5.5 + radius * 1.4;

function bezier(p0: Point3, p1: Point3, p2: Point3, p3: Point3, t: number): Point3 {
  const u = 1 - t;
  const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1], a * p0[2] + b * p1[2] + c * p2[2] + d * p3[2]];
}

/**
 * Puntos del eje del cable con las esquinas dobladas. En cada codo el cable
 * gira y cambia de plano a la vez, como al peinarlo a mano.
 */
export function tracePath(route: Route3D, stepsPerBend = 7): Point3[] {
  const { runs } = route;
  const bend = bendOf(route.radius);
  const lengths = runs.map((run) => distance(run.from, run.to));
  const points: Point3[] = [];
  const push = (point: Point3) => {
    const last = points[points.length - 1];
    if (!last || distance(last, point) > 0.05) points.push(point);
  };
  if (runs.length === 1) {
    const { from, to } = runs[0];
    if (Math.abs(from[2] - to[2]) < 0.2 && Math.abs(from[0] - to[0]) < 0.2) return [from, mix(from, to, 0.5), to];
    // Recto a la vista, pero sale y entra en planos distintos: una curva muy tendida
    const third = (to[1] - from[1]) / 2.6;
    const steps = stepsPerBend * 2;
    return Array.from({ length: steps + 1 }, (_, index) => bezier(from, [from[0], from[1] + third, from[2]], [to[0], to[1] - third, to[2]], to, index / steps));
  }
  push(runs[0].from);
  for (let index = 0; index + 1 < runs.length; index++) {
    const before = runs[index];
    const after = runs[index + 1];
    // Las puntas guardan un trozo recto junto a la borna; los tramos de en medio se reparten entre sus dos codos
    const roomBefore = index === 0 ? Math.max(lengths[index] - 2, lengths[index] * 0.6) : lengths[index] / 2;
    const roomAfter = index + 2 === runs.length ? Math.max(lengths[index + 1] - 2, lengths[index + 1] * 0.6) : lengths[index + 1] / 2;
    const cutBefore = Math.min(bend, roomBefore);
    const cutAfter = Math.min(bend, roomAfter);
    const start = lengths[index] > 0 ? mix(before.to, before.from, cutBefore / lengths[index]) : before.to;
    const end = lengths[index + 1] > 0 ? mix(after.from, after.to, cutAfter / lengths[index + 1]) : after.from;
    push(start);
    const pull = 0.6;
    const p1 = mix(start, before.to, pull);
    const p2 = mix(end, after.from, pull);
    for (let step = 1; step <= stepsPerBend; step++) push(bezier(start, p1, p2, end, step / stepsPerBend));
  }
  push(runs[runs.length - 1].to);
  return points;
}
