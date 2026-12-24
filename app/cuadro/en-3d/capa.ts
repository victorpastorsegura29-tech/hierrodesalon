// Lo que va encima del cuadro en 3D y no es dibujo: los rótulos de los
// circuitos, la llegada, la cuenta atrás y a dónde va el cable elegido. También
// un botón de verdad, sin pintar, en cada borna, palanca o pulsador: con él se
// usa el cuadro con el teclado y con un lector de pantalla.

export interface Spot {
  key: string;
  /** Centro, en píxeles; `null` si no se ve. */
  at: { x: number; y: number } | null;
}

export interface Chip extends Spot {
  title: string;
  subtitle?: string;
  tone?: "plain" | "alert" | "tag";
  /** Dónde va respecto al punto: debajo, encima o a la derecha. */
  side: "below" | "above" | "right";
  /** Los de delante ganan si se pisan. */
  priority: number;
  /** «wide»: un rótulo suelto, con sitio de sobra. «tight»: circuitos muy juntos. */
  size?: "wide" | "tight";
  /** Si va en una fila de circuitos: su puesto, el sitio que hay hasta el siguiente y lo que baja (con el cuadro ladeado van en cuesta). */
  line?: { order: number; room: number; lean: number };
}

interface ChipItem {
  root: HTMLDivElement;
  title: HTMLSpanElement;
  subtitle: HTMLSpanElement;
  text: string;
  width: number;
  height: number;
  shown: boolean;
  x: number;
  y: number;
  look: string;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Un rótulo tal como se ve, para pintarlo en la imagen que se guarda. */
export interface ShownChip extends Box {
  title: string;
  subtitle: string;
  tone: NonNullable<Chip["tone"]>;
  tight: boolean;
}

const overlaps = (a: Box, b: Box, gap: number) => a.x < b.x + b.width + gap && b.x < a.x + a.width + gap && a.y < b.y + b.height + gap && b.y < a.y + a.height + gap;

/** Rótulos que siguen a su pieza en la pantalla sin pisarse. */
export class ChipLayer {
  private items = new Map<string, ChipItem>();

  constructor(
    private host: HTMLElement,
    private classes: { chip: string; title: string; subtitle: string },
  ) {}

  private item(chip: Chip): ChipItem {
    let item = this.items.get(chip.key);
    if (!item) {
      const root = document.createElement("div");
      root.className = this.classes.chip;
      const title = document.createElement("span");
      title.className = this.classes.title;
      const subtitle = document.createElement("span");
      subtitle.className = this.classes.subtitle;
      root.append(title, subtitle);
      this.host.append(root);
      item = { root, title, subtitle, text: "", width: 0, height: 0, shown: true, x: NaN, y: NaN, look: "" };
      this.items.set(chip.key, item);
    }
    return item;
  }

  /** Coloca los rótulos. `reserved`: zonas que ya ocupan los botones de encima del dibujo. */
  layout(chips: readonly Chip[], width: number, height: number, reserved: readonly Box[]) {
    const alive = new Set<string>();
    const taken: Box[] = [...reserved];
    // Primero se escribe y se mide todo; luego se coloca
    const prepared = chips.map((chip) => {
      alive.add(chip.key);
      const item = this.item(chip);
      const look = `${chip.tone ?? "plain"} ${chip.size ?? ""}`;
      if (item.look !== look) {
        item.look = look;
        item.root.dataset.tone = chip.tone ?? "plain";
        item.root.dataset.size = chip.size ?? "";
        item.width = 0;
      }
      const text = `${chip.title}\n${chip.subtitle ?? ""}`;
      if (item.text !== text) {
        item.text = text;
        item.title.textContent = chip.title;
        item.subtitle.textContent = chip.subtitle ?? "";
        item.subtitle.hidden = !chip.subtitle;
        item.width = 0;
      }
      return { chip, item };
    });
    for (const { item } of prepared) {
      if (item.width > 0) continue;
      if (!item.shown) item.root.style.display = "";
      item.width = item.root.offsetWidth;
      item.height = item.root.offsetHeight;
      if (!item.shown) item.root.style.display = "none";
    }
    // Si uno solo no cabe al lado del siguiente, toda la fila va a dos alturas: uno arriba y otro abajo
    const crowded = prepared.some(({ chip, item }) => chip.line && item.width + 1 > chip.line.room);
    for (const { chip, item } of [...prepared].sort((a, b) => b.chip.priority - a.chip.priority)) {
      const place = chip.at && this.place(chip, chip.at, item, width, height, taken, crowded);
      if (!place) {
        this.hide(item);
        continue;
      }
      taken.push(place);
      if (!item.shown) {
        item.shown = true;
        item.root.style.display = "";
      }
      const [x, y] = [Math.round(place.x * 2) / 2, Math.round(place.y * 2) / 2];
      if (item.x !== x || item.y !== y) {
        item.x = x;
        item.y = y;
        item.root.style.transform = `translate(${x}px, ${y}px)`;
      }
    }
    for (const [key, item] of this.items) {
      if (alive.has(key)) continue;
      item.root.remove();
      this.items.delete(key);
    }
  }

  private place(chip: Chip, at: { x: number; y: number }, item: ChipItem, width: number, height: number, taken: readonly Box[], crowded: boolean): Box | null {
    const { width: w, height: h } = item;
    const free = (box: Box) => box.x >= 2 && box.y >= 2 && box.x + w <= width - 2 && box.y + h <= height - 2 && !taken.some((other) => overlaps(box, other, 1));
    const box = (x: number, y: number): Box => ({ x, y, width: w, height: h });
    // Pegado al borde antes que cortado
    const inX = (x: number) => Math.min(width - 2 - w, Math.max(2, x));
    if (chip.side === "right") {
      for (const spot of [box(at.x + 8, at.y - h / 2), box(at.x - 8 - w, at.y - h / 2)]) if (free(spot)) return spot;
      return null;
    }
    const first = chip.side === "below" ? at.y : at.y - h;
    // En cuesta, las alturas van más separadas: así el siguiente puede volver arriba
    const step = (chip.side === "below" ? 1 : -1) * (h + 2 + Math.abs(chip.line?.lean ?? 0) * 1.6);
    for (const row of crowded && chip.line && chip.line.order % 2 ? [1, 0, 2] : [0, 1, 2]) {
      const spot = box(chip.tone === "tag" ? inX(at.x - w / 2) : at.x - w / 2, first + step * row);
      if (free(spot)) return spot;
    }
    return null;
  }

  private hide(item: ChipItem) {
    if (!item.shown) return;
    item.shown = false;
    item.root.style.display = "none";
    item.x = NaN;
  }

  shown(): ShownChip[] {
    return [...this.items.values()]
      .filter((item) => item.shown)
      .map((item) => ({ x: item.x, y: item.y, width: item.width, height: item.height, title: item.title.textContent ?? "", subtitle: item.subtitle.textContent ?? "", tone: (item.root.dataset.tone ?? "plain") as NonNullable<Chip["tone"]>, tight: item.root.dataset.size === "tight" }));
  }

  clear() {
    for (const item of this.items.values()) item.root.remove();
    this.items.clear();
  }
}

export interface Action {
  key: string;
  label: string;
  /** Se está usando: borna cogida o palanca subida. */
  pressed?: boolean;
  /** Tamaño de lo que se toca, en milímetros. */
  size: readonly [width: number, height: number];
  run: () => void;
}

interface ActionItem {
  button: HTMLButtonElement;
  action: Action;
  x: number;
  y: number;
}

/** Botones sin pintar encima de cada cosa que se puede tocar. */
export class ActionLayer {
  private items = new Map<string, ActionItem>();
  private order = "";

  constructor(
    private host: HTMLElement,
    private onFocus: (key: string | null) => void,
  ) {}

  set(actions: readonly Action[]) {
    const alive = new Set(actions.map((action) => action.key));
    for (const [key, item] of this.items) {
      if (alive.has(key)) continue;
      item.button.remove();
      this.items.delete(key);
    }
    for (const action of actions) {
      let item = this.items.get(action.key);
      if (!item) {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.pieza = action.key;
        const created: ActionItem = { button, action, x: NaN, y: NaN };
        button.addEventListener("click", (event) => {
          event.stopPropagation();
          created.action.run();
        });
        button.addEventListener("focus", () => this.onFocus(created.action.key));
        button.addEventListener("blur", () => this.onFocus(null));
        this.items.set(action.key, created);
        item = created;
      }
      item.action = action;
      if (item.button.getAttribute("aria-label") !== action.label) item.button.setAttribute("aria-label", action.label);
      const pressed = action.pressed === undefined ? null : String(action.pressed);
      if (item.button.getAttribute("aria-pressed") !== pressed) {
        if (pressed === null) item.button.removeAttribute("aria-pressed");
        else item.button.setAttribute("aria-pressed", pressed);
      }
    }
    // Se recorren con el tabulador en el orden en que se dan
    const order = actions.map((action) => action.key).join("|");
    if (order === this.order) return;
    this.order = order;
    this.host.replaceChildren(...actions.map((action) => this.items.get(action.key)!.button));
  }

  /** Coloca cada botón sobre su pieza. */
  place(project: (key: string) => { x: number; y: number; scale: number } | null) {
    for (const [key, item] of this.items) {
      const at = project(key);
      const { style } = item.button;
      if (!at) {
        style.visibility = "hidden";
        continue;
      }
      const [w, h] = item.action.size;
      style.visibility = "";
      style.width = `${Math.max(12, w * at.scale).toFixed(1)}px`;
      style.height = `${Math.max(12, h * at.scale).toFixed(1)}px`;
      style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) translate(-50%, -50%)`;
    }
  }

  clear() {
    for (const item of this.items.values()) item.button.remove();
    this.items.clear();
    this.order = "";
  }
}
