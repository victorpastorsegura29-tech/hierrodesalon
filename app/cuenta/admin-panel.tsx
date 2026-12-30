"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ShieldCheck } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { plans } from "@/config/planes";
import { authErrorMessage } from "@/lib/cuentas/errores";
import { isValidEmail, normalizeEmail } from "@/lib/aviso-pro/datos";
import { cn } from "@/lib/utils";
import { UsagePanel } from "./uso-panel";

const CONTROL =
  "h-11 w-full rounded-control border-[1.5px] border-input bg-card px-3 text-[0.9375rem] font-medium text-foreground focus:border-primary focus:ring-3 focus:ring-accent focus:outline-none";
const LABEL = "mb-1 block text-[0.8125rem] leading-tight font-medium text-muted-foreground";

type Notice = { kind: "error" | "ok"; text: string } | null;

/** Solo sumar documentos: es lo único que se puede dar a quien ya paga una suscripción (0015_regalo_sin_pisar_suscripcion.sql). */
const KEEP_PLAN = "keep";
/** Planes que se pueden regalar (los packs se dan como documentos sueltos). */
const GRANTABLE = [
  ...plans.filter((plan) => plan.id === "free" || plan.id === "pro" || plan.id === "proPlanos").map(({ id, name }) => ({ id: id as string, name })),
  { id: KEEP_PLAN, name: "Dejar el plan como está" },
];

function Message({ notice }: { notice: Notice }) {
  if (!notice) return null;
  return (
    <p
      role={notice.kind === "error" ? "alert" : "status"}
      className={cn(
        "mt-3 rounded-control border px-3 py-2.5 text-sm leading-snug font-medium",
        notice.kind === "error" ? "border-bad/40 bg-bad-soft text-bad-text" : "border-ok/40 bg-ok-soft text-ok-text",
      )}
    >
      {notice.text}
    </p>
  );
}

/**
 * Panel solo para administradores: uso de la web, fallos y copia de seguridad,
 * dar planes y documentos gratis a una cuenta y añadir administradores. Quién es administrador lo decide la base
 * de datos (tabla admins), no este código: si alguien sin permiso lo forzara,
 * las funciones de Supabase le dirían que no.
 */
export function AdminPanel({
  supabase,
  ownEmail,
  onGranted,
}: {
  supabase: SupabaseClient;
  ownEmail: string;
  onGranted: () => void;
}) {
  const ids = { email: useId(), plan: useId(), docs: useId(), admin: useId() };
  const [email, setEmail] = useState(ownEmail);
  const [plan, setPlan] = useState<string>("proPlanos");
  const [documents, setDocuments] = useState("0");
  const [newAdmin, setNewAdmin] = useState("");
  const [admins, setAdmins] = useState<string[]>([]);
  const [grantNotice, setGrantNotice] = useState<Notice>(null);
  const [adminNotice, setAdminNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);
  const [listVersion, setListVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    supabase.rpc("admin_list").then(({ data }) => {
      if (!cancelled && Array.isArray(data)) setAdmins(data.map((row: { email: string }) => row.email));
    });
    return () => {
      cancelled = true;
    };
  }, [supabase, listVersion]);

  async function grant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = normalizeEmail(email);
    const docs = Number(documents);
    if (!isValidEmail(target)) return setGrantNotice({ kind: "error", text: "Escribe un correo válido." });
    if (!Number.isInteger(docs) || docs < 0 || docs > 1000) {
      return setGrantNotice({ kind: "error", text: "Los documentos tienen que ser un número entre 0 y 1000." });
    }
    if (plan === KEEP_PLAN && docs === 0) {
      return setGrantNotice({ kind: "error", text: "Si dejas el plan como está, pon cuántos documentos le das." });
    }
    setBusy(true);
    setGrantNotice(null);
    const { data, error } = await supabase.rpc("admin_grant_plan", { p_email: target, p_plan: plan, p_documents: docs });
    setBusy(false);
    // El motivo de que no se pueda (ya paga una suscripción) lo da la base, en español
    if (error) return setGrantNotice({ kind: "error", text: error.message.includes("suscripción de pago") ? error.message : authErrorMessage(error) });
    if (!data) {
      return setGrantNotice({ kind: "error", text: "No hay ninguna cuenta con ese correo. Tiene que registrarse antes." });
    }
    const planName = GRANTABLE.find((option) => option.id === plan)?.name ?? plan;
    setGrantNotice({
      kind: "ok",
      text:
        plan === KEEP_PLAN
          ? `Hecho: ${target} tiene ${docs === 1 ? "1 documento más" : `${docs} documentos más`}, gratis. Su plan no cambia.`
          : `Hecho: ${target} tiene ahora el plan ${planName}${docs > 0 ? ` y ${docs} documentos más` : ""}, gratis.`,
    });
    if (target === normalizeEmail(ownEmail)) onGranted();
  }

  async function addAdmin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = normalizeEmail(newAdmin);
    if (!isValidEmail(target)) return setAdminNotice({ kind: "error", text: "Escribe un correo válido." });
    setBusy(true);
    setAdminNotice(null);
    const { error } = await supabase.rpc("admin_add", { p_email: target });
    setBusy(false);
    if (error) return setAdminNotice({ kind: "error", text: authErrorMessage(error) });
    setAdminNotice({
      kind: "ok",
      text: `${target} ya es administrador. Tendrá permisos cuando cree su cuenta con ese correo y lo confirme.`,
    });
    setNewAdmin("");
    setListVersion((version) => version + 1);
  }

  return (
    <section className="rounded-card border-2 border-foreground bg-card p-5 sm:p-7">
      <h2 className="flex items-center gap-2 section-title">
        <ShieldCheck aria-hidden className="size-5" />
        Administración
      </h2>
      <p className="mt-2 text-[0.9375rem] leading-relaxed text-muted-foreground">
        Solo lo ves tú porque tu correo es de administrador.
      </p>

      <UsagePanel supabase={supabase} />

      <form onSubmit={grant} className="mt-8 grid gap-4 border-t border-border pt-6" noValidate>
        <div>
          <h3 className="text-xl leading-tight font-bold text-foreground">Dar un plan gratis</h3>
          <p className="mt-1 text-sm text-muted-foreground">Lo que des aquí es gratis y no pasa por Stripe.</p>
        </div>
        <div>
          <label htmlFor={ids.email} className={LABEL}>
            Correo de la cuenta
          </label>
          <input
            id={ids.email}
            type="email"
            inputMode="email"
            autoComplete="off"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className={CONTROL}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={ids.plan} className={LABEL}>
              Plan
            </label>
            <select id={ids.plan} value={plan} onChange={(event) => setPlan(event.target.value)} className={CONTROL}>
              {GRANTABLE.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={ids.docs} className={LABEL}>
              Documentos sueltos que se suman
            </label>
            <input
              id={ids.docs}
              type="number"
              inputMode="numeric"
              min={0}
              max={1000}
              value={documents}
              onChange={(event) => setDocuments(event.target.value)}
              className={CONTROL}
            />
          </div>
        </div>
        <div>
          <button type="submit" disabled={busy} className={buttonVariants({ variant: "primary" })}>
            {plan === KEEP_PLAN ? "Dar los documentos" : "Dar el plan"}
          </button>
          <Message notice={grantNotice} />
        </div>
      </form>

      <form onSubmit={addAdmin} className="mt-8 grid gap-4 border-t border-border pt-6" noValidate>
        <h3 className="text-xl leading-tight font-bold text-foreground">Administradores</h3>
        {admins.length > 0 ? (
          <ul className="grid gap-1 text-[0.9375rem] text-foreground">
            {admins.map((admin) => (
              <li key={admin} className="break-all">
                {admin}
              </li>
            ))}
          </ul>
        ) : null}
        <div>
          <label htmlFor={ids.admin} className={LABEL}>
            Añadir el correo de otro administrador
          </label>
          <input
            id={ids.admin}
            type="email"
            inputMode="email"
            autoComplete="off"
            value={newAdmin}
            onChange={(event) => setNewAdmin(event.target.value)}
            className={CONTROL}
          />
        </div>
        <div>
          <button type="submit" disabled={busy} className={buttonVariants({ variant: "outline" })}>
            Añadir administrador
          </button>
          <Message notice={adminNotice} />
        </div>
      </form>
    </section>
  );
}
