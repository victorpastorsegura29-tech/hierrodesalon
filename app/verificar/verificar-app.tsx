"use client";

import Link from "next/link";
import { Suspense, useEffect, useId, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { RotateCcw, Search } from "lucide-react";
import { Notice } from "@/components/calculadora/notice";
import { statusMeta } from "@/components/calculadora/status";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { calculatorPath, calculators } from "@/lib/calculadoras";
import { lookupReport, type LookupResult } from "@/lib/informes/cliente";
import { STATUS_TEXT, summaryConclusion } from "@/lib/informes/informe";
import { formatReportCode, normalizeReportCode, VERIFY_PATH, type VerifiedReport } from "@/lib/informes/verificacion";
import { cn } from "@/lib/utils";

const CONTROL =
  "h-12 w-full rounded-control border-[1.5px] border-input bg-card px-3 font-mono text-base tracking-wider text-foreground uppercase transition-[border-color,box-shadow] duration-150 placeholder:font-sans placeholder:tracking-normal placeholder:normal-case placeholder:text-muted-foreground/60 focus:border-primary focus:ring-3 focus:ring-accent focus:outline-none";

const DATE_TIME = new Intl.DateTimeFormat("es-ES", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Madrid" });

function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : DATE_TIME.format(date);
}

/** Lee el código de la dirección (?c=...). Al generar la página no hay dirección. */
export function VerificarApp() {
  return (
    <Suspense fallback={<Checker param="" />}>
      <FromAddress />
    </Suspense>
  );
}

function FromAddress() {
  const param = useSearchParams().get("c") ?? "";
  return <Checker param={param} />;
}

function Checker({ param }: { param: string }) {
  const inputId = useId();
  const errorId = useId();
  const code = param ? normalizeReportCode(param) : null;
  const [text, setText] = useState(code ? formatReportCode(code) : param);
  const [formError, setFormError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [outcome, setOutcome] = useState<{ key: string; result: LookupResult } | null>(null);
  const key = code ? `${code}#${attempt}` : "";
  // Un código nuevo en la dirección vuelve a empezar. Sin montar otra vez el formulario: se perdería el foco al pulsar Intro
  const [shownParam, setShownParam] = useState(param);
  if (shownParam !== param) {
    setShownParam(param);
    setText(code ? formatReportCode(code) : param);
    setFormError(null);
    setAttempt(0);
  }

  useEffect(() => {
    if (!code) return;
    let cancelled = false;
    const current = `${code}#${attempt}`;
    void lookupReport(code).then((result) => {
      if (!cancelled) setOutcome({ key: current, result });
    });
    return () => {
      cancelled = true;
    };
  }, [code, attempt]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next = normalizeReportCode(text);
    if (!next) {
      setFormError("El código tiene 10 letras y números, como K7Q2M-9XA3B. Está en el pie de cada página del informe.");
      return;
    }
    setFormError(null);
    if (next === code) {
      setAttempt((value) => value + 1);
      return;
    }
    // La dirección lleva el código: se puede compartir o volver a abrir
    window.history.replaceState(null, "", `${VERIFY_PATH}?c=${next}`);
  };

  const loading = code !== null && outcome?.key !== key;
  const result = code !== null && outcome?.key === key ? outcome.result : null;

  return (
    <div className="mt-8 grid gap-6">
      <form onSubmit={submit} noValidate className="grid gap-2">
        <label htmlFor={inputId} className="text-[0.8125rem] leading-tight font-medium text-muted-foreground">
          Código de verificación
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id={inputId}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setFormError(null);
            }}
            placeholder="Por ejemplo, K7Q2M-9XA3B"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={24}
            aria-invalid={formError ? true : undefined}
            aria-describedby={formError ? errorId : undefined}
            className={CONTROL}
          />
          <Button type="submit" loading={loading} className="sm:w-44">
            <Search aria-hidden />
            Comprobar
          </Button>
        </div>
        {formError ? (
          <p id={errorId} role="alert" className="text-sm font-medium text-bad-text">
            {formError}
          </p>
        ) : null}
      </form>

      {/* Un lector de pantalla lee lo que aparece aquí; del informe encontrado, que es largo, solo la conclusión */}
      <div role="status" className={cn((!param || code) && (!result || result.ok) && "sr-only")}>
        {param && !code ? (
          <Notice tone="warn" title="Ese código no es válido">
            Un código de verificación tiene 10 letras y números. Revisa que el enlace o el QR estén completos.
          </Notice>
        ) : null}
        {result && !result.ok ? <LookupProblem reason={result.reason} onRetry={() => setAttempt((value) => value + 1)} /> : null}
        {result?.ok ? `Informe encontrado. ${summaryConclusion(result.report.summary)}` : null}
      </div>
      {result?.ok ? <ReportView report={result.report} /> : null}

      <Notice title="Qué comprueba esta página">
        Que los datos y el resultado del PDF coinciden con los que se registraron al descargarlo. No comprueba la
        instalación ni quién la hizo: el nombre de la empresa lo escribe quien descarga el informe. Para comprobar el
        cálculo, repítelo con los mismos datos. No se guardan el cliente, la dirección de la obra ni las observaciones.
      </Notice>
    </div>
  );
}

function LookupProblem({ reason, onRetry }: { reason: "no-existe" | "offline" | "error"; onRetry: () => void }) {
  if (reason === "no-existe") {
    return (
      <Notice tone="warn" title="No hay ningún informe con ese código">
        Revisa que esté bien escrito. Si lo está, el informe no salió de InstalaCalc o ya no está guardado: se guardan
        cinco años y se borran antes si quien lo emitió borra su cuenta.
      </Notice>
    );
  }
  return (
    <div className="grid gap-3">
      <Notice tone="warn" title={reason === "offline" ? "Sin conexión" : "No se ha podido comprobar ahora"}>
        {reason === "offline"
          ? "Para comprobar un informe hace falta conexión. Prueba otra vez cuando tengas cobertura."
          : "El servidor no ha respondido. Prueba otra vez en un rato."}
      </Notice>
      <Button variant="outline" onClick={onRetry} className="w-fit">
        <RotateCcw aria-hidden />
        Probar otra vez
      </Button>
    </div>
  );
}

function ReportView({ report }: { report: VerifiedReport }) {
  const { summary } = report;
  const meta = statusMeta[summary.result.status];
  const entry = calculators.find((candidate) => candidate.available && calculatorPath(candidate) === summary.path);
  const reopenHref = entry ? (summary.reopen ? `${summary.path}?${summary.reopen}` : summary.path) : null;
  const value = `${summary.result.value} ${summary.result.unit}`.trim();

  const facts: Array<[string, string]> = [
    ["Cálculo", summary.norm ? `${summary.title} · ${summary.norm}` : summary.title],
    ["Fecha del informe", formatDate(summary.date)],
    ["Registrado en InstalaCalc", formatDate(report.createdAt)],
    ["Empresa que lo emite", report.issuer ?? "No figura (informe sin datos de empresa)"],
    ["Datos normativos", `versión ${summary.normativeVersion}`],
  ];

  return (
    <Card className="overflow-hidden" aria-labelledby="informe-encontrado">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
        <h2 id="informe-encontrado" className="panel-title">
          Informe registrado
        </h2>
        <Badge variant="ok" className="font-mono text-sm tracking-wider">
          {formatReportCode(report.code)}
        </Badge>
      </div>

      <div className="grid gap-6 px-5 py-5">
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-[max-content_1fr]">
          {facts.map(([label, text]) => (
            <div key={label} className="grid gap-0.5 sm:contents">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="font-medium text-pretty break-words text-foreground">{text}</dd>
            </div>
          ))}
        </dl>

        <section aria-label="Resultado" className={cn("rounded-control px-4 py-4", meta.softClass)}>
          <p className={cn("font-mono text-sm font-bold tracking-wide", meta.textClass)}>{STATUS_TEXT[summary.result.status]}</p>
          <p className="mt-1 text-2xl font-extrabold tracking-tight text-foreground tabular-nums">{value}</p>
          <p className="mt-2 leading-relaxed text-pretty text-foreground">{summaryConclusion(summary)}</p>
        </section>

        {summary.secondary.length > 0 ? (
          <section aria-labelledby="otros-valores">
            <h3 id="otros-valores" className="text-xl leading-tight font-bold text-foreground">
              Otros valores
            </h3>
            <dl className="mt-2 divide-y divide-border rounded-control border border-border">
              {summary.secondary.map(([label, text], index) => (
                <div key={`${label}-${index}`} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 px-3 py-2">
                  <dt className="text-sm text-muted-foreground">{label}</dt>
                  <dd className="text-sm font-medium text-foreground tabular-nums">{text}</dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}

        {summary.warnings.length > 0 ? (
          <Notice tone="warn" title="Avisos del cálculo">
            <ul className="grid list-disc gap-1 pl-4">
              {summary.warnings.map((warning, index) => (
                <li key={index}>{warning}</li>
              ))}
            </ul>
          </Notice>
        ) : null}

        {summary.inputs.length > 0 ? (
          <section aria-labelledby="datos-entrada">
            <h3 id="datos-entrada" className="text-xl leading-tight font-bold text-foreground">
              Datos de entrada
            </h3>
            <dl className="mt-2 divide-y divide-border rounded-control border border-border">
              {summary.inputs.map(([label, text, unit], index) => (
                <div key={`${label}-${index}`} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 px-3 py-2">
                  <dt className="text-sm text-muted-foreground">{label}</dt>
                  <dd className="text-sm font-medium text-foreground tabular-nums">{`${text} ${unit}`.trim()}</dd>
                </div>
              ))}
            </dl>
          </section>
        ) : null}

        {reopenHref ? (
          <div className="grid gap-2">
            <Link href={reopenHref} className={cn(buttonVariants({ variant: "outline" }), "w-fit")}>
              {summary.reopen ? "Abrir la calculadora con los datos principales" : "Abrir la calculadora"}
            </Link>
            <p className="text-sm leading-snug text-muted-foreground">
              {summary.reopen
                ? "Para repetir el cálculo, revisa que el resto de datos coincide con los de arriba."
                : "Para repetir el cálculo, escribe los datos de entrada de arriba."}
            </p>
          </div>
        ) : null}
      </div>
    </Card>
  );
}
