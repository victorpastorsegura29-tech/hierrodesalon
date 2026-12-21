// Material del cuadro: la lista para pedir y los módulos de carril que ocupa.

import { DEVICES, type DeviceKind } from "./aparatos";
import type { Panel } from "./modelo";

const countBy = <T>(items: readonly T[], key: (item: T) => string) =>
  items.reduce((map, item) => map.set(key(item), (map.get(key(item)) ?? 0) + 1), new Map<string, number>());

const CONTROL_NAMES: Partial<Record<DeviceKind, string>> = {
  tele: "Telerruptor",
  mint: "Automático de escalera (minutero)",
  rele: "Relé auxiliar 1 NA",
  cont: "Contactor modular 2 NA",
};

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
  lines.push(`1 × Borna o pletina de tierra con ${panel.bar.length} entradas`);
  lines.push("1 × Placa del instalador: nombre o marca, fecha e intensidad del IGA (ITC-BT-26, apdo. 5)");
  const pushes = panel.field.filter((item) => item.kind === "push").length;
  const lamps = panel.field.filter((item) => item.kind === "lamp").length;
  if (pushes) lines.push(`En obra: ${pushes} ${pushes > 1 ? "pulsadores" : "pulsador"}`);
  if (lamps) lines.push(`En obra: ${lamps} ${lamps > 1 ? "puntos" : "punto"} de luz con mando`);
  return lines;
}

/** Módulos de carril (contando el PIA 1P+N, el telerruptor, el minutero y el relé como uno). */
export function moduleCount(panel: Panel): number {
  return panel.devices.reduce((sum, device) => sum + DEVICES[device.kind].modules, 0);
}
