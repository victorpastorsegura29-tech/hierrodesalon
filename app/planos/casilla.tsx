// Casilla de un dato del resumen: título pequeño y la cifra grande.

export function Tile({ label, value, unit, detail }: { label: string; value: string; unit?: string; detail?: string }) {
  return (
    <div className="rounded-control border border-border bg-card px-3 py-3 sm:px-4">
      <p className="label-instrument text-muted-foreground">{label}</p>
      <p className="mt-1 font-mono text-xl font-semibold text-foreground sm:text-2xl">
        {value}
        {unit ? <span className="ml-1 text-sm font-medium text-muted-foreground">{unit}</span> : null}
      </p>
      {detail ? <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{detail}</p> : null}
    </div>
  );
}
