"use client";

import type { CSSProperties, KeyboardEvent, MouseEvent, ReactNode } from "react";
import { DEVICES, TIMER_CHOICES_S, WIRE_COLORS } from "@/lib/cuadro/aparatos";
import { GEOMETRY, type FieldSlot, type Focus, type PanelLayout, type PlacedDevice } from "@/lib/cuadro/disposicion";
import type { Panel } from "@/lib/cuadro/modelo";
import { isOn, type DeviceStates, type Wire } from "@/lib/cuadro/red";
import { isLive, isPowered, timerLeft, type Simulation } from "@/lib/cuadro/simular";
import { doubtfulTerminals } from "@/lib/cuadro/toque";
import { cn } from "@/lib/utils";
import styles from "./cuadro.module.css";

export interface BoardProps {
  panel: Panel;
  layout: PanelLayout;
  /** Trazado de cada cable, en el mismo orden que los cables. */
  paths: string[];
  wires: readonly Wire[];
  sim: Simulation;
  states: DeviceStates;
  now: number;
  /** Borna cogida para empezar un cable. */
  selected: string | null;
  selectedWire: number;
  /** Cables resaltados (recorrido o aparato), o `null` si no se resalta nada. */
  lit: ReadonlySet<number> | null;
  flash: ReadonlySet<Wire>;
  /** Escala del dibujo: 1 es su tamaño real; `null` lo ajusta al ancho que haya. */
  zoom: number | null;
  /** Posición del primer cable de la última tanda: de ahí en adelante se dibujan al entrar. */
  burst: number;
  /** Cable que propone la guía, con su trazado. */
  guide: { wire: Wire; d: string } | null;
  onTerminal: (id: string) => void;
  /** El dedo ha caído entre dos bornas: hay que preguntar cuál. */
  onDoubt: (ids: [string, string]) => void;
  onWire: (index: number) => void;
  onFocus: (focus: Focus) => void;
  onLever: (id: string) => void;
  onTest: (id: string) => void;
  onPush: (id: string) => void;
  onBackground: () => void;
}

/** Atributos para que un trozo del dibujo se pueda tocar, y también usar con el teclado. */
function pressable(label: string, action: (event?: MouseEvent) => void, className?: string) {
  return {
    role: "button",
    tabIndex: 0,
    "aria-label": label,
    className: cn(styles.pressable, className),
    onClick: (event: MouseEvent) => {
      event.stopPropagation();
      action(event);
    },
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        event.stopPropagation();
        action();
      }
    },
  } as const;
}

const DEVICE_LABELS = { iga: "Interruptor general automático", id: "Interruptor diferencial", pia: "Interruptor automático (PIA)" } as const;

const INK = "#0e1110";
const PLASTIC_LINE = "#8d948e";

/** Papel cuadriculado, plástico de los aparatos, carril y sombra. */
function Defs() {
  return (
    <defs>
      <pattern id="cv-grid" width={32} height={32} patternUnits="userSpaceOnUse">
        <path className={styles.gridLine} d="M32 0H0V32" />
      </pattern>
      <linearGradient id="cv-dev" x1="0" x2="1">
        <stop offset="0" stopColor="#ffffff" />
        <stop offset=".6" stopColor="#f4f5f0" />
        <stop offset="1" stopColor="#dfe1d9" />
      </linearGradient>
      <linearGradient id="cv-cover" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#e9ebe4" />
        <stop offset="1" stopColor="#d2d5cc" />
      </linearGradient>
      <radialGradient id="cv-screw" cx=".35" cy=".35" r=".8">
        <stop offset="0" stopColor="#ffffff" />
        <stop offset=".55" stopColor="#c5c9c1" />
        <stop offset="1" stopColor="#7c837d" />
      </radialGradient>
      <linearGradient id="cv-rail" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#eceee7" />
        <stop offset=".25" stopColor="#b9beb6" />
        <stop offset=".75" stopColor="#9ea49d" />
        <stop offset="1" stopColor="#d9dcd4" />
      </linearGradient>
      {/* Ranuras del carril DIN */}
      <pattern id="cv-slots" width={26} height={22} patternUnits="userSpaceOnUse">
        <rect x={7} y={8} width={12} height={6} rx={3} fill="#5f6660" opacity={0.55} />
      </pattern>
      <linearGradient id="cv-bar" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#f0d985" />
        <stop offset="1" stopColor="#a5832a" />
      </linearGradient>
      <linearGradient id="cv-lever" x1="0" x2="1">
        <stop offset="0" stopColor="#4f5650" />
        <stop offset=".5" stopColor="#1c211e" />
        <stop offset="1" stopColor={INK} />
      </linearGradient>
      <linearGradient id="cv-trip" x1="0" x2="1">
        <stop offset="0" stopColor="#ffb04a" />
        <stop offset="1" stopColor="#d97706" />
      </linearGradient>
      <filter id="cv-shadow" x="-20%" y="-10%" width="140%" height="125%">
        <feDropShadow dx="0" dy="3" stdDeviation="2.4" floodColor="#000" floodOpacity=".28" />
      </filter>
    </defs>
  );
}

function Bulb({ x, y, on }: { x: number; y: number; on: boolean }) {
  return (
    <g className={cn(on && styles.loadOn)}>
      <circle className={styles.loadRing} cx={x} cy={y} r={14.5} />
      <circle className={styles.load} cx={x} cy={y} r={10} />
      <path className={styles.loadMark} d={`M${x - 6.5} ${y - 6.5}L${x + 6.5} ${y + 6.5}M${x + 6.5} ${y - 6.5}L${x - 6.5} ${y + 6.5}`} strokeWidth={1.4} fill="none" />
    </g>
  );
}

function Socket({ x, y, on }: { x: number; y: number; on: boolean }) {
  return (
    <g className={cn(on && styles.loadOn)}>
      <rect className={styles.loadRing} x={x - 15} y={y - 15} width={30} height={30} rx={9} />
      <rect className={styles.load} x={x - 11} y={y - 11} width={22} height={22} rx={6} />
      <circle className={styles.loadMark} cx={x - 4.5} cy={y} r={2} stroke="none" />
      <circle className={styles.loadMark} cx={x + 4.5} cy={y} r={2} stroke="none" />
    </g>
  );
}

/** Parte un rótulo en dos renglones como mucho; si no cabe, acaba en puntos suspensivos. */
function twoLines(text: string, max: number): string[] {
  if (text.length <= max) return [text];
  const cut = text.lastIndexOf(" ", max);
  const first = cut > max * 0.4 ? text.slice(0, cut) : text.slice(0, max);
  const rest = text.slice(first.length).trim();
  return [first, rest.length > max ? `${rest.slice(0, max - 1).trimEnd()}…` : rest];
}

export function Board(props: BoardProps) {
  const { panel, layout, paths, wires, sim, states, now, selected, selectedWire, lit, flash, zoom, burst, guide } = props;
  const H = GEOMETRY.deviceHeight;
  const left = GEOMETRY.left;
  /** Unido a la llegada (fase, neutro o tierra): el cable está en servicio. */
  const inService = (terminal: string) => {
    const net = sim.nets.find(terminal);
    return (sim.L !== null && net === sim.L) || (sim.N !== null && net === sim.N) || (sim.PE !== null && net === sim.PE);
  };

  const device = ({ device: d, x, y, w }: PlacedDevice): ReactNode => {
    const spec = DEVICES[d.kind];
    const state = states[d.id];
    const on = isOn(d, state);
    const cx = x + w / 2;
    const counting = d.kind === "mint" ? timerLeft(states, d.id, now) : null;
    const lines =
      d.kind === "iga"
        ? ["IGA", `${d.ratingA} A`]
        : d.kind === "id"
          ? [d.name, `${d.ratingA} A`, `30 mA${d.rcdClass ? ` ${d.rcdClass}` : ""}`]
          : d.kind === "pia"
            ? [d.name, `C${d.ratingA}`]
            : d.kind === "tele"
              ? [d.name, "telerr."]
              : d.kind === "mint"
                ? [d.name, counting !== null ? `${counting} s` : `${d.seconds} s`]
                : d.kind === "rele"
                  ? [d.name, "relé"]
                  : [d.name, "contactor"];
    const leverY = y + (d.kind === "id" ? 96 : 84);
    const leverH = 40;
    const kindName = d.kind === "iga" || d.kind === "id" || d.kind === "pia" ? DEVICE_LABELS[d.kind] : spec.name;
    const active = d.kind === "mint" ? state?.run === true : d.kind === "tele" ? on : state?.coil === true;
    const dialIndex = Math.max(0, TIMER_CHOICES_S.indexOf(d.seconds as (typeof TIMER_CHOICES_S)[number]));
    return (
      <g key={d.id}>
        <g {...pressable(`${lines.join(" ")}: ${kindName}. Ver sus cables`, () => props.onFocus({ type: "device", id: d.id }))}>
          <title>{`${d.name}: ${kindName}. Toca para ver sus cables.`}</title>
          <rect x={x} y={y} width={w} height={H} rx={4} fill="url(#cv-dev)" stroke={INK} strokeWidth={1.2} filter="url(#cv-shadow)" />
          <rect x={x + 2} y={y + 2} width={w - 4} height={34} rx={2.5} fill="url(#cv-cover)" />
          <rect x={x + 2} y={y + H - 36} width={w - 4} height={34} rx={2.5} fill="url(#cv-cover)" />
          <rect x={x + 4} y={y + 40} width={w - 8} height={lines.length * 12 + 8} rx={2} fill="#ffffff" stroke="#c9cdc4" />
          {lines.map((text, index) => (
            <text key={index} className={cn(index ? styles.devSmall : styles.devText, counting !== null && index === 1 && styles.devAlert)} x={cx} y={y + 53 + index * 12}>
              {text}
            </text>
          ))}
          {spec.top.map((terminal) => (
            <text key={`t${terminal.key}`} className={styles.pinLabel} x={x + w * terminal.x} y={y + 34}>
              {terminal.label}
            </text>
          ))}
          {spec.bottom.map((terminal) => (
            <text key={`b${terminal.key}`} className={styles.pinLabel} x={x + w * terminal.x} y={y + H - 27}>
              {terminal.label}
            </text>
          ))}
        </g>
        {spec.protective || d.kind === "tele" ? (
          <g {...pressable(`${d.name}: ${on ? "subido, bajarlo" : "bajado, subirlo"}`, () => props.onLever(d.id))}>
            <title>{`${d.name}: ${on ? "subido, toca para bajarlo" : "bajado, toca para subirlo"}`}</title>
            <rect className={styles.leverHit} x={x} y={leverY - 8} width={w} height={leverH + 16} />
            <rect x={cx - 7} y={leverY} width={14} height={leverH} rx={3} fill={INK} />
            <g className={styles.lever} style={{ transform: `translateY(${on ? 0 : leverH - 16}px)` }}>
              <rect x={cx - 9} y={leverY - 3} width={18} height={22} rx={3} fill={`url(#${state?.trip ? "cv-trip" : "cv-lever"})`} stroke={INK} strokeWidth={0.8} />
              <path d={`M${cx - 5} ${leverY + 5}h10M${cx - 5} ${leverY + 9}h10`} stroke="#ffffff" strokeWidth={1} opacity={0.35} />
            </g>
            <text className={styles.devSmall} x={cx + (spec.modules > 1 ? 18 : 0)} y={spec.modules > 1 ? leverY + 12 : leverY + leverH + 14} style={{ fontWeight: 700 }}>
              {on ? "I" : "O"}
            </text>
          </g>
        ) : null}
        {d.kind === "id" ? (
          <g {...pressable(`Botón de prueba de ${d.name}`, () => props.onTest(d.id))}>
            <title>{`Botón de prueba de ${d.name}`}</title>
            <circle className={styles.hit} cx={x + w - 14} cy={y + H - 50} r={13} />
            <circle cx={x + w - 14} cy={y + H - 50} r={8.5} fill="#ffffff" stroke={INK} strokeWidth={1.4} />
            <text className={styles.testText} x={x + w - 14} y={y + H - 46.6}>
              T
            </text>
          </g>
        ) : null}
        {spec.coil || d.kind === "mint" ? (
          <circle cx={d.kind === "tele" ? x + w - 9 : cx} cy={d.kind === "tele" ? y + H - 48 : y + 92} r={4.5} fill={active ? "#d7f53b" : "#4f5650"} stroke={INK} strokeWidth={1.2} />
        ) : null}
        {d.kind === "mint" ? (
          <g>
            <circle cx={cx} cy={y + 116} r={12} fill="#ffffff" stroke={PLASTIC_LINE} />
            <path d={`M${cx} ${y + 116}L${cx + 7 * Math.sin(dialIndex * 1.2 + 0.6)} ${y + 116 - 7 * Math.cos(dialIndex * 1.2 + 0.6)}`} stroke={INK} strokeWidth={2.2} strokeLinecap="round" />
          </g>
        ) : null}
        {d.kind === "rele" || d.kind === "cont" ? (
          <g>
            <rect x={cx - 12} y={y + 104} width={24} height={18} rx={2} fill="#ffffff" stroke={PLASTIC_LINE} />
            <path d={`M${cx - 7} ${y + 117}h4L${cx + 4} ${y + (state?.coil ? 110 : 105)}M${cx + 3} ${y + 110}h5`} stroke={INK} strokeWidth={1.6} fill="none" />
          </g>
        ) : null}
      </g>
    );
  };

  const field = (slot: FieldSlot): ReactNode => {
    const { x, y, w } = slot;
    const cx = x + w / 2;
    if (slot.type === "bar") {
      return (
        <g key="bar">
          <rect x={x} y={y + 3} width={w} height={22} rx={3} fill="url(#cv-bar)" stroke="#6f5a1c" strokeWidth={1.2} filter="url(#cv-shadow)" />
          <text className={styles.label} x={x} y={y + 48}>
            Borna de tierra
          </text>
        </g>
      );
    }
    const block = <rect x={x} y={y + 2} width={w} height={26} rx={3} fill="url(#cv-dev)" stroke={INK} strokeWidth={1.2} filter="url(#cv-shadow)" />;
    const triple = ["L", "N", "T"].map((label, index) => (
      <text key={label} className={styles.pinLabel} x={x + 15 + index * 26} y={y + 40}>
        {label}
      </text>
    ));
    const caption = (text: string) =>
      twoLines(text, 15).map((line, index) => (
        <text key={index} className={cn(styles.labelSmall, styles.center)} x={cx} y={y + 104 + index * 11}>
          {line}
        </text>
      ));
    if (slot.type === "out") {
      const circuit = slot.circuit;
      const on = isPowered(sim, { L: `O-${circuit.id}.L`, N: `O-${circuit.id}.N` });
      return (
        <g key={`out-${circuit.id}`}>
          {block}
          {triple}
          <g {...pressable(`${circuit.name}, ${circuit.use}: ver su recorrido`, () => props.onFocus({ type: "outlet", id: circuit.id }))}>
            <title>{`${circuit.name} · ${circuit.use}. ${on ? "Con tensión" : "Sin tensión"}. Toca para ver su recorrido.`}</title>
            <rect className={styles.hit} x={x} y={y + 44} width={w} height={77} rx={6} />
            <text className={cn(styles.label, styles.center)} x={cx} y={y + 58}>
              {circuit.name}
            </text>
            {circuit.icon === "light" ? <Bulb x={cx} y={y + 78} on={on} /> : <Socket x={cx} y={y + 78} on={on} />}
            {caption(circuit.use)}
          </g>
        </g>
      );
    }
    const item = slot.item;
    if (slot.type === "push") {
      const pressed = states[item.id]?.pressed === true;
      return (
        <g key={item.id}>
          {block}
          <text className={styles.pinLabel} x={x + 18} y={y + 40}>
            1
          </text>
          <text className={styles.pinLabel} x={x + 46} y={y + 40}>
            2
          </text>
          <text className={cn(styles.label, styles.center)} x={cx} y={y + 58}>
            {item.name}
          </text>
          <g {...pressable(`Pulsar ${item.name}`, () => props.onPush(item.id))}>
            <title>{`Pulsar ${item.name}`}</title>
            <rect className={styles.hit} x={cx - 21} y={y + 60} width={42} height={38} rx={8} />
            <rect x={cx - 15} y={y + 64} width={30} height={30} rx={5} fill="#ffffff" stroke={INK} strokeWidth={1.2} />
            <circle cx={cx} cy={y + 79} r={pressed ? 8 : 10} fill={pressed ? "#c5c9c1" : "#eceee7"} stroke={INK} strokeWidth={1.2} />
          </g>
          <text className={cn(styles.labelSmall, styles.center)} x={cx} y={y + 108}>
            pulsador
          </text>
        </g>
      );
    }
    const on = isPowered(sim, { L: `${item.id}.L`, N: `${item.id}.N` });
    return (
      <g key={item.id}>
        {block}
        {triple}
        <g {...pressable(`${item.name}, punto de luz ${on ? "encendido" : "apagado"}: ver su recorrido`, () => props.onFocus({ type: "lamp", id: item.id }))}>
          <title>{`${item.name} · punto de luz ${on ? "encendido" : "apagado"}. Toca para ver su recorrido.`}</title>
          <rect className={styles.hit} x={x} y={y + 44} width={w} height={77} rx={6} />
          <text className={cn(styles.label, styles.center)} x={cx} y={y + 58}>
            {item.name}
          </text>
          <Bulb x={cx} y={y + 78} on={on} />
          <text className={cn(styles.labelSmall, styles.center)} x={cx} y={y + 108}>
            punto de luz
          </text>
        </g>
      </g>
    );
  };

  const tags: ReactNode[] = [];
  const chosen = selectedWire >= 0 ? wires[selectedWire] : undefined;
  if (chosen) {
    for (const [mine, other] of [
      [chosen.a, chosen.b],
      [chosen.b, chosen.a],
    ] as const) {
      const point = layout.points[mine];
      if (!point) continue;
      const text = `a ${panel.terminals[other]?.short ?? other}`;
      const width = text.length * 6.9 + 14;
      const ty = point.y + (point.dir > 0 ? 24 : -40);
      // Sin salirse de la caja por los lados
      const tx = Math.min(layout.width - 8 - width / 2, Math.max(8 + width / 2, point.x));
      tags.push(
        <g key={mine} className={styles.tag}>
          <rect x={tx - width / 2} y={ty} width={width} height={20} rx={4} />
          <text x={tx} y={ty + 14}>
            {text}
          </text>
        </g>,
      );
    }
  }

  /** Toca una borna; con el dedo, si queda entre dos, pregunta antes. */
  const touch = (id: string, event?: MouseEvent) => {
    // El teclado (detail 0) y el ratón apuntan sin duda.
    const pointer = (event?.nativeEvent as PointerEvent | undefined)?.pointerType;
    const finger = event !== undefined && event.detail > 0 && (pointer ? pointer === "touch" : window.matchMedia("(pointer: coarse)").matches);
    const matrix = finger ? (event.currentTarget as SVGGElement).ownerSVGElement?.getScreenCTM() : null;
    if (event && matrix) {
      const points = Object.entries(layout.points)
        .filter(([key]) => panel.terminals[key])
        .map(([key, point]) => ({ id: key, x: point.x * matrix.a + matrix.e, y: point.y * matrix.d + matrix.f }));
      // Dónde se posó el dedo: el navegador lleva el «click» al centro de lo que
      // cree que se quería tocar, y con él no se ve la duda.
      const data = (event.currentTarget as SVGGElement).dataset;
      const { x, y } = data;
      // Cada posición vale para un solo toque: una vieja preguntaría por otras bornas.
      delete data.x;
      delete data.y;
      const tap = x && y ? { x: Number(x), y: Number(y) } : { x: event.clientX, y: event.clientY };
      // Ampliando la página con dos dedos, las bornas se ven (y se aciertan) más separadas.
      const doubt = doubtfulTerminals(tap, points, window.visualViewport?.scale ?? 1);
      if (doubt) return props.onDoubt(doubt);
    }
    props.onTerminal(id);
  };

  const guideEnds = guide ? [layout.points[guide.wire.a], layout.points[guide.wire.b]].filter((point) => point !== undefined) : [];

  return (
    <svg
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      width={zoom === null ? undefined : Math.round(layout.width * zoom)}
      height={zoom === null ? undefined : Math.round(layout.height * zoom)}
      className={cn(styles.board, zoom !== null && styles.zoomed, lit && styles.focusing)}
      role="group"
      aria-label="Cuadro: toca una borna y luego otra para poner un cable"
      onClick={props.onBackground}
    >
      <Defs />
      <rect className={styles.box} x={3} y={3} width={layout.width - 6} height={layout.height - 6} rx={10} />
      <rect x={4} y={4} width={layout.width - 8} height={layout.height - 8} rx={9} fill="url(#cv-grid)" pointerEvents="none" />
      <rect x={left - 4} y={16} width={84} height={46} rx={4} fill="url(#cv-dev)" stroke={INK} strokeWidth={1.2} filter="url(#cv-shadow)" />
      <text className={styles.label} x={left + 94} y={38}>
        Llegada
      </text>
      <text className={styles.labelMono} x={left + 94} y={53}>
        Derivación individual · 230 V
      </text>
      {["L", "N", "PE"].map((label, index) => (
        <text key={label} className={styles.pinLabel} x={left + 14 + index * 26} y={30}>
          {label}
        </text>
      ))}
      {layout.rows.map((row, rowIndex) => {
        if (row.type !== "dev") return null;
        const groups = new Map<string, PlacedDevice[]>();
        for (const item of row.items) groups.set(item.group, [...(groups.get(item.group) ?? []), item]);
        const railY = row.top + H / 2 - 11;
        const railWidth = layout.width - left - 6;
        return (
          <g key={`rail-${rowIndex}`}>
            <rect x={left - 24} y={railY} width={railWidth} height={22} rx={2} fill="url(#cv-rail)" stroke={PLASTIC_LINE} strokeWidth={0.8} />
            <rect x={left - 24} y={railY} width={railWidth} height={22} fill="url(#cv-slots)" pointerEvents="none" />
            {[...groups.entries()].map(([group, items], index) => {
              if (group === "main") return null;
              const a = items[0].x - 9;
              const last = items[items.length - 1];
              const b = last.x + last.w + 9;
              return <rect key={group} className={cn(styles.group, index % 2 === 1 && styles.groupAlt)} x={a} y={row.top - 10} width={b - a} height={H + 20} rx={8} />;
            })}
          </g>
        );
      })}
      {layout.rows.map((row) => (row.type === "dev" ? row.items.map(device) : row.items.map(field)))}
      {wires.map((wire, index) => {
        const d = paths[index];
        if (!d) return null;
        const fresh = index >= burst;
        const style = fresh ? ({ "--wire-delay": `${Math.min((index - burst) * 16, 640)}ms` } as CSSProperties) : undefined;
        return (
          <g
            key={`${wire.a}-${wire.b}-${index}`}
            className={cn(
              styles.wire,
              !inService(wire.a) && styles.wireIdle,
              index === selectedWire && styles.wireSelected,
              lit?.has(index) && styles.wireLit,
              flash.has(wire) && styles.flash,
              fresh && styles.wireNew,
            )}
            style={style}
            onClick={(event) => {
              event.stopPropagation();
              props.onWire(index);
            }}
          >
            <title>{`${panel.terminals[wire.a]?.short} → ${panel.terminals[wire.b]?.short} (${WIRE_COLORS[wire.color].name})`}</title>
            <path className={styles.edge} d={d} />
            <path className={styles.casing} d={d} pathLength={1} />
            <path className={styles.color} d={d} pathLength={1} stroke={WIRE_COLORS[wire.color].hex} />
            {wire.color === "PE" ? <path className={styles.earth} d={d} /> : null}
            <path className={styles.shine} d={d} pathLength={1} />
            <path className={styles.wireHit} d={d} />
          </g>
        );
      })}
      {guide && guide.d ? (
        <g className={styles.ghost} aria-hidden>
          <path className={styles.ghostEdge} d={guide.d} />
          <path className={styles.ghostCore} d={guide.d} />
        </g>
      ) : null}
      {Object.entries(layout.points).map(([id, point]) => {
        const terminal = panel.terminals[id];
        if (!terminal) return null;
        return (
          <g key={id} transform={`translate(${point.x} ${point.y})`} onPointerDown={(event) => Object.assign(event.currentTarget.dataset, { x: event.clientX, y: event.clientY })} {...pressable(terminal.long, (event) => touch(id, event), cn(styles.terminal, selected === id && styles.terminalSelected))}>
            <title>{terminal.long}</title>
            <circle className={styles.hit} r={13} />
            {isLive(sim, id) ? (
              <>
                <circle r={7.6} fill={INK} />
                <circle className={styles.liveDot} r={3.3} />
              </>
            ) : (
              <>
                <circle r={7} fill="url(#cv-screw)" stroke="#59605b" strokeWidth={1.2} />
                <path d="M-4 -4L4 4" stroke="#4f5650" strokeWidth={1.6} />
              </>
            )}
          </g>
        );
      })}
      {guideEnds.map((point, index) => (
        <g key={`guide-${index}`} transform={`translate(${point.x} ${point.y})`} aria-hidden data-guide-end={index === 0 ? "" : undefined}>
          <circle className={styles.ghostPulse} r={15} />
          <circle className={styles.ghostEnd} r={11.5} />
        </g>
      ))}
      {tags}
    </svg>
  );
}
