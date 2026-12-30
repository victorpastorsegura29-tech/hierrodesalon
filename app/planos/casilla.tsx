import { cn } from "@/lib/utils";

export function Tile({ label, value, unit, detail, className }: { label: string; value: string; unit?: string; detail?: string; className?: string }) {
  return (
    <div className={cn("rounded-control border border-border bg-card px-3 py-3 max-sm:px-2 max-sm:py-2 sm:px-4", className)}>
      <p className="label-instrument text-muted-foreground max-sm:font-sans max-sm:text-xs max-sm:leading-tight max-sm:tracking-normal max-sm:normal-case in-data-obra:max-[24rem]:text-[0.6875rem] in-data-obra:max-[24rem]:tracking-tight">{label}</p>
      <p className="mt-1 font-mono text-xl font-semibold text-foreground max-sm:text-base sm:text-2xl">
        {value}
        {unit ? <span className="ml-1 text-sm font-medium text-muted-foreground">{unit}</span> : null}
      </p>
      {detail ? <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{detail}</p> : null}
    </div>
  );
}
