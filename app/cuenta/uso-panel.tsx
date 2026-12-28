"use client";

import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { calculatorPath, calculators } from "@/lib/calculadoras";
import { formatCompact } from "@/lib/formato";
import { isOptedOut, setOptOut } from "@/lib/medida/cliente";
import { BACKUP_STALE_HOURS, summarizeUsage, type AdminStats } from "@/lib/medida/resumen";
import { cn } from "@/lib/utils";

const PERIODS = [7, 30, 90] as const;

const PAGE_NAMES: ReadonlyMap<string, string> = new Map([
  ["/", "Portada"],
  ["/planos", "Planos"],
  ["/planos/dibujar", "Dibujar un plano"],
  ["/cuadro", "Cuadro eléctrico"],
  ["/documentos", "Memorias"],
  ["/presupuesto", "Presupuestos"],
  ["/partes", "Partes de trabajo"],
  ["/acta-pruebas", "Acta de pruebas"],
  ["/agenda", "Agenda"],
  ["/precios", "Precios"],
  ["/calculadoras", "Calculadoras"],
  ...calculators.map((entry) => [calculatorPath(entry), entry.name] as const),
]);

const pageName = (path: string): string => PAGE_NAMES.get(path) ?? path;

const when = (iso: string): string =>
  new Date(iso).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" });

function Figure({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col-reverse justify-end">
      <dt className="text-sm leading-snug text-muted-foreground">{label}</dt>
      <dd className="font-display text-3xl leading-none font-extrabold text-foreground tabular-nums">{formatCompact(value, 0)}</dd>
    </div>
  );
}

/** Lo que se usa, lo que falla y la última copia de seguridad (supabase/migrations/0014_copias.sql). */
export function UsagePanel({ supabase }: { supabase: SupabaseClient }) {
  const [days, setDays] = useState<number>(30);
  const [answer, setAnswer] = useState<{ days: number; stats: AdminStats | null } | null>(null);
  /** La hora a la que se han pedido los datos, para saber si la copia es de hace mucho. */
  const [askedAt, setAskedAt] = useState(0);

  // Las visitas de quien lleva la web no son de clientes
  useEffect(() => {
    if (!isOptedOut()) setOptOut(true);
  }, []);

  useEffect(() => {
    let cancelled = false;
    supabase.rpc("admin_stats", { p_days: days }).then(({ data, error }) => {
      if (cancelled) return;
      setAskedAt(Date.now());
      setAnswer({ days, stats: error || !data ? null : (data as AdminStats) });
    });
    return () => {
      cancelled = true;
    };
  }, [supabase, days]);

  const stats = answer?.stats ?? null;
  const usage = stats ? summarizeUsage(stats.usage) : null;
  const backupStale = stats ? stats.backup === null || askedAt - Date.parse(stats.backup.created_at) > BACKUP_STALE_HOURS * 3_600_000 : false;

  return (
    <div className="mt-6" aria-busy={answer?.days !== days}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-xl leading-tight font-bold text-foreground">Uso de la web</h3>
        <div role="group" aria-label="Periodo" className="flex gap-1">
          {PERIODS.map((period) => (
            <button
              key={period}
              type="button"
              aria-pressed={days === period}
              onClick={() => setDays(period)}
              className={cn(
                "h-11 rounded-control border-[1.5px] px-3 text-sm font-semibold",
                days === period ? "border-foreground bg-foreground text-background" : "border-input bg-card text-foreground",
              )}
            >
              {period} días
            </button>
          ))}
        </div>
      </div>

      {answer === null ? <p className="mt-3 text-[0.9375rem] text-muted-foreground">Cargando…</p> : null}
      {answer !== null && !stats ? (
        <p role="alert" className="mt-3 text-[0.9375rem] font-medium text-bad-text">
          No se han podido leer los datos de uso.
        </p>
      ) : null}

      {stats && usage ? (
        <>
          <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4">
            <Figure label="páginas abiertas" value={usage.totals.ver} />
            <Figure label="herramientas usadas" value={usage.totals.usar} />
            <Figure label="descargas y envíos" value={usage.totals.descargar} />
            <Figure label="veces que ha frenado el límite" value={usage.totals.limite} />
            <Figure label="cuentas nuevas" value={stats.accounts} />
            <Figure label="pagos empezados" value={usage.totals.pagar} />
            <Figure label="compras de documentos" value={stats.packs} />
            <Figure label="suscripciones ahora" value={stats.subscribers} />
          </dl>

          {usage.pages.length > 0 ? (
            <div className="mt-6 overflow-x-auto">
              <table className="w-full text-left text-[0.9375rem]">
                <caption className="sr-only">Páginas más abiertas en los últimos {stats.days} días</caption>
                <thead>
                  <tr className="border-b border-border text-[0.8125rem] text-muted-foreground">
                    <th scope="col" className="py-2 pr-3 font-medium">Página</th>
                    <th scope="col" className="px-2 py-2 text-right font-medium">Abierta</th>
                    <th scope="col" className="px-2 py-2 text-right font-medium">Usada</th>
                    <th scope="col" className="py-2 pl-2 text-right font-medium">Descargas</th>
                  </tr>
                </thead>
                <tbody>
                  {usage.pages.slice(0, 12).map((page) => (
                    <tr key={page.path} className="border-b border-border last:border-0">
                      <th scope="row" className="py-2 pr-3 font-medium break-words text-foreground">{pageName(page.path)}</th>
                      <td className="px-2 py-2 text-right tabular-nums">{formatCompact(page.ver, 0)}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{formatCompact(page.usar, 0)}</td>
                      <td className="py-2 pl-2 text-right tabular-nums">{formatCompact(page.descargar, 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mt-4 text-[0.9375rem] text-muted-foreground">Aún no hay visitas apuntadas en este periodo.</p>
          )}
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            Son sumas por día, sin saber de quién. No cuentan los robots, quien ha pedido no contar ni los dispositivos donde has abierto este panel.
          </p>

          <h3 className="mt-8 border-t border-border pt-6 text-xl leading-tight font-bold text-foreground">Fallos</h3>
          {stats.errors.length === 0 ? (
            <p className="mt-2 text-[0.9375rem] text-muted-foreground">Ninguno en este periodo.</p>
          ) : (
            <ul className="mt-2 grid gap-3">
              {stats.errors.map((error) => (
                <li key={error.fingerprint} className="rounded-control border border-border p-3 text-sm leading-snug">
                  <p className="font-semibold text-foreground">
                    {pageName(error.path)}: {error.kind === "carga" ? "no se pudo descargar una parte (cobertura o web recién actualizada)" : "fallo del programa"}
                  </p>
                  <p className="mt-1 font-mono text-xs break-words text-foreground">
                    {error.name}
                    {error.message ? `: ${error.message}` : ""}
                  </p>
                  <p className="mt-1 text-muted-foreground">
                    {error.hits === 1 ? "1 vez" : `${formatCompact(error.hits, 0)} veces`}, la última el {when(error.last_seen)}
                    {error.browser ? `, con ${error.browser}` : ""}
                    {error.place ? ` (${error.place})` : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}

          <h3 className="mt-8 border-t border-border pt-6 text-xl leading-tight font-bold text-foreground">Copia de seguridad</h3>
          <p role={backupStale ? "alert" : undefined} className={cn("mt-2 text-[0.9375rem]", backupStale ? "font-medium text-bad-text" : "text-muted-foreground")}>
            {stats.backup === null
              ? "Todavía no hay ninguna copia guardada."
              : `La última es del ${when(stats.backup.created_at)} y ocupa ${formatCompact(stats.backup.bytes / 1024, 0)} KB.${backupStale ? " Debería haber una cada noche: revisa la tarea." : ""}`}
          </p>
          {stats.unsent_withdrawals ? (
            <p role="alert" className="mt-4 text-[0.9375rem] font-medium text-bad-text">
              {stats.unsent_withdrawals === 1 ? "Hay 1 desistimiento" : `Hay ${stats.unsent_withdrawals} desistimientos`} sin confirmar por correo al cliente. Míralo en Supabase, tabla «withdrawals»: el plazo para devolver el dinero es de 14 días.
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
