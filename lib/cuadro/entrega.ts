// Lo que sale del cuadro hacia otros apartados de la web: las partidas del
// presupuesto y las etiquetas del cuadro. Aquí no hay pantalla: solo se
// prepara lo que el otro apartado sabe leer.

import type { PanelLink } from "@/lib/etiquetas/enlace";
import { SHORT_CIRCUIT_NAMES, type LabelCircuit } from "@/lib/etiquetas/cuadro";
import { DWELLING_CIRCUITS } from "@/lib/normativa/rebt";
import { newBudget, withTotal, type SavedBudget } from "@/lib/presupuesto/guardados";
import { defaultPrice, type ExtraLine } from "@/lib/presupuesto/presupuesto";
import { CONTROL_NAMES, needsSurgeProtector, recommendEnclosure } from "./material";
import { DEVICES } from "./aparatos";
import type { Panel } from "./modelo";
import { buildFeedTree, type Wire } from "./red";

// ---------------------------------------------------------------------------
// Al presupuesto
// ---------------------------------------------------------------------------

const countBy = <T>(items: readonly T[], key: (item: T) => string) => items.reduce((map, item) => map.set(key(item), (map.get(key(item)) ?? 0) + 1), new Map<string, number>());

/**
 * Partidas del cuadro para un presupuesto a mano: los aparatos, la caja y el
 * montaje. Cada una sale con el precio propio del instalador (`prices`, por
 * artículo de la lista básica) o, si no tiene, con el de partida de la web.
 */
export function budgetLines(panel: Panel, breakerModules: 1 | 2, prices: Readonly<Record<string, number>>): ExtraLine[] {
  const lines: ExtraLine[] = [];
  const priceOf = (...ids: string[]) => {
    for (const id of ids) if (prices[id] !== undefined) return prices[id];
    return defaultPrice(ids[ids.length - 1]);
  };
  const add = (key: string, description: string, quantity: number, price: number, chapter: ExtraLine["chapter"], catalogId?: string) =>
    lines.push({ id: `cuadro:${key}`, description, unit: "ud", quantity, price, chapter, ...(catalogId ? { catalogId } : {}) });

  const main = panel.devices[0];
  add("main", `Interruptor general automático (IGA) 2P de ${main.ratingA} A`, 1, priceOf(`main:${main.ratingA}`), "board", `main:${main.ratingA}`);
  const rcds = countBy(
    panel.devices.filter((device) => device.kind === "id"),
    (device) => `${device.ratingA}|${device.rcdClass ?? ""}`,
  );
  for (const [key, quantity] of rcds) {
    const [rating, rcdClass] = key.split("|");
    const plain = rating === "40" && !rcdClass;
    add(`rcd:${key}`, `Interruptor diferencial 2P ${rating} A 30 mA${rcdClass ? ` clase ${rcdClass}` : ""}`, quantity, priceOf("rcd"), "board", plain ? "rcd" : undefined);
  }
  const breakers = countBy(
    panel.devices.filter((device) => device.kind === "pia").sort((a, b) => a.ratingA - b.ratingA),
    (device) => String(device.ratingA),
  );
  for (const [rating, quantity] of breakers) add(`breaker:${rating}`, `Interruptor automático 1P+N de ${rating} A`, quantity, priceOf(`breaker:${rating}`), "board", `breaker:${rating}`);
  const controls = countBy(
    panel.devices.filter((device) => CONTROL_NAMES[device.kind]),
    (device) => device.kind,
  );
  // Los aparatos de mando no tienen precio de partida: lo pone el instalador
  for (const [kind, quantity] of controls) add(`control:${kind}`, CONTROL_NAMES[kind as keyof typeof CONTROL_NAMES] ?? kind, quantity, prices[`cuadro-${kind}`] ?? 0, "board");
  if (needsSurgeProtector(panel)) add("surge", "Protector contra sobretensiones transitorias y permanentes", 1, priceOf("base-surge"), "board", "base-surge");
  const advice = recommendEnclosure(panel, breakerModules);
  if (advice.box) add("box", `Caja de cuadro de empotrar de ${advice.box.modules} módulos`, 1, priceOf(`board-box:${advice.box.modules}`), "board", `board-box:${advice.box.modules}`);
  else add("box", `Caja o armario de cuadro para ${advice.needed} módulos`, 1, 0, "board");

  const pushes = panel.field.filter((item) => item.kind === "push").length;
  const lamps = panel.field.filter((item) => item.kind === "lamp").length;
  if (pushes) add("push", "Pulsador (timbre o luz)", pushes, priceOf("base-push-button", "mech-switch"), "mechanisms", "base-push-button");
  if (lamps) add("lamp", "Punto de luz (caja, borne y portalámparas)", lamps, priceOf("mech-light"), "mechanisms", "mech-light");

  const circuits = panel.devices.filter((device) => device.kind === "pia").length;
  add("labour", "Montaje del cuadro", 1, priceOf("labour-board"), "labour", "labour-board");
  if (circuits) add("labour-circuit", "Conexión de cada circuito en el cuadro", circuits, priceOf("labour-board-circuit"), "labour", "labour-board-circuit");
  return lines;
}

/**
 * Presupuesto hecho a mano con las partidas del cuadro, listo para guardarlo
 * en la lista de presupuestos. `site` es el nombre que la persona le ha puesto
 * al cuadro (la obra); vacío si no le ha puesto ninguno.
 */
export function budgetFromPanel(input: { panel: Panel; breakerModules: 1 | 2; prices: Readonly<Record<string, number>>; conditions?: string; site: string; today: string; now: string }): SavedBudget {
  const base = newBudget(null, input.prices, input.today, input.now, null, {}, input.conditions);
  const settings = { ...base.settings, site: input.site.trim().slice(0, 300), extras: budgetLines(input.panel, input.breakerModules, input.prices) };
  // Ya tiene contenido: cuenta como cambiado ahora para que se guarde y se suba a la cuenta
  return withTotal({ ...base, settings, updatedAt: input.now });
}

// ---------------------------------------------------------------------------
// A las etiquetas del cuadro
// ---------------------------------------------------------------------------

const cut = (text: string, max: number) => (text.length > max ? text.slice(0, max).trimEnd() : text);

/**
 * El cuadro para la herramienta de etiquetas: los circuitos en el orden del
 * carril, con el mismo reparto por diferencial (el de la recarga, el último).
 * Detrás va lo añadido a mano o con un ejemplo, también en el orden del carril:
 * un diferencial solo si se ha añadido, y los aparatos de mando con su PIA. De
 * qué diferencial cuelga cada PIA añadido lo dicen los cables.
 */
export function labelsLink(panel: Panel, breakerModules: 1 | 2, wires: readonly Wire[] = []): PanelLink {
  const circuits: LabelCircuit[] = [];
  const groupSizes: number[] = [];
  const push = (code: string, label: string, breakerA: number, sectionMm2: number) =>
    circuits.push({ id: `cuadro-${circuits.length + 1}`, code: cut(code, 12), label: cut(label, 60), breakerA, sectionMm2 });
  /** Número de grupo de cada diferencial que ya ha salido. */
  const groupOf = new Map<string, number>();
  const groups: Array<number | "VE"> = [...Array.from({ length: panel.rcdCount }, (_, index) => index + 1), "VE"];
  for (const group of groups) {
    const own = panel.setup.circuits.filter((circuit) => circuit.rcd === group);
    if (group === "VE" && own.length === 0) continue;
    for (const circuit of own) push(circuit.name, (circuit.base && SHORT_CIRCUIT_NAMES[circuit.base]) || circuit.use, circuit.breakerA, circuit.sectionMm2);
    groupSizes.push(own.length);
    groupOf.set(`ID${group}`, groupSizes.length);
  }
  // De un PIA añadido a mano no se sabe la sección: sale la de la tabla 1 para ese calibre y se cambia en Etiquetas
  const tableSection = (ratingA: number) => Object.values(DWELLING_CIRCUITS).find((spec) => spec.breakerA === ratingA)?.sectionMm2 ?? DWELLING_CIRCUITS.C2.sectionMm2;
  const { parent } = buildFeedTree(panel, wires);
  const isRcd = new Set(panel.devices.flatMap((device) => (device.kind === "id" ? [device.id] : [])));
  /** Diferencial del que recibe la fase, subiendo por los cables. */
  const rcdAbove = (id: string): string | null => {
    const seen = new Set<string>();
    for (let up = parent[id]; up && !seen.has(up); up = parent[up]) {
      if (isRcd.has(up)) return up;
      seen.add(up);
    }
    return null;
  };
  /** El último diferencial añadido, si es lo último que ha salido (sin contar los PIA que cuelgan de él). */
  let current: string | null = null;
  let hung = false;
  for (const device of panel.devices.filter((item) => item.extra)) {
    if (device.kind === "id") {
      groupSizes.push(0);
      groupOf.set(device.id, groupSizes.length);
      current = device.id;
      hung = false;
    } else if (device.kind === "pia") {
      const above = rcdAbove(device.id);
      push(device.name, "", device.ratingA, tableSection(device.ratingA));
      if (!current || hung || (above !== null && above !== current)) {
        circuits[circuits.length - 1].hostRcd = (above && groupOf.get(above)) || 0;
        if (!hung) groupSizes.push(0);
        hung = true;
      }
      groupSizes[groupSizes.length - 1]++;
    } else if (circuits.length) {
      const last = circuits[circuits.length - 1];
      const { name, modules } = DEVICES[device.kind];
      last.controls = [...(last.controls ?? []), { code: device.name, label: name, modules }];
    }
  }
  return { circuits, groupSizes, mainBreakerA: panel.setup.mainBreakerA, rcdRatingA: panel.setup.rcdRatingA, breakerModules };
}
