"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { CircleCheck, Download, Mail } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { SESSION_CHANGE_EVENT, storedUser } from "@/lib/cuentas/sesion-local";
import {
  CONFIRM_LABEL,
  CONTRACTS,
  declarationMailto,
  declarationRows,
  declarationSentence,
  declarationText,
  madridDay,
  MAX_NAME_LENGTH,
  parseDeclaration,
  reference,
  submittedText,
  type Declaration,
  type DeclarationField,
} from "@/lib/desistir/datos";
import { cn } from "@/lib/utils";

const CONTROL =
  "h-12 w-full rounded-control border-[1.5px] border-input bg-card px-3 text-base font-medium text-foreground transition-[border-color,box-shadow] duration-150 placeholder:font-normal placeholder:text-muted-foreground/60 focus:border-primary focus:ring-3 focus:ring-accent focus:outline-none aria-invalid:border-bad";
const LABEL = "mb-1 block text-sm leading-tight font-medium text-foreground";
const LINK = "min-h-11 text-left text-sm font-medium text-foreground underline underline-offset-4";
const CARD = "rounded-card border border-border bg-card p-5 sm:p-7";

/** Correo de quien ha entrado en este navegador (vacío si nadie). */
function useStoredEmail(): string {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener(SESSION_CHANGE_EVENT, onChange);
      return () => window.removeEventListener(SESSION_CHANGE_EVENT, onChange);
    },
    () => storedUser()?.email ?? "",
    () => "",
  );
}

type Failure = "red" | "muchos" | "servidor";
type Step =
  | { name: "datos" }
  /** `id` acompaña a la declaración: si se repite el envío, no se apunta dos veces. */
  | { name: "confirmar"; id: string; declaration: Declaration }
  | { name: "hecho"; id: string; declaration: Declaration; submittedAt: string; receiptSent: boolean };

const FAILURES: Record<Failure, string> = {
  red: "No hay conexión y tu desistimiento aún no se ha presentado. Vuelve a pulsar cuando tengas cobertura, o mándalo por correo.",
  muchos: "Se han presentado demasiados desistimientos seguidos y este no ha entrado. Mándalo por correo: vale igual.",
  servidor: "Ha fallado algo nuestro y tu desistimiento aún no se ha presentado. Vuelve a intentarlo o mándalo por correo: vale igual.",
};

function DeclarationRows({ declaration }: { declaration: Declaration }) {
  return (
    <dl className="mt-5 grid gap-3 border-t border-border pt-5 text-[0.9375rem]">
      {declarationRows(declaration).map((row) => (
        <div key={row.label}>
          <dt className="text-sm text-muted-foreground">{row.label}</dt>
          <dd className="font-medium wrap-anywhere text-foreground">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Desistir de una compra: los datos, «Confirmar desistimiento» y el justificante. */
export function WithdrawalForm() {
  const id = useId();
  const storedEmail = useStoredEmail();
  const [name, setName] = useState("");
  const [contract, setContract] = useState("");
  const [purchasedOn, setPurchasedOn] = useState("");
  const [typedEmail, setTypedEmail] = useState<string | null>(null);
  const [otherEmail, setOtherEmail] = useState<string | null>(null);
  const [error, setError] = useState<{ field: DeclarationField; text: string } | null>(null);
  const [step, setStep] = useState<Step>({ name: "datos" });
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const firstStep = useRef(true);

  const accountEmail = typedEmail ?? storedEmail;

  // Al cambiar de paso, el foco va al título: quien usa lector de pantalla se entera.
  useEffect(() => {
    if (firstStep.current) {
      firstStep.current = false;
      return;
    }
    heading.current?.focus();
  }, [step.name]);

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = parseDeclaration({ name, contract, purchasedOn, accountEmail, receiptEmail: otherEmail ?? "" });
    if (!result.ok) {
      setError({ field: result.field, text: result.error });
      form.current?.querySelector<HTMLElement>(`[name="${result.field}"]`)?.focus();
      return;
    }
    setError(null);
    setFailure(null);
    setStep({ name: "confirmar", id: crypto.randomUUID(), declaration: result.value });
  }

  async function confirm() {
    if (step.name !== "confirmar") return;
    setBusy(true);
    setFailure(null);
    try {
      const response = await fetch("/api/desistir", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: step.id, ...step.declaration }),
      });
      const result = (await response.json().catch(() => null)) as { ok?: boolean; submittedAt?: string; receiptSent?: boolean } | null;
      if (response.ok && result?.ok && typeof result.submittedAt === "string") {
        setStep({ name: "hecho", id: step.id, declaration: step.declaration, submittedAt: result.submittedAt, receiptSent: result.receiptSent === true });
      } else {
        setFailure(response.status === 429 ? "muchos" : "servidor");
      }
    } catch {
      setFailure("red");
    } finally {
      setBusy(false);
    }
  }

  if (step.name === "hecho") {
    const copy = `data:text/plain;charset=utf-8,${encodeURIComponent(`\uFEFF${declarationText(step.declaration, step)}`)}`;
    return (
      <section className={CARD}>
        <h2 ref={heading} tabIndex={-1} className="flex items-center gap-2 text-xl font-extrabold tracking-[-0.02em] text-foreground outline-none">
          <CircleCheck aria-hidden className="size-6 shrink-0 text-ok-text" />
          Desistimiento presentado
        </h2>
        <p className="mt-3 text-base leading-relaxed text-foreground">El {submittedText(step.submittedAt)}.</p>
        <p className="mt-1 text-base text-muted-foreground">Referencia {reference(step.id)}</p>
        <p className="mt-4 text-base leading-relaxed text-muted-foreground">
          {step.receiptSent ? (
            <>
              Te hemos enviado el justificante a <strong className="font-semibold break-all text-foreground">{step.declaration.receiptEmail}</strong>. Si no lo ves,
              mira en la carpeta de spam. No tienes que hacer nada más.
            </>
          ) : (
            <>
              Ya consta, pero el justificante aún no ha salido hacia{" "}
              <strong className="font-semibold break-all text-foreground">{step.declaration.receiptEmail}</strong>. Lo volvemos a intentar solos. Mientras tanto,
              descarga una copia.
            </>
          )}
        </p>
        <a href={copy} download={`desistimiento-${reference(step.id)}.txt`} className={cn(buttonVariants({ variant: "outline" }), "mt-5")}>
          <Download aria-hidden />
          Descargar una copia
        </a>
        <DeclarationRows declaration={step.declaration} />
      </section>
    );
  }

  if (step.name === "confirmar") {
    return (
      <section className={CARD}>
        <h2 ref={heading} tabIndex={-1} className="text-xl font-extrabold tracking-[-0.02em] text-foreground outline-none">
          Revisa y confirma
        </h2>
        <p className="mt-3 text-base leading-relaxed text-foreground">{declarationSentence(step.declaration)}</p>
        <DeclarationRows declaration={step.declaration} />
        {failure ? (
          <div role="alert" className="mt-5 rounded-control border border-bad/40 bg-bad-soft px-3 py-2.5 text-sm leading-snug font-medium text-bad-text">
            <p>{FAILURES[failure]}</p>
            <a href={declarationMailto(step.declaration)} className="mt-2 inline-flex min-h-11 items-center gap-2 underline underline-offset-4">
              <Mail aria-hidden className="size-4" />
              Mandarlo por correo
            </a>
          </div>
        ) : null}
        <div className="mt-6 grid gap-3">
          <Button onClick={confirm} loading={busy} size="lg" block>
            {CONFIRM_LABEL}
          </Button>
          <Button onClick={() => setStep({ name: "datos" })} disabled={busy} variant="outline" block>
            Corregir los datos
          </Button>
        </div>
      </section>
    );
  }

  const invalid = (field: DeclarationField) => (error?.field === field ? { "aria-invalid": true, "aria-describedby": `${id}-error` } : {});
  const message = (field: DeclarationField) =>
    error?.field === field ? (
      <p id={`${id}-error`} role="alert" className="mt-1.5 text-sm font-medium text-bad-text">
        {error.text}
      </p>
    ) : null;

  return (
    <form ref={form} onSubmit={review} noValidate className={cn(CARD, "grid gap-5")}>
      <h2 ref={heading} tabIndex={-1} className="text-xl font-extrabold tracking-[-0.02em] text-foreground outline-none">
        Tu compra
      </h2>

      <fieldset>
        <legend className={LABEL}>¿Qué compraste?</legend>
        <div className="mt-1 grid gap-2">
          {CONTRACTS.map((option) => (
            <label
              key={option.value}
              className="flex min-h-12 cursor-pointer items-center gap-3 rounded-control border-[1.5px] border-input px-3 text-[0.9375rem] font-medium text-foreground has-checked:border-primary has-checked:bg-muted has-focus-visible:ring-3 has-focus-visible:ring-accent"
            >
              <input
                type="radio"
                name="contract"
                value={option.value}
                checked={contract === option.value}
                onChange={() => setContract(option.value)}
                {...invalid("contract")}
                className="size-5 shrink-0 accent-primary"
              />
              {option.label}
            </label>
          ))}
        </div>
        {message("contract")}
      </fieldset>

      <div>
        <label htmlFor={`${id}-date`} className={LABEL}>
          Fecha de la compra <span className="font-normal text-muted-foreground">(si la recuerdas)</span>
        </label>
        <input
          id={`${id}-date`}
          name="purchasedOn"
          type="date"
          max={madridDay(new Date())}
          suppressHydrationWarning
          value={purchasedOn}
          onChange={(event) => setPurchasedOn(event.target.value)}
          {...invalid("purchasedOn")}
          className={CONTROL}
        />
        {message("purchasedOn")}
      </div>

      <div>
        <label htmlFor={`${id}-name`} className={LABEL}>
          Nombre y apellidos
        </label>
        <input
          id={`${id}-name`}
          name="name"
          autoComplete="name"
          maxLength={MAX_NAME_LENGTH}
          value={name}
          onChange={(event) => setName(event.target.value)}
          {...invalid("name")}
          className={CONTROL}
        />
        {message("name")}
      </div>

      <div>
        <label htmlFor={`${id}-email`} className={LABEL}>
          Correo de la cuenta con la que compraste
        </label>
        <input
          id={`${id}-email`}
          name="accountEmail"
          type="email"
          inputMode="email"
          autoComplete="email"
          value={accountEmail}
          onChange={(event) => setTypedEmail(event.target.value)}
          {...invalid("accountEmail")}
          className={CONTROL}
        />
        {message("accountEmail")}
        {otherEmail === null ? (
          <>
            <p className="mt-1.5 text-sm leading-snug text-muted-foreground">Ahí te mandamos el justificante.</p>
            <button type="button" onClick={() => setOtherEmail("")} className={LINK}>
              Prefiero recibirlo en otro correo
            </button>
          </>
        ) : null}
      </div>

      {otherEmail !== null ? (
        <div>
          <label htmlFor={`${id}-receipt`} className={LABEL}>
            Correo para el justificante
          </label>
          <input
            id={`${id}-receipt`}
            name="receiptEmail"
            type="email"
            inputMode="email"
            autoComplete="off"
            autoFocus
            value={otherEmail}
            onChange={(event) => setOtherEmail(event.target.value)}
            {...invalid("receiptEmail")}
            className={CONTROL}
          />
          {message("receiptEmail")}
          <button type="button" onClick={() => setOtherEmail(null)} className={LINK}>
            Usar el correo de la cuenta
          </button>
        </div>
      ) : null}

      <Button type="submit" size="lg" block>
        Continuar
      </Button>
      <p className="text-sm leading-snug text-muted-foreground">
        En el paso siguiente lo revisas y lo confirmas. Qué hacemos con estos datos:{" "}
        <a href="/privacidad#desistimiento" className="underline underline-offset-4">
          Privacidad
        </a>
        .
      </p>
    </form>
  );
}
