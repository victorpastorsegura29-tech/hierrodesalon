// Comprobación del cuadro cableado: lo que diría un profesor o un inspector al
// mirarlo. Cada comprobación sale como fallo, aviso o bien, con su porqué.
//
// Norma que se aplica (REBT, comprobada en boe.es el 21-12-2026):
// - ITC-BT-25, apdo. 2.1: IGA de 25 A como mínimo y corte omnipolar.
// - ITC-BT-25, apdo. 2.3 y tabla 1: un PIA por circuito con su calibre y
//   sección; un diferencial de 30 mA por cada cinco circuitos.
// - ITC-BT-10, apdo. 2.2: electrificación elevada, 9.200 W (40 A a 230 V).
// - ITC-BT-19, apdo. 2.2.4: colores de los conductores.
// - ITC-BT-22, apdo. 1.1: la protección no deja pasar más intensidad de la que
//   admite el cable (la de la ITC-BT-19, tabla 1).
// - ITC-BT-52: la recarga de coche con diferencial propio de clase A.
// - ITC-BT-25, tabla 2: puntos mínimos de cada estancia.

import { DEVICES, ROLE_NAMES, WIRE_COLORS, type Role } from "./aparatos";
import { SOURCE_TERMINALS, type Device, type Leaf, type Panel } from "./modelo";
import { buildNets, culprits, type Wire } from "./red";
import { bt19Ampacity } from "@/lib/normativa/itc-bt-19";
import { DWELLING_CIRCUITS, ELECTRIFICATION_MIN_POWER_W, DWELLING_MAIN_BREAKER_MIN_A, DWELLING_RCD } from "@/lib/normativa/rebt";
import { HIGH_MAIN_BREAKER_A } from "./origen";

export type CheckLevel = "err" | "warn" | "ok";

export interface Check {
  level: CheckLevel;
  title: string;
  text: string;
  /**
   * Lo único que pasa es que falta un cable por poner (la borna está al aire,
   * no unida a donde no debe): no es un error, es trabajo por hacer.
   */
  pending?: boolean;
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const formatW = (watts: number) => watts.toLocaleString("es-ES");
const decimal = (value: number) => String(value).replace(".", ",");

/** Cable de los puntos de luz con mando, los que no son de ningún circuito: el de iluminación (ITC-BT-25, tabla 1, C1). */
const LIGHT_SECTION_MM2 = DWELLING_CIRCUITS.C1.sectionMm2;

/**
 * Si el PIA no protege el cable de su circuito, por qué. El cuadro no pregunta
 * cómo va la canalización: se cuenta con lo habitual, cables unipolares en tubo
 * (método B) con fase y neutro. Lo que ni con XLPE se admite es un fallo; lo
 * que solo pasa con PVC, un aviso.
 */
function cableOverload(breakerA: number, sectionMm2: number): { level: "err" | "warn"; text: string } | null {
  const pvc = bt19Ampacity("B", "PVC", 2, sectionMm2);
  const xlpe = bt19Ampacity("B", "XLPE", 2, sectionMm2);
  if (pvc === null || xlpe === null || breakerA <= pvc) return null;
  const cable = `un cable de ${decimal(sectionMm2)} mm² en tubo aguanta ${decimal(pvc)} A`;
  if (breakerA > xlpe) return { level: "err", text: `el PIA de ${breakerA} A no protege el cable: ${cable} con PVC y ${decimal(xlpe)} A con XLPE (ITC-BT-19, tabla 1)` };
  return { level: "warn", text: `PIA de ${breakerA} A: ${cable} con aislamiento de PVC; solo vale con XLPE, que aguanta ${decimal(xlpe)} A (ITC-BT-19, tabla 1)` };
}

export function runChecks(panel: Panel, wires: readonly Wire[]): Check[] {
  const checks: Check[] = [];
  const add = (level: CheckLevel, title: string, text: string, pending = false) => checks.push({ level, title, text, ...(pending ? { pending } : {}) });
  if (wires.length === 0) {
    add("warn", "Aún no hay cables", "Toca una borna y después otra, o pulsa «Cablear todo».", true);
    return checks;
  }
  const { terminals, setup } = panel;
  const byWire = buildNets(panel, wires, {}, "wires");
  const closed = buildNets(panel, wires, {}, "closed");
  const L = closed.find(SOURCE_TERMINALS.L);
  const N = closed.find(SOURCE_TERMINALS.N);
  const PE = closed.find(SOURCE_TERMINALS.PE);
  /** La borna no está unida a ninguna de las tres redes de la llegada: le falta el cable, no lo tiene mal puesto. */
  const floating = (terminal: string) => {
    const net = closed.find(terminal);
    return net !== L && net !== N && net !== PE;
  };
  const listWires = (list: readonly Wire[]) => list.map((wire) => `${terminals[wire.a]?.short} → ${terminals[wire.b]?.short}`).join("; ");

  // ----- Cortocircuitos -----
  const shortLN = L === N;
  const shortLPE = L === PE;
  if (shortLN) {
    const blame = culprits(panel, wires, {}, "closed", "LN");
    add("err", "Cortocircuito entre fase y neutro", `Con todo cerrado y los pulsadores apretados, la fase y el neutro quedan unidos.${blame.length ? ` Cable: ${listWires(blame)}.` : ""}`);
  }
  if (shortLPE) {
    const blame = culprits(panel, wires, {}, "closed", "LPE");
    add("err", "Fase unida a tierra", `Con todo cerrado, la fase toca el conductor de protección.${blame.length ? ` Cable: ${listWires(blame)}.` : ""}`);
  }
  if (!shortLN && !shortLPE && N === PE) {
    // Solo salta el diferencial que tiene la unión por debajo: por encima no la nota
    const tripping = panel.devices.find((device) => device.kind === "id" && buildNets(panel, wires, {}, "closed", { open: new Set([device.id]) }).same(`${device.id}.Nb`, SOURCE_TERMINALS.PE));
    add(
      "err",
      "Neutro unido a tierra",
      `El neutro y la tierra no se unen dentro de la instalación: ${tripping ? `hace saltar ${tripping.name}.` : "aquí están unidos antes del diferencial, que no lo nota y no salta."}`,
    );
  }
  const short = shortLN || shortLPE;

  // ----- Interruptor general -----
  const main = panel.devices[0];
  const mainWired = byWire.same("IGA.Lt", SOURCE_TERMINALS.L) && byWire.same("IGA.Nt", SOURCE_TERMINALS.N);
  if (!mainWired) {
    const loose = (terminal: string, reference: string) => byWire.same(terminal, reference) || floating(terminal);
    add(
      "err",
      "El IGA no está conectado a la llegada",
      "Su entrada de fase y la de neutro van a la L y la N de la llegada, para cortar las dos (corte omnipolar).",
      loose("IGA.Lt", SOURCE_TERMINALS.L) && loose("IGA.Nt", SOURCE_TERMINALS.N),
    );
  } else if (!short) {
    const opened = buildNets(panel, wires, {}, "closed", { open: new Set(["IGA"]) });
    /** Lo que sigue unido a la llegada con el IGA abierto: por cualquier borna, también las bobinas y los pulsadores. */
    const stillOn = (reference: string) => {
      const net = opened.find(reference);
      const reached = (ids: readonly string[]) => ids.some((id) => opened.find(id) === net);
      const names = [
        ...panel.devices.slice(1).filter((device) => reached([...DEVICES[device.kind].top, ...DEVICES[device.kind].bottom].map((terminal) => `${device.id}.${terminal.key}`))).map((device) => device.name),
        ...panel.leaves.filter((leaf) => reached([leaf.L, leaf.N])).map((leaf) => leaf.name),
        ...panel.field.filter((item) => item.kind === "push" && reached([`${item.id}.a`, `${item.id}.b`])).map((item) => item.name),
      ];
      // El PIA y la salida de un circuito se llaman igual: una vez basta
      return [...new Set(names)];
    };
    const byPhase = stillOn(SOURCE_TERMINALS.L);
    // Con el neutro unido a tierra todo lo que lleva tierra saldría aquí: ese fallo ya se dice aparte
    const byNeutral = N === PE ? [] : stillOn(SOURCE_TERMINALS.N);
    const bypass: string[] = [];
    if (byPhase.length) bypass.push(`${byPhase.join(", ")} ${byPhase.length > 1 ? "reciben" : "recibe"} fase aunque el IGA esté abierto.`);
    if (byNeutral.length) bypass.push(`El neutro de ${byNeutral.join(", ")} sigue unido a la llegada con el IGA abierto: el corte tiene que ser omnipolar.`);
    if (bypass.length) add("err", "Hay aparatos que se saltan el IGA", bypass.join(" "));
    else add("ok", "El IGA va en cabeza", "Todo pasa por él y corta fase y neutro.");
  }
  if (setup.kind === "dwelling") {
    if (main.ratingA < DWELLING_MAIN_BREAKER_MIN_A) add("err", `IGA de ${main.ratingA} A`, `La ITC-BT-25 pide un IGA de ${DWELLING_MAIN_BREAKER_MIN_A} A como mínimo.`);
    else if (setup.high && main.ratingA < HIGH_MAIN_BREAKER_A)
      add("err", `IGA de ${main.ratingA} A con electrificación elevada`, `La ITC-BT-10 pide prever ${formatW(ELECTRIFICATION_MIN_POWER_W.high)} W como mínimo, que a 230 V son ${HIGH_MAIN_BREAKER_A} A.`);
    else
      add(
        "ok",
        `IGA de ${main.ratingA} A`,
        setup.high
          ? `Electrificación elevada: ${formatW(ELECTRIFICATION_MIN_POWER_W.high)} W o más (${HIGH_MAIN_BREAKER_A} A a 230 V).`
          : `Electrificación básica: ${formatW(ELECTRIFICATION_MIN_POWER_W.basic)} W o más (${DWELLING_MAIN_BREAKER_MIN_A} A a 230 V).`,
      );
  }

  // ----- Cada salida: fase, neutro, PIA, diferencial y tierra -----
  const rcds = panel.devices.filter((device) => device.kind === "id");
  const breakers = panel.devices.filter((device) => device.kind === "pia");
  const protectedBy = new Map<string, Array<{ leaf: Leaf; breaker: string | null }>>();
  const byBreaker = new Map<string, Leaf[]>();
  const openCache = new Map<string, ReturnType<typeof buildNets>>();
  const openedWithout = (device: Device) => {
    let nets = openCache.get(device.id);
    if (!nets) {
      nets = buildNets(panel, wires, {}, "closed", { open: new Set([device.id]) });
      openCache.set(device.id, nets);
    }
    return nets;
  };
  // ¿Abrir el aparato deja la borna sin la red de referencia (y sin la otra)?
  const cuts = (device: Device, terminal: string, reference: typeof SOURCE_TERMINALS.L | typeof SOURCE_TERMINALS.N) => {
    const opened = openedWithout(device);
    const other = reference === SOURCE_TERMINALS.L ? SOURCE_TERMINALS.N : SOURCE_TERMINALS.L;
    return !opened.same(terminal, reference) && !opened.same(terminal, other);
  };
  for (const leaf of panel.leaves) {
    const circuit = leaf.circuit;
    const errors: string[] = [];
    const warnings: string[] = [];
    /** Cuántos de los fallos son solo un cable que falta. */
    let missing = 0;
    const own = circuit ? panel.devices.find((device) => device.circuit?.id === circuit.id) : undefined;
    let breakerId: string | null = null;
    if (short) errors.push("primero arregla el cortocircuito");
    else {
      const swapped = closed.find(leaf.L) === N && closed.find(leaf.N) === L;
      const fedL = closed.find(leaf.L) === L;
      const fedN = closed.find(leaf.N) === N;
      if (swapped) errors.push("fase y neutro cambiados");
      else {
        if (!fedL) {
          errors.push("no le llega la fase");
          if (floating(leaf.L)) missing++;
        }
        if (!fedN) {
          errors.push("no le llega el neutro");
          if (floating(leaf.N)) missing++;
        }
      }
      if (fedL || swapped) {
        const phase = swapped ? leaf.N : leaf.L;
        const neutral = swapped ? leaf.L : leaf.N;
        const cutting = breakers.filter((device) => cuts(device, phase, SOURCE_TERMINALS.L));
        const breaker = own && cutting.includes(own) ? own : cutting[0];
        if (!breaker) errors.push("no pasa por ningún PIA");
        else {
          if (own && breaker !== own) errors.push(`va por ${breaker.name} y no por su PIA`);
          else if (own) {
            // Un PIA añadido por encima de varios circuitos es otra cosa: aquí solo cuentan los que ya son de otro circuito
            const others = breakers.filter((device) => device !== own && device.circuit && (cuts(device, phase, SOURCE_TERMINALS.L) || cuts(device, neutral, SOURCE_TERMINALS.N)));
            if (others.length) errors.push(`pasa también por el PIA de ${others.map((device) => device.name).join(" y de ")}: si se baja, se queda sin tensión (cada circuito va solo por el suyo; ITC-BT-25, 2.3)`);
          }
          if (!cuts(breaker, neutral, SOURCE_TERMINALS.N)) errors.push("el neutro no pasa por su PIA: el corte tiene que ser omnipolar");
          byBreaker.set(breaker.id, [...(byBreaker.get(breaker.id) ?? []), leaf]);
          breakerId = breaker.id;
        }
        const byL = rcds.filter((device) => cuts(device, phase, SOURCE_TERMINALS.L));
        const byN = rcds.filter((device) => cuts(device, neutral, SOURCE_TERMINALS.N));
        const both = byL.filter((device) => byN.includes(device));
        if (byL.length === 0 && byN.length === 0) errors.push("no pasa por ningún diferencial");
        else if (both.length === 0) errors.push("la fase y el neutro no pasan por el mismo diferencial: saltaría al encender");
        else for (const device of both) protectedBy.set(device.id, [...(protectedBy.get(device.id) ?? []), { leaf, breaker: breakerId }]);
      }
    }
    if (!byWire.same(leaf.PE, SOURCE_TERMINALS.PE)) {
      errors.push("sin conductor de protección");
      if (floating(leaf.PE)) missing++;
    }
    if (setup.kind === "dwelling" && circuit && own && circuit.tableBreakerA !== null && circuit.tableSectionMm2 !== null) {
      if (own.ratingA > circuit.tableBreakerA) errors.push(`PIA de ${own.ratingA} A: la tabla 1 pide ${circuit.tableBreakerA} A`);
      else if (own.ratingA < circuit.tableBreakerA) warnings.push(`PIA de ${own.ratingA} A, menos que los ${circuit.tableBreakerA} A de la tabla 1`);
      if (circuit.sectionMm2 < circuit.tableSectionMm2) (circuit.base === "C4d" ? warnings : errors).push(`cable de ${decimal(circuit.sectionMm2)} mm², el mínimo es ${decimal(circuit.tableSectionMm2)} mm²`);
    } else if (circuit && own) {
      // Fuera de la tabla 1 no hay calibre obligado, pero el PIA tiene que proteger el cable
      const overload = cableOverload(own.ratingA, circuit.sectionMm2);
      if (overload) (overload.level === "err" ? errors : warnings).push(overload.text);
    }
    if (circuit?.planSectionMm2 && circuit.sectionMm2 < circuit.planSectionMm2) {
      warnings.push(`cable de ${decimal(circuit.sectionMm2)} mm², y el plano calculó ${decimal(circuit.planSectionMm2)} mm²: comprueba la caída de tensión antes de dejarlo`);
    }
    // El punto de luz con mando no es de ningún circuito: su PIA es el que se ha añadido
    const used = own ?? (leaf.field ? panel.devices.find((device) => device.id === breakerId) : undefined);
    if (leaf.field && used) {
      const overload = cableOverload(used.ratingA, LIGHT_SECTION_MM2);
      if (overload) (overload.level === "err" ? errors : warnings).push(overload.text);
    }
    if (used && used.ratingA > main.ratingA) warnings.push(`PIA de ${used.ratingA} A, más que el IGA de ${main.ratingA} A: con carga saltaría antes el IGA`);
    const level: CheckLevel = errors.length ? "err" : warnings.length ? "warn" : "ok";
    const okText = circuit
      ? `Por su PIA de ${own?.ratingA ?? circuit.breakerA} A y su diferencial, con tierra.${circuit.base === "C13" ? " El calibre del PIA lo fija la ITC-BT-52 según el punto de recarga. Le falta la protección contra sobretensiones temporales y transitorias, que este simulador no dibuja: móntala tú (ITC-BT-52, apdo. 6.4)." : ""}`
      : "Con PIA, diferencial y tierra.";
    add(level, `${leaf.name} · ${leaf.use}`, capitalize([...errors, ...warnings].join("; ")) || okText, errors.length > 0 && missing === errors.length);
  }
  for (const [breakerId, leaves] of byBreaker) {
    const circuits = leaves.filter((leaf) => leaf.circuit);
    if (circuits.length > 1) {
      const name = panel.devices.find((device) => device.id === breakerId)?.name ?? breakerId;
      add("err", `${name} protege ${circuits.length} circuitos`, `${circuits.map((leaf) => leaf.name).join(", ")} salen del mismo PIA: cada circuito lleva el suyo (ITC-BT-25, 2.3).`);
    }
  }

  // ----- Cada diferencial -----
  for (const device of rcds) {
    const list = protectedBy.get(device.id) ?? [];
    const errors: string[] = [];
    if (device.ratingA < main.ratingA) errors.push(`es de ${device.ratingA} A y el IGA de ${main.ratingA} A: tiene que ser igual o mayor`);
    // Circuitos: los de la vivienda por su unidad (el C4 desdoblado cuenta uno) y los añadidos por su PIA
    const units = new Set(
      list.map(({ leaf, breaker }) => {
        const circuit = leaf.circuit ?? panel.devices.find((item) => item.id === breaker)?.circuit ?? null;
        return circuit ? `c:${circuit.unit}` : `p:${breaker ?? leaf.id}`;
      }),
    ).size;
    const perRcd = DWELLING_RCD.circuitsPerRcd;
    if (units > perRcd) errors.push(`protege ${units} circuitos: como mucho ${perRcd} por diferencial`);
    const hasEv = list.some(({ leaf }) => leaf.circuit?.ev);
    if (hasEv && list.length > 1) errors.push("la recarga de coche necesita un diferencial solo para ella");
    if (hasEv && device.rcdClass !== "A") errors.push("el de la recarga de coche tiene que ser de clase A (ITC-BT-52)");
    const name = `${device.name} (${device.ratingA} A, 30 mA${device.rcdClass ? `, clase ${device.rcdClass}` : ""})`;
    if (list.length === 0 && !short) add("warn", `${device.name} no protege nada`, "No le sale ningún circuito que pase entero por él.", panel.leaves.some((leaf) => floating(leaf.L)));
    else if (errors.length) {
      // En locales, el de cinco por diferencial es un criterio, no una norma
      const onlyCount = errors.length === 1 && units > perRcd;
      add(setup.kind === "premises" && onlyCount ? "warn" : "err", name, `${capitalize(errors.join("; "))}.`);
    } else if (list.length) add("ok", name, `Protege ${list.map(({ leaf }) => leaf.name).join(", ")}.`);
  }

  // ----- Mando: telerruptores, relés, contactores y automáticos de escalera -----
  if (!short) {
    const idle = buildNets(panel, wires, {}, "closed", { noPush: true });
    const idleL = idle.find(SOURCE_TERMINALS.L);
    const idleN = idle.find(SOURCE_TERMINALS.N);
    const used = new Set(wires.flatMap((wire) => [wire.a, wire.b]));
    /** Los fallos de protección de un circuito de mando: pide lo mismo que otro cualquiera (ITC-BT-17, 1.2): PIA que corte los dos polos y diferencial. */
    const controlErrors = (what: string, terminalA: string, terminalB: string): string[] => {
      const [phase, neutral] = closed.find(terminalA) === L ? [terminalA, terminalB] : [terminalB, terminalA];
      const found: string[] = [];
      const cutting = breakers.filter((item) => cuts(item, phase, SOURCE_TERMINALS.L));
      if (cutting.length === 0) found.push(`la fase de ${what} no pasa por ningún PIA`);
      else if (!cutting.some((item) => cuts(item, neutral, SOURCE_TERMINALS.N))) found.push(`el neutro de ${what} no pasa por el mismo PIA que su fase: el corte tiene que ser omnipolar`);
      const byL = rcds.filter((item) => cuts(item, phase, SOURCE_TERMINALS.L));
      const byN = rcds.filter((item) => cuts(item, neutral, SOURCE_TERMINALS.N));
      if (byL.length === 0) found.push(`la fase de ${what} no pasa por ningún diferencial`);
      else if (!byL.some((item) => byN.includes(item))) found.push(`la fase y el neutro de ${what} no pasan por el mismo diferencial`);
      return found;
    };
    for (const device of panel.devices) {
      const spec = DEVICES[device.kind];
      const wired = [...spec.top, ...spec.bottom].some((terminal) => used.has(`${device.id}.${terminal.key}`));
      if (!wired) {
        if (device.extra) add("warn", `${device.name} sin cablear`, spec.howTo);
        continue;
      }
      if (spec.protective) continue;
      const errors: string[] = [];
      const warnings: string[] = [];
      if (spec.coil) {
        const a = closed.find(`${device.id}.A1`);
        const b = closed.find(`${device.id}.A2`);
        const energized = (a === L && b === N) || (a === N && b === L);
        if (!energized) errors.push("la bobina A1-A2 no recibe fase y neutro ni con los pulsadores apretados");
        else errors.push(...controlErrors("la bobina", `${device.id}.A1`, `${device.id}.A2`));
        if (energized && device.kind === "tele") {
          const a2 = idle.find(`${device.id}.A1`);
          const b2 = idle.find(`${device.id}.A2`);
          if ((a2 === idleL && b2 === idleN) || (a2 === idleN && b2 === idleL)) warnings.push("la bobina tiene tensión sin pulsar: el telerruptor no cambiaría");
        }
      }
      if (device.kind === "mint") {
        if (closed.find(`${device.id}.L`) !== L || closed.find(`${device.id}.N`) !== N) errors.push("no le llegan fase y neutro por L y N");
        else if (closed.find(`${device.id}.P`) !== L) errors.push("a la borna 3 no le llega la fase al pulsar");
        else {
          errors.push(...controlErrors("su alimentación", `${device.id}.L`, `${device.id}.N`));
          if (errors.length === 0) errors.push(...controlErrors("los pulsadores", `${device.id}.P`, `${device.id}.N`));
          if (idle.find(`${device.id}.P`) === idleL) warnings.push("la borna 3 tiene fase sin pulsar: no se apagaría nunca");
        }
      }
      const input = `${device.id}.${spec.input}`;
      const output = `${device.id}.${spec.output}`;
      if (closed.find(input) !== L) warnings.push(`al contacto ${terminals[input]?.label} no le llega la fase`);
      const outNet = byWire.find(output);
      if (!Object.keys(terminals).some((id) => id !== output && byWire.find(id) === outNet)) warnings.push(`el contacto ${terminals[output]?.label} no va a ningún sitio`);
      const level: CheckLevel = errors.length ? "err" : warnings.length ? "warn" : "ok";
      const okText = device.kind === "mint" ? `Se enciende al pulsar y se apaga a los ${device.seconds} s.` : "La bobina recibe fase y neutro al pulsar.";
      add(level, `${device.name} · ${spec.name}`, capitalize([...errors, ...warnings].join("; ")) || okText);
    }
    for (const item of panel.field) {
      if (item.kind !== "push") continue;
      if (!used.has(`${item.id}.a`) || !used.has(`${item.id}.b`)) add("warn", `${item.name} sin cablear`, "Un pulsador lleva dos cables: la fase que llega y la que vuelve al mando.");
    }
  }

  // ----- Tierra que pasa por un aparato -----
  const earthed = new Set<string>();
  for (const wire of wires) {
    const a = terminals[wire.a];
    const b = terminals[wire.b];
    if (a?.role === "PE" && b?.device) earthed.add(b.device);
    if (b?.role === "PE" && a?.device) earthed.add(a.device);
  }
  if (earthed.size) {
    const names = panel.devices.filter((device) => earthed.has(device.id)).map((device) => device.name);
    add("err", "La tierra pasa por un aparato", `${names.join(", ")} ${names.length > 1 ? "tienen" : "tiene"} un cable de tierra en una borna. La tierra no se corta nunca.`);
  }

  // ----- Colores -----
  if (!short) {
    const roleOf = (terminal: string): Role | null => {
      const net = closed.find(terminal);
      if (N === PE && net === N) return null;
      return net === L ? "L" : net === N ? "N" : net === PE ? "PE" : null;
    };
    const roleFor = (wire: Wire): Role | null => {
      const a = terminals[wire.a];
      const b = terminals[wire.b];
      return roleOf(wire.a) ?? (a && b && a.role === b.role ? a.role : null);
    };
    const wrong = wires.filter((wire) => {
      const role = roleFor(wire);
      return role !== null && WIRE_COLORS[wire.color].role !== role;
    });
    if (wrong.length) {
      const examples = wrong
        .slice(0, 3)
        .map((wire) => `${WIRE_COLORS[wire.color].name} haciendo de ${ROLE_NAMES[roleFor(wire) ?? "L"]} (${terminals[wire.a]?.short} → ${terminals[wire.b]?.short})`)
        .join("; ");
      add("warn", `${wrong.length} ${wrong.length > 1 ? "cables" : "cable"} de color equivocado`, `${examples}. Fase marrón o negro, neutro azul claro, tierra verde-amarillo (ITC-BT-19, 2.2.4).`);
    } else add("ok", "Colores de los cables", "Fase marrón o negro, neutro azul, tierra verde-amarillo.");
  }

  // ----- Punteras dobles -----
  const perTerminal = new Map<string, number>();
  for (const wire of wires) for (const id of [wire.a, wire.b]) perTerminal.set(id, (perTerminal.get(id) ?? 0) + 1);
  const doubled = [...perTerminal].filter(([id, count]) => count > 1 && !terminals[id]?.bar).length;
  if (doubled) add("ok", `${doubled} ${doubled > 1 ? "bornas" : "borna"} con dos cables`, "Ahí va una puntera doble.");

  // ----- Puntos mínimos de la tabla 2 -----
  if (setup.points) {
    const { light, general, wet, min } = setup.points;
    const low: string[] = [];
    if (light < min.light) low.push(`${light} puntos de luz (mínimo ${min.light})`);
    if (general < min.general) low.push(`${general} tomas de uso general (mínimo ${min.general})`);
    if (wet < min.wet) low.push(`${wet} tomas de baño y cocina (mínimo ${min.wet})`);
    if (low.length) add("err", "Menos puntos que el mínimo de tus estancias", `${low.join("; ")}. Tabla 2 de la ITC-BT-25.`);
  }
  return checks;
}

const ORDER: Record<CheckLevel, number> = { err: 0, warn: 2, ok: 3 };
const orderOf = (check: Check) => (check.pending ? 1 : ORDER[check.level]);

/** Fallos primero, luego lo que falta por cablear, los avisos y al final lo que está bien. */
export function sortChecks(checks: readonly Check[]): Check[] {
  return [...checks].sort((a, b) => orderOf(a) - orderOf(b));
}
