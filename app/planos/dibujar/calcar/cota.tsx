import type { Vec } from "@/lib/planos/dibujo/geometria";

const INK = "#0e1110";

/** Una medida sobre la imagen, como una cota: la línea, sus topes y lo que mide. */
export function Ruling({ from, to, label, dashed = false }: { from: Vec; to: Vec; label: string; dashed?: boolean }) {
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const u = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
  const ends = [from, to].map((p) => `M${p.x - u.y * 11} ${p.y + u.x * 11}L${p.x + u.y * 11} ${p.y - u.x * 11}`).join("");
  // La línea no tapa los extremos, que es donde hay que mirar.
  const gap = Math.min(12, length / 3);
  const line = `M${from.x + u.x * gap} ${from.y + u.y * gap}L${to.x - u.x * gap} ${to.y - u.y * gap}`;
  // El número de la segunda, más cerca de un extremo: si las dos se cruzan, no se tapan.
  const share = dashed ? 0.28 : 0.5;
  const wide = 18 + label.length * 8.2;
  // Si no cabe entre los dos extremos, al lado: hacia arriba o hacia la derecha.
  const flat = Math.abs(u.x) >= Math.abs(u.y);
  const beside = length * Math.min(share, 1 - share) * 2 < (flat ? wide : 26) + 56 ? 38 : 0;
  const middle = { x: from.x + (to.x - from.x) * share + (flat ? 0 : beside && beside + wide / 2 - 18), y: from.y + (to.y - from.y) * share - (flat ? beside : 0) };
  return (
    <g>
      <path d={line + ends} stroke="#fff" strokeWidth={5} strokeLinecap="round" fill="none" />
      <path d={line} stroke={INK} strokeWidth={2} strokeDasharray={dashed ? "7 5" : undefined} fill="none" />
      <path d={ends} stroke={INK} strokeWidth={2} strokeLinecap="round" fill="none" />
      <rect x={middle.x - wide / 2} y={middle.y - 13} width={wide} height={26} rx={5} fill={INK} stroke="#fff" strokeWidth={1.5} />
      <text x={middle.x} y={middle.y} dy="0.35em" textAnchor="middle" fill="#fff" fontSize={13.5} fontWeight={600} className="font-mono">
        {label}
      </text>
    </g>
  );
}
