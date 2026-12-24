import { Check, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { featureGroups, plans, type FeatureValue } from "@/config/planes";
import { cn } from "@/lib/utils";

/**
 * Comparativa completa: una fila por opción y una columna por plan, con ✓,
 * ✕ o el límite. Las filas aún sin construir llevan «Próximamente». En el
 * móvil se desplaza en horizontal dentro de su marco y la primera columna se
 * queda fija para no perder qué fila es cuál.
 */
export function PricingComparison({ className }: { className?: string }) {
  return (
    <div
      className={cn("relative overflow-x-auto rounded-card border border-border bg-card", className)}
      tabIndex={0}
      role="region"
      aria-label="Comparativa de planes"
    >
      <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
        <caption className="sr-only">Qué incluye cada plan</caption>
        <thead>
          <tr className="border-b border-border">
            <th scope="col" className="sticky left-0 z-10 bg-card px-4 py-3 sm:px-5">
              <span className="sr-only">Opción</span>
            </th>
            {plans.map((plan) => (
              <th
                key={plan.id}
                scope="col"
                className={cn(
                  "px-3 py-3 text-center align-bottom font-bold text-foreground",
                  plan.highlighted && "bg-muted/60",
                )}
              >
                {plan.name}
              </th>
            ))}
          </tr>
        </thead>
        {featureGroups.map((group) => (
          <tbody key={group.title}>
            <tr>
              <th
                scope="colgroup"
                colSpan={plans.length + 1}
                className="font-display border-b border-border bg-muted/40 px-4 pt-4 pb-2 text-lg leading-tight font-extrabold text-foreground sm:px-5"
              >
                {group.title}
              </th>
            </tr>
            {group.rows.map((row) => (
              <tr key={row.label} className="border-b border-border last:border-b-0">
                <th
                  scope="row"
                  className="sticky left-0 z-10 max-w-[11rem] bg-card px-4 py-3 font-medium text-foreground sm:max-w-none sm:px-5"
                >
                  {row.label}
                  {/* Lo que aún no está hecho no se da por incluido */}
                  {row.upcoming ? <Badge className="mt-1.5 flex w-fit sm:mt-0 sm:ml-2 sm:inline-flex sm:align-middle">Próximamente</Badge> : null}
                </th>
                {plans.map((plan) => (
                  <td key={plan.id} className={cn("px-3 py-3 text-center", plan.highlighted && "bg-muted/60")}>
                    <FeatureMark value={row.values[plan.id]} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

function FeatureMark({ value }: { value: FeatureValue }) {
  if (value === true) {
    return (
      <span className="inline-flex size-6 items-center justify-center text-foreground">
        <Check aria-hidden className="size-5" strokeWidth={3} />
        <span className="sr-only">Incluido</span>
      </span>
    );
  }
  if (value === false) {
    return (
      <span className="inline-flex size-6 items-center justify-center text-muted-foreground">
        <X aria-hidden className="size-4" strokeWidth={2.5} />
        <span className="sr-only">No incluido</span>
      </span>
    );
  }
  return <span className="font-medium text-foreground">{value}</span>;
}
