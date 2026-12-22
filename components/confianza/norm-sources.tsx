import { ExternalLink } from "lucide-react";
import { normSources } from "@/lib/normativa/fuentes";
import { cn } from "@/lib/utils";

/**
 * «Leer en el BOE»: enlaces al texto oficial de las normas de la etiqueta,
 * para que el instalador compruebe cada valor en la fuente. Va aparte de
 * NormTag porque NormTag se usa también dentro de tarjetas que ya son enlaces.
 */
export function NormSources({ norm, className }: { norm: string; className?: string }) {
  const sources = normSources(norm);
  if (sources.length === 0) return null;
  return (
    <p className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground", className)}>
      <span>Leer en el BOE:</span>
      {sources.map((source) => (
        <a
          key={source.href}
          href={source.href}
          target="_blank"
          rel="noopener"
          className="inline-flex min-h-8 items-center gap-1 text-foreground underline decoration-foreground/30 underline-offset-4 hover:decoration-foreground"
        >
          {source.label}
          <ExternalLink aria-hidden className="size-3.5 text-muted-foreground" />
          <span className="sr-only"> (se abre en otra pestaña)</span>
        </a>
      ))}
    </p>
  );
}
