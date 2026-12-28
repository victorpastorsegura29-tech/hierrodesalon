"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { CreditCard, Eye, EyeOff, LogOut, Trash2 } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { MIN_PASSWORD_LENGTH } from "@/config/cuentas";
import { FREE_MONTHLY_DOCUMENTS, plans } from "@/config/planes";
import { features, owner } from "@/config/sitio";
import { authErrorMessage } from "@/lib/cuentas/errores";
import { getSupabase, type Profile } from "@/lib/cuentas/supabase";
import { notifySessionChange } from "@/lib/cuentas/sesion-local";
import { releaseVersions } from "@/lib/dispositivo/versiones";
import { WITHDRAW_LABEL, WITHDRAW_PATH } from "@/lib/desistir/datos";
import { isValidEmail, normalizeEmail } from "@/lib/aviso-pro/datos";
import { cn } from "@/lib/utils";
import { useAccount } from "@/components/cuentas/use-account";
import { refreshAccount } from "@/lib/cuentas/cuenta";
import { AdminPanel } from "./admin-panel";
import { UpgradeCard } from "./cambiar-plan";
import { BrandCard } from "./marca-card";

const CONTROL =
  "h-11 w-full rounded-control border-[1.5px] border-input bg-card px-3 text-[0.9375rem] font-medium text-foreground transition-[border-color,box-shadow] duration-150 placeholder:font-normal placeholder:text-muted-foreground/60 focus:border-primary focus:ring-3 focus:ring-accent focus:outline-none";
const LABEL = "mb-1 block text-[0.8125rem] leading-tight font-medium text-muted-foreground";
const LINK = "text-sm font-medium text-foreground underline underline-offset-4";

type View = "entrar" | "registro" | "olvido" | "nueva";

/** Mensaje que se enseña encima del formulario. */
type Notice = { kind: "error" | "ok"; text: string } | null;

function NoticeBox({ notice }: { notice: Notice }) {
  const box = useRef<HTMLParagraphElement>(null);
  // Sale encima del formulario: en un móvil pequeño, el botón que se acaba de pulsar puede estar una pantalla más abajo
  // Con llaves: en los Chrome nuevos devuelve una promesa, y React la tomaría por la función de limpieza
  useEffect(() => {
    box.current?.scrollIntoView({ block: "nearest" });
  }, [notice]);
  if (!notice) return null;
  return (
    <p
      ref={box}
      role={notice.kind === "error" ? "alert" : "status"}
      className={cn(
        "rounded-control border px-3 py-2.5 text-sm leading-snug font-medium",
        notice.kind === "error" ? "border-bad/40 bg-bad-soft text-bad-text" : "border-ok/40 bg-ok-soft text-ok-text",
      )}
    >
      {notice.text}
    </p>
  );
}

function EmailField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className={LABEL}>
        Correo
      </label>
      <input
        id={id}
        type="email"
        inputMode="email"
        autoComplete="email"
        required
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="nombre@ejemplo.es"
        className={CONTROL}
      />
    </div>
  );
}

function PasswordField({
  label,
  value,
  onChange,
  autoComplete,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: "current-password" | "new-password";
  hint?: string;
}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          required
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-describedby={hint ? `${id}-hint` : undefined}
          className={cn(CONTROL, "pr-12")}
        />
        <button
          type="button"
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? "Ocultar contraseña" : "Mostrar contraseña"}
          className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted-foreground hover:text-foreground"
        >
          {visible ? <EyeOff aria-hidden className="size-5" /> : <Eye aria-hidden className="size-5" />}
        </button>
      </div>
      {hint ? (
        <p id={`${id}-hint`} className="mt-1 text-xs leading-snug text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function Card({ title, intro, children }: { title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-card border border-border bg-card p-5 sm:p-7">
      <h2 className="section-title">{title}</h2>
      {intro ? <p className="mt-2 text-[0.9375rem] leading-relaxed text-muted-foreground">{intro}</p> : null}
      <div className="mt-5">{children}</div>
    </section>
  );
}

// El correo solo lleva el nombre de la herramienta, nunca archivos ni datos de la obra.
function workDestination() {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  if (params.has("pago")) return null;
  const next = params.get("siguiente");
  switch (next) {
    case "planos":
      return { next, label: "Volver a Planos", hint: "Vuelve a elegir el DXF o PDF en tu dispositivo." };
    case "documentos":
      return { next, label: "Volver al expediente", hint: "Para recuperar el borrador local, usa el mismo navegador y dispositivo donde lo guardaste." };
    case "proyectos":
      return { next, label: "Volver a Mis proyectos", hint: "Abre la obra que quieras continuar en tu cuenta." };
    default:
      return null;
  }
}

/** Dirección a la que vuelve el enlace del correo (la web publicada o la vista previa). */
function returnUrl(): string {
  return `${window.location.origin}/cuenta`;
}

/** Aviso a quien llega desde «Comprar» en Precios sin haber entrado. */
function guestNotice(): Notice {
  if (typeof window === "undefined") return null;
  if (new URLSearchParams(window.location.search).get("siguiente") !== "precios") return null;
  return { kind: "ok", text: "Para comprar un plan o documentos necesitas una cuenta (crearla es gratis). Después vuelve a Precios." };
}

/** Formularios para entrar, registrarse, recuperar la contraseña o poner una nueva. */
function AuthForms({ supabase, view, setView }: { supabase: SupabaseClient; view: View; setView: (view: View) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(guestNotice);
  const [pendingEmail, setPendingEmail] = useState("");
  const destination = workDestination();

  function go(next: View) {
    setPendingEmail("");
    setNotice(null);
    setPassword("");
    setView(next);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);
    const cleanEmail = normalizeEmail(email);
    if (view !== "nueva" && !isValidEmail(cleanEmail)) {
      setNotice({ kind: "error", text: "Ese correo no parece válido. Revísalo." });
      return;
    }
    if ((view === "registro" || view === "nueva") && password.length < MIN_PASSWORD_LENGTH) {
      setNotice({ kind: "error", text: `La contraseña tiene que tener al menos ${MIN_PASSWORD_LENGTH} caracteres.` });
      return;
    }
    if (view === "registro" && !accepted) {
      setNotice({ kind: "error", text: "Marca la casilla para confirmar que has leído la política de privacidad." });
      return;
    }

    setBusy(true);
    try {
      if (view === "entrar") {
        const { error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
        if (error) throw error;
      } else if (view === "registro") {
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: { emailRedirectTo: destination ? `${returnUrl()}?siguiente=${destination.next}` : returnUrl() },
        });
        if (error) throw error;
        // Si el correo ya existía, Supabase no da error (para no revelarlo) pero no crea identidad.
        if (data.user && data.user.identities && data.user.identities.length === 0) {
          setNotice({ kind: "error", text: "Ya hay una cuenta con ese correo. Prueba a entrar o a recuperar la contraseña." });
        } else if (!data.session) {
          setPendingEmail(cleanEmail);
          setEmail(cleanEmail);
          setAccepted(false);
          setPassword("");
        }
      } else if (view === "olvido") {
        const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, { redirectTo: returnUrl() });
        if (error) throw error;
        setNotice({
          kind: "ok",
          text: "Si hay una cuenta con ese correo, te llegará un enlace para poner una contraseña nueva.",
        });
      } else {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        setPassword("");
        setNotice({ kind: "ok", text: "Contraseña cambiada. Ya puedes usarla para entrar." });
        setView("entrar");
      }
    } catch (error) {
      setNotice({ kind: "error", text: authErrorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  if (pendingEmail && view === "registro") {
    return (
      <Card title="Confirma tu correo">
        <div className="grid gap-4 text-[0.9375rem] leading-relaxed">
          <p tabIndex={-1} ref={(node) => node?.focus()}>
            Te hemos enviado un correo a <strong className="break-all">{pendingEmail}</strong>.
            Abre el enlace del mensaje para activar tu cuenta.
          </p>
          <p className="text-muted-foreground">
            Si no lo encuentras, revisa la carpeta de spam. Si lo confirmas en otro dispositivo o navegador,
            vuelve aquí para iniciar sesión.
          </p>
          <button type="button" onClick={() => go("entrar")} className={buttonVariants({ variant: "primary", block: true })}>
            Ya he confirmado el correo · Entrar
          </button>
          <button type="button" onClick={() => go("registro")} className={cn(LINK, "min-h-11")}>
            Corregir el correo
          </button>
        </div>
      </Card>
    );
  }

  const titles: Record<View, { title: string; intro: ReactNode; submit: string }> = {
    entrar: { title: "Entra en tu cuenta", intro: "Con tu correo y tu contraseña.", submit: "Entrar" },
    registro: {
      title: "Crea tu cuenta gratis",
      intro: destination?.next === "planos"
        ? "Te enviaremos un enlace para confirmar tu correo. Después podrás volver a Planos y elegir de nuevo tu DXF o PDF."
        : "Te enviaremos un enlace para confirmar tu correo. Las calculadoras se pueden usar sin cuenta.",
      submit: "Crear cuenta",
    },
    olvido: {
      title: "Recupera tu contraseña",
      intro: "Escribe tu correo y te enviamos un enlace para poner una nueva.",
      submit: "Enviar enlace",
    },
    nueva: { title: "Pon una contraseña nueva", intro: "La usarás a partir de ahora para entrar.", submit: "Guardar contraseña" },
  };
  const copy = titles[view];

  return (
    <Card title={copy.title} intro={copy.intro}>
      {view === "entrar" || view === "registro" ? (
        <div role="tablist" aria-label="Entrar o crear cuenta" className="mb-5 grid grid-cols-2 rounded-control border-[1.5px] border-input bg-card p-[3px]">
          {(["entrar", "registro"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={view === tab}
              disabled={busy}
              onClick={() => go(tab)}
              className={cn(
                "min-h-11 rounded-thumb border-2 text-[0.9375rem] font-medium transition-colors",
                view === tab ? "border-primary bg-primary-soft font-bold text-foreground" : "border-transparent text-foreground hover:bg-muted",
              )}
            >
              {tab === "entrar" ? "Entrar" : "Crear cuenta"}
            </button>
          ))}
        </div>
      ) : null}

      <form onSubmit={handleSubmit} noValidate className="grid gap-4">
        <NoticeBox notice={notice} />
        {view !== "nueva" ? <EmailField value={email} onChange={setEmail} /> : null}
        {view !== "olvido" ? (
          <PasswordField
            label={view === "entrar" ? "Contraseña" : "Contraseña nueva"}
            value={password}
            onChange={setPassword}
            autoComplete={view === "entrar" ? "current-password" : "new-password"}
            hint={view === "entrar" ? undefined : `Al menos ${MIN_PASSWORD_LENGTH} caracteres. Mejor si mezclas letras y números.`}
          />
        ) : null}
        {view === "registro" ? (
          <label className="flex cursor-pointer items-start gap-3 text-[0.9375rem] leading-snug text-foreground">
            <input
              type="checkbox"
              checked={accepted}
              onChange={(event) => setAccepted(event.target.checked)}
              className="mt-0.5 size-5 shrink-0 rounded-[5px] border-[1.5px] border-input accent-primary"
            />
            <span>
              He leído la{" "}
              <Link href="/privacidad#cuentas" className="underline underline-offset-4">
                política de privacidad
              </Link>
              .
            </span>
          </label>
        ) : null}
        <button type="submit" disabled={busy} className={buttonVariants({ variant: "primary", block: true })}>
          {busy ? "Un momento…" : copy.submit}
        </button>
      </form>

      <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2">
        {/* Es el mismo botón en las dos vistas: así, al pulsarlo, no se pierde el foco */}
        {view !== "registro" ? (
          <button type="button" onClick={() => go(view === "entrar" ? "olvido" : "entrar")} className={cn(LINK, "min-h-11")}>
            {view === "entrar" ? "He olvidado mi contraseña" : "Volver a entrar"}
          </button>
        ) : null}
      </div>
    </Card>
  );
}

function planName(planId: Profile["plan"]): string {
  return plans.find((plan) => plan.id === planId)?.name ?? "Gratis";
}

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat("es-ES", { dateStyle: "long" }).format(new Date(iso));
}

/** Pestaña con la que se abre: `?vista=registro` abre «Crear cuenta». */
function initialView(): View {
  return new URLSearchParams(window.location.search).get("vista") === "registro" ? "registro" : "entrar";
}

/** Aviso al volver de «Elegir plan» sin sesión. */
function returnNotice(): Notice {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  if (params.has("pago")) return null;
  if (params.get("siguiente") === "precios") return { kind: "ok", text: "Ya has entrado. Vuelve a Precios para elegir tu plan." };
  return null;
}

/** Panel de quien ya ha entrado: su plan, cambiar contraseña, salir y borrar la cuenta. */
function AccountPanel({ supabase, session, onChangePassword }: { supabase: SupabaseClient; session: Session; onChangePassword: () => void }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [notice, setNotice] = useState<Notice>(returnNotice);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  async function manageBilling() {
    setBusy(true);
    setNotice(null);
    const { openBillingPortal } = await import("@/lib/pagos/cliente");
    const result = await openBillingPortal();
    if (!result.ok) {
      setNotice({ kind: "error", text: result.message });
      setBusy(false);
    }
  }

  const [profileVersion, setProfileVersion] = useState(0);
  const [reading, setReading] = useState(true);
  const [readError, setReadError] = useState(false);
  const returned = features.payments && new URLSearchParams(window.location.search).get("pago") === "ok";
  const overdue = features.payments && profile?.plan_status === "past_due";
  const [isAdmin, setIsAdmin] = useState(false);
  // Lo que permite el plan (logo, proyectos...); se vuelve a preguntar cuando cambia el plan
  const { account } = useAccount();
  useEffect(() => {
    if (profileVersion > 0) void refreshAccount();
  }, [profileVersion]);
  const [usage, setUsage] = useState<{ free_used: number; plans_used: number } | null>(null);

  useEffect(() => {
    if (!features.payments) return;
    let cancelled = false;
    // Lo gastado este mes (supabase/migrations/0004_limites.sql)
    supabase.rpc("my_usage").then(({ data }) => {
      if (!cancelled && data) setUsage(data as { free_used: number; plans_used: number });
    });
    return () => {
      cancelled = true;
    };
  }, [supabase, session.user.id, profileVersion]);

  useEffect(() => {
    let cancelled = false;
    supabase
      .from("profiles")
      .select("id, email, plan, document_credits, plan_status, plan_period_end, stripe_customer_id, created_at")
      .eq("id", session.user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        setReading(false);
        setReadError(Boolean(error || !data));
        setProfile(error ? null : data as Profile | null);
      });
    return () => {
      cancelled = true;
    };
  }, [supabase, session.user.id, profileVersion]);

  useEffect(() => {
    let cancelled = false;
    // La base de datos decide quién es administrador (tabla admins).
    supabase.rpc("is_admin").then(({ data }) => {
      if (!cancelled) setIsAdmin(data === true);
    });
    return () => {
      cancelled = true;
    };
  }, [supabase, session.user.id]);

  // Después de pasar a Pro con planos, el plan llega con el aviso de Stripe: se pregunta unas cuantas veces
  const [waitingPlan, setWaitingPlan] = useState(0);
  const upgraded = profile?.plan === "proPlanos";
  useEffect(() => {
    if (waitingPlan === 0 || upgraded) return;
    const timer = window.setTimeout(() => {
      setProfileVersion((version) => version + 1);
      setWaitingPlan((left) => left - 1);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [waitingPlan, upgraded]);
  const [askedUpgrade, setAskedUpgrade] = useState(false);

  async function signOut() {
    setBusy(true);
    await supabase.auth.signOut();
    setBusy(false);
  }

  /** Hay una suscripción de pago que se va a renovar (no regalada ni ya cancelada). */
  const subscriptionRenews =
    profile !== null &&
    profile.plan !== "free" &&
    profile.stripe_customer_id !== null &&
    ["active", "trialing", "past_due"].includes(profile.plan_status ?? "");

  async function deleteAccount() {
    setBusy(true);
    setNotice(null);
    const { error } = await supabase.rpc("delete_my_account");
    if (error) {
      setNotice({ kind: "error", text: authErrorMessage(error) });
      setBusy(false);
      return;
    }
    // Lo de este dispositivo no se toca: su historial de versiones queda como el de un invitado
    await releaseVersions(session.user.id).catch(() => {});
    // La sesión ya no vale: se borra también del navegador.
    await supabase.auth.signOut({ scope: "local" });
    setBusy(false);
  }

  return (
    <div className="grid gap-6">
      <Card title="Tu cuenta">
        <div className="mb-5 empty:hidden">
          <NoticeBox notice={askedUpgrade && upgraded ? { kind: "ok", text: "Ya tienes Pro con planos. El recibo te llega por correo." } : notice} />
        </div>
        {(returned || readError || overdue) && (
          <div className="mb-5 grid gap-3 rounded-control border border-border bg-muted p-4 text-sm">
            <p role="status">
              {reading ? "Actualizando tu cuenta…" : readError
                ? "No hemos podido consultar tu cuenta. Comprueba la conexión y vuelve a intentarlo."
                : overdue
                  ? "Renovación pendiente de pago. Revisa el método de pago y los recibos de tu suscripción."
                  : "Comprueba tu plan y el saldo de documentos. Si falta la compra, espera unos segundos y actualiza la cuenta."}
            </p>
            {returned && <p>Antes de repetir la compra, comprueba el recibo de Stripe o consulta con soporte.</p>}
            <div className="flex flex-wrap gap-3">
              <button type="button" className={buttonVariants({ variant: "outline" })} disabled={reading || busy}
                onClick={() => { setReading(true); setProfileVersion(version => version + 1); }}>
                Actualizar cuenta
              </button>
              {profile?.stripe_customer_id && !readError && (
                <a href="#gestion-pago" className={cn(LINK, "self-center")}>Ir a mis recibos</a>
              )}
              {owner.contactEmail && <a href={`mailto:${owner.contactEmail}`} className={cn(LINK, "self-center")}>Contactar con soporte</a>}
            </div>
          </div>
        )}
        <dl className="grid gap-4 text-[0.9375rem]">
          <div>
            <dt className={LABEL}>Correo</dt>
            <dd className="font-medium break-all text-foreground">{session.user.email}</dd>
          </div>
          <div>
            <dt className={LABEL}>Plan</dt>
            <dd className="font-medium text-foreground">
              {profile ? planName(profile.plan) : "…"}
              {profile?.plan_status === "regalo" ? " (gratis, dado por un administrador)" : null}
              {profile && profile.plan === "free" ? (
                <>
                  {" · "}
                  <Link href="/precios" className="underline underline-offset-4">
                    Ver planes
                  </Link>
                </>
              ) : null}
            </dd>
          </div>
          {profile && !overdue && profile.plan !== "free" && profile.plan_period_end ? (
            <div>
              <dt className={LABEL}>{profile.plan_status === "cancela_al_final" ? "Se acaba el" : "Próxima renovación"}</dt>
              <dd className="text-foreground">{formatDate(profile.plan_period_end)}</dd>
            </div>
          ) : null}
          {profile && usage && profile.plan === "free" ? (
            <div>
              <dt className={LABEL}>Documentos gratis este mes</dt>
              <dd className="font-medium text-foreground">
                {Math.min(usage.free_used, FREE_MONTHLY_DOCUMENTS)} de {FREE_MONTHLY_DOCUMENTS} usados
              </dd>
            </div>
          ) : null}
          {profile && usage && profile.plan !== "proPlanos" ? (
            <div>
              <dt className={LABEL}>Plano propio</dt>
              <dd className="font-medium text-foreground">{usage.plans_used > 0 ? "Ya has abierto tu plano (lo puedes volver a abrir)" : "Te queda 1 por abrir"}</dd>
            </div>
          ) : null}
          {profile && (returned || profile.document_credits > 0) ? (
            <div>
              <dt className={LABEL}>Documentos sueltos disponibles</dt>
              <dd className="font-medium text-foreground">{profile.document_credits}</dd>
            </div>
          ) : null}
          {account ? (
            <div>
              <dt className={LABEL}>Proyectos guardados</dt>
              <dd className="font-medium text-foreground">
                {account.projectLimit === null ? `${account.projects} (sin límite)` : `${account.projects} de ${account.projectLimit}`}
                {" · "}
                <Link href="/proyectos" className="underline underline-offset-4">
                  Ver mis proyectos
                </Link>
              </dd>
            </div>
          ) : null}
          {profile ? (
            <div>
              <dt className={LABEL}>Cuenta creada</dt>
              <dd className="text-foreground">{formatDate(profile.created_at)}</dd>
            </div>
          ) : null}
        </dl>
        <div className="mt-6 flex flex-wrap gap-3">
          {features.payments && profile?.stripe_customer_id ? (
            <button id="gestion-pago" type="button" onClick={manageBilling} disabled={busy} className={buttonVariants({ variant: "primary" })}>
              <CreditCard aria-hidden className="size-4" />
              Gestionar mi plan y recibos
            </button>
          ) : null}
          <button type="button" onClick={onChangePassword} className={buttonVariants({ variant: "outline" })}>
            Cambiar contraseña
          </button>
          <button type="button" onClick={signOut} disabled={busy} className={buttonVariants({ variant: "outline" })}>
            <LogOut aria-hidden className="size-4" />
            Cerrar sesión
          </button>
        </div>
        {features.payments && profile?.stripe_customer_id ? (
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
            ¿Te echas atrás con una compra?{" "}
            <Link href={WITHDRAW_PATH} className="font-medium text-foreground underline underline-offset-4">
              {WITHDRAW_LABEL}
            </Link>
          </p>
        ) : null}
      </Card>

      {/* Un plan regalado no tiene días pagados que descontar, y con una renovación sin pagar primero se paga */}
      {features.payments && profile?.plan === "pro" && profile.stripe_customer_id && !overdue && profile.plan_status !== "regalo" ? (
        <UpgradeCard
          autoStart={new URLSearchParams(window.location.search).get("cambiar") === "plan"}
          onChanged={() => {
            setAskedUpgrade(true);
            setWaitingPlan(8);
          }}
        />
      ) : null}

      <BrandCard account={account} />

      {isAdmin ? (
        <AdminPanel
          supabase={supabase}
          ownEmail={session.user.email ?? ""}
          onGranted={() => setProfileVersion((version) => version + 1)}
        />
      ) : null}

      <section className="rounded-card border border-border p-5 sm:p-7">
        <h2 className="panel-title">Borrar mi cuenta y mis datos</h2>
        <p className="mt-2 text-[0.9375rem] leading-relaxed text-muted-foreground">
          Se borran de nuestros servidores tu cuenta, tu correo, tu plan y todo lo que tengas guardado en ella (logo, proyectos, presupuestos, actas,
          partes y agenda). No se puede deshacer. Lo que haya en este dispositivo no se toca.
        </p>
        {subscriptionRenews ? (
          // Borrar la cuenta no para la suscripción de Stripe: se seguiría cobrando
          // a alguien que ya no puede entrar a cancelarla. Primero se cancela.
          <div className="mt-4 grid gap-3">
            <p className="text-[0.9375rem] leading-relaxed text-foreground">
              Tienes una suscripción que se renueva sola. Antes de borrar la cuenta, cancélala en «Gestionar mi plan y recibos» para que no se te
              vuelva a cobrar. Después ya podrás borrarla.
            </p>
            {features.payments && profile?.stripe_customer_id ? (
              <button type="button" onClick={manageBilling} disabled={busy} className={cn(buttonVariants({ variant: "outline" }), "justify-self-start")}>
                <CreditCard aria-hidden className="size-4" />
                Gestionar mi plan y recibos
              </button>
            ) : null}
          </div>
        ) : confirmDelete ? (
          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={deleteAccount}
              disabled={busy}
              className={cn(buttonVariants({ variant: "outline" }), "border-bad text-bad-text")}
            >
              <Trash2 aria-hidden className="size-4" />
              {busy ? "Borrando…" : "Sí, borrar para siempre"}
            </button>
            <button type="button" onClick={() => setConfirmDelete(false)} className={buttonVariants({ variant: "outline" })}>
              Cancelar
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirmDelete(true)} className={cn(LINK, "mt-4 text-bad-text")}>
            Quiero borrar mi cuenta
          </button>
        )}
      </section>
    </div>
  );
}

/** Página /cuenta: decide qué enseñar según haya sesión o no. */
export function CuentaApp() {
  const [supabase, setSupabase] = useState<SupabaseClient | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [view, setView] = useState<View>("entrar");

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    let cancelled = false;
    getSupabase()
      .then(async (client) => {
        if (cancelled) return;
        setSupabase(client);
        const { data } = client.auth.onAuthStateChange((event, nextSession) => {
          setSession(nextSession);
          notifySessionChange();
          // El enlace de «He olvidado mi contraseña» llega aquí con este aviso.
          if (event === "PASSWORD_RECOVERY") setView("nueva");
        });
        unsubscribe = () => data.subscription.unsubscribe();
        const { data: current } = await client.auth.getSession();
        if (!cancelled) {
          setSession(current.session);
          // Se lee aquí y no al crear el estado: al llegar con un enlace
          // interno, la dirección nueva aún no está puesta en el primer pintado.
          setView((previous) => (previous === "entrar" ? initialView() : previous));
          setReady(true);
        }
      })
      .catch(() => setLoadError(true));
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  const changePassword = useCallback(() => setView("nueva"), []);
  const destination = ready && session && view !== "nueva" ? workDestination() : null;

  return (
    <>
      <header className="mb-8">
        <h1 className="page-title">
          {session ? "Hola de nuevo" : "Tu cuenta de InstalaCalc"}
        </h1>
      </header>

      {destination && (
        <div className="mb-6 rounded-card border border-border bg-card p-4">
          <p className="mb-3 text-sm">{destination.hint}</p>
          <Link href={`/${destination.next}`} className={buttonVariants({ variant: "primary", block: true })}>
            {destination.label}
          </Link>
        </div>
      )}
      {loadError ? (
        <NoticeBox notice={{ kind: "error", text: "No se ha podido cargar. Comprueba la conexión y recarga la página." }} />
      ) : !ready || !supabase ? (
        <div aria-busy className="h-72 animate-pulse rounded-card border border-border bg-card" />
      ) : session && view !== "nueva" ? (
        <AccountPanel key={session.user.id} supabase={supabase} session={session} onChangePassword={changePassword} />
      ) : (
        <AuthForms supabase={supabase} view={view} setView={setView} />
      )}

      {session && view === "nueva" ? (
        <button type="button" onClick={() => setView("entrar")} className={cn(LINK, "mt-5")}>
          Volver a mi cuenta
        </button>
      ) : null}
    </>
  );
}
