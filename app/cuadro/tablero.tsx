"use client";

import type { CSSProperties, KeyboardEvent, MouseEvent, ReactNode } from "react";
import { DEVICES, WIRE_COLORS } from "@/lib/cuadro/aparatos";
import { nameWidth, nearestWire, placeTags, SCHEME, TAG_HEIGHT, type Focus, type PanelLayout, type PlacedDevice, type PlacedOutlet, type WireTrace } from "@/lib/cuadro/disposicion";
import type { Panel } from "@/lib/cuadro/modelo";
import { isOn, type DeviceStates, type Wire } from "@/lib/cuadro/red";
import { captionWidth } from "@/lib/cuadro/renglones";
import { deviceKindName, deviceLines } from "@/lib/cuadro/rotulo";
import { isLive, isPowered, timerLeft, type Simulation } from "@/lib/cuadro/simular";
import { doubtfulTerminals } from "@/lib/cuadro/toque";
import { cn } from "@/lib/utils";
import styles from "./cuadro.module.css";
import { Block, Bulb, ClassA, Contact, Defs, DeviceBody, Dial, Led, Lever, NameTag, PLASTIC_LINE, Rail, Socket, TerminalFace, TestButton } from "./piezas";

export interface BoardProps {
  panel: Panel;
  layout: PanelLayout;
  /** Cada cable ya trazado, en el mismo orden que los cables. */
  traces: ReadonlyArray<WireTrace | null>;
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
  /** Escala del dibujo: 1 es su tamaño natural. */
  zoom: number;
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

/** Lo más lejos que puede quedar el toque de un cable para elegirlo, en px de pantalla. */
const WIRE_REACH_PX = 11;

export function Board(props: BoardProps) {
  const { panel, layout, traces, wires, sim, states, now, selected, selectedWire, lit, flash, zoom, burst, guide } = props;
  const H = SCHEME.deviceHeight;
  /** Unido a la llegada (fase, neutro o tierra): el cable está en servicio. */
  const inService = (terminal: string) => {
    const net = sim.nets.find(terminal);
    return (sim.L !== null && net === sim.L) || (sim.N !== null && net === sim.N) || (sim.PE !== null && net === sim.PE);
  };

  const device = ({ device: d, x, y, w }: PlacedDevice): ReactNode => {
    const spec = DEVICES[d.kind];
    const state = states[d.id];
    const on = isOn(d, state);
    const wide = spec.modules > 1;
    // En los de dos módulos, el nombre a la izquierda y el calibre a la derecha
    const cx = x + w / 2;
    const nameX = wide ? x + w * 0.26 : cx;
    const sideX = wide ? x + w * 0.74 : cx;
    const counting = d.kind === "mint" ? timerLeft(states, d.id, now) : null;
    const lines = deviceLines(d, counting);
    const kindName = deviceKindName(d);
    const active = d.kind === "mint" ? state?.run === true : d.kind === "tele" ? on : state?.coil === true;
    const leverX = d.kind === "id" ? nameX : d.kind === "tele" ? cx - 6 : cx;
    return (
      <g key={d.id}>
        <g {...pressable(`${lines.join(" ")}: ${kindName}. Ver sus cables`, () => props.onFocus({ type: "device", id: d.id }))}>
          <title>{`${d.name}: ${kindName}. Toca para ver sus cables.`}</title>
          <DeviceBody x={x} y={y} w={w} />
          <rect className={styles.hit} x={x} y={y} width={w} height={H} rx={4} />
          <NameTag x={nameX - 18.5} y={y + 28.5} w={37} text={d.name} />
          <text className={cn(wide ? styles.devRating : styles.devLine, d.kind === "tele" || d.kind === "rele" || d.kind === "cont" ? styles.devKind : null, counting !== null && styles.devAlert)} x={sideX} y={y + (wide ? 42 : 58)}>
            {lines[1]}
          </text>
          {d.kind === "iga" ? (
            <text className={styles.devKind} x={cx} y={y + 58}>
              General
            </text>
          ) : null}
          {d.kind === "id" ? (
            <text className={styles.devLine} x={sideX} y={y + 58}>
              30 mA
            </text>
          ) : null}
          {d.rcdClass ? <ClassA x={nameX} y={y + 53.5} /> : null}
          {d.kind === "mint" ? <Dial x={cx - 5} y={y + 75} seconds={d.seconds} /> : null}
          {d.kind === "rele" || d.kind === "cont" ? <Contact x={cx - 6} y={y + 74.5} closed={state?.coil === true} poles={d.kind === "cont" ? 2 : 1} /> : null}
          {spec.coil || d.kind === "mint" ? <Led x={d.kind === "cont" ? cx + 24 : cx + 14} y={y + 74.5} on={active} /> : null}
        </g>
        {spec.protective || d.kind === "tele" ? (
          <g {...pressable(`${d.name}: ${on ? "subido, bajarlo" : "bajado, subirlo"}`, () => props.onLever(d.id))}>
            <title>{`${d.name}: ${on ? "subido, toca para bajarlo" : "bajado, toca para subirlo"}`}</title>
            <rect className={styles.leverHit} x={d.kind === "id" ? x + 1 : x} y={y + 47} width={d.kind === "id" ? w * 0.52 : w} height={43} rx={4} />
            <Lever x={leverX} y={y + 61.5} w={d.kind === "iga" ? 36 : 20} on={on} trip={state?.trip !== undefined} />
          </g>
        ) : null}
        {d.kind === "id" ? (
          <g {...pressable(`Botón de prueba de ${d.name}`, () => props.onTest(d.id))}>
            <title>{`Botón de prueba de ${d.name}`}</title>
            <rect className={styles.hit} x={x + w * 0.54} y={y + 60} width={w * 0.44} height={30} rx={4} />
            <TestButton x={sideX} y={y + 75} />
          </g>
        ) : null}
      </g>
    );
  };

  /** Icono y nombre de lo que cuelga de una salida, en un renglón centrado, y su uso debajo. */
  const captions = ({ x, y, w, caption }: PlacedOutlet, name: string, icon: ReactNode) => {
    const shift = icon ? 11 : 0;
    return (
      <>
        {icon}
        <text className={styles.label} x={x + shift} y={y + SCHEME.nameDrop}>
          {name}
        </text>
        {caption.map((line, index) => (
          <text key={index} className={styles.caption} x={x} y={y + SCHEME.captionDrop + index * SCHEME.captionLine} {...(captionWidth(line) > w - 1 ? { textLength: w - 2, lengthAdjust: "spacingAndGlyphs" } : {})}>
            {line}
          </text>
        ))}
      </>
    );
  };

  const outlet = (item: PlacedOutlet): ReactNode => {
    const { id, kind, x, y, w, circuit, field, caption } = item;
    const name = circuit?.name ?? field?.name ?? "";
    const block = <Block x={x - Math.min(25, w / 2 - 1.5)} y={y - 11.5} w={Math.min(50, w - 3)} h={43} radius={5} />;
    const bottom = SCHEME.captionDrop + (caption.length - 1) * SCHEME.captionLine + 4;
    if (kind === "push") {
      const pressed = states[id]?.pressed === true;
      return (
        <g key={id}>
          {block}
          <g {...pressable(`Pulsar ${name}`, () => props.onPush(id))}>
            <title>{`Pulsar ${name}`}</title>
            <rect className={styles.hit} x={x - w / 2 + 1} y={y + 9} width={w - 2} height={bottom - 9} rx={6} />
            <circle cx={x} cy={y + 20} r={8.6} fill="#c5c9c1" stroke="#1c211e" strokeWidth={1.1} />
            <circle cx={x} cy={y + (pressed ? 20.6 : 19)} r={pressed ? 6.2 : 7} fill={pressed ? "#d7f53b" : "#ffffff"} stroke={PLASTIC_LINE} />
            {captions(item, name, null)}
          </g>
        </g>
      );
    }
    const on = isPowered(sim, { L: `${id}.L`, N: `${id}.N` });
    const iconX = x - nameWidth(name) / 2 - 2.5;
    const icon = circuit && circuit.icon !== "light" ? <Socket x={iconX} y={y + 41.5} on={on} /> : <Bulb x={iconX} y={y + 41.5} on={on} />;
    const label = circuit ? `${name}, ${circuit.use}: ver su recorrido` : `${name}, punto de luz ${on ? "encendido" : "apagado"}: ver su recorrido`;
    const title = circuit ? `${name} · ${circuit.use}. ${on ? "Con tensión" : "Sin tensión"}. Toca para ver su recorrido.` : `${name} · punto de luz ${on ? "encendido" : "apagado"}. Toca para ver su recorrido.`;
    return (
      <g key={id}>
        {block}
        <g {...pressable(label, () => props.onFocus(circuit ? { type: "outlet", id: circuit.id } : { type: "lamp", id }))}>
          <title>{title}</title>
          <rect className={styles.hit} x={x - w / 2 + 1} y={y + 32} width={w - 2} height={bottom - 32} rx={6} />
          {captions(item, name, icon)}
        </g>
      </g>
    );
  };

  // Adónde va cada punta del cable elegido
  const chosen = selectedWire >= 0 && traces[selectedWire] ? wires[selectedWire] : undefined;
  const labels = chosen
    ? ([[chosen.a, chosen.b], [chosen.b, chosen.a]] as const).map(([id, other]) => {
        const text = `a ${panel.terminals[other]?.short ?? other}`;
        return { id, text, earth: panel.terminals[id]?.role === "PE", width: captionWidth(text) * 1.12 + 12 };
      })
    : [];
  const tagSpots = placeTags(layout, labels);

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
  const firstBar = layout.bars[0];
  const lastBar = layout.bars[layout.bars.length - 1];

  return (
    <svg
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      width={Math.floor(layout.width * zoom)}
      height={Math.floor(layout.height * zoom)}
      className={cn(styles.board, lit && styles.focusing)}
      role="group"
      aria-label="Cuadro: toca una borna y luego otra para poner un cable"
      onClick={props.onBackground}
    >
      <Defs />
      <rect className={styles.box} x={1} y={1} width={layout.width - 2} height={layout.height - 2} rx={9} />
      <rect x={2} y={2} width={layout.width - 4} height={layout.height - 4} rx={8} fill="url(#cv-grid)" pointerEvents="none" />
      {layout.groups.map(({ id, x0, x1, y0, y1 }, index) => (
        <rect key={`${id}-${index}`} className={styles.group} x={x0 - 3} y={y0 - 5} width={x1 - x0 + 6} height={y1 - y0 + 8} rx={7} />
      ))}
      {layout.rails.map((rail) => (
        <Rail key={rail.y} {...rail} />
      ))}
      <Block x={layout.arrival.x0} y={layout.arrival.y} w={layout.arrival.x1 - layout.arrival.x0} h={SCHEME.arrivalHeight} />
      <text className={cn(styles.label, styles.start)} x={layout.arrival.textX} y={layout.arrival.y + 10}>
        {layout.arrival.text[0]}
      </text>
      <text className={cn(styles.caption, styles.start)} x={layout.arrival.textX} y={layout.arrival.y + 24}>
        {layout.arrival.text[1]}
      </text>
      {/* La borna de tierra: un tramo sobre cada fila de salidas, unidos por la izquierda */}
      {layout.bars.length > 1 ? <rect x={SCHEME.earthX - 4} y={firstBar.y + 6} width={8} height={lastBar.y - firstBar.y} fill="url(#cv-trunk)" stroke="#6f5a1c" strokeWidth={0.9} /> : null}
      {layout.bars.map(({ x0, x1, y }) => (
        <g key={y}>
          <rect x={x0 + 1} y={y + 2.5} width={x1 - x0} height={SCHEME.barHeight} rx={3} fill="#000000" opacity={0.18} />
          <rect x={x0} y={y} width={x1 - x0} height={SCHEME.barHeight} rx={3} fill="url(#cv-brass)" stroke="#6f5a1c" strokeWidth={1.1} />
        </g>
      ))}
      {layout.barLabel ? (
        <text className={layout.barLabel.onBar ? styles.barText : styles.caption} x={layout.barLabel.x} y={layout.barLabel.y}>
          {layout.barLabel.text}
        </text>
      ) : null}
      {layout.devices.map(device)}
      {layout.outlets.map(outlet)}
      {wires.map((wire, index) => {
        const trace = traces[index];
        if (!trace) return null;
        const { d } = trace;
        const fresh = index >= burst;
        const style = { "--wire": `${trace.width}px`, ...(fresh ? { "--wire-delay": `${Math.min((index - burst) * 16, 640)}ms` } : {}) } as CSSProperties;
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
              // Entre varios juntos, el que queda más cerca del dedo
              const matrix = event.currentTarget.ownerSVGElement?.getScreenCTM();
              const near = matrix ? nearestWire(traces, (event.clientX - matrix.e) / matrix.a, (event.clientY - matrix.f) / matrix.d, WIRE_REACH_PX / matrix.a) : -1;
              props.onWire(near < 0 ? index : near);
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
        <g className={styles.ghost} aria-hidden data-guide-wire>
          <path className={styles.ghostEdge} d={guide.d} />
          <path className={styles.ghostCasing} d={guide.d} />
          <path className={styles.ghostCore} d={guide.d} stroke={WIRE_COLORS[guide.wire.color].hex} />
        </g>
      ) : null}
      {Object.entries(layout.points).map(([id, point]) => {
        const terminal = panel.terminals[id];
        if (!terminal) return null;
        return (
          <g key={id} transform={`translate(${point.x} ${point.y})`} onPointerDown={(event) => Object.assign(event.currentTarget.dataset, { x: event.clientX, y: event.clientY })} {...pressable(terminal.long, (event) => touch(id, event), cn(styles.terminal, selected === id && styles.terminalSelected))}>
            <title>{terminal.long}</title>
            <circle className={styles.hit} r={12.3} />
            <TerminalFace label={terminal.role === "PE" ? null : (terminal.label ?? terminal.role)} neutral={terminal.role === "N"} live={isLive(sim, id)} hole={point.kind === "bar"} />
          </g>
        );
      })}
      {guideEnds.map((point, index) => (
        <g key={`guide-${index}`} transform={`translate(${point.x} ${point.y})`} aria-hidden data-guide-end={index === 0 ? "" : undefined}>
          <circle className={styles.ghostPulse} r={14} />
          <circle className={styles.ghostEnd} r={11} />
        </g>
      ))}
      {labels.map(({ id, text, width }, index) => {
        const { x, y } = tagSpots[index];
        return (
          <g key={id} className={styles.tag}>
            <rect x={x - width / 2} y={y - TAG_HEIGHT / 2} width={width} height={TAG_HEIGHT} rx={4} />
            <text x={x} y={y + 4}>
              {text}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
