import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

const delay = (seconds: number) => ({ "--draw-delay": `${seconds}s` }) as CSSProperties;

/**
 * Fondo técnico sutil: líneas finas tipo esquema eléctrico que se dibujan al
 * cargar y se mueven muy despacio. Es decorativo y con opacidad baja para no
 * molestar la lectura.
 */
export function CircuitBackground({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn("pointer-events-none absolute inset-0 overflow-hidden", className)}>
      <svg
        viewBox="0 0 1200 600"
        preserveAspectRatio="xMidYMid slice"
        className="circuit-drift absolute -inset-8 h-[calc(100%+4rem)] w-[calc(100%+4rem)] text-primary-text opacity-[0.16] dark:opacity-[0.22]"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {/* Línea superior con resistencia */}
        <path
          pathLength={1}
          className="circuit-line"
          style={delay(0.1)}
          d="M-20 120H180V60H420l8-10 12 20 12-20 12 20 12-20 12 20 8-10H760V180H1220"
        />
        {/* Derivación con interruptor abierto */}
        <path pathLength={1} className="circuit-line" style={delay(0.5)} d="M900-10V110H1040V60l26-14" />
        <path pathLength={1} className="circuit-line" style={delay(0.9)} d="M1072 60H1220" />
        <path pathLength={1} className="circuit-line" style={delay(0.7)} d="M640-10V60" />
        {/* Línea inferior izquierda */}
        <path pathLength={1} className="circuit-line" style={delay(0.3)} d="M-20 430H120V520H360V470H560" />
        {/* Línea inferior derecha con toma de tierra */}
        <path pathLength={1} className="circuit-line" style={delay(0.6)} d="M1220 380H980V500H760V548" />
        <path pathLength={1} className="circuit-line" style={delay(1.6)} d="M742 548h36M748 556h24M754 564h12" />
        {/* Condensador */}
        <path pathLength={1} className="circuit-line" style={delay(1.2)} d="M560 456v28M572 456v28M572 470H640V600" />

        {/* Nodos de conexión */}
        <g fill="currentColor" stroke="none">
          <circle className="circuit-node" style={delay(1.0)} cx="180" cy="120" r="3.5" />
          <circle className="circuit-node" style={delay(1.4)} cx="640" cy="60" r="3.5" />
          <circle className="circuit-node" style={delay(1.8)} cx="760" cy="180" r="3.5" />
          <circle className="circuit-node" style={delay(1.5)} cx="1040" cy="60" r="3.5" />
          <circle className="circuit-node" style={delay(1.1)} cx="120" cy="430" r="3.5" />
          <circle className="circuit-node" style={delay(1.7)} cx="980" cy="380" r="3.5" />
        </g>
      </svg>
      {/* Degradado para que el texto de la portada se lea siempre bien */}
      <div className="absolute inset-0 bg-linear-to-b from-background/0 via-background/40 to-background" />
    </div>
  );
}
