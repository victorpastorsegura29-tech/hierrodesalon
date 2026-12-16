/**
 * Aro del punto elegido en las plantas 2D: flúor con un canto de tinta por
 * fuera, para que se vea sobre el papel y sobre el fondo oscuro (el flúor solo
 * sobre papel apenas contrasta). El grosor no cambia con el zoom.
 */
export function SelectionRing({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <g pointerEvents="none" data-seleccion="">
      <circle cx={x} cy={y} r={r} fill="none" stroke="var(--accent-foreground)" strokeWidth={5.5} vectorEffect="non-scaling-stroke" />
      <circle cx={x} cy={y} r={r} fill="none" stroke="var(--accent)" strokeWidth={2.5} vectorEffect="non-scaling-stroke" />
    </g>
  );
}
