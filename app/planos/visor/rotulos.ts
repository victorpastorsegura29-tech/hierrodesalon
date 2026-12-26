// Rótulos del visor: texto de la página (nítido, con la letra de la web)
// encima del dibujo 3D. Cada imagen se colocan con `transform` y, si dos se
// pisan, se queda el más importante (el elegido, luego las plantas, luego las
// unidades por tamaño, luego las estancias) y los demás se desvanecen.
//
// Admite líneas de referencia (de la etiqueta a su punto) para los rótulos que
// se aparten de lo que señalan. Un rótulo solo se enseña entero: ni cortado
// por el borde de la vista ni debajo de los botones que flotan encima
// (los elementos con `data-label-block` del escenario).

import { formatNumber } from "@/lib/formato";
import type { BuildingFloor, BuildingUnit } from "@/lib/planos/edificio";
import { UNIT_TYPE_NAMES } from "@/lib/planos/unidades";

export type LabelKind = "room" | "unit" | "floor" | "enclosure";

export interface LabelSpec {
  id: string;
  kind: LabelKind;
  title: string;
  /** Segunda línea (no se pinta si repite el título). */
  subtitle?: string;
  /** Punto que señala, en el mundo (sin separar las plantas). */
  x: number;
  y: number;
  z: number;
  floorIndex: number;
  /** Más alto, más importante. */
  priority: number;
  /** Unidad que está en varias plantas (las zonas comunes, un dúplex) y lo que mide en esta. Con varias a la vista solo sale el rótulo de la mayor que se vea. */
  shared?: { unit: string; areaM2: number };
  /** Desplazamiento de la etiqueta respecto a su punto, en píxeles (con línea de referencia). */
  offset?: { x: number; y: number };
  /** Cuelga de su punto (con el borde de arriba un poco por debajo) en lugar de centrarse en él. */
  hang?: boolean;
  /** Píxeles que sube por encima de su punto, sin línea de referencia: deja a la vista una pieza pequeña y su símbolo. */
  raise?: number;
  /** Si se puede tocar (por ejemplo, el rótulo de una planta). */
  onClick?: () => void;
  /** Texto para lectores de pantalla del botón. */
  actionLabel?: string;
}

/** Lo que dice un rótulo y lo que pesa (lo mismo en el 3D y en la planta). */
export interface LabelText {
  title: string;
  subtitle?: string;
  priority: number;
}

/** Rótulo de una estancia: su nombre y su superficie. */
export function roomLabelText(room: { name: string; areaM2: number }): LabelText {
  return { title: room.name, subtitle: `${formatNumber(room.areaM2, 2)} m²`, priority: 10 + Math.min(30, room.areaM2) };
}

/** Lo que mide una unidad en una planta. */
export function unitFloorAreaM2(unit: BuildingUnit, floor: BuildingFloor): number {
  const rooms = unit.parts.filter((part) => part.floorKey === floor.key).flatMap((part) => part.rooms);
  return rooms.reduce((sum, id) => sum + (floor.analysis.floor.rooms[id - 1]?.areaM2 ?? 0), 0);
}

/**
 * Rótulo de una unidad en una planta: su nombre y su tipo con la superficie.
 * «Zonas comunes» no repite el nombre: lleva la superficie de esa planta.
 */
export function unitLabelText(unit: BuildingUnit, floor: BuildingFloor): LabelText {
  const subtitle =
    unit.type === "common"
      ? `${formatNumber(unitFloorAreaM2(unit, floor), 0)} m²`
      : `${UNIT_TYPE_NAMES[unit.type]} · ${formatNumber(unit.areaM2, 0)} m²`;
  return { title: unit.name, subtitle, priority: 60 + Math.min(30, unit.areaM2 / 10) };
}

/** Rótulo de una planta: su nombre (con las copias de la planta tipo) y su cota. */
export function floorLabelText(floor: BuildingFloor): LabelText {
  return { title: floor.repeat > 1 ? `${floor.name} ×${floor.repeat}` : floor.name, subtitle: `Cota ${formatNumber(floor.elevationM, 2)} m`, priority: 95 };
}

/** Estancia más grande de una unidad en una planta (donde va su rótulo), o `undefined`. */
export function unitLabelRoom(unit: BuildingUnit, floor: BuildingFloor) {
  const rooms = unit.parts.filter((part) => part.floorKey === floor.key).flatMap((part) => part.rooms);
  return rooms
    .map((id) => floor.analysis.floor.rooms[id - 1])
    .filter(Boolean)
    .sort((a, b) => b.areaM2 - a.areaM2)[0];
}

interface Placed {
  spec: LabelSpec;
  element: HTMLElement;
  width: number;
  height: number;
  shown: boolean;
  x: number;
  y: number;
  leader: SVGLineElement | null;
}

/** Margen entre rótulos, en píxeles. */
const GAP_PX = 4;
/** Lo que queda entre un rótulo que cuelga y su punto, en píxeles. */
const HANG_PX = 4;
/** Cada cuánto se vuelven a mirar los botones que tapan la vista, en milisegundos. */
const BLOCKED_REFRESH_MS = 400;

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Projection {
  /** Píxeles dentro del visor, o `null` si queda detrás de la cámara. */
  project: (x: number, y: number, z: number, floorIndex: number) => { x: number; y: number } | null;
  width: number;
  height: number;
}

export class LabelLayer {
  readonly element: HTMLDivElement;
  private svg: SVGSVGElement;
  private marker: HTMLDivElement;
  private markerPoint: { x: number; y: number } | null = null;
  private items = new Map<string, Placed>();
  private reducedMotion: boolean;
  /** Zonas tapadas por botones, en píxeles de la vista, y cuándo se miraron. */
  private blocked: Box[] = [];
  private blockedAt = -Infinity;
  /** Sitios de la vista ocupados en esta imagen (las cotas): ahí no se pone ningún rótulo. */
  reserved: Box[] = [];
  /** En la imagen que se guarda no hay botones encima: los rótulos pueden ir debajo de ellos. */
  underButtons = false;

  constructor() {
    this.element = document.createElement("div");
    this.element.className = "pointer-events-none absolute inset-0 overflow-hidden";
    this.element.setAttribute("aria-hidden", "false");
    this.svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    this.svg.setAttribute("class", "absolute inset-0 h-full w-full");
    this.svg.setAttribute("aria-hidden", "true");
    this.element.appendChild(this.svg);
    // Aro del mecanismo elegido: flúor con canto de tinta por dentro y por fuera.
    this.marker = document.createElement("div");
    this.marker.className =
      "absolute top-0 left-0 size-[22px] rounded-full border-[3px] border-accent shadow-[0_0_0_1.5px_var(--accent-foreground),inset_0_0_0_1.5px_var(--accent-foreground)]";
    this.marker.style.display = "none";
    this.marker.setAttribute("aria-hidden", "true");
    this.element.appendChild(this.marker);
    this.reducedMotion = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  /** Cambia la lista de rótulos (los que ya existían se reutilizan). */
  setLabels(specs: LabelSpec[]) {
    const keep = new Set(specs.map((spec) => spec.id));
    for (const [id, item] of this.items) {
      if (keep.has(id)) continue;
      item.element.remove();
      item.leader?.remove();
      this.items.delete(id);
    }
    for (const spec of specs) {
      const existing = this.items.get(spec.id);
      if (existing && existing.spec.title === spec.title && existing.spec.subtitle === spec.subtitle && Boolean(existing.spec.onClick) === Boolean(spec.onClick)) {
        existing.spec = spec;
        continue;
      }
      existing?.element.remove();
      existing?.leader?.remove();
      const element = document.createElement(spec.onClick ? "button" : "div");
      element.className = [
        "absolute top-0 left-0 max-w-48 rounded-md px-1.5 py-0.5 text-center leading-tight whitespace-nowrap shadow-[0_1px_2px_rgb(0_0_0/0.08)]",
        spec.kind === "floor" ? "bg-foreground/85 text-background" : "bg-card/85 text-foreground",
        spec.onClick ? "pointer-events-auto cursor-pointer hover:bg-primary hover:text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring" : "",
      ].join(" ");
      element.style.opacity = "0";
      element.style.willChange = "transform, opacity";
      if (!this.reducedMotion) element.style.transition = "opacity 160ms ease-out";
      const title = document.createElement("span");
      title.className = "block text-[13px] font-semibold";
      title.textContent = spec.title;
      element.appendChild(title);
      if (spec.subtitle && spec.subtitle !== spec.title) {
        const subtitle = document.createElement("span");
        subtitle.className = spec.kind === "floor" ? "block text-[11.5px] opacity-80" : "block text-[11.5px] text-muted-foreground";
        subtitle.textContent = spec.subtitle;
        element.appendChild(subtitle);
      }
      if (spec.onClick) {
        const button = element as HTMLButtonElement;
        button.type = "button";
        if (spec.actionLabel) button.setAttribute("aria-label", spec.actionLabel);
        button.tabIndex = -1;
        button.addEventListener("pointerdown", (event) => event.stopPropagation());
        button.addEventListener("click", (event) => {
          event.stopPropagation();
          this.items.get(spec.id)?.spec.onClick?.();
        });
      }
      this.element.appendChild(element);
      let leader: SVGLineElement | null = null;
      if (spec.offset) {
        leader = document.createElementNS("http://www.w3.org/2000/svg", "line");
        leader.setAttribute("stroke", "currentColor");
        leader.setAttribute("stroke-width", "1");
        leader.setAttribute("class", "text-muted-foreground");
        leader.style.opacity = "0";
        this.svg.appendChild(leader);
      }
      this.items.set(spec.id, { spec, element, width: 0, height: 0, shown: false, x: -1e4, y: -1e4, leader });
    }
  }

  /**
   * Corre todos los rótulos a la vez, en píxeles, sin recolocarlos uno a uno
   * (en la planta, mientras se arrastra sin cambiar el zoom). El siguiente
   * `layout` los deja en su sitio.
   */
  shift(dx: number, dy: number) {
    // Su propia capa: correrla no obliga a volver a pintar los rótulos.
    if (!this.element.style.willChange) this.element.style.willChange = "transform";
    this.element.style.transform = Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01 ? "" : `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px)`;
  }

  /** Vuelve a medir los rótulos (al cambiar la letra o el tema). */
  remeasure() {
    for (const item of this.items.values()) item.width = 0;
  }

  /**
   * Coloca los rótulos en esta imagen. `wanted` dice si cada uno debe verse
   * (planta visible, de lejos o de cerca...) y `boost` sube la prioridad del elegido.
   */
  layout(view: Projection, wanted: (spec: LabelSpec) => boolean, boost: (spec: LabelSpec) => number) {
    if (this.element.style.transform) this.element.style.transform = "";
    const candidates: Array<{ item: Placed; x: number; y: number; priority: number }> = [];
    for (const item of this.items.values()) {
      if (!wanted(item.spec)) {
        this.hide(item);
        continue;
      }
      const point = view.project(item.spec.x, item.spec.y, item.spec.z, item.spec.floorIndex);
      if (!point) {
        this.hide(item);
        continue;
      }
      if (item.width === 0) {
        item.width = item.element.offsetWidth;
        item.height = item.element.offsetHeight;
      }
      candidates.push({ item, x: point.x, y: point.y, priority: item.spec.priority + boost(item.spec) });
    }
    candidates.sort((a, b) => b.priority - a.priority);
    if (candidates.length > 0 && !this.underButtons) this.refreshBlocked();
    const placed: Box[] = this.underButtons ? [...this.reserved] : [...this.blocked, ...this.reserved];
    for (const candidate of candidates) {
      const { item } = candidate;
      const offset = item.spec.offset ?? { x: 0, y: 0 };
      // El nombre de una planta va a su izquierda: en una pantalla estrecha se arrima hacia dentro antes que perderse.
      const nudged = item.spec.kind === "floor" && candidate.x > 0 ? Math.max(candidate.x, item.width / 2 + GAP_PX) : candidate.x;
      const cx = nudged + offset.x;
      const cy = candidate.y + offset.y - (item.spec.raise ?? 0) + (item.spec.hang ? item.height / 2 + HANG_PX : 0);
      const box = { left: cx - item.width / 2 - GAP_PX, top: cy - item.height / 2 - GAP_PX, right: cx + item.width / 2 + GAP_PX, bottom: cy + item.height / 2 + GAP_PX };
      // Entero dentro de la vista: un rótulo cortado por el borde estorba más que ayuda.
      const outside = box.left < 0 || box.right > view.width || box.top < 0 || box.bottom > view.height;
      const overlaps = placed.some((other) => box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top);
      if (outside || overlaps) {
        this.hide(item);
        continue;
      }
      placed.push(box);
      const x = Math.round(cx - item.width / 2);
      const y = Math.round(cy - item.height / 2);
      if (x !== item.x || y !== item.y) {
        item.element.style.transform = `translate(${x}px, ${y}px)`;
        item.x = x;
        item.y = y;
      }
      if (!item.shown) {
        item.element.style.opacity = "1";
        item.element.style.visibility = "visible";
        item.shown = true;
      }
      if (item.leader) {
        item.leader.setAttribute("x1", String(candidate.x));
        item.leader.setAttribute("y1", String(candidate.y));
        item.leader.setAttribute("x2", String(cx));
        item.leader.setAttribute("y2", String(cy));
        item.leader.style.opacity = "1";
      }
    }
  }

  /**
   * Mira (como mucho cada `BLOCKED_REFRESH_MS`) qué botones del escenario
   * tapan la vista: los rótulos no se ponen debajo de ellos.
   */
  private refreshBlocked() {
    const now = performance.now();
    if (now - this.blockedAt < BLOCKED_REFRESH_MS) return;
    this.blockedAt = now;
    const stage = this.element.parentElement?.parentElement;
    if (!stage) {
      this.blocked = [];
      return;
    }
    const origin = this.element.getBoundingClientRect();
    this.blocked = [];
    for (const element of stage.querySelectorAll<HTMLElement>("[data-label-block]")) {
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      const box = { left: rect.left - origin.left, top: rect.top - origin.top, right: rect.right - origin.left, bottom: rect.bottom - origin.top };
      if (box.right <= 0 || box.bottom <= 0 || box.left >= origin.width || box.top >= origin.height) continue;
      this.blocked.push(box);
    }
  }

  private hide(item: Placed) {
    if (!item.shown) return;
    item.shown = false;
    item.element.style.opacity = "0";
    if (item.leader) item.leader.style.opacity = "0";
  }

  /** Aro del mecanismo elegido, en píxeles (o `null` para quitarlo). */
  setMarker(point: { x: number; y: number } | null) {
    this.markerPoint = point && { x: point.x, y: point.y };
    if (!point) {
      if (this.marker.style.display !== "none") this.marker.style.display = "none";
      return;
    }
    this.marker.style.display = "";
    this.marker.style.transform = `translate(${Math.round(point.x - 11)}px, ${Math.round(point.y - 11)}px)`;
  }

  /** Rótulos que se ven ahora (para las pruebas). */
  shownCount(): number {
    let count = 0;
    for (const item of this.items.values()) if (item.shown) count++;
    return count;
  }

  /** Cajas de los rótulos que se ven (para comprobar que no se pisan). */
  shownBoxes(): Array<{ id: string; left: number; top: number; width: number; height: number }> {
    const boxes: Array<{ id: string; left: number; top: number; width: number; height: number }> = [];
    for (const [id, item] of this.items) if (item.shown) boxes.push({ id, left: item.x, top: item.y, width: item.width, height: item.height });
    return boxes;
  }

  /** Lo que se ve ahora, para pintarlo igual en la imagen que se guarda. */
  shownLabels(): Array<{ kind: LabelKind; title: string; subtitle: string; x: number; y: number; width: number; height: number }> {
    const list: ReturnType<LabelLayer["shownLabels"]> = [];
    for (const { shown, spec, x, y, width, height } of this.items.values()) if (shown) list.push({ kind: spec.kind, title: spec.title, subtitle: spec.subtitle && spec.subtitle !== spec.title ? spec.subtitle : "", x, y, width, height });
    return list;
  }

  /** Dónde está el aro del mecanismo elegido, si se ve. */
  markerAt(): { x: number; y: number } | null {
    return this.markerPoint;
  }

  hideAll() {
    for (const item of this.items.values()) this.hide(item);
    this.setMarker(null);
  }
}
