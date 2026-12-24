// Piezas del esquema del cuadro, vistas de frente: el plástico de los aparatos,
// sus etiquetas, palancas y pilotos, las bornas y lo que alimenta cada salida.
// Solo dibujan; lo que se puede tocar está en tablero.tsx.

import { TIMER_CHOICES_S } from "@/lib/cuadro/aparatos";
import { SCHEME } from "@/lib/cuadro/disposicion";
import { cn } from "@/lib/utils";
import styles from "./cuadro.module.css";

export const INK = "#0e1110";
export const PLASTIC_LINE = "#8d948e";

/** Papel cuadriculado, plásticos, carril y latón. */
export function Defs() {
  return (
    <defs>
      <pattern id="cv-grid" width={32} height={32} patternUnits="userSpaceOnUse">
        <path className={styles.gridLine} d="M32 0H0V32" />
      </pattern>
      <linearGradient id="cv-body" x1="0" x2="1">
        <stop offset="0" stopColor="#f3f4ef" />
        <stop offset=".12" stopColor="#ffffff" />
        <stop offset=".7" stopColor="#f4f5f0" />
        <stop offset="1" stopColor="#d9dcd3" />
      </linearGradient>
      {/* Hombros: donde van las bornas, más hundidos que el frontal, que les da sombra */}
      <linearGradient id="cv-top" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#8d948e" stopOpacity="0" />
        <stop offset="1" stopColor="#8d948e" stopOpacity=".42" />
      </linearGradient>
      <linearGradient id="cv-bottom" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#5f6660" stopOpacity=".55" />
        <stop offset=".35" stopColor="#8d948e" stopOpacity=".28" />
        <stop offset="1" stopColor="#8d948e" stopOpacity=".12" />
      </linearGradient>
      <radialGradient id="cv-metal" cx=".36" cy=".3" r=".85">
        <stop offset="0" stopColor="#ffffff" />
        <stop offset=".62" stopColor="#eceee8" />
        <stop offset="1" stopColor="#b9bfb6" />
      </radialGradient>
      <linearGradient id="cv-rail" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#eceee7" />
        <stop offset=".25" stopColor="#b9beb6" />
        <stop offset=".75" stopColor="#9ea49d" />
        <stop offset="1" stopColor="#d9dcd4" />
      </linearGradient>
      <linearGradient id="cv-brass" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#f3dd8e" />
        <stop offset=".5" stopColor="#dcbb57" />
        <stop offset="1" stopColor="#b08c30" />
      </linearGradient>
      <linearGradient id="cv-trunk" x1="0" x2="1">
        <stop offset="0" stopColor="#f3dd8e" />
        <stop offset="1" stopColor="#b08c30" />
      </linearGradient>
      <linearGradient id="cv-lever" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#4a514c" />
        <stop offset=".5" stopColor="#1c211e" />
        <stop offset="1" stopColor={INK} />
      </linearGradient>
      <linearGradient id="cv-trip" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#ffb04a" />
        <stop offset="1" stopColor="#d97706" />
      </linearGradient>
    </defs>
  );
}

/** Tramo de carril DIN con sus ranuras. */
export function Rail({ x0, x1, y }: { x0: number; x1: number; y: number }) {
  return (
    <>
      <rect x={x0} y={y - 10} width={x1 - x0} height={20} rx={2} fill="url(#cv-rail)" stroke={PLASTIC_LINE} strokeWidth={0.8} />
      <path d={`M${x0 + 12} ${y}H${x1 - 8}`} stroke="#5f6660" strokeWidth={6} strokeLinecap="round" strokeDasharray="6 20" opacity={0.55} />
    </>
  );
}

/** Bloque de plástico con su sombra: el cuerpo de un aparato, la regleta de la llegada o la de una salida. */
export function Block({ x, y, w, h, radius = 4 }: { x: number; y: number; w: number; h: number; radius?: number }) {
  return (
    <>
      <rect x={x + 1} y={y + 2.5} width={w} height={h} rx={radius + 1} fill="#000000" opacity={0.2} />
      <rect x={x} y={y} width={w} height={h} rx={radius} fill="url(#cv-body)" stroke={INK} strokeWidth={1.1} />
    </>
  );
}

/** Cuerpo de un aparato de carril: los dos hombros con las bornas y el frontal, que sobresale. */
export function DeviceBody({ x, y, w }: { x: number; y: number; w: number }) {
  const h = SCHEME.deviceHeight;
  const shoulder = 25;
  return (
    <>
      <Block x={x} y={y} w={w} h={h} />
      <rect x={x + 0.6} y={y + 0.6} width={w - 1.2} height={shoulder - 0.6} rx={3.4} fill="url(#cv-top)" />
      <rect x={x + 0.6} y={y + h - shoulder} width={w - 1.2} height={shoulder - 0.6} rx={3.4} fill="url(#cv-bottom)" />
      <path d={`M${x + 0.6} ${y + shoulder + 0.5}h${w - 1.2}`} stroke="#ffffff" strokeWidth={1.4} />
      <path d={`M${x + 0.6} ${y + h - shoulder}h${w - 1.2}`} stroke="#6f766f" strokeWidth={0.9} />
    </>
  );
}

/** Etiqueta de tinta con el nombre del aparato. */
export function NameTag({ x, y, w, text }: { x: number; y: number; w: number; text: string }) {
  return (
    <>
      <rect x={x} y={y} width={w} height={17} rx={2.5} fill={INK} />
      <text className={styles.devName} x={x + w / 2} y={y + 13} {...squeeze(text, w - 5, 7)}>
        {text}
      </text>
    </>
  );
}

/** Aprieta un texto que se saldría de su sitio (`letter`: ancho medio de una letra, en px). */
function squeeze(text: string, room: number, letter: number) {
  return text.length * letter > room ? { textLength: room, lengthAdjust: "spacingAndGlyphs" as const } : {};
}

/** Palanca: subida enseña la I y bajada la O, como en un automático de verdad. Disparada, el mando se ve naranja. */
export function Lever({ x, y, w, on, trip }: { x: number; y: number; w: number; on: boolean; trip: boolean }) {
  const h = 25;
  const knob = 13;
  return (
    <>
      <rect className={styles.leverSlot} x={x - w / 2} y={y} width={w} height={h} rx={3} />
      <text className={styles.leverMark} x={x} y={on ? y + h - 2 : y + 10}>
        {on ? "I" : "O"}
      </text>
      <g className={styles.lever} style={{ transform: `translateY(${on ? 0 : h - knob}px)` }}>
        <rect x={x - w / 2 - 1} y={y - 0.5} width={w + 2} height={knob} rx={3} fill={`url(#${trip ? "cv-trip" : "cv-lever"})`} stroke={INK} strokeWidth={0.8} />
        <path d={`M${x - w / 2 + 4} ${y + 4}h${w - 8}M${x - w / 2 + 4} ${y + 7.5}h${w - 8}`} stroke="#ffffff" strokeWidth={1} opacity={trip ? 0.7 : 0.38} />
      </g>
    </>
  );
}

/** Botón de prueba del diferencial. */
export function TestButton({ x, y }: { x: number; y: number }) {
  return (
    <>
      <rect x={x - 9} y={y - 8} width={18} height={18} rx={3.5} fill="#7d857f" />
      <rect x={x - 9} y={y - 9} width={18} height={17.5} rx={3.5} fill="#ffffff" stroke={INK} strokeWidth={1.2} />
      <text className={styles.testText} x={x} y={y + 4}>
        T
      </text>
    </>
  );
}

/** Piloto: encendido, en flúor. */
export function Led({ x, y, on }: { x: number; y: number; on: boolean }) {
  return <circle cx={x} cy={y} r={4} fill={on ? "#d7f53b" : "#59605b"} stroke={INK} strokeWidth={1.1} />;
}

/** Ruleta del tiempo de un automático de escalera. */
export function Dial({ x, y, seconds }: { x: number; y: number; seconds: number }) {
  const step = Math.max(0, TIMER_CHOICES_S.indexOf(seconds as (typeof TIMER_CHOICES_S)[number]));
  const angle = (step - (TIMER_CHOICES_S.length - 1) / 2) * 1.25;
  const marks = TIMER_CHOICES_S.map((_, index) => {
    const at = (index - (TIMER_CHOICES_S.length - 1) / 2) * 1.25;
    return `M${x + 10.5 * Math.sin(at)} ${y - 10.5 * Math.cos(at)}L${x + 12.5 * Math.sin(at)} ${y - 12.5 * Math.cos(at)}`;
  });
  return (
    <>
      <path d={marks.join("")} stroke="#5a625d" strokeWidth={1.2} strokeLinecap="round" />
      <circle cx={x} cy={y} r={8.5} fill="#ffffff" stroke={INK} strokeWidth={1.1} />
      <path d={`M${x} ${y}L${x + 6.5 * Math.sin(angle)} ${y - 6.5 * Math.cos(angle)}`} stroke={INK} strokeWidth={2.2} strokeLinecap="round" />
    </>
  );
}

/** Contacto de un relé o de un contactor: se cierra al entrar la bobina. */
export function Contact({ x, y, closed, poles }: { x: number; y: number; closed: boolean; poles: 1 | 2 }) {
  const w = poles === 1 ? 24 : 40;
  const centres = poles === 1 ? [x] : [x - 9, x + 9];
  return (
    <>
      <rect x={x - w / 2} y={y - 11} width={w} height={22} rx={2.5} fill="#ffffff" stroke={PLASTIC_LINE} />
      <path d={centres.map((cx) => `M${cx} ${y - 8.5}v4M${cx} ${y + 8.5}v-4L${closed ? cx : cx - 5.5} ${y - 4.5}`).join("")} stroke={INK} strokeWidth={1.7} strokeLinecap="round" fill="none" />
    </>
  );
}

/** Clase A: onda entera y medias ondas, dentro de un recuadro. */
export function ClassA({ x, y }: { x: number; y: number }) {
  return (
    <g stroke={INK} fill="none" strokeWidth={1}>
      <rect x={x - 8} y={y - 6} width={16} height={12} rx={1.5} />
      <path d={`M${x - 6} ${y - 2}q3 -3.4 6 0q3 3.4 6 0`} />
      <path d={`M${x - 6} ${y + 4}q1.8 -3.6 3.6 0h2.4q1.8 -3.6 3.6 0h2.4`} />
    </g>
  );
}

const EARTH_MARK = "M0 -5V-0.6M-4.6 -0.6H4.6M-3 1.9H3M-1.4 4.4H1.4";

/** Cara de una borna: su letra, y en flúor si tiene tensión. */
export function TerminalFace({ label, neutral, live, hole }: { label: string | null; neutral: boolean; live: boolean; hole: boolean }) {
  const r = hole ? 7.2 : SCHEME.terminal;
  // «Lám» no cabe en un círculo: la borna se alarga hacia dentro del aparato
  const long = label !== null && label.length > 2;
  const face = { className: live ? styles.terminalLive : styles.terminalFace, fill: "url(#cv-metal)" };
  return (
    <>
      {long ? <rect {...face} x={-14} y={-r} width={r + 13} height={r * 2} rx={r * 0.8} /> : <circle {...face} r={r} />}
      {label === null ? (
        <path className={styles.earthMark} d={EARTH_MARK} transform={hole ? "scale(0.88)" : undefined} />
      ) : (
        <text className={cn(styles.pinLabel, neutral && !live && styles.pinNeutral)} x={long ? -3.7 : 0} y={4}>
          {label}
        </text>
      )}
    </>
  );
}

/** Punto de luz: luce en flúor con tensión. */
export function Bulb({ x, y, on }: { x: number; y: number; on: boolean }) {
  return (
    <g className={cn(on && styles.loadOn)}>
      <circle className={styles.loadRing} cx={x} cy={y} r={9.8} />
      <circle className={styles.load} cx={x} cy={y} r={7.6} />
      <path className={styles.loadMark} d={`M${x - 5} ${y - 5}L${x + 5} ${y + 5}M${x + 5} ${y - 5}L${x - 5} ${y + 5}`} strokeWidth={1.3} fill="none" />
    </g>
  );
}

/** Toma de corriente. */
export function Socket({ x, y, on }: { x: number; y: number; on: boolean }) {
  return (
    <g className={cn(on && styles.loadOn)}>
      <rect className={styles.loadRing} x={x - 9.7} y={y - 9.7} width={19.4} height={19.4} rx={6.3} />
      <rect className={styles.load} x={x - 7.6} y={y - 7.6} width={15.2} height={15.2} rx={4.5} />
      <circle className={styles.loadMark} cx={x - 3} cy={y} r={1.6} stroke="none" />
      <circle className={styles.loadMark} cx={x + 3} cy={y} r={1.6} stroke="none" />
    </g>
  );
}
