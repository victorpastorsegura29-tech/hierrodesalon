// Lo que contesta `admin_stats` (supabase/migrations/0016_desistimientos_sin_enviar.sql) y cómo se
// resume para el panel del titular.

import { USAGE_EVENTS, type UsageEvent } from "./datos";

export interface AdminStats {
  days: number;
  from: string;
  usage: { event: UsageEvent; path: string; hits: number }[];
  accounts: number;
  packs: number;
  subscribers: number;
  errors: { fingerprint: string; kind: "carga" | "fallo"; name: string; message: string; path: string; place: string; build: string; browser: string; hits: number; first_seen: string; last_seen: string }[];
  backup: { day: string; bytes: number; created_at: string } | null;
  /** Desistimientos cuyo correo no ha salido en un día. Falta si no se ha ejecutado 0016. */
  unsent_withdrawals?: number;
}

/** Hay una copia cada 24 horas: con más de esto, alguna no se ha hecho. */
export const BACKUP_STALE_HOURS = 48;

export type PageUsage = { path: string } & Record<UsageEvent, number>;

const NONE: Record<UsageEvent, number> = { ver: 0, usar: 0, descargar: 0, limite: 0, pagar: 0 };

/** Totales y una fila por página, de la más abierta a la menos. */
export function summarizeUsage(rows: AdminStats["usage"]): { totals: Record<UsageEvent, number>; pages: PageUsage[] } {
  const totals = { ...NONE };
  const pages = new Map<string, PageUsage>();
  for (const { event, path, hits } of rows) {
    if (!USAGE_EVENTS.includes(event)) continue;
    totals[event] += hits;
    const page = pages.get(path) ?? { path, ...NONE };
    page[event] += hits;
    pages.set(path, page);
  }
  return { totals, pages: [...pages.values()].sort((a, b) => b.ver - a.ver || b.usar - a.usar || a.path.localeCompare(b.path)) };
}
