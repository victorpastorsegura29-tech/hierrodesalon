"use client";

import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import { DEVICES, TIMER_CHOICES_S, WIRE_COLORS } from "@/lib/cuadro/aparatos";
import { GEOMETRY, type FieldSlot, type Focus, type PanelLayout, type PlacedDevice } from "@/lib/cuadro/disposicion";
import type { Panel } from "@/lib/cuadro/modelo";
import { isOn, type DeviceStates, type Wire } from "@/lib/cuadro/red";
import { isLive, isPowered, timerLeft, type Simulation } from "@/lib/cuadro/simular";
import { cn } from "@/lib/utils";
import styles from "./cuadro.module.css";

export interface BoardProps {
  panel: Panel;
  layout: PanelLayout;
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
  real: boolean;
  onTerminal: (id: string) => void;
  onWire: (index: number) => void;
  onFocus: (focus: Focus) => void;
  onLever: (id: string) => void;
  onTest: (id: string) => void;
  onPush: (id: string) => void;
  onBackground: () => void;
}

/** Atributos para que un trozo del dibujo se pueda tocar, y también usar con el teclado. */
function pressable(label: string, action: () => void, className?: string) {
  return {
    role: "button",
    tabIndex: 0,
    "aria-label": label,
    className: cn(styles.pressable, className),
    onClick: (event: MouseEvent) => {
      event.stopPropagation();
      action();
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

/** Degradados y sombra de los aparatos. */
function Defs() {
  return (
    <defs>
      <linearGradient id="cv-dev" x1="0" x2="1">
        <stop offset="0" stopColor="#ffffff" />
        <stop offset=".6" stopColor="#eef0f5" />
        <stop offset="1" stopColor="#d3d8e2" />
      </linearGradient>
      <linearGradient id="cv-cover" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#e6e9f0" />
        <stop offset="1" stopColor="#c6ccd8" />
      </linearGradient>
      <radialGradient id="cv-screw" cx=".35" cy=".35" r=".8">
        <stop offset="0" stopColor="#ffffff" />
        <stop offset=".55" stopColor="#bfc6d3" />
        <stop offset="1" stopColor="#737c8f" />
      </radialGradient>
      <linearGradient id="cv-rail" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#eceef3" />
        <stop offset=".25" stopColor="#b5bcc9" />
        <stop offset=".75" stopColor="#99a1b2" />
        <stop offset="1" stopColor="#d9dde5" />
      </linearGradient>
      <linearGradient id="cv-bar" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#f0d985" />
        <stop offset="1" stopColor="#a5832a" />
      </linearGradient>
      <linearGradient id="cv-lever" x1="0" x2="1">
        <stop offset="0" stopColor="#555d70" />
        <stop offset=".5" stopColor="#252a36" />
        <stop offset="1" stopColor="#0e1118" />
      </linearGradient>
      <linearGradient id="cv-trip" x1="0" x2="1">
        <stop offset="0" stopColor="#ffb04a" />
        <stop offset="1" stopColor="#c66a00" />
      </linearGradient>
      <filter id="cv-shadow" x="-20%" y="-10%" width="140%" height="125%">
        <feDropShadow dx="0" dy="3" stdDeviation="2.4" floodColor="#000" floodOpacity=".3" />
      </filter>
    </defs>
  );
}

function Bulb({ x, y, on }: { x: number; y: number; on: boolean }) {
  return (
    <g>
      <circle cx={x} cy={y} r={10} className={cn(styles.load, on && styles.loadOn)} />
      <path d={`M${x - 6.5} ${y - 6.5}L${x + 6.5} ${y + 6.5}M${x + 6.5} ${y - 6.5}L${x - 6.5} ${y + 6.5}`} stroke="#5e667a" strokeWidth={1.4} />
    </g>
  );
}

function Socket({ x, y, on }: { x: number; y: number; on: boolean }) {
  return (
    <g>
      <rect x={x - 11} y={y - 11} width={22} height={22} rx={6} className={cn(styles.load, on && styles.loadOn)} />
      <circle cx={x - 4.5} cy={y} r={2} fill="#5e667a" />
      <circle cx={x + 4.5} cy={y} r={2} fill="#5e667a" />
    </g>
  );
}

const short = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

export function Board(props: BoardProps) {
  const { panel, layout, paths, wires, sim, states, now, selected, selectedWire, lit, flash, real } = props;
  const H = GEOMETRY.deviceHeight;
  const left = GEOMETRY.left;

  const device = ({ device: d, x, y, w }: PlacedDevice): ReactNode => {
    const spec = DEVICES[d.kind];
    const state = states[d.id];
    const on = isOn(d, state);
    const cx = x + w / 2;
    const left_ = d.kind === "mint" ? timerLeft(states, d.id, now) : null;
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
                ? [d.name, left_ !== null ? `${left_} s` : `${d.seconds} s`]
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
        <g {...pressable(`${d.name}: ${kindName}. Ver sus cables`, () => props.onFocus({ type: "device", id: d.id }))}>
          <title>{`${d.name}: ${kindName}. Toca para ver sus cables.`}</title>
          <rect x={x} y={y} width={w} height={H} rx={5} fill="url(#cv-dev)" stroke="#9aa1b2" filter="url(#cv-shadow)" />
          <rect x={x + 2} y={y + 2} width={w - 4} height={34} rx={3} fill="url(#cv-cover)" />
          <rect x={x + 2} y={y + H - 36} width={w - 4} height={34} rx={3} fill="url(#cv-cover)" />
          <rect x={x + 4} y={y + 40} width={w - 8} height={lines.length * 12 + 8} rx={2} fill="#f8f9fc" stroke="#cfd4de" />
          {lines.map((text, index) => (
            <text key={index} className={index ? styles.devSmall : styles.devText} x={cx} y={y + 53 + index * 12} fill={left_ !== null && index === 1 ? "#d0261b" : undefined}>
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
            <rect x={cx - 7} y={leverY} width={14} height={leverH} rx={3} fill="#1b1f29" />
            <rect x={cx - 9} y={on ? leverY - 3 : leverY + leverH - 19} width={18} height={22} rx={3} fill={`url(#${state?.trip ? "cv-trip" : "cv-lever"})`} />
            <text className={styles.devSmall} x={cx + (spec.modules > 1 ? 18 : 0)} y={spec.modules > 1 ? leverY + 12 : leverY + leverH + 14} style={{ fontSize: 9 }}>
              {on ? "I" : "O"}
            </text>
          </g>
        ) : null}
        {d.kind === "id" ? (
          <g {...pressable(`Botón de prueba de ${d.name}`, () => props.onTest(d.id))}>
            <title>{`Botón de prueba de ${d.name}`}</title>
            <circle cx={x + w - 13} cy={y + H - 50} r={8} fill="#ffd23f" stroke="#7a6200" />
            <text className={styles.testText} x={x + w - 13} y={y + H - 47}>
              T
            </text>
          </g>
        ) : null}
        {spec.coil || d.kind === "mint" ? (
          <circle cx={d.kind === "tele" ? x + w - 9 : cx} cy={d.kind === "tele" ? y + H - 48 : y + 92} r={4.5} fill={active ? "#2fe05a" : "#22352a"} stroke="#0d1a12" />
        ) : null}
        {d.kind === "mint" ? (
          <g>
            <circle cx={cx} cy={y + 116} r={12} fill="#e8ebf2" stroke="#8a92a5" />
            <path
              d={`M${cx} ${y + 116}L${cx + 7 * Math.sin(dialIndex * 1.2 + 0.6)} ${y + 116 - 7 * Math.cos(dialIndex * 1.2 + 0.6)}`}
              stroke="#1b1f29"
              strokeWidth={2.2}
              strokeLinecap="round"
            />
          </g>
        ) : null}
        {d.kind === "rele" || d.kind === "cont" ? (
          <g>
            <rect x={cx - 12} y={y + 104} width={24} height={18} rx={2} fill="#e8ebf2" stroke="#8a92a5" />
            <path d={`M${cx - 7} ${y + 117}h4L${cx + 4} ${y + (state?.coil ? 110 : 105)}M${cx + 3} ${y + 110}h5`} stroke="#1b1f29" strokeWidth={1.6} fill="none" />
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
          <rect x={x} y={y + 3} width={w} height={22} rx={4} fill="url(#cv-bar)" stroke="#7d6420" filter="url(#cv-shadow)" />
          <text className={styles.label} x={x} y={y + 48}>
            Borna de tierra
          </text>
        </g>
      );
    }
    const block = <rect x={x} y={y + 2} width={w} height={26} rx={4} fill="url(#cv-dev)" stroke="#9aa1b2" filter="url(#cv-shadow)" />;
    const triple = ["L", "N", "T"].map((label, index) => (
      <text key={label} className={styles.pinLabel} x={x + 15 + index * 26} y={y + 40}>
        {label}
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
            <title>{`${circuit.name} · ${circuit.use}. Toca para ver su recorrido.`}</title>
            <rect className={styles.hit} x={x} y={y + 44} width={w} height={74} />
            <text className={cn(styles.label, styles.center)} x={cx} y={y + 58}>
              {circuit.name}
            </text>
            {circuit.icon === "light" ? <Bulb x={cx} y={y + 78} on={on} /> : <Socket x={cx} y={y + 78} on={on} />}
            <text className={cn(styles.labelSmall, styles.center)} x={cx} y={y + 108}>
              {short(circuit.use, 13)}
            </text>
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
            <rect x={cx - 15} y={y + 64} width={30} height={30} rx={6} fill="#f3f4f8" stroke="#8a92a5" />
            <circle cx={cx} cy={y + 79} r={pressed ? 8 : 10} fill={pressed ? "#9aa1b2" : "#dfe3ec"} stroke="#5e667a" />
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
          <rect className={styles.hit} x={x} y={y + 44} width={w} height={74} />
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
      const width = text.length * 6.6 + 14;
      const ty = point.y + (point.dir > 0 ? 24 : -40);
      tags.push(
        <g key={mine} className={styles.tag}>
          <rect x={point.x - width / 2} y={ty} width={width} height={20} rx={10} />
          <text x={point.x} y={ty + 14}>
            {text}
          </text>
        </g>,
      );
    }
  }

  return (
    <svg
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      width={real ? layout.width : undefined}
      height={real ? layout.height : undefined}
      className={cn(styles.board, real && styles.real, lit && styles.focusing)}
      role="group"
      aria-label="Cuadro: toca una borna y luego otra para poner un cable"
      onClick={props.onBackground}
    >
      <Defs />
      <rect className={styles.box} x={4} y={4} width={layout.width - 8} height={layout.height - 8} rx={18} />
      <rect x={left - 4} y={16} width={84} height={46} rx={6} fill="url(#cv-dev)" stroke="#9aa1b2" filter="url(#cv-shadow)" />
      <text className={styles.label} x={left + 96} y={46}>
        Llegada (derivación individual)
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
        return (
          <g key={`rail-${rowIndex}`}>
            <rect x={left - 24} y={row.top + H / 2 - 11} width={layout.width - left - 4} height={22} rx={2} fill="url(#cv-rail)" />
            {[...groups.entries()].map(([group, items], index) => {
              if (group === "main") return null;
              const a = items[0].x - 9;
              const last = items[items.length - 1];
              const b = last.x + last.w + 9;
              return <rect key={group} className={cn(styles.group, index % 2 === 1 && styles.groupAlt)} x={a} y={row.top - 10} width={b - a} height={H + 20} rx={10} />;
            })}
          </g>
        );
      })}
      {layout.rows.map((row) => (row.type === "dev" ? row.items.map(device) : row.items.map(field)))}
      {wires.map((wire, index) => {
        const d = paths[index];
        if (!d) return null;
        const live = isLive(sim, wire.a);
        return (
          <g
            key={`${wire.a}-${wire.b}-${index}`}
            className={cn(styles.wire, index === selectedWire && styles.wireSelected, lit?.has(index) && styles.wireLit, flash.has(wire) && styles.flash)}
            onClick={(event) => {
              event.stopPropagation();
              props.onWire(index);
            }}
          >
            <title>{`${panel.terminals[wire.a]?.short} → ${panel.terminals[wire.b]?.short} (${WIRE_COLORS[wire.color].name})`}</title>
            {live ? <path className={styles.glow} d={d} /> : null}
            <path className={styles.casing} d={d} />
            <path className={styles.color} d={d} stroke={WIRE_COLORS[wire.color].hex} />
            {wire.color === "PE" ? <path className={styles.earth} d={d} /> : null}
            <path className={styles.shine} d={d} />
            <path className={styles.wireHit} d={d} />
          </g>
        );
      })}
      {Object.entries(layout.points).map(([id, point]) => {
        const terminal = panel.terminals[id];
        if (!terminal) return null;
        return (
          <g key={id} transform={`translate(${point.x} ${point.y})`} {...pressable(terminal.long, () => props.onTerminal(id), cn(styles.terminal, selected === id && styles.terminalSelected))}>
            <title>{terminal.long}</title>
            <circle className={styles.hit} r={13} />
            {isLive(sim, id) ? <circle r={10} fill="none" stroke="#e0261b" strokeWidth={2.4} /> : null}
            <circle r={7} fill="url(#cv-screw)" stroke="#5b6377" strokeWidth={1.2} />
            <path d="M-4 -4L4 4" stroke="#4b5366" strokeWidth={1.6} />
          </g>
        );
      })}
      {tags}
    </svg>
  );
}
