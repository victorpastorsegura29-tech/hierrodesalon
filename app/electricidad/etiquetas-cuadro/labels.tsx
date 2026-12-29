// Piezas que se imprimen: tira de etiquetas, leyenda y placa del instalador.
// Se usan igual en la vista previa y en la hoja impresa, con medidas en mm,
// para que lo que se ve sea lo que sale. Siempre en negro sobre blanco
// (también en modo oscuro): es papel.

import { formatCompact } from "@/lib/formato";
import {
  circuitsOfRcd,
  type InstallerPlate,
  type PanelDevice,
  type PanelLayout,
} from "@/lib/etiquetas/cuadro";

export interface StripSize {
  moduleWidthMm: number;
  heightMm: number;
}

const kindFill: Record<PanelDevice["kind"], string> = {
  main: "#d1d5db",
  rcd: "#e5e7eb",
  breaker: "#ffffff",
  control: "#ffffff",
};

/** Una fila del cuadro: etiquetas pegadas, cada una del ancho de su aparato. */
export function LabelStrip({
  row,
  size,
  rowNumber,
}: {
  row: PanelDevice[];
  size: StripSize;
  rowNumber: number;
}) {
  const usedModules = row.reduce((sum, device) => sum + device.modules, 0);
  // Letra en pt según el alto de la tira: 14 mm → 7,5 pt el código
  const scale = size.heightMm / 14;
  return (
    <figure className="m-0 break-inside-avoid">
      <figcaption
        style={{ fontSize: "7pt", color: "#4b5563", marginBottom: "1mm" }}
      >
        Fila {rowNumber} · {usedModules}{" "}
        {usedModules === 1 ? "módulo" : "módulos"} ·{" "}
        {formatCompact(usedModules * size.moduleWidthMm, 1)} mm
      </figcaption>
      <div
        style={{
          display: "flex",
          width: `${usedModules * size.moduleWidthMm}mm`,
          height: `${size.heightMm}mm`,
          outline: "0.3mm dashed #6b7280",
          outlineOffset: "0.6mm",
          background: "#fff",
          color: "#000",
        }}
      >
        {row.map((device) => (
          <div
            key={device.key}
            data-label={device.heading}
            style={{
              width: `${device.modules * size.moduleWidthMm}mm`,
              height: "100%",
              flex: "none",
              boxSizing: "border-box",
              borderRight: "0.25mm solid #000",
              borderTop: "0.25mm solid #000",
              borderBottom: "0.25mm solid #000",
              background: kindFill[device.kind],
              padding: "0.6mm 0.5mm",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "space-between",
              textAlign: "center",
              overflow: "hidden",
              lineHeight: 1.05,
              fontFamily: "Arial, Helvetica, sans-serif",
            }}
          >
            <span style={{ fontWeight: 700, fontSize: `${7.5 * scale}pt` }}>
              {device.heading}
            </span>
            <span
              style={{
                fontSize: `${(device.modules > 1 ? 5.5 : 5) * scale}pt`,
                display: "-webkit-box",
                WebkitLineClamp: 3,
                WebkitBoxOrient: "vertical",
                overflow: "hidden",
                overflowWrap: "anywhere",
                hyphens: "auto",
              }}
            >
              {device.title}
            </span>
            <span
              style={{ fontSize: `${4.5 * scale}pt`, whiteSpace: "nowrap" }}
            >
              {device.detail}
            </span>
          </div>
        ))}
      </div>
    </figure>
  );
}

/** Todas las filas, con la línea izquierda de la primera etiqueta. */
export function LabelSheet({
  layout,
  size,
}: {
  layout: PanelLayout;
  size: StripSize;
}) {
  return (
    <div
      style={{ display: "grid", gap: "6mm", justifyItems: "start" }}
      className="[&_[data-label]:first-child]:border-l-[0.25mm] [&_[data-label]:first-child]:border-l-black"
    >
      {layout.rows.map((row, index) => (
        <LabelStrip key={index} row={row} size={size} rowNumber={index + 1} />
      ))}
    </div>
  );
}

/** Leyenda para la tapa del cuadro: cada diferencial con sus circuitos. */
export function PanelLegend({
  layout,
  mainBreakerA,
  rcdDetail,
}: {
  layout: PanelLayout;
  mainBreakerA: number;
  rcdDetail: string;
}) {
  const cell = {
    border: "0.25mm solid #000",
    padding: "1mm 1.5mm",
    textAlign: "left" as const,
    verticalAlign: "top" as const,
  };
  const head = { ...cell, background: "#e5e7eb", fontWeight: 700 };
  return (
    <table
      style={{
        borderCollapse: "collapse",
        width: "100%",
        maxWidth: "190mm",
        fontSize: "8.5pt",
        fontFamily: "Arial, Helvetica, sans-serif",
        color: "#000",
        background: "#fff",
      }}
    >
      <thead>
        <tr>
          <th style={head}>Aparato</th>
          <th style={head}>Protege</th>
          <th style={{ ...head, textAlign: "right" }}>Calibre</th>
          <th style={{ ...head, textAlign: "right" }}>Sección</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td style={{ ...cell, fontWeight: 700 }}>IGA</td>
          <td style={cell}>
            Interruptor general automático: toda la instalación
          </td>
          <td style={{ ...cell, textAlign: "right", whiteSpace: "nowrap" }}>
            {formatCompact(mainBreakerA)} A
          </td>
          <td style={cell} />
        </tr>
        {layout.groups.map((group) => (
          <GroupRows
            key={group.number}
            group={group}
            groups={layout.groups}
            rcdDetail={rcdDetail}
            cell={cell}
          />
        ))}
      </tbody>
    </table>
  );
}

function GroupRows({
  group,
  groups,
  rcdDetail,
  cell,
}: {
  group: PanelLayout["groups"][number];
  groups: PanelLayout["groups"];
  rcdDetail: string;
  cell: React.CSSProperties;
}) {
  const count = circuitsOfRcd(group, groups).length;
  const hostOf = (circuit: (typeof group.circuits)[number]) => {
    const host = group.heading === null && groups.find((other) => other.number === circuit.hostRcd);
    return host && host.heading ? ` (cuelga del ${host.heading})` : "";
  };
  return (
    <>
      {group.heading !== null ? (
        <tr style={{ background: "#f3f4f6" }}>
          <td style={{ ...cell, fontWeight: 700 }}>{group.heading}</td>
          <td style={cell}>
            Diferencial de {count === 1 ? "1 circuito" : `${count} circuitos`}
          </td>
          <td style={{ ...cell, textAlign: "right", whiteSpace: "nowrap" }}>
            {rcdDetail}
            {group.ev ? " · clase A" : ""}
          </td>
          <td style={cell} />
        </tr>
      ) : null}
      {group.circuits.flatMap((circuit) => [
        <tr key={circuit.id}>
          <td style={{ ...cell, paddingLeft: "4mm", fontWeight: 700 }}>
            {circuit.code}
          </td>
          <td style={cell}>
            {circuit.label.trim() || circuit.code}
            {hostOf(circuit)}
          </td>
          <td style={{ ...cell, textAlign: "right", whiteSpace: "nowrap" }}>
            {formatCompact(circuit.breakerA)} A
          </td>
          <td style={{ ...cell, textAlign: "right", whiteSpace: "nowrap" }}>
            {formatCompact(circuit.sectionMm2)} mm²
          </td>
        </tr>,
        ...(circuit.controls ?? []).map((control) => (
          <tr key={`${circuit.id}-${control.code}`}>
            <td style={{ ...cell, paddingLeft: "4mm", fontWeight: 700 }}>
              {control.code}
            </td>
            <td style={cell}>{control.label}</td>
            <td style={cell} />
            <td style={cell} />
          </tr>
        )),
      ])}
    </>
  );
}

/** Placa del instalador (ITC-BT-26, apdo. 5), de 90 × 50 mm. */
export function InstallerPlateCard({ plate }: { plate: InstallerPlate }) {
  return (
    <div
      style={{
        width: "90mm",
        minHeight: "50mm",
        boxSizing: "border-box",
        border: "0.5mm solid #000",
        borderRadius: "2mm",
        padding: "3mm 4mm",
        background: "#fff",
        color: "#000",
        fontFamily: "Arial, Helvetica, sans-serif",
        display: "flex",
        flexDirection: "column",
        gap: "1.6mm",
      }}
    >
      <div
        style={{
          fontWeight: 700,
          fontSize: "10pt",
          borderBottom: "0.3mm solid #000",
          paddingBottom: "1.2mm",
        }}
      >
        Instalación eléctrica de baja tensión
      </div>
      {plate.lines.map((line) => (
        <div key={line.label} style={{ fontSize: "8.5pt", lineHeight: 1.2 }}>
          <span style={{ color: "#374151" }}>{line.label}: </span>
          <strong>{line.value}</strong>
        </div>
      ))}
      <div style={{ marginTop: "auto", fontSize: "6pt", color: "#4b5563" }}>
        REBT, {plate.reference}
      </div>
    </div>
  );
}
