import { DISCLAIMER, siteConfig } from "@/config/sitio";
import { formatCompact, formatNumber } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { demo } from "./demo-data";

/** Patrón fijo que imita un código QR (decorativo: el real llegará con los informes). */
const QR_ROWS = [
  "1111111010101111111",
  "1000001001101000001",
  "1011101011001011101",
  "1011101000101011101",
  "1011101011101011101",
  "1000001010001000001",
  "1111111010101111111",
  "0000000011100000000",
  "1101011100110101101",
  "0110100111011010010",
  "1011011001100111011",
  "0000000010110100100",
  "1111111011010110111",
  "1000001001101001000",
  "1011101010111011101",
  "1011101001001100110",
  "1011101011100101011",
  "1000001010010110100",
  "1111111011101011011",
];

function FakeQr({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 19 19" className={className} shapeRendering="crispEdges" aria-hidden>
      <rect width="19" height="19" fill="#fff" />
      {QR_ROWS.flatMap((row, y) =>
        row.split("").map((cell, x) => (cell === "1" ? <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill="#0E1110" /> : null)),
      )}
    </svg>
  );
}

const rows: Array<[string, string]> = [
  ["Tipo de línea", `Monofásica ${demo.voltageV} V`],
  ["Potencia", `${formatCompact(demo.powerW)} W`],
  ["Longitud", `${formatCompact(demo.lengthM)} m`],
  ["Sección", `${formatCompact(demo.sectionMm2)} mm² · cobre`],
  ["Aislamiento", "PVC (70 °C)"],
];

/**
 * Hoja A4 de un informe de ejemplo, dibujada en HTML. Enseña qué lleva el PDF
 * que se entrega al cliente. Siempre en colores de papel, también en modo
 * oscuro. Todas las medidas van en `em` para que escale con el ancho.
 */
export function ReportSheet({ className }: { className?: string }) {
  const drop = formatNumber(demo.dropV, 2);
  const percent = formatNumber(demo.dropPercent, 2);
  const limit = formatCompact(demo.limitPercent);

  return (
    <div
      role="img"
      aria-label={`Ejemplo de informe PDF: cálculo de caída de tensión con resultado ${percent} %, que cumple el límite del ${limit} %.`}
      className={cn("@container w-full select-none", className)}
    >
      <div className="relative aspect-[210/297] overflow-hidden rounded-[1.2cqw] bg-white text-[3.05cqw] leading-[1.45] text-[#0E1110] shadow-raised ring-1 ring-[#0E1110]/10">
        {/* Banda de color de la empresa */}
        <div className="h-[1.1em] bg-[#0E1110]" />

        <div className="flex h-[calc(100%-1.1em)] flex-col px-[2.4em] pt-[1.8em] pb-[1.6em]">
          {/* Cabecera: empresa instaladora y número de informe */}
          <div className="flex items-start justify-between gap-[1em]">
            <div className="flex items-center gap-[0.9em]">
              <div className="flex size-[3.4em] items-center justify-center rounded-[0.5em] border border-dashed border-[#6B736C] text-center text-[0.62em] leading-tight font-semibold text-[#4F5650]">
                TU
                <br />
                LOGO
              </div>
              <div>
                <p className="text-[1.05em] leading-tight font-bold">Instalaciones Ejemplo, S.L.</p>
                <p className="text-[0.72em] text-[#4F5650]">CIF B00000000 · Empresa instaladora n.º 00000</p>
              </div>
            </div>
            <div className="text-right font-mono text-[0.72em] leading-snug text-[#4F5650]">
              <p className="font-bold text-[#0E1110]">Informe IC-000123</p>
              <p>12/01/2026</p>
            </div>
          </div>

          <div className="mt-[1.5em] border-t border-[#DADDD4] pt-[1.1em]">
            <p className="font-mono text-[0.66em] tracking-[0.08em] text-[#0E1110] uppercase">{demo.norm}</p>
            <p className="text-[1.35em] leading-tight font-bold tracking-tight">Cálculo de caída de tensión</p>
            <p className="mt-[0.3em] text-[0.74em] text-[#4F5650]">
              Obra: Vivienda de ejemplo · Circuito de tomas de uso general
            </p>
          </div>

          {/* Datos de entrada */}
          <p className="mt-[1.3em] font-mono text-[0.62em] tracking-[0.08em] text-[#4F5650] uppercase">Datos de entrada</p>
          <div className="mt-[0.4em] overflow-hidden rounded-[0.5em] border border-[#DADDD4] text-[0.78em]">
            {rows.map(([label, value], index) => (
              <div key={label} className={cn("flex justify-between px-[0.9em] py-[0.36em]", index % 2 === 1 && "bg-[#F4F5F0]")}>
                <span className="text-[#4F5650]">{label}</span>
                <span className="font-mono font-medium">{value}</span>
              </div>
            ))}
          </div>

          {/* Desarrollo del cálculo */}
          <p className="mt-[1.2em] font-mono text-[0.62em] tracking-[0.08em] text-[#4F5650] uppercase">Desarrollo del cálculo</p>
          <div className="mt-[0.4em] rounded-[0.5em] bg-[#F4F5F0] px-[0.9em] py-[0.7em] font-mono text-[0.7em] leading-[1.7]">
            <p className="text-[#4F5650]">e = 2 · L · P / (γ · S · U)</p>
            <p>
              e = 2 · {formatCompact(demo.lengthM)} · {formatCompact(demo.powerW)} / ({formatCompact(demo.conductivity)} ·{" "}
              {formatCompact(demo.sectionMm2)} · {demo.voltageV}) = <strong>{drop} V</strong>
            </p>
            <p>
              e (%) = 100 · {drop} / {demo.voltageV} = <strong>{percent} %</strong>
            </p>
          </div>

          {/* Conclusión */}
          <div className="mt-[1.2em] flex items-center justify-between rounded-[0.5em] border border-[#0C9D61] bg-[#E3F6EC] px-[1em] py-[0.75em]">
            <div>
              <p className="font-mono text-[1.25em] leading-none font-bold text-[#07703F]">CUMPLE</p>
              <p className="mt-[0.35em] text-[0.7em] text-[#4F5650]">Límite en vivienda: {limit} % (ITC-BT-19)</p>
            </div>
            <p className="font-mono text-[1.7em] leading-none font-bold">{percent} %</p>
          </div>

          {/* Observaciones del instalador */}
          <p className="mt-[1.2em] font-mono text-[0.62em] tracking-[0.08em] text-[#4F5650] uppercase">Observaciones</p>
          <p className="mt-[0.3em] text-[0.72em] leading-snug text-[#4F5650]">
            Circuito bajo tubo empotrado. Se mantiene la sección prevista de 2,5 mm².
          </p>

          {/* Pie: verificación y aviso */}
          <div className="mt-auto flex items-end justify-between gap-[1.2em] border-t border-[#DADDD4] pt-[0.9em]">
            <div className="flex items-center gap-[0.8em]">
              <FakeQr className="size-[4.2em] shrink-0" />
              <p className="text-[0.6em] leading-snug text-[#4F5650]">
                Código de verificación
                <br />
                <span className="font-mono font-semibold text-[#0E1110]">IC-000123</span>
              </p>
            </div>
            <p className="max-w-[58%] text-right text-[0.52em] leading-snug text-[#4F5650]">
              {DISCLAIMER} Generado con {siteConfig.name}. Página 1 de 1.
            </p>
          </div>
        </div>

        {/* Marca diagonal: deja claro que no es un informe real */}
        <p className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="-rotate-[28deg] font-mono text-[5.2em] font-bold tracking-[0.12em] text-[#0E1110]/[0.055]">EJEMPLO</span>
        </p>
      </div>
    </div>
  );
}
