// El cuadro eléctrico escrito en una línea, para la dirección de la página: así
// sale el mismo en el móvil al leer el código QR, o al venir de /cuadro o de un
// plano, sin que tenga que estar guardado en ese dispositivo.
//
// Solo lleva lo que se ve en la pared: el nombre de la placa y los aparatos del
// carril, con su calibre y para qué es cada circuito. Ni cables ni cálculos.
//
//   c_40_40_2_1*Piso de Ana*1_C1_10_.0*1_C2_16_.1*2_C4_20_Lavadero*x_tele_10_20_1
//
// Las partes van separadas por «*» y los datos de cada una por «_», que en una
// dirección se escriben tal cual y no la alargan.

import { LIMITS } from "@/lib/cuadro/diseno";
import { buildPanel, type ExtraItem, type Panel, type PanelCircuit } from "@/lib/cuadro/modelo";

/** El cuadro que se enseña y el nombre de su placa. */
export interface PanelModel {
  panel: Panel;
  /** Módulos que ocupa cada PIA de fase y neutro. */
  breakerModules: 1 | 2;
  name: string;
}

/** Marca del principio: con ella no se confunde con el nombre de una plantilla. */
const MARK = "c";
/** En lugar del diferencial, el circuito de la recarga de coche y lo añadido a mano. */
const EV = "V";
const EXTRA = "x";
/** Lo añadido a mano que va en el carril. Los pulsadores y las lámparas están en la obra. */
const EXTRA_KINDS = ["id", "pia", "tele", "mint", "rele", "cont"] as const;
const MAX = { amps: 1000, seconds: 3600, name: 80, code: 40, use: 120 };

/**
 * Los usos de siempre van por su número en esta lista, y el código QR queda más
 * fácil de leer. Los nuevos, al final: cambiar el orden cambiaría los enlaces
 * que ya se hayan mandado.
 */
const USES = [
  "Iluminación",
  "Tomas de uso general",
  "Cocina y horno",
  "Lavadora, lavavajillas y termo",
  "Baño y cuarto de cocina",
  "Calefacción",
  "Aire acondicionado",
  "Secadora",
  "Automatización",
  "Recarga del vehículo eléctrico",
  "Iluminación adicional",
  "Tomas de uso general adicionales",
  "Baño y cocina adicional",
  "Lavadora",
  "Lavavajillas",
  "Termo eléctrico",
  // Los nombres enteros, que son los que trae un plano
  "Tomas de uso general y frigorífico",
  "Lavadora, lavavajillas y termo eléctrico",
  "Tomas de baño y cuarto de cocina",
  "Calefacción eléctrica",
  "Secadora independiente",
  "Automatización, gestión de la energía y seguridad",
];

const clean = (text: string, max: number) => text.replace(/[*_\s]+/g, " ").trim().slice(0, max).trim();

function writeUse(use: string): string {
  const known = USES.indexOf(use);
  // Un punto delante quiere decir «el de la lista»
  return known < 0 ? clean(use, MAX.use).replace(/^\.+/, "") : `.${known}`;
}

const readUse = (text: string): string => (/^\.\d+$/.test(text) ? (USES[Number(text.slice(1))] ?? "") : clean(text, MAX.use));

/** Un número mayor que cero, o `null`. */
function amount(text: string | undefined, max: number): number | null {
  if (text === undefined || !/^\d{1,4}(\.\d{1,2})?$/.test(text)) return null;
  const value = Number(text);
  return value > 0 && value <= max ? value : null;
}

export function packPanel({ panel, breakerModules, name }: PanelModel): string {
  const { setup, devices, rcdCount } = panel;
  const kits = [...new Set(devices.flatMap(({ kit }) => kit ?? []))];
  return [
    [MARK, setup.mainBreakerA, setup.rcdRatingA, rcdCount, breakerModules],
    [clean(name, MAX.name)],
    ...setup.circuits.map((circuit) => [circuit.rcd === "VE" ? EV : circuit.rcd, clean(circuit.name, MAX.code), circuit.breakerA, writeUse(circuit.use)]),
    // Los de un mismo ejemplo van juntos en el carril: por eso el grupo
    ...devices.filter((device) => device.extra).map((device) => [EXTRA, device.kind, device.ratingA, device.seconds, device.kit === null ? "" : kits.indexOf(device.kit) + 1]),
  ]
    .map((fields) => fields.join("_"))
    .join("*");
}

/** El cuadro que dice un enlace, o `null` si no es un cuadro o algo no se entiende. */
export function unpackPanel(text: string): PanelModel | null {
  const [head, name, ...items] = text.split("*");
  const [mark, ...numbers] = head.split("_");
  const [mainBreakerA, rcdRatingA, rcdCount, modules] = [MAX.amps, MAX.amps, LIMITS.rcds, 2].map((max, at) => amount(numbers[at], max));
  if (mark !== MARK || name === undefined || !mainBreakerA || !rcdRatingA || !rcdCount || !modules || items.length > LIMITS.planCircuits + LIMITS.extras) return null;
  const circuits: PanelCircuit[] = [];
  const extras: ExtraItem[] = [];
  for (const [at, item] of items.entries()) {
    const [first, ...fields] = item.split("_");
    const id = `X${at + 1}`;
    if (first === EXTRA) {
      const kind = EXTRA_KINDS.find((one) => one === fields[0]);
      const [ratingA, seconds] = [amount(fields[1], MAX.amps), amount(fields[2], MAX.seconds)];
      if (!kind || !ratingA || !seconds) return null;
      extras.push({ id, kind, ratingA, seconds, ...(fields[3] ? { kit: fields[3] } : {}) });
      continue;
    }
    const rcd = first === EV ? "VE" : amount(first, LIMITS.rcds);
    const breakerA = amount(fields[1], MAX.amps);
    if (rcd === null || !breakerA || fields[2] === undefined) return null;
    circuits.push({
      id,
      name: clean(fields[0], MAX.code),
      use: readUse(fields[2]),
      breakerA,
      rcd,
      ev: rcd === "VE",
      unit: id,
      icon: "socket",
      base: null,
      conflictive: false,
      // De la sección y del tubo no se ve nada en la pared
      sectionMm2: 0,
      conduitMm: null,
      tableBreakerA: null,
      tableSectionMm2: null,
    });
  }
  const setup = { kind: "premises" as const, title: "", circuits, rcdCount, rcdRatingA, mainBreakerA, mainBreakerMinA: null, high: false, highReasons: [], points: null };
  return { panel: buildPanel(setup, extras), breakerModules: modules === 2 ? 2 : 1, name: clean(name, MAX.name) };
}
