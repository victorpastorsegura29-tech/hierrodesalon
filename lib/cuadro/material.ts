// Material del cuadro: la lista para pedir y los módulos de carril que ocupa.

import { DEVICES, type DeviceKind } from "./aparatos";
import type { Panel } from "./modelo";
import { PANEL_ENCLOSURE } from "@/lib/normativa/rebt";

const countBy = <T>(items: readonly T[], key: (item: T) => string) =>
  items.reduce((map, item) => map.set(key(item), (map.get(key(item)) ?? 0) + 1), new Map<string, number>());

/** Nombre comercial de los aparatos de mando, para pedirlos. */
export const CONTROL_NAMES: Partial<Record<DeviceKind, string>> = {
  tele: "Telerruptor",
  mint: "Automático de escalera (minutero)",
  rele: "Relé auxiliar 1 NA",
  cont: "Contactor modular 2 NA",
};

/** La recarga de coche obliga a proteger contra sobretensiones temporales y transitorias (ITC-BT-52, apdo. 6.4). */
export const needsSurgeProtector = (panel: Panel): boolean => panel.setup.circuits.some((circuit) => circuit.ev);

export function materialLines(panel: Panel): string[] {
  const lines: string[] = [];
  const main = panel.devices[0];
  lines.push(`1 × Interruptor general automático (IGA) 2P de ${main.ratingA} A`);
  const rcds = countBy(
    panel.devices.filter((device) => device.kind === "id"),
    (device) => `${device.ratingA} A, 30 mA${device.rcdClass ? `, clase ${device.rcdClass}` : ""}`,
  );
  for (const [text, count] of rcds) lines.push(`${count} × Interruptor diferencial 2P de ${text}`);
  const breakers = countBy(
    panel.devices.filter((device) => device.kind === "pia").sort((a, b) => a.ratingA - b.ratingA),
    (device) => `${device.ratingA} A${device.circuit?.ev ? ", curva C" : ""}`,
  );
  for (const [text, count] of breakers) lines.push(`${count} × PIA 1P+N de ${text}`);
  const control = countBy(
    panel.devices.filter((device) => CONTROL_NAMES[device.kind]),
    (device) => CONTROL_NAMES[device.kind] ?? "",
  );
  for (const [text, count] of control) lines.push(`${count} × ${text}`);
  if (needsSurgeProtector(panel)) lines.push("1 × Protección contra sobretensiones temporales y transitorias, por la recarga de coche (ITC-BT-52, apdo. 6.4). No sale en el dibujo ni en la cuenta de módulos: déjale sitio en la caja");
  lines.push(`1 × Borna o pletina de tierra con ${panel.bar.length} entradas`);
  lines.push("1 × Placa del instalador: nombre o marca, fecha e intensidad del IGA (ITC-BT-26, apdo. 5)");
  const pushes = panel.field.filter((item) => item.kind === "push").length;
  const lamps = panel.field.filter((item) => item.kind === "lamp").length;
  if (pushes) lines.push(`En obra: ${pushes} ${pushes > 1 ? "pulsadores" : "pulsador"}`);
  if (lamps) lines.push(`En obra: ${lamps} ${lamps > 1 ? "puntos" : "punto"} de luz con mando`);
  return lines;
}

/**
 * Módulos de carril. El telerruptor, el minutero y el relé cuentan uno; el PIA
 * de 1P+N, uno si es estrecho o dos si es de los anchos (`breakerModules`).
 */
export function moduleCount(panel: Panel, breakerModules: 1 | 2 = 1): number {
  return panel.devices.reduce((sum, device) => sum + (device.kind === "pia" ? breakerModules : DEVICES[device.kind].modules), 0);
}

/**
 * Cajas de distribución habituales, en módulos (tamaños comerciales, no los
 * fija la norma): de una a cuatro filas de 12 y la de cuatro filas de 18.
 */
export const ENCLOSURE_SIZES = [
  { modules: 12, rows: 1, perRow: 12 },
  { modules: 24, rows: 2, perRow: 12 },
  { modules: 36, rows: 3, perRow: 12 },
  { modules: 48, rows: 4, perRow: 12 },
  { modules: 72, rows: 4, perRow: 18 },
] as const;

/** Hueco de reserva que se deja en la caja para ampliar (criterio de la herramienta: una quinta parte más). */
export const ENCLOSURE_SPARE = 0.2;

export interface EnclosureAdvice {
  /** Módulos que ocupan los aparatos. */
  used: number;
  /** Módulos con la reserva. */
  needed: number;
  /** Caja más pequeña en la que caben con la reserva; `null` si no caben en una caja habitual. */
  box: (typeof ENCLOSURE_SIZES)[number] | null;
}

export function recommendEnclosure(panel: Panel, breakerModules: 1 | 2 = 1): EnclosureAdvice {
  const used = moduleCount(panel, breakerModules);
  const needed = Math.ceil(used * (1 + ENCLOSURE_SPARE));
  return { used, needed, box: ENCLOSURE_SIZES.find((size) => size.modules >= needed) ?? null };
}

/** Línea de la caja para la lista de material. */
export function enclosureLine(advice: EnclosureAdvice): string {
  const protection = `${PANEL_ENCLOSURE.minIp} e ${PANEL_ENCLOSURE.minIk} como mínimo (ITC-BT-17, apdo. 1.2)`;
  if (!advice.box) return `Caja o armario para ${advice.needed} módulos o más, en varias filas, ${protection}`;
  return `1 × Caja de distribución de ${advice.box.modules} módulos (${advice.box.rows} ${advice.box.rows > 1 ? "filas" : "fila"} de ${advice.box.perRow}), ${protection}`;
}
