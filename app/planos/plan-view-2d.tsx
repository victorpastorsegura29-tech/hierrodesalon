"use client";

import type { PlanAnalysis } from "@/lib/planos/analizar";
import { formatNumber } from "@/lib/formato";
import { circuitColor, pointColor } from "./colores";

interface PlanView2DProps {
  analysis: PlanAnalysis;
  /** Circuitos que no se dibujan. */
  hidden: ReadonlySet<string>;
}

/** Vista en planta: muros, estancias, puntos y el recorrido de cada circuito. */
export function PlanView2D({ analysis, hidden }: PlanView2DProps) {
  const { walls, openings, doorLeaves } = analysis.geometry;
  const all = [...walls, ...openings];
  if (all.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const segment of all) {
    minX = Math.min(minX, segment.a.x, segment.b.x);
    maxX = Math.max(maxX, segment.a.x, segment.b.x);
    minY = Math.min(minY, segment.a.y, segment.b.y);
    maxY = Math.max(maxY, segment.a.y, segment.b.y);
  }
  const pad = 0.4;
  const width = maxX - minX + 2 * pad;
  const height = maxY - minY + 2 * pad;
  // En el SVG la Y crece hacia abajo: se da la vuelta al plano.
  const x = (value: number) => value - minX + pad;
  const y = (value: number) => maxY - value + pad;
  const text = Math.max(0.16, Math.min(width, height) / 45);

  // Sitio del rótulo de cada estancia: su centro, o un poco más abajo o más
  // arriba si ahí taparía un punto de luz o un mecanismo.
  const { grid, roomIds } = analysis.floor;
  const roomAt = (px: number, py: number): number => {
    const ix = Math.floor((px - grid.originX) / grid.cell);
    const iy = Math.floor((py - grid.originY) / grid.cell);
    return ix >= 0 && iy >= 0 && ix < grid.nx && iy < grid.ny ? roomIds[iy * grid.nx + ix] : 0;
  };
  const labelSpot = (room: PlanAnalysis["rooms"][number]) => {
    const halfWidth = Math.max(room.name.length, 8) * text * 0.3 + 0.12;
    const halfHeight = text * 1.4 + 0.12;
    for (const shift of [0, -1, 1, -2, 2, -3, 3]) {
      const spot = { x: room.center.x, y: room.center.y + shift * halfHeight * 1.2 };
      if (roomAt(spot.x, spot.y) !== room.id) continue;
      const covers = analysis.points.some((point) => Math.abs(point.position.x - spot.x) < halfWidth && Math.abs(point.position.y - spot.y) < halfHeight);
      if (!covers) return spot;
    }
    return room.center;
  };

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Plano en planta con el recorrido de los circuitos"
      className="h-full w-full"
      preserveAspectRatio="xMidYMid meet"
    >
      <g stroke="var(--foreground)" strokeWidth={0.03} strokeLinecap="round" opacity={0.85}>
        {walls.map((segment, index) => (
          <line key={index} x1={x(segment.a.x)} y1={y(segment.a.y)} x2={x(segment.b.x)} y2={y(segment.b.y)} />
        ))}
      </g>
      <g stroke="var(--muted-foreground)" strokeWidth={0.02} opacity={0.7}>
        {[...openings, ...doorLeaves].map((segment, index) => (
          <line key={index} x1={x(segment.a.x)} y1={y(segment.a.y)} x2={x(segment.b.x)} y2={y(segment.b.y)} />
        ))}
      </g>
      {analysis.circuits.map((circuit) =>
        hidden.has(circuit.id) ? null : (
          <g key={circuit.id} stroke={circuitColor(circuit.code)} strokeWidth={0.05} strokeLinecap="round" opacity={0.9}>
            {circuit.segments.map((segment, index) => (
              <line key={index} x1={x(segment.a.x)} y1={y(segment.a.y)} x2={x(segment.b.x)} y2={y(segment.b.y)} />
            ))}
          </g>
        ),
      )}
      {analysis.points.map((point) =>
        point.circuitId && hidden.has(point.circuitId) ? null : point.kind === "panel" ? (
          <rect key={point.id} x={x(point.position.x) - 0.14} y={y(point.position.y) - 0.14} width={0.28} height={0.28} rx={0.04} fill={pointColor(point.kind)} stroke="var(--card)" strokeWidth={0.03} />
        ) : (
          <circle key={point.id} cx={x(point.position.x)} cy={y(point.position.y)} r={0.09} fill={pointColor(point.kind)} stroke="var(--card)" strokeWidth={0.025} />
        ),
      )}
      {/* Un borde del color del fondo alrededor de las letras, para que se lean encima de las líneas. */}
      <g fill="var(--foreground)" fontSize={text} textAnchor="middle" fontWeight={600} stroke="var(--card)" strokeWidth={text * 0.22} strokeLinejoin="round" paintOrder="stroke">
        {analysis.rooms.map((room) => {
          const spot = labelSpot(room);
          return (
            <text key={room.id} x={x(spot.x)} y={y(spot.y) - text * 0.15}>
              {room.name}
              <tspan x={x(spot.x)} dy={text * 1.25} fontWeight={400} fill="var(--muted-foreground)">
                {formatNumber(room.areaM2, 2)} m²
              </tspan>
            </text>
          );
        })}
      </g>
    </svg>
  );
}
