"use client";

import type { KeyboardEvent, ReactNode } from "react";
import { DEVICES } from "@/lib/cuadro/aparatos";
import type { Focus } from "@/lib/cuadro/disposicion";
import type { Device, Panel } from "@/lib/cuadro/modelo";
import { isOn, TREE_ROOT, type DeviceStates, type FeedTree } from "@/lib/cuadro/red";
import { isLive, isPowered, type Simulation } from "@/lib/cuadro/simular";
import { layoutSingleLine, symbolLabelOffset, symbolLabels, symbolShape } from "@/lib/cuadro/unifilar";
import { cn } from "@/lib/utils";
import styles from "./cuadro.module.css";

interface SingleLineProps {
  panel: Panel;
  tree: FeedTree;
  sim: Simulation;
  states: DeviceStates;
  /** Ancho que hay para dibujarlo: si no cabe, se parte en bandas. */
  maxWidth: number;
  onFocus: (focus: Focus) => void;
  onLever: (id: string) => void;
}

const decimal = (value: number) => String(value).replace(".", ",");

function keyPress(action: () => void) {
  return (event: KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      action();
    }
  };
}

/**
 * Esquema unifilar que se dibuja a partir de los cables, como en una hoja:
 * tinta para lo que tiene tensión y gris para lo que no.
 */
export function SingleLine({ panel, tree, sim, states, maxWidth, onFocus, onLever }: SingleLineProps) {
  const layout = layoutSingleLine(panel, tree, Math.max(300, Math.floor(maxWidth)));
  if (!layout) {
    return <p className="px-1 py-6 text-center text-[0.9375rem] text-muted-foreground">Conecta la llegada al IGA y el esquema empezará a dibujarse.</p>;
  }
  const { pos } = layout;
  const devices = new Map(panel.devices.map((device) => [device.id, device]));
  const leaves = new Map(panel.leaves.map((leaf) => [leaf.id, leaf]));
  const inputOf = (id: string) => {
    const device = devices.get(id);
    return device ? `${id}.${DEVICES[device.kind].input}` : (leaves.get(id)?.L ?? id);
  };
  const outputOf = (id: string) => {
    if (id === TREE_ROOT) return "S.L";
    const device = devices.get(id);
    return device ? `${id}.${DEVICES[device.kind].output}` : id;
  };
  const line = (live: boolean, dashed = false) => cn(styles.line, !live && styles.lineIdle, dashed && styles.lineDashed);

  const parts: ReactNode[] = [];
  layout.buses.forEach((bus, index) => parts.push(<path key={`bus-${index}`} className={line(isLive(sim, outputOf(bus.parent)))} d={bus.d} />));
  layout.drops.forEach((drop) => parts.push(<path key={`drop-${drop.child}`} className={line(isLive(sim, inputOf(drop.child)))} d={drop.d} />));
  const source = pos[TREE_ROOT];
  if (source) {
    parts.push(
      <text key="src" className={styles.uniName} x={source.x + 8} y={14}>
        Llegada · 230 V
      </text>,
    );
  }
  for (const device of panel.devices) {
    const at = pos[device.id];
    if (at) parts.push(<Symbol key={device.id} device={device} x={at.x} y={at.y} states={states} liveTop={isLive(sim, inputOf(device.id))} liveBottom={isLive(sim, outputOf(device.id))} onLever={onLever} />);
  }
  for (const leaf of panel.leaves) {
    const at = pos[leaf.id];
    if (!at) continue;
    const focus: Focus = leaf.circuit ? { type: "outlet", id: leaf.circuit.id } : { type: "lamp", id: leaf.id };
    const on = isPowered(sim, leaf);
    parts.push(
      <g key={leaf.id} role="button" tabIndex={0} aria-label={`${leaf.name}, ${leaf.use}: ver su recorrido en el cuadro`} className={styles.pressable} onClick={() => onFocus(focus)} onKeyDown={keyPress(() => onFocus(focus))}>
        <title>{`${leaf.name} · ${leaf.use}. ${on ? "Con tensión" : "Sin tensión"}. Toca para ver su recorrido en el cuadro.`}</title>
        <rect className={styles.leafHit} x={at.x - 30} y={at.y - 2} width={60} height={48} rx={6} />
        <circle className={cn(styles.bulb, on && styles.bulbOn)} cx={at.x} cy={at.y + 8} r={6.5} />
        <text className={styles.uniName} x={at.x} y={at.y + 29} textAnchor="middle">
          {leaf.name}
        </text>
        {leaf.circuit ? (
          <text className={cn(styles.uniText, styles.muted)} x={at.x} y={at.y + 41} textAnchor="middle">
            {`2×${decimal(leaf.circuit.sectionMm2)}+TT`}
          </text>
        ) : null}
      </g>,
    );
  }
  let { width } = layout;
  let { height } = layout;
  if (tree.orphans.length) {
    height += 18;
    const text = `Sin conectar todavía: ${tree.orphans.map((device) => device.name).join(", ")}`;
    width = Math.max(width, Math.min(Math.max(300, maxWidth), 40 + text.length * 6.4));
    parts.push(
      <text key="orphans" className={cn(styles.uniText, styles.muted)} x={20} y={height - 8}>
        {text}
      </text>,
    );
  }
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} className={cn(styles.sheet, "mx-auto")} role="group" aria-label="Esquema unifilar">
      {parts}
    </svg>
  );
}

function Symbol({ device, x, y, states, liveTop, liveBottom, onLever }: { device: Device; x: number; y: number; states: DeviceStates; liveTop: boolean; liveBottom: boolean; onLever: (id: string) => void }) {
  const own = states[device.id];
  const spec = DEVICES[device.kind];
  const closed = spec.protective ? isOn(device, own) : device.kind === "tele" ? own?.on === true : device.kind === "mint" ? own?.run === true : own?.coil === true;
  const shape = symbolShape(device.kind, x, y, closed);
  const top = cn(styles.line, !liveTop && styles.lineIdle);
  const bottom = cn(styles.line, !liveBottom && styles.lineIdle);
  const labels = symbolLabels(device);
  const labelX = symbolLabelOffset(device.kind);
  const canToggle = spec.protective || device.kind === "tele";
  const interactive = canToggle
    ? {
        role: "button",
        tabIndex: 0,
        "aria-label": `${device.name}: ${closed ? "bajarlo" : "subirlo"}`,
        className: styles.pressable,
        onClick: () => onLever(device.id),
        onKeyDown: keyPress(() => onLever(device.id)),
      }
    : {};
  return (
    <g {...interactive}>
      <title>{canToggle ? `${device.name}: toca para ${closed ? "bajarlo" : "subirlo"}` : device.name}</title>
      <rect className={styles.leafHit} x={x - 26} y={y - 2} width={52} height={62} rx={6} />
      <path className={top} d={shape.top} />
      <path className={bottom} d={shape.bottom} />
      {shape.neutral ? <path className={styles.line} d={shape.neutral} /> : null}
      {shape.dashed ? <path className={cn(styles.line, styles.lineDashed)} d={shape.dashed} /> : null}
      {shape.box ? <rect className={bottom} x={shape.box.x} y={shape.box.y} width={shape.box.width} height={shape.box.height} rx={2} /> : null}
      {shape.ring ? <ellipse className={bottom} cx={shape.ring.cx} cy={shape.ring.cy} rx={shape.ring.rx} ry={shape.ring.ry} /> : null}
      {shape.text ? (
        <text className={styles.uniText} x={x} y={y + 32} textAnchor="middle" style={{ fontSize: 9 }}>
          {shape.text}
        </text>
      ) : null}
      {labels.map((text, index) => (
        <text key={index} className={index === 0 ? styles.uniName : cn(styles.uniText, styles.muted)} x={x + labelX} y={y + 26 + index * 12}>
          {text}
        </text>
      ))}
      {own?.trip ? (
        <text className={cn(styles.uniText, styles.muted)} x={x + labelX} y={y + 26 + labels.length * 12} style={{ fontWeight: 700 }}>
          {own.trip === "TEST" ? "probado" : "disparado"}
        </text>
      ) : null}
    </g>
  );
}
