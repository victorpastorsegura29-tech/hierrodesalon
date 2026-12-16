"use client";

import Link from "next/link";
import { useId, useState, type FormEvent } from "react";
import { BellRing, Check } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { CONSENT_TEXT, INTEREST_OPTIONS, isValidEmail, normalizeEmail, type Interest } from "@/lib/aviso-pro/datos";
import { cn } from "@/lib/utils";

const CONTROL =
  "h-11 w-full rounded-control border-[1.5px] border-input bg-card px-3 text-[0.9375rem] font-medium text-foreground transition-[border-color,box-shadow] duration-150 placeholder:font-normal placeholder:text-muted-foreground/60 focus:border-primary focus:ring-3 focus:ring-accent focus:outline-none";
const LABEL = "mb-1 block text-[0.8125rem] leading-tight font-medium text-muted-foreground";

type Status = { kind: "idle" } | { kind: "sending" } | { kind: "done"; action: "alta" | "baja" } | { kind: "error"; message: string };

async function send(payload: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
  try {
    const response = await fetch("/api/avisame", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (response.ok && data.ok) return { ok: true };
    return { ok: false, error: data.error ?? "No se ha podido guardar. Prueba otra vez en un rato." };
  } catch {
    return { ok: false, error: "Sin conexión. Prueba otra vez cuando tengas cobertura." };
  }
}

/**
 * Formulario «Avísame cuando salga Pro». Guarda el correo (con consentimiento
 * expreso) en /api/avisame para avisar una sola vez cuando se pueda pagar.
 */
export function AvisamePro({ className }: { className?: string }) {
  const id = useId();
  const [mode, setMode] = useState<"alta" | "baja">("alta");
  const [email, setEmail] = useState("");
  const [interest, setInterest] = useState<Interest>("pro");
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState("");
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clean = normalizeEmail(email);
    if (!isValidEmail(clean)) {
      setStatus({ kind: "error", message: "Ese correo no parece válido. Revísalo." });
      return;
    }
    if (mode === "alta" && !consent) {
      setStatus({ kind: "error", message: "Marca la casilla para aceptar que guardemos tu correo." });
      return;
    }
    setStatus({ kind: "sending" });
    const result = await send(
      mode === "alta" ? { action: "alta", email: clean, interest, consent, website } : { action: "baja", email: clean, website },
    );
    setStatus(result.ok ? { kind: "done", action: mode } : { kind: "error", message: result.error ?? "Error." });
  }

  function switchMode(next: "alta" | "baja") {
    setMode(next);
    setStatus({ kind: "idle" });
  }

  return (
    <section
      id="avisame"
      aria-labelledby={`${id}-title`}
      className={cn("scroll-mt-24 rounded-card border border-border bg-card p-5 sm:p-8", className)}
    >
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:gap-12">
        <div>
          <p className="label-instrument flex items-center gap-2 text-primary-text">
            <BellRing aria-hidden className="size-4" />
            Planes de pago
          </p>
          <h2 id={`${id}-title`} className="mt-2 text-2xl font-extrabold tracking-[-0.02em] text-balance text-foreground">
            Avísame cuando salga Pro
          </h2>
          <p className="mt-3 max-w-xl text-lg leading-relaxed text-pretty text-muted-foreground">
            Los planes de pago todavía no se pueden contratar. Déjanos tu correo y te escribimos una sola vez el día que se
            abran, con el precio de lanzamiento para los primeros.
          </p>
          <ul className="mt-5 grid gap-2.5 text-[0.9375rem] leading-snug text-foreground">
            {["Un solo correo, el día que se abran los planes", "Nada de publicidad ni boletines", "Te borras cuando quieras, aquí mismo"].map(
              (item) => (
                <li key={item} className="flex items-start gap-2">
                  <Check aria-hidden className="mt-0.5 size-4 shrink-0" strokeWidth={2.5} />
                  {item}
                </li>
              ),
            )}
          </ul>
        </div>

        <div>
          {status.kind === "done" ? (
            <div role="status" className="rounded-card border border-border bg-background p-5">
              <p className="flex items-center gap-2 font-semibold text-foreground">
                <Check aria-hidden className="size-5 text-ok-text" strokeWidth={2.5} />
                {status.action === "alta" ? "¡Apuntado!" : "Borrado"}
              </p>
              <p className="mt-2 text-[0.9375rem] leading-relaxed text-muted-foreground">
                {status.action === "alta"
                  ? "Te avisaremos a ese correo cuando se puedan contratar los planes. Nada más."
                  : "Si ese correo estaba en la lista, ya no está. No te escribiremos."}
              </p>
              <button
                type="button"
                onClick={() => {
                  setEmail("");
                  setConsent(false);
                  switchMode("alta");
                }}
                className="mt-4 text-sm font-medium text-foreground underline underline-offset-4"
              >
                Volver
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="grid gap-4">
              <div>
                <label htmlFor={`${id}-email`} className={LABEL}>
                  Tu correo
                </label>
                <input
                  id={`${id}-email`}
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="nombre@ejemplo.es"
                  className={CONTROL}
                />
              </div>

              {mode === "alta" ? (
                <>
                  <div>
                    <label htmlFor={`${id}-plan`} className={LABEL}>
                      ¿Qué plan te interesa?
                    </label>
                    <select
                      id={`${id}-plan`}
                      value={interest}
                      onChange={(event) => setInterest(event.target.value as Interest)}
                      className={CONTROL}
                    >
                      {INTEREST_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <label className="flex cursor-pointer items-start gap-3 text-[0.9375rem] leading-snug text-foreground">
                    <input
                      type="checkbox"
                      checked={consent}
                      onChange={(event) => setConsent(event.target.checked)}
                      className="mt-0.5 size-5 shrink-0 rounded-[5px] border-[1.5px] border-input accent-primary"
                    />
                    <span>{CONSENT_TEXT}</span>
                  </label>
                </>
              ) : null}

              {/* Campo trampa para robots: las personas no lo ven ni lo rellenan */}
              <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
                <label>
                  No rellenes este campo
                  <input tabIndex={-1} autoComplete="off" value={website} onChange={(event) => setWebsite(event.target.value)} />
                </label>
              </div>

              {status.kind === "error" ? (
                <p role="alert" className="text-sm font-medium text-bad-text">
                  {status.message}
                </p>
              ) : null}

              <button
                type="submit"
                disabled={status.kind === "sending"}
                className={buttonVariants({ variant: mode === "alta" ? "primary" : "outline", block: true })}
              >
                {status.kind === "sending" ? "Enviando…" : mode === "alta" ? "Avísame" : "Borrar mi correo"}
              </button>

              <p className="text-xs leading-relaxed text-muted-foreground">
                Tu correo se guarda en servidores de Cloudflare y solo se usa para este aviso. Puedes borrarlo cuando quieras.
                Más información en la{" "}
                <Link href="/privacidad#lista-de-aviso" className="text-foreground underline underline-offset-4">
                  política de privacidad
                </Link>
                .
              </p>

              <button
                type="button"
                onClick={() => switchMode(mode === "alta" ? "baja" : "alta")}
                className="justify-self-start text-sm font-medium text-foreground underline underline-offset-4"
              >
                {mode === "alta" ? "¿Ya estás apuntado y quieres borrarte?" : "Quiero apuntarme"}
              </button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
