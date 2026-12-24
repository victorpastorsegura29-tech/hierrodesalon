// Trazado de los cables del cuadro: por qué canal pasa cada uno, a qué altura
// va cada tramo horizontal y cómo entran dos en la misma borna, con los menos
// cruces posibles. Lo usan el cuadro en 3D (recorrido3d.ts), en milímetros, y
// el esquema (disposicion.ts), en un solo plano.
//
// Los cables salen rectos de la borna, doblan en el canal que hay entre filas y
// entran rectos en la otra borna. Si las bornas están en filas distintas, pasan
// por un hueco sin aparatos o por un lateral.

import type { Role } from "./aparatos";
import type { Wire } from "./red";

export type Point3 = readonly [x: number, y: number, z: number];

/** Las dos bornas que une un cable. */
export type WireEnds = Pick<Wire, "a" | "b">;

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

export type TerminalKind = "device" | "arrival" | "outlet" | "bar";

/** Lo que hace falta de una borna para llevar un cable hasta ella. */
export interface RouteTerminal {
  role: Role;
  kind: TerminalKind;
  /** Por dónde entra el cable. */
  mouth: Point3;
  /** Hacia dónde sale el cable: 1 arriba, -1 abajo. */
  dir: 1 | -1;
  /** Banda de cables a la que da: 0 encima de la primera fila, 1 debajo de ella... */
  band: number;
  /** Lado por el que tienen que bajar sus cables, si da igual cuál `null`. */
  via: "left" | "right" | null;
}

// ---------------------------------------------------------------------------
// Piezas del trazado
// ---------------------------------------------------------------------------

/** Canal por el que un cable pasa de una fila a otra: el lateral de la caja o un hueco sin aparatos. */
export interface Channel {
  id: string;
  x0: number;
  x1: number;
  /** Lado por el que tiene los aparatos: a los laterales, los bucles se arriman a ellos. */
  inner: "left" | "right" | "both";
  /** Solo para los cables que caen rectos en él desde su borna. */
  straightOnly?: boolean;
  /** Filas que cruza, la primera y la siguiente a la última, si es un hueco entre aparatos. */
  rows?: readonly [from: number, to: number];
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
  /** x obligada, si cae justo en la vertical de una borna, y cuál es. */
  fixed: number | null;
  fixedAt: string | null;
  /** Plano obligado (el de la borna en la que cae). */
  fixedPlane: number | null;
  /** Rodea su propia fila (de abajo a arriba): va pegado a los aparatos. */
  loop: boolean;
  /** No es de un cable que cambie de fila: es la bajada de otro a su borna, que no se puede tocar. */
  post?: boolean;
  x: number;
  plane: number;
}

/** Vertical de una borna por la que entra un cable. */
interface Drop {
  riser: Riser | null;
  x: number;
  band: number;
  radius: number;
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

export interface Plan {
  wire: WireEnds;
  a: RouteTerminal;
  b: RouteTerminal;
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

/** Zona para tramos horizontales. */
export interface Region {
  bottom: number;
  top: number;
  /** Planos en los que pueden ir, del de delante al del fondo. En un dibujo plano, uno solo. */
  planes: readonly number[];
}

/** Lo que hay que saber de un cuadro para trazar sus cables: sirve igual para el 3D que para el esquema. La altura crece hacia arriba. */
export interface RouteField {
  terminals: Readonly<Record<string, RouteTerminal>>;
  /** Tramos sin obstáculos de cada fila, de arriba abajo. La fila i separa la banda i de la i + 1. */
  open: ReadonlyArray<ReadonlyArray<readonly [number, number]>>;
  /** Una zona por banda y, detrás, las que quedan por debajo de cada pletina de tierra. */
  regions: readonly Region[];
  /** Zona de debajo de la pletina que hay en cada banda; -1 si no hay. */
  earth: readonly number[];
  /** Laterales por los que se pasa de cualquier fila a cualquier otra. El primero tiene que admitir cualquier cable. */
  sides: readonly Channel[];
  /** El de la derecha va con el hueco del final de cada fila. Falta si no hay sitio. */
  right: Channel | null;
  /** Planos de los tramos que pasan de una fila a otra. */
  riserPlanes: readonly number[];
  /** Aire entre dos cables. */
  gap: number;
  /** Es un dibujo de frente: uno que baja recto de borna a borna va a plomo aunque comparta alguna. */
  flat?: boolean;
  /** Lo más que se aparta un cable del centro de su borna, por muchos que haya en ella. */
  reach?: number;
}

/** Lo que cuesta que dos cables se pisen, contado en cruces. */
const OVERLAP_COST = 40;
/** En un dibujo de frente, lo que aún se puede abrir un hueco entre dos aparatos si se llena. */
const STRETCH = 10;

/** Los dos aparatos que une un cable, sin las bornas: la fase y el neutro de una pareja dan lo mismo. */
const pairOf = (wire: WireEnds) =>
  [wire.a, wire.b]
    .map((id) => id.slice(0, id.lastIndexOf(".")))
    .sort()
    .join("|");

const terminalX = (plan: Plan, end: "a" | "b") => (end === "a" ? plan.a.mouth[0] + plan.shiftA : plan.b.mouth[0] + plan.shiftB);

function setShift(plan: Plan, end: "a" | "b", shift: number): void {
  if (end === "a") plan.shiftA = shift;
  else plan.shiftB = shift;
}

/** Dos bornas enfrentadas en la misma vertical: el cable baja recto. */
function facing(a: RouteTerminal, b: RouteTerminal): boolean {
  if (a.band !== b.band || a.dir === b.dir || Math.abs(a.mouth[0] - b.mouth[0]) > 0.6) return false;
  const [high, low] = a.dir < 0 ? [a, b] : [b, a];
  return high.mouth[1] > low.mouth[1];
}

export class Router {
  private readonly field: RouteField;
  private readonly radiusOf: (wire: WireEnds) => number;
  private readonly regions: readonly Region[];
  private keys = 0;

  /** `radiusOf` da el radio con el que se dibuja cada cable, en las unidades del cuadro. */
  constructor(field: RouteField, radiusOf: (wire: WireEnds) => number) {
    this.field = field;
    this.radiusOf = radiusOf;
    this.regions = field.regions;
  }

  /** Canales que unen dos bandas: los laterales y los huecos sin aparatos en todas las filas que se cruzan. */
  private channels(upper: number, lower: number): Channel[] {
    const { sides, right: rightSide } = this.field;
    let open = this.field.open[upper].map(([x0, x1]) => [x0, x1] as const);
    for (let row = upper + 1; row < lower; row++) {
      const next = this.field.open[row];
      open = open.flatMap(([x0, x1]) => next.flatMap(([y0, y1]) => (Math.min(x1, y1) - Math.max(x0, y0) > 8 ? [[Math.max(x0, y0), Math.min(x1, y1)] as const] : [])));
    }
    const out: Channel[] = [...sides];
    let right = rightSide;
    for (const [x0, x1] of open) {
      // El hueco del final de la fila y el lateral son el mismo canal
      if (rightSide && x1 > rightSide.x0 - 4) right = { id: `right:${Math.round(x0)}`, x0: x0 + 1, x1: rightSide.x1, inner: "left" };
      else out.push({ id: `${upper}:${Math.round(x0)}`, x0: x0 + 1, x1: x1 - 1, inner: "both", rows: [upper, lower] });
    }
    return right ? [...out, right] : out;
  }

  /** Zona de la banda por la que llega a una borna: a los agujeros de la pletina que miran abajo se entra por debajo. */
  private regionOf(terminal: RouteTerminal, other: RouteTerminal | null): number {
    const earth = this.field.earth[terminal.band] ?? -1;
    if (earth < 0) return terminal.band;
    const fromBelow = (end: RouteTerminal) => end.kind === "bar" && end.dir < 0;
    if (fromBelow(terminal) || (other && other.band === terminal.band && fromBelow(other))) return earth;
    // De tubo a tubo, por delante de las tierras y sin subir hasta los aparatos
    if (other && terminal.kind === "outlet" && other.kind === "outlet") return earth;
    return terminal.band;
  }

  /** Lo que se sabe de un cable antes de llevarlo por ningún sitio. */
  private plan(wire: WireEnds): Plan | null {
    const a = this.field.terminals[wire.a];
    const b = this.field.terminals[wire.b];
    if (!a || !b) return null;
    return { wire, a, b, radius: this.radiusOf(wire), shiftA: 0, shiftB: 0, kind: a.band !== b.band ? "riser" : facing(a, b) ? "straight" : "lane", high: a.band <= b.band ? "a" : "b", riser: null, legs: [] };
  }

  /** Alturas entre las que va un tramo vertical, antes de saber dónde quedan sus tramos horizontales. */
  private extent({ a, b, high: end }: Plan, upper: Reach | null, lower: Reach | null): Pick<Riser, "top" | "bottom"> {
    const [high, low] = end === "a" ? [a, b] : [b, a];
    const regionHigh = this.regions[upper?.region ?? high.band];
    const regionLow = this.regions[lower?.region ?? low.band];
    const middleOf = (region: Region) => (region.top + region.bottom) / 2;
    return {
      top: upper ? (upper.up ? regionHigh.top : middleOf(regionHigh)) : high.mouth[1],
      bottom: lower ? (lower.up && !this.field.earth.includes(lower.region) ? middleOf(regionLow) : regionLow.bottom) : low.mouth[1],
    };
  }

  /** Ancho que ocupan en un canal, entre dos bandas, los tramos verticales que ya hay: el mismo sitio puede ser de varios canales. */
  private loadOf(channel: Channel, upper: number, lower: number, risers: readonly Riser[]): number {
    let load = 0;
    for (const riser of risers) if (riser.channel.x0 < channel.x1 && riser.channel.x1 > channel.x0 && riser.upperBand < lower && riser.lowerBand > upper) load += riser.radius * 2 + this.field.gap;
    return load;
  }

  /**
   * Elige el canal de un cable que cambia de banda y prepara sus extremos.
   * `risers` son los tramos verticales que ya hay y `mates`, por dónde va la
   * pareja de cada cable: la fase y el neutro van juntos.
   */
  private prepareRiser(plan: Plan, risers: readonly Riser[] = [], mates: ReadonlyMap<string, string> = new Map()): Riser {
    const [high, low] = plan.high === "a" ? [plan.a, plan.b] : [plan.b, plan.a];
    const channels = this.channels(high.band, low.band);
    const highX = high.mouth[0];
    const lowX = low.mouth[0];
    // En un dibujo de frente tiene que caber también apartado, por si comparte la borna, y sin pisar a otro que caiga recto
    const margin = this.field.flat ? plan.radius * 2 + 0.1 : plan.radius;
    const inside = (channel: Channel, x: number) => x >= channel.x0 + margin && x <= channel.x1 - margin;
    const [highId, lowId] = plan.high === "a" ? [plan.wire.a, plan.wire.b] : [plan.wire.b, plan.wire.a];
    const taken = (x: number, id: string) =>
      this.field.flat === true && risers.some((other) => other.fixed !== null && other.fixedAt !== id && Math.abs(other.fixed - x) < other.radius + plan.radius + this.field.gap && other.upperBand < low.band && other.lowerBand > high.band);
    const mate = mates.get(pairOf(plan.wire));
    // La tierra de la llegada baja pegada a la caja, sin estorbar entre los aparatos
    const earth = plan.a.role === "PE" && plan.b.role === "PE";
    const via = low.via ?? high.via;
    let best = { cost: Infinity, channel: channels[0], fixed: null as number | null, end: null as "high" | "low" | null };
    for (const channel of channels) {
      // El primero de una pareja mira si caben los dos
      const need = (plan.radius * 2 + this.field.gap) * (mate === undefined && !earth ? 2 : 1);
      const room = channel.x1 - channel.x0 + (this.field.flat && channel.inner === "both" ? STRETCH : 0);
      const crowd = (this.loadOf(channel, high.band, low.band, risers) + need) / room;
      // Si una borna mira al canal, el cable entra o sale recto por él
      const straightLow = low.dir > 0 && inside(channel, lowX) && !taken(lowX, lowId);
      const straightHigh = high.dir < 0 && inside(channel, highX) && !taken(highX, highId);
      if (channel.straightOnly && !straightLow && !straightHigh) continue;
      const x = straightLow ? lowX : straightHigh ? highX : Math.min(channel.x1 - plan.radius, Math.max(channel.x0 + plan.radius, lowX));
      const cost =
        Math.abs(highX - x) + Math.abs(x - lowX) + (crowd > 1 ? 130 * crowd : 14 * crowd) - (straightLow || straightHigh ? 12 : 0) + (mate !== undefined && mate !== channel.id ? 160 : 0) + (earth && channel.inner === "both" ? 400 : 0) + (via !== null && channel.id.split(":")[0] !== via ? 600 : 0);
      if (cost < best.cost) best = { cost, channel, fixed: straightLow ? lowX : straightHigh ? highX : null, end: straightLow ? "low" : straightHigh ? "high" : null };
    }
    const reach = (terminal: RouteTerminal, end: "high" | "low"): Reach | null => {
      if (best.end === end) return null;
      const x = terminal.mouth[0];
      const middle = best.fixed ?? (best.channel.x0 + best.channel.x1) / 2;
      return { region: this.regionOf(terminal, null), band: terminal.band, heading: x >= middle ? 1 : -1, distance: Math.abs(x - middle), up: terminal.dir < 0 };
    };
    const upper = reach(high, "high");
    const lower = reach(low, "low");
    return {
      key: this.keys++,
      channel: best.channel,
      radius: plan.radius,
      upper,
      lower,
      ...this.extent(plan, upper, lower),
      upperBand: high.band,
      lowerBand: low.band,
      fixed: best.fixed,
      fixedAt: best.end === "low" ? lowId : best.end === "high" ? highId : null,
      fixedPlane: best.end === "low" ? low.mouth[2] : best.end === "high" ? high.mouth[2] : null,
      loop: low.band === high.band + 1 && upper !== null && lower !== null && !upper.up && lower.up,
      x: best.fixed ?? 0,
      plane: this.field.riserPlanes[0],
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
    if (left.post || right.post) return 0;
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

  /** Un tramo vertical puesto en `plane` toca o atraviesa a otro que, visto de frente, no tiene aire con él. */
  private touching(riser: Riser, plane: number, other: Riser): boolean {
    if (plane === other.plane) return true;
    return plane > other.plane ? Router.pierces(riser, other) : Router.pierces(other, riser);
  }

  /**
   * Coloca un tramo vertical en su canal: sin tocar a los demás y con los menos
   * cruces. En un dibujo de frente, tampoco en la vertical de las bornas de
   * otros cables que haya donde acaba (`drops`).
   */
  private placeRiser(riser: Riser, placed: readonly Riser[], drops: readonly Drop[] = []): void {
    const { x0, x1 } = riser.channel;
    const near = drops.filter((drop) => drop.riser !== riser && drop.x > x0 - 8 && drop.x < x1 + 8 && ((riser.upper !== null && drop.band === riser.upperBand) || (riser.lower !== null && drop.band === riser.lowerBand)));
    // De cada uno, lo que se cruza con este si le queda a la izquierda o a la derecha
    const others = placed.flatMap((other) =>
      other !== riser && other.x > x0 - 8 && other.x < x1 + 8 && other.bottom < riser.top && other.top > riser.bottom ? [{ riser: other, left: this.crossings(other, riser) * 7, right: this.crossings(riser, other) * 7 }] : [],
    );
    const candidates = riser.fixed !== null ? [riser.fixed] : Array.from({ length: Math.max(1, Math.floor((x1 - x0 - riser.radius * 2) / 0.5) + 1) }, (_, index) => x0 + riser.radius + index * 0.5);
    const planes = riser.fixedPlane !== null ? [riser.fixedPlane] : this.field.riserPlanes;
    let best = { cost: Infinity, x: candidates[0], plane: planes[0] as number };
    for (let index = 0; index < planes.length; index++) {
      const plane = planes[index];
      for (const x of candidates) {
        let cost = index * 6;
        const toInner = riser.channel.inner === "right" ? x1 - x : riser.channel.inner === "left" ? x - x0 : 0;
        cost += (riser.loop ? toInner : x1 - x0 - toInner) * (riser.channel.inner === "both" ? 0 : 0.12);
        for (const { riser: other, left, right } of others) {
          const apart = Math.abs(other.x - x) - other.radius - riser.radius;
          if (apart < this.field.gap - 0.01) cost += this.touching(riser, plane, other) ? 400 + (this.field.gap - apart) * 40 : 30;
          cost += other.x < x ? left : right;
          if (cost >= best.cost) break;
        }
        for (const drop of near) if (Math.abs(drop.x - x) < drop.radius + riser.radius) cost += 3;
        if (cost < best.cost - 1e-9) best = { cost, x, plane };
      }
    }
    riser.x = best.x;
    riser.plane = best.plane;
  }

  /** Reparte los tramos verticales de todos los cables del reparto. */
  private solveRisers(plans: readonly Plan[]): void {
    // Canal de cada uno, contando los que ya van por él
    const risers: Riser[] = [];
    const mates = new Map<string, string>();
    for (const plan of plans) {
      if (plan.kind !== "riser") continue;
      plan.riser = this.prepareRiser(plan, risers, mates);
      risers.push(plan.riser);
      mates.set(pairOf(plan.wire), plan.riser.channel.id);
    }
    const reach = (riser: Riser) => (riser.upper?.distance ?? 0) + (riser.lower?.distance ?? 0);
    const order = [...risers].sort((a, b) => Number(b.fixed !== null) - Number(a.fixed !== null) || Number(b.loop) - Number(a.loop) || reach(a) - reach(b));
    const drops = this.field.flat ? plans.flatMap((plan) => [plan.a, plan.b].map(({ mouth, band }): Drop => ({ riser: plan.riser, x: mouth[0], band, radius: plan.radius }))) : [];
    const placed: Riser[] = [];
    for (const riser of order) {
      this.placeRiser(riser, placed, drops);
      placed.push(riser);
    }
    // Unas vueltas más: los primeros se colocaron sin saber dónde irían los últimos
    for (let round = 0, moved = true; round < 3 && moved; round++) {
      moved = false;
      for (const riser of order) {
        if (riser.fixed !== null) continue;
        const { x, plane } = riser;
        this.placeRiser(riser, placed, drops);
        moved ||= riser.x !== x || riser.plane !== plane;
      }
    }
  }

  /** Lo que tienen que separarse dos tramos verticales; 0 si no coinciden en altura. */
  private apart(a: Riser, b: Riser): number {
    return a.bottom < b.top && b.bottom < a.top ? a.radius + b.radius + this.field.gap : 0;
  }

  /** Sitio de cada tramo vertical si van en ese orden, cada uno lo justo al lado del anterior, y lo que les falta de ancho. */
  private pack(order: readonly Riser[]): { xs: number[]; lack: number[] } {
    const xs = order.map((riser) => riser.x);
    order.forEach((riser, index) => {
      if (riser.fixed !== null) return;
      xs[index] = Math.max(xs[index], riser.channel.x0 + riser.radius);
      for (let before = 0; before < index; before++) {
        const apart = this.apart(order[before], riser);
        if (apart > 0) xs[index] = Math.max(xs[index], xs[before] + apart);
      }
    });
    for (let index = order.length - 1; index >= 0; index--) {
      const riser = order[index];
      if (riser.fixed !== null) continue;
      xs[index] = Math.min(xs[index], riser.channel.x1 - riser.radius);
      for (let after = index + 1; after < order.length; after++) {
        const apart = this.apart(riser, order[after]);
        if (apart > 0) xs[index] = Math.min(xs[index], xs[after] - apart);
      }
    }
    const lack = order.map((riser, index) => {
      let width = riser.fixed === null ? Math.max(0, riser.channel.x0 + riser.radius - xs[index]) : 0;
      for (let before = 0; before < index; before++) {
        const apart = this.apart(order[before], riser);
        if (apart > 0) width = Math.max(width, xs[before] + apart - xs[index]);
      }
      return width > 0.01 ? width : 0;
    });
    return { xs, lack };
  }

  /** En un dibujo de frente: donde un tramo vertical pisa a otro, se ponen en fila los que comparten sitio con ellos. */
  private spreadRisers(risers: readonly Riser[]): void {
    const pending = new Set(risers);
    for (const first of risers) {
      if (!pending.delete(first)) continue;
      const group = [first];
      for (const riser of group)
        for (const other of pending) {
          if (this.apart(riser, other) === 0 || riser.channel.x0 >= other.channel.x1 || other.channel.x0 >= riser.channel.x1) continue;
          pending.delete(other);
          group.push(other);
        }
      if (group.some((a, index) => group.slice(index + 1).some((b) => Math.abs(b.x - a.x) < this.apart(a, b) - 0.01))) this.lineUp(group);
    }
  }

  /** Pone en fila unos tramos verticales, en el orden que menos cruza de los que caben. */
  private lineUp(group: readonly Riser[]): void {
    let order = [...group].sort((a, b) => a.x - b.x);
    // Los que han quedado casi en la misma x, por el orden que menos cruza
    for (let moved = true, round = 0; moved && round < order.length; round++) {
      moved = false;
      for (let index = 1; index < order.length; index++) {
        const [left, right] = [order[index - 1], order[index]];
        if (left.channel.id !== right.channel.id || left.fixed !== null || right.fixed !== null || this.apart(left, right) === 0) continue;
        if (this.crossings(right, left) >= this.crossings(left, right)) continue;
        [order[index - 1], order[index]] = [right, left];
        [left.x, right.x] = [right.x, left.x];
        moved = true;
      }
    }
    const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
    /** Cruces de un tramo con los demás si va en el puesto `at`. */
    const crossed = (riser: Riser, others: readonly Riser[], at: number) =>
      others.reduce((total, other, index) => total + (this.apart(other, riser) === 0 ? 0 : index < at ? this.crossings(other, riser) : this.crossings(riser, other)), 0);
    let placed = this.pack(order);
    // Entre dos que no se pueden mover puede no haber sitio: el que no cabe, o el de su lado, se pasa a otro puesto
    for (let better = true, round = 0; better && round < 4 && sum(placed.lack) > 0; round++) {
      better = false;
      const { xs, lack } = placed;
      for (const riser of order.filter((item, index) => item.fixed === null && lack.some((width, other) => width > 0 && Math.abs(xs[other] - xs[index]) < 6))) {
        const from = order.indexOf(riser);
        const others = order.filter((other) => other !== riser);
        let best = { cost: sum(placed.lack) * 100 + crossed(riser, others, from), order, placed, x: riser.x };
        for (let to = 0; to <= others.length; to++) {
          if (to === from) continue;
          // Pegado al que le quedaría al lado, si por ahí pasa su canal
          const beside = others[Math.max(0, to - 1)];
          riser.x = beside.x + (to > 0 ? 1 : -1) * this.apart(beside, riser);
          if (riser.x < riser.channel.x0 + riser.radius - 0.01 || riser.x > riser.channel.x1 - riser.radius + 0.01) continue;
          const tried = [...others.slice(0, to), riser, ...others.slice(to)];
          const next = this.pack(tried);
          const cost = sum(next.lack) * 100 + crossed(riser, others, to);
          if (cost < best.cost - 1e-6) best = { cost, order: tried, placed: next, x: riser.x };
        }
        better ||= best.order !== order;
        riser.x = best.x;
        ({ order, placed } = best);
      }
    }
    order.forEach((riser, index) => {
      riser.x = placed.xs[index];
    });
  }

  /**
   * En un dibujo de frente: las bajadas a una borna que pisa el tramo vertical
   * de otro cable, como estorbos fijos para volver a repartir. También las que
   * no pisa solo porque los dos cables se pisan ya por el otro extremo.
   */
  private posts(plans: readonly Plan[]): Riser[] {
    const uprights = plans.flatMap((plan) => {
      const middle = plan.riser ? ((plan.high === "a" ? plan.riser.upper : plan.riser.lower) ? 2 : 0) : -1;
      return this.runsOf(plan).flatMap(({ from, to }, index) => (from[1] === to[1] ? [] : [{ plan, x: from[0], top: Math.max(from[1], to[1]), bottom: Math.min(from[1], to[1]), free: index === middle && plan.riser?.fixed === null }]));
    });
    type Upright = (typeof uprights)[number];
    const close = (a: Upright, b: Upright) => a.plan !== b.plan && Math.abs(a.x - b.x) < a.plan.radius + b.plan.radius;
    const over = (a: Upright, b: Upright) => a.bottom < b.top && b.bottom < a.top;
    const fixed = uprights.filter((item) => !item.free);
    const out: Riser[] = [];
    for (const item of uprights) {
      if (!item.free) continue;
      const riser = item.plan.riser as Riser;
      for (const other of fixed) {
        if (!close(item, other)) continue;
        if (!over(item, other) && !fixed.some((mine) => mine.plan === item.plan && fixed.some((its) => its.plan === other.plan && close(mine, its) && over(mine, its)))) continue;
        out.push({ ...riser, key: this.keys++, radius: other.plan.radius, upper: null, lower: null, top: Math.max(other.top, riser.bottom + 1), bottom: Math.min(other.bottom, riser.top - 1), fixed: other.x, fixedAt: null, x: other.x, post: true });
      }
    }
    return out;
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
        if (otherUp && Math.abs(other - x) < touch) cost += OVERLAP_COST;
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
    let order = [...legs].sort((a, b) => weight[a.gravity] - weight[b.gravity] || (a.gravity === "bottom" ? near(b, a) : near(a, b)) || a.key - b.key);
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
    const improve = () => {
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
    };
    improve();
    if (order.some((above, index) => order.slice(index + 1).some((below) => between(above, below) >= OVERLAP_COST))) {
      // Aún se pisan dos y cambiar uno solo de sitio no lo arregla: primero los que tienen que ir por encima de otros
      const left = [...order];
      order = [];
      while (left.length > 0) {
        const free = left.findIndex((leg) => left.every((other) => other === leg || between(leg, other) < OVERLAP_COST || between(other, leg) >= OVERLAP_COST));
        order.push(...left.splice(Math.max(0, free), 1));
      }
      improve();
    }
    return order;
  }

  /** Lo que tienen que separarse en altura dos tramos de la misma zona; 0 si no se estorban. */
  private spacing(a: Leg, b: Leg): number {
    const touch = a.radius + b.radius;
    const near = touch + 0.1;
    if (a.x1 - near >= b.x2 || b.x1 - near >= a.x2) return 0;
    if (a.plane === b.plane) return touch + this.field.gap;
    // En planos distintos estorban las puntas del de detrás, que salen hacia delante...
    const [front, back] = a.plane < b.plane ? [a, b] : [b, a];
    if ([back.x1, back.x2].some((x) => x > front.x1 - near && x < front.x2 + near)) return touch + this.field.gap;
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

  /**
   * Hacia dónde sale un cable de su borna y a qué distancia va, para poner dos en
   * la misma sin que se crucen. `through`: al acabar el tramo horizontal sigue
   * alejándose de la borna, en vez de volver hacia su lado.
   */
  private headingAt(plan: Plan, end: "a" | "b"): { side: 1 | -1 | 0; distance: number; through: boolean } {
    const [mine, other] = end === "a" ? [plan.a, plan.b] : [plan.b, plan.a];
    const x = mine.mouth[0];
    let target = other.mouth[0];
    let through = mine.dir !== other.dir;
    if (plan.riser) {
      const upper = end === plan.high;
      const reach = upper ? plan.riser.upper : plan.riser.lower;
      target = reach ? plan.riser.x : x;
      through = (mine.dir < 0) === upper;
    }
    const delta = target - x;
    return { side: Math.abs(delta) < 0.6 ? 0 : delta > 0 ? 1 : -1, distance: Math.abs(delta), through };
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
        const { side, distance, through } = this.headingAt(plan, end);
        // De fuera adentro, a cada lado: los que vuelven, el cercano primero, y los que siguen de largo, el lejano primero
        return side * (through ? 1e5 + distance : 1e6 - distance);
      };
      list.sort((a, b) => rank(a) - rank(b));
      const total = list.reduce((sum, item) => sum + item.plan.radius * 2 + 0.2, -0.2);
      let x = -total / 2;
      for (const { plan, end } of list) {
        setShift(plan, end, x + plan.radius);
        x += plan.radius * 2 + 0.2;
      }
    }
    if (!this.field.flat) return;
    // Uno que baja recto va a plomo: la misma x en sus dos bornas, y los que las comparten, a su lado
    for (const plan of plans) {
      if (plan.kind !== "straight") continue;
      const x = (terminalX(plan, "a") + terminalX(plan, "b")) / 2;
      for (const end of ["a", "b"] as const) {
        const list = ends.get(plan.wire[end]) ?? [];
        const at = list.findIndex((item) => item.plan === plan);
        const own = x - plan[end].mouth[0];
        setShift(plan, end, own);
        for (const step of [-1, 1]) {
          let reach = plan.radius;
          for (let index = at + step; index >= 0 && index < list.length; index += step) {
            const { plan: other, end: otherEnd } = list[index];
            setShift(other, otherEnd, own + step * (reach + 0.2 + other.radius));
            reach += 0.2 + other.radius * 2;
          }
        }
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

  /**
   * Traza el reparto completo de una vez. `missing` es lo que le falta de alto a
   * cada zona y `tight`, los canales que se quedan estrechos y lo que les falta
   * de ancho. `before` son los mismos cables ya trazados con otros altos: se
   * llevan por los mismos canales.
   */
  solve(wires: ReadonlyArray<WireEnds>, before: readonly Plan[] | null = null): { plans: Plan[]; missing: number[]; tight: ReadonlyMap<Channel, number> } {
    const plans = wires.flatMap((wire) => this.plan(wire) ?? []);
    if (before) {
      plans.forEach((plan, index) => {
        const { shiftA, shiftB, riser } = before[index];
        Object.assign(plan, { shiftA, shiftB, riser: riser && { ...riser, ...this.extent(plan, riser.upper, riser.lower) } });
      });
    } else {
      this.solveRisers(plans);
      this.shareTerminals(plans);
      for (const plan of plans) Router.alignRiser(plan);
      if (this.field.flat) this.spreadRisers(plans.flatMap((plan) => plan.riser ?? []));
    }
    let missing = this.solveLegs(plans);
    const posts: Riser[] = [];
    // En un dibujo de frente, hasta que no caben a lo alto no se sabe cuáles se pisan
    let clashes = this.field.flat && missing.every((value) => value <= 0.01) ? this.posts(plans) : [];
    for (let round = 0; round < 3 && clashes.length > 0; round++) {
      posts.push(...clashes);
      this.spreadRisers([...plans.flatMap((plan) => plan.riser ?? []), ...posts]);
      missing = this.solveLegs(plans);
      clashes = this.posts(plans);
    }
    const tight = this.tightChannels(plans);
    // Donde un cable siga pisando la bajada de otro a su borna, falta el sitio de uno más
    for (const { channel, radius } of clashes) tight.set(channel, Math.max(tight.get(channel) ?? 0, radius * 2 + this.field.gap));
    return { plans, missing, tight };
  }

  /** Tramos horizontales de todos los cables, con los verticales ya en su sitio. Devuelve lo que le falta de alto a cada zona. */
  private solveLegs(plans: readonly Plan[]): number[] {
    for (const plan of plans) plan.legs = this.legsOf(plan);
    const legs = plans.flatMap((plan) => plan.legs);
    return this.regions.map((region, index) =>
      this.solveRegion(
        legs.filter((leg) => leg.region === index),
        region,
      ),
    );
  }

  /** Canales en los que, con todo ya en su sitio, un tramo vertical toca o atraviesa a otro o se sale. */
  private tightChannels(plans: readonly Plan[]): Map<Channel, number> {
    const tight = new Map<Channel, number>();
    const lack = (channel: Channel, width: number) => tight.set(channel, Math.max(width, tight.get(channel) ?? 0));
    for (const { riser } of plans) if (riser && riser.fixed === null && riser.x < riser.channel.x0 + riser.radius - 0.01) lack(riser.channel, riser.channel.x0 + riser.radius - riser.x);
    const spans = plans.flatMap((plan) => {
      if (!plan.riser) return [];
      const run = this.runsOf(plan)[(plan.high === "a" ? plan.riser.upper : plan.riser.lower) ? 2 : 0];
      return [{ riser: plan.riser, top: Math.max(run.from[1], run.to[1]) + plan.radius, bottom: Math.min(run.from[1], run.to[1]) - plan.radius }];
    });
    spans.forEach((one, index) => {
      for (const two of spans.slice(index + 1)) {
        if (Math.abs(one.riser.x - two.riser.x) >= one.riser.radius + two.riser.radius) continue;
        if (one.top <= two.bottom || two.top <= one.bottom) continue;
        const [front, back] = one.riser.plane > two.riser.plane ? [one, two] : [two, one];
        // En el mismo plano se pisan; si no, el de delante vuelve hacia el fondo donde todavía pasa el de detrás
        const touching = one.riser.plane === two.riser.plane || (front.riser.upper !== null && front.top < back.top + 1) || (front.riser.lower !== null && front.bottom > back.bottom - 1);
        if (!touching) continue;
        const width = one.riser.radius + two.riser.radius + this.field.gap - Math.abs(one.riser.x - two.riser.x);
        lack(one.riser.channel, width);
        lack(two.riser.channel, width);
      }
    });
    return tight;
  }

  route(plan: Plan, reserved: boolean): Route3D {
    return { runs: this.runsOf(plan), radius: plan.radius, reserved };
  }

  /** Busca sitio a un cable que no es del reparto, entre los que ya hay puestos. */
  fit(wire: WireEnds, present: readonly Plan[]): Plan | null {
    const plan = this.plan(wire);
    if (!plan) return null;
    if (plan.kind === "riser") {
      const risers = present.flatMap((other) => (other.riser ? [other.riser] : []));
      plan.riser = this.prepareRiser(plan, risers);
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
      const most = this.field.reach ?? Infinity;
      const right = Math.max(...others.map((other) => other.x + other.radius)) + plan.radius + 0.2;
      const left = Math.min(...others.map((other) => other.x - other.radius)) - plan.radius - 0.2;
      // Por el lado que quede más cerca del centro de la borna; a igualdad, hacia donde va
      const beside = Math.abs(right) < Math.abs(left) - 0.5 ? right : Math.abs(left) < Math.abs(right) - 0.5 ? left : side < 0 ? left : right;
      setShift(plan, end, Math.min(most, Math.max(-most, beside)));
    }
    if (this.field.flat && plan.kind === "straight") {
      const x = Math.abs(plan.shiftA) > Math.abs(plan.shiftB) ? terminalX(plan, "a") : terminalX(plan, "b");
      for (const end of ["a", "b"] as const) setShift(plan, end, x - plan[end].mouth[0]);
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
export const wireKey = (wire: WireEnds) => (wire.a < wire.b ? `${wire.a}|${wire.b}` : `${wire.b}|${wire.a}`);

const reversed = (route: Route3D): Route3D => ({ ...route, runs: route.runs.map((run) => ({ from: run.to, to: run.from })).reverse() });

export type RouteWires = (wires: readonly WireEnds[]) => Array<Route3D | null>;

/**
 * Trazado de los cables que haya puestos, con los del reparto siempre en su
 * sitio reservado. `null` si alguna borna del cable no está en el cuadro.
 */
export function routesFrom(router: Router, reference: readonly Plan[]): RouteWires {
  const reserved = new Map(reference.map((plan) => [wireKey(plan.wire), { plan, route: router.route(plan, true) }]));
  return (wires) => {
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
}
