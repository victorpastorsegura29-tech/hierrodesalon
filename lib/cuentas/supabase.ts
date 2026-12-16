// Cliente de Supabase para el navegador. Se carga solo en las páginas de la
// cuenta (import dinámico), para no hacer más pesadas las calculadoras.

import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseConfig } from "@/config/cuentas";

let client: Promise<SupabaseClient> | null = null;

export function getSupabase(): Promise<SupabaseClient> {
  client ??= import("@supabase/supabase-js").then(({ createClient }) =>
    createClient(supabaseConfig.url, supabaseConfig.publishableKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    }),
  );
  return client;
}

/** Perfil del usuario tal como lo guarda la tabla `profiles`. */
export interface Profile {
  id: string;
  email: string;
  plan: "free" | "pro" | "proPlanos";
  document_credits: number;
  plan_status: string | null;
  plan_period_end: string | null;
  stripe_customer_id: string | null;
  created_at: string;
}
