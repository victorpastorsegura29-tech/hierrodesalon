"use client";

import type { KeyboardEvent, ReactNode } from "react";
import { DEVICES, EXTRA_NAMES } from "@/lib/cuadro/aparatos";
import type { Focus } from "@/lib/cuadro/disposicion";
import type { Device, Panel } from "@/lib/cuadro/modelo";
import { isOn, TREE_ROOT, type DeviceStates, type FeedTree } from "@/lib/cuadro/red";
import { isLive, isPowered, type Simulation } from "@/lib/cuadro/simular";
import { layoutSingleLine } from "@/lib/cuadro/unifilar";
import { cn } from "@/lib/utils";
import styles from "./cuadro.module.css";

interface SingleLineProps {
  panel: Panel;
  tree: FeedTree;
  sim: Simulation;
  states: DeviceStates;
  real: boolean;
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

/** Esquema unifilar que se dibuja a partir de los cables. */
export function SingleLine({ panel, tree, sim, states, real, onFocus, onLever }: SingleLineProps) {
  const layout = layoutSingleLine(panel, tree);
  if (!layout) {
    return (
      <svg viewBox="0 0 640 90" className={styles.board} role="img" aria-label="Esquema unifilar vacío">
        <text className={styles.uniText} x={20} y={40}>
          Conecta la llegada al IGA y el esquema empezará a dibujarse.
        </text>
      </svg>
    );
  }
  const { pos, yOf, outDepth } = layout;
  const deviceIds = new Set(panel.devices.map((device) => device.id));
  const leaves = new Map(panel.leaves.map((leaf) => [leaf.id, leaf]));
  const top = (id: string) => (deviceIds.has(id) ? yOf(pos[id].depth) : yOf(outDepth));
  const inputOf = (id: string) => {
    const device = panel.devices.find((item) => item.id === id);
    return device ? `${id}.${DEVICES[device.kind].input}` : (leaves.get(id)?.L ?? id);
  };
  const outputOf = (id: string) => {
    if (id === TREE_ROOT) return "S.L";
    const device = panel.devices.find((item) => item.id === id);
    return device ? `${id}.${DEVICES[device.kind].output}` : id;
  };
  const lineClass = (live: boolean) => cn(styles.line, live && styles.lineLive);
  const parts: ReactNode[] = [];
  const source = pos[TREE_ROOT];
  parts.push(
    <text key="src-t" className={cn(styles.uniText, styles.bold)} x={source.x + 8} y={14}>
      Llegada · 230 V
    </text>,
    <path key="src-l" className={lineClass(isLive(sim, "S.L"))} d={`M${source.x} 4V34`} />,
  );
  for (const [parent, children] of Object.entries(tree.children)) {
    if (children.length === 0 || !pos[parent]) continue;
    const px = pos[parent].x;
    const live = isLive(sim, outputOf(parent));
    if (parent === TREE_ROOT) {
      for (const child of children) parts.push(<path key={`e-${child}`} className={lineClass(live)} d={`M${px} 34H${pos[child].x}V${top(child)}`} />);
      continue;
    }
    const bottom = yOf(pos[parent].depth) + 58;
    const bus = bottom + 16;
    const xs = children.map((child) => pos[child].x);
    parts.push(<path key={`b-${parent}`} className={lineClass(live)} d={`M${px} ${bottom}V${bus}M${Math.min(...xs)} ${bus}H${Math.max(...xs)}`} />);
    for (const child of children) parts.push(<path key={`e-${child}`} className={lineClass(isLive(sim, inputOf(child)))} d={`M${pos[child].x} ${bus}V${top(child)}`} />);
  }
  for (const device of panel.devices) {
    if (!pos[device.id]) continue;
    parts.push(
      <Symbol
        key={device.id}
        device={device}
        x={pos[device.id].x}
        y={yOf(pos[device.id].depth)}
        state={states}
        liveTop={isLive(sim, `${device.id}.${DEVICES[device.kind].input}`)}
        liveBottom={isLive(sim, `${device.id}.${DEVICES[device.kind].output}`)}
        onLever={onLever}
      />,
    );
  }
  const outY = yOf(outDepth);
  for (const leaf of panel.leaves) {
    const point = pos[leaf.id];
    if (!point) continue;
    const focus: Focus = leaf.circuit ? { type: "outlet", id: leaf.circuit.id } : { type: "lamp", id: leaf.id };
    parts.push(
      <g key={leaf.id} role="button" tabIndex={0} aria-label={`${leaf.name}, ${leaf.use}: ver su recorrido en el cuadro`} className={styles.pressable} onClick={() => onFocus(focus)} onKeyDown={keyPress(() => onFocus(focus))}>
        <circle className={cn(styles.bulb, isPowered(sim, leaf) && styles.bulbOn)} cx={point.x} cy={outY + 8} r={7} />
        <text className={cn(styles.uniText, styles.bold)} transform={`translate(${point.x - 3} ${outY + 22}) rotate(90)`}>
          {`${leaf.name} · ${leaf.use}`}
        </text>
        {leaf.circuit ? (
          <text className={cn(styles.uniText, styles.muted)} transform={`translate(${point.x - 16} ${outY + 22}) rotate(90)`}>
            {`2×${decimal(leaf.circuit.sectionMm2)}+TT mm²${leaf.circuit.conduitMm ? ` · tubo ${leaf.circuit.conduitMm}` : ""}`}
          </text>
        ) : null}
      </g>,
    );
  }
  let width = layout.width;
  const height = layout.height;
  if (tree.orphans.length) {
    parts.push(
      <text key="orphans" className={cn(styles.uniText, styles.muted)} x={40} y={height - 12}>
        {`Sin conectar todavía: ${tree.orphans.map((device) => device.name).join(", ")}`}
      </text>,
    );
    width = Math.max(width, 80 + tree.orphans.length * 44);
  }
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width={real ? width : undefined}
      height={real ? height : undefined}
      className={cn(styles.board, real && styles.real)}
      style={real ? undefined : { maxWidth: Math.max(width * 1.25, 560) }}
      role="group"
      aria-label="Esquema unifilar"
    >
      {parts}
    </svg>
  );
}

function Symbol({ device, x, y, state, liveTop, liveBottom, onLever }: { device: Device; x: number; y: number; state: DeviceStates; liveTop: boolean; liveBottom: boolean; onLever: (id: string) => void }) {
  const own = state[device.id];
  const spec = DEVICES[device.kind];
  const closed = spec.protective ? isOn(device, own) : device.kind === "tele" ? own?.on === true : device.kind === "mint" ? own?.run === true : own?.coil === true;
  const top = cn(styles.line, liveTop && styles.lineLive);
  const bottom = cn(styles.line, liveBottom && styles.lineLive);
  const labels =
    device.kind === "pia"
      ? [device.extra ? device.name : "", `${device.ratingA} A`].filter(Boolean)
      : device.kind === "iga"
        ? ["IGA", `${device.ratingA} A`]
        : device.kind === "id"
          ? [device.name, `${device.ratingA} A`, "30 mA"]
          : device.kind === "mint"
            ? [device.name, `${device.seconds} s`]
            : [device.name, EXTRA_NAMES[device.kind].toLowerCase()];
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
      <title>{device.name}</title>
      <rect className={styles.hit} x={x - 22} y={y - 2} width={44} height={62} />
      {device.kind === "mint" ? (
        <>
          <path className={top} d={`M${x} ${y}V${y + 12}`} />
          <rect className={bottom} x={x - 11} y={y + 12} width={22} height={32} rx={2} />
          <text className={styles.uniText} x={x} y={y + 32} textAnchor="middle" style={{ fontSize: 9 }}>
            AE
          </text>
          <path className={bottom} d={`M${x} ${y + 44}V${y + 58}`} />
        </>
      ) : (
        <>
          <path className={top} d={`M${x} ${y}V${y + 16}`} />
          {spec.protective ? (
            <>
              <path className={top} d={`M${x - 4} ${y + 9}l8 -4M${x - 4} ${y + 13}l8 -4`} />
              {device.kind === "id" ? <path className={top} d={`M${x - 4} ${y + 12}h8`} /> : <path className={top} d={`M${x - 3.5} ${y + 12.5}l7 7M${x + 3.5} ${y + 12.5}l-7 7`} />}
            </>
          ) : (
            <>
              <path className={top} d={`M${x - 4} ${y + 16}h4`} />
              <rect className={styles.line} x={x - 24} y={y + 22} width={10} height={14} />
              <path className={styles.line} d={`M${x - 14} ${y + 29}h7`} strokeDasharray="2 2" />
            </>
          )}
          {closed ? <path className={bottom} d={`M${x} ${y + 40}L${x - 5} ${y + 16}`} /> : <path className={styles.line} d={`M${x} ${y + 40}L${x - 15} ${y + 22}`} />}
          <path className={bottom} d={`M${x} ${y + 40}V${y + 58}`} />
          {device.kind === "id" ? <ellipse className={bottom} cx={x} cy={y + 49} rx={9} ry={4} /> : null}
        </>
      )}
      {labels.map((text, index) => (
        <text key={index} className={cn(styles.uniText, (index > 0 || (device.kind === "pia" && !device.extra)) === false && styles.bold)} x={x + 8} y={y + 26 + index * 12}>
          {text}
        </text>
      ))}
      {own?.trip ? (
        <text className={cn(styles.uniText, styles.muted)} x={x + 8} y={y + 26 + labels.length * 12}>
          {own.trip === "TEST" ? "probado" : "disparado"}
        </text>
      ) : null}
    </g>
  );
}
