// Las piezas que se pueden poner en la pared y lo que se elige en cada una.
// Solo datos: cómo se dibuja cada una está en app/ver-en-la-pared/piezas.
//
// Lo elegido cabe en la dirección de la página
// (/ver-en-la-pared#pieza=aire&ancho=90), para seguir en el móvil con un código
// QR o mandárselo a un cliente.

export type PieceKind = "mechanisms" | "panel" | "air" | "radiator" | "thermostat" | "charger";
export type MechanismKind = "socket" | "cooker" | "switch" | "doubleSwitch" | "tv" | "coax" | "data" | "fibre";
export type FinishKey = "white" | "silver" | "black";
export type PanelMounting = "flush" | "surface";

interface Named {
  name: string;
  /** Cómo va en la dirección. */
  slug: string;
}

/** Las piezas, en el orden en el que se ofrecen. */
export const PIECES: Record<PieceKind, Named> = {
  mechanisms: { name: "Enchufes e interruptores", slug: "enchufes" },
  panel: { name: "Cuadro eléctrico", slug: "cuadro" },
  air: { name: "Aire acondicionado", slug: "aire" },
  radiator: { name: "Radiador eléctrico", slug: "radiador" },
  thermostat: { name: "Termostato", slug: "termostato" },
  charger: { name: "Cargador de coche", slug: "cargador" },
};

/** Lo que puede llevar un marco. `several`: cómo se dice cuando hay más de uno. */
export const MECHANISMS: Record<MechanismKind, Named & { several: string }> = {
  socket: { name: "Enchufe", several: "enchufes", slug: "enchufe" },
  switch: { name: "Interruptor", several: "interruptores", slug: "interruptor" },
  doubleSwitch: { name: "Interruptor doble", several: "interruptores dobles", slug: "doble" },
  tv: { name: "Antena", several: "tomas de antena", slug: "antena" },
  data: { name: "Red", several: "tomas de red", slug: "red" },
  fibre: { name: "Fibra", several: "tomas de fibra", slug: "fibra" },
  coax: { name: "Coaxial", several: "tomas de coaxial", slug: "coaxial" },
  cooker: { name: "Enchufe de cocina", several: "enchufes de cocina", slug: "cocina" },
};

export const FINISHES: Record<FinishKey, Named> = {
  white: { name: "Blanco", slug: "blanco" },
  silver: { name: "Aluminio", slug: "aluminio" },
  black: { name: "Negro", slug: "negro" },
};

export const MOUNTINGS: Record<PanelMounting, Named> = {
  flush: { name: "Empotrado", slug: "empotrado" },
  surface: { name: "De superficie", slug: "superficie" },
};

/** Marcos de hasta cuatro huecos: los más largos que se venden de serie. */
export const MAX_ITEMS = 4;
/** Anchos habituales de una unidad de pared, en centímetros. */
export const AIR_WIDTHS_CM = [80, 90, 108] as const;
export const RADIATOR_ELEMENTS = [4, 6, 8, 10, 12] as const;

/** Lo elegido, de todas las piezas a la vez: al cambiar de una a otra no se pierde nada. */
export interface PieceChoice {
  kind: PieceKind;
  /** Lo que lleva el marco, de izquierda a derecha. */
  items: readonly MechanismKind[];
  finish: FinishKey;
  /** Qué cuadro: una de las plantillas de /cuadro, por su nombre, o uno escrito entero (lib/pared/cuadro). */
  panelId: string;
  mounting: PanelMounting;
  /** Con la puerta del cuadro cerrada. */
  door: boolean;
  airCm: number;
  elements: number;
}

export const DEFAULT_CHOICE: PieceChoice = { kind: "mechanisms", items: ["socket"], finish: "white", panelId: "piso", mounting: "flush", door: false, airCm: 80, elements: 8 };

const keysOf = <K extends string>(record: Record<K, unknown>) => Object.keys(record) as K[];
export const PIECE_KINDS = keysOf(PIECES);
export const MECHANISM_KINDS = keysOf(MECHANISMS);
export const FINISH_KEYS = keysOf(FINISHES);
export const MOUNTING_KEYS = keysOf(MOUNTINGS);

const bySlug = <K extends string>(record: Record<K, Named>, slug: string | null): K | undefined => keysOf(record).find((key) => record[key].slug === slug);

/** Nombre de lo que se va a ver: «Enchufe», «Marco de 2 enchufes», «Marco de 4: 2 enchufes, antena e interruptor»... */
export function pieceTitle({ kind, items }: Pick<PieceChoice, "kind" | "items">): string {
  if (kind !== "mechanisms") return PIECES[kind].name;
  if (items.length === 1) return MECHANISMS[items[0]].name;
  const names = [...new Set(items)].map((item) => {
    const count = items.filter((other) => other === item).length;
    return count > 1 ? `${count} ${MECHANISMS[item].several}` : MECHANISMS[item].name.toLowerCase();
  });
  const last = names.pop() ?? "";
  if (names.length === 0) return `Marco de ${last}`;
  return `Marco de ${items.length}: ${names.join(", ")} ${last.startsWith("i") ? "e" : "y"} ${last}`;
}

/** Lo elegido, para la dirección: solo lo que cuenta en esa pieza. */
export function writeChoice(choice: PieceChoice): string {
  const params = new URLSearchParams({ pieza: PIECES[choice.kind].slug });
  if (choice.kind === "mechanisms") {
    params.set("marco", choice.items.map((item) => MECHANISMS[item].slug).join("."));
    params.set("color", FINISHES[choice.finish].slug);
  }
  if (choice.kind === "panel") {
    params.set("cuadro", choice.panelId);
    params.set("montaje", MOUNTINGS[choice.mounting].slug);
    if (choice.door) params.set("puerta", "si");
  }
  if (choice.kind === "air") params.set("ancho", String(choice.airCm));
  if (choice.kind === "radiator") params.set("elementos", String(choice.elements));
  return params.toString();
}

/** Dirección de la página con esa pieza ya elegida. Lo que no se diga, como sale de entrada. */
export const wallLink = (change: Partial<PieceChoice>): string => `/ver-en-la-pared#${writeChoice({ ...DEFAULT_CHOICE, ...change })}`;

const oneOf = (list: readonly number[], value: string | null): number | undefined => list.find((item) => String(item) === value);

/** Lo que dice la dirección. Lo que falte o no se entienda se queda como venga en `base`. */
export function readChoice(text: string, base: PieceChoice = DEFAULT_CHOICE): PieceChoice {
  const params = new URLSearchParams(text.replace(/^#/, ""));
  const kind = bySlug(PIECES, params.get("pieza"));
  if (!kind) return base;
  const items = (params.get("marco") ?? "")
    .split(".")
    .flatMap((slug) => bySlug(MECHANISMS, slug) ?? [])
    .slice(0, MAX_ITEMS);
  return {
    kind,
    items: items.length > 0 ? items : base.items,
    finish: bySlug(FINISHES, params.get("color")) ?? base.finish,
    panelId: params.get("cuadro") || base.panelId,
    mounting: bySlug(MOUNTINGS, params.get("montaje")) ?? base.mounting,
    door: params.has("puerta") ? params.get("puerta") === "si" : base.door,
    airCm: oneOf(AIR_WIDTHS_CM, params.get("ancho")) ?? base.airCm,
    elements: oneOf(RADIATOR_ELEMENTS, params.get("elementos")) ?? base.elements,
  };
}
