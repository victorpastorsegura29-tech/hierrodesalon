"use client";

import { useCallback, useId, useRef, useState, type RefObject } from "react";
import Link from "next/link";
import { FileDown } from "lucide-react";
import { Sheet } from "@/components/agenda/hoja";
import { useAccount } from "@/components/cuentas/use-account";
import { useBrand } from "@/components/marca/use-brand";
import { Button } from "@/components/ui/button";
import { calculatorPath, calculators } from "@/lib/calculadoras";
import type { CalcResult } from "@/lib/calc/tipos";
import { formatCompact } from "@/lib/formato";
import { reportFileName, reportSummary, type CalcReport, type ReportObra } from "@/lib/informes/informe";
import { hasCompanyData, issuerName } from "@/lib/marca/marca";
import { countError } from "@/lib/medida/cliente";
import { collectInputs, collectTables, workspaceParts } from "./report-collect";
import type { SecondaryValue } from "./result-panel";

const EMPTY_OBRA: ReportObra = { client: "", address: "", reference: "" };

/** La dirección que vuelve a abrir el cálculo, con el aviso «Datos traídos: informe PDF». */
function reopenFromReport(query: string): string {
  const params = new URLSearchParams(query);
  if (params.has("de")) params.set("de", "informe PDF");
  return params.toString();
}

export interface ReportDialogProps {
  result: CalcResult;
  valueText: string;
  secondary: SecondaryValue[];
  pathname: string;
  reopenQuery?: string;
  /** Un elemento dentro del bloque de cálculo (para encontrar los datos y el detalle). */
  anchorRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  /** Mensaje corto al terminar (o al fallar). */
  onDone: (message: string, tone?: "info") => void;
}

/**
 * Ventana previa al informe PDF: datos de la obra (opcionales), observaciones
 * y con qué marca sale. Al pulsar «Descargar» se pide el código de
 * verificación y se hace el PDF en el propio dispositivo.
 */
export function ReportDialog({ result, valueText, secondary, pathname, reopenQuery, anchorRef, onClose, onDone }: ReportDialogProps) {
  const id = useId();
  const { user, account } = useAccount();
  const { brand } = useBrand();
  const [obra, setObra] = useState<ReportObra>(EMPTY_OBRA);
  const [notes, setNotes] = useState("");
  const [working, setWorking] = useState(false);
  const workingRef = useRef(false);
  // Mientras se genera no se cierra (la ventana necesita la función estable para no robar el foco)
  const close = useCallback(() => {
    if (!workingRef.current) onClose();
  }, [onClose]);

  // Logo propio y sin marca: Pro o quien ha comprado documentos sueltos (Precios)
  const own = account !== null && (account.pro || account.pack);
  const entry = calculators.find((candidate) => calculatorPath(candidate) === pathname);

  const download = async () => {
    setWorking(true);
    workingRef.current = true;
    try {
      const { form, detail } = workspaceParts(anchorRef.current);
      const report: CalcReport = {
        calculator: {
          code: entry?.code ?? "",
          title: entry?.name ?? (document.title.split("·")[0]?.trim() || "Cálculo"),
          description: entry?.description ?? "",
          norm: entry?.norm ?? "",
          path: pathname,
        },
        date: new Date(),
        obra: { client: obra.client.trim(), address: obra.address.trim(), reference: obra.reference.trim() },
        notes: notes.trim(),
        inputs: collectInputs(form),
        result: {
          label: result.label,
          valueText,
          unit: result.unit,
          status: result.status,
          pending: result.pending,
          limit: result.limit
            ? { valueText: formatCompact(result.limit.value), unit: result.limit.unit, label: result.limit.label, reference: result.limit.reference }
            : null,
        },
        secondary: secondary.map((item) => ({ label: item.label, value: item.value })),
        steps: result.steps,
        warnings: result.warnings.map((warning) => warning.message),
        tables: collectTables(detail, detail?.getAttribute("data-report-detail") ?? "Detalle"),
        normativeVersion: result.normativeVersion,
        reopen: reopenQuery ? reopenFromReport(reopenQuery) : null,
      };

      const [{ registerReportCode }, { calcReportPdf }, { saveFile }] = await Promise.all([
        import("@/lib/informes/cliente"),
        import("@/lib/informes/pdf"),
        import("@/app/documentos/descargar"),
      ]);
      const issuer = brand ? issuerName(brand) || null : null;
      const registered = await registerReportCode(reportSummary(report), issuer);
      const bytes = await calcReportPdf(report, { brand, own }, registered.ok ? { code: registered.code } : null);
      await saveFile(reportFileName(report), new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" }));
      workingRef.current = false;
      onClose();
      if (registered.ok) onDone("Informe descargado.");
      else if (registered.reason === "muchos") onDone("Informe descargado sin código de verificación: has hecho muchos seguidos. Prueba dentro de un rato.", "info");
      else if (registered.reason === "offline") onDone("Informe descargado sin código de verificación (sin conexión). Descárgalo otra vez con conexión para que lo lleve.", "info");
      else onDone("Informe descargado sin código de verificación: no se ha podido registrar ahora. Descárgalo otra vez en un rato para que lo lleve.", "info");
    } catch (cause) {
      countError(cause);
      onDone("No se ha podido hacer el informe en este navegador.", "info");
    } finally {
      workingRef.current = false;
      setWorking(false);
    }
  };

  const field = (key: keyof ReportObra, label: string, placeholder: string) => (
    <div>
      <label htmlFor={`${id}-${key}`} className="mb-1.5 block text-[0.9375rem] font-medium text-foreground">
        {label}
      </label>
      <input
        id={`${id}-${key}`}
        type="text"
        value={obra[key]}
        maxLength={200}
        placeholder={placeholder}
        onChange={(event) => setObra((current) => ({ ...current, [key]: event.target.value }))}
        className="h-12 w-full rounded-control border-[1.5px] border-input bg-card px-3.5 text-base text-foreground placeholder:text-muted-foreground/60 focus:border-primary focus:ring-3 focus:ring-accent focus:outline-none"
      />
    </div>
  );

  return (
    <Sheet
      title="Informe PDF"
      onClose={close}
      footer={
        <>
          <Button variant="accent" size="lg" loading={working} onClick={download} className="flex-1">
            <FileDown aria-hidden />
            {working ? "Generando informe…" : "Descargar PDF"}
          </Button>
          <Button variant="outline" size="lg" disabled={working} onClick={onClose}>
            Cancelar
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <p className="text-sm leading-relaxed text-muted-foreground">
          Datos de la obra para la cabecera del informe. Todo es opcional y solo va en el PDF: no se guarda en ningún
          servidor.
        </p>
        {field("client", "Cliente u obra", "Ej.: Vivienda de Ana García")}
        {field("address", "Dirección", "Ej.: Calle Mayor, 3, Valencia")}
        {field("reference", "Referencia", "Ej.: Presupuesto 2026-041")}
        <div>
          <label htmlFor={`${id}-notes`} className="mb-1.5 block text-[0.9375rem] font-medium text-foreground">
            Observaciones
          </label>
          <textarea
            id={`${id}-notes`}
            value={notes}
            maxLength={1500}
            rows={3}
            placeholder="Lo que quieras añadir al informe"
            onChange={(event) => setNotes(event.target.value)}
            className="w-full rounded-control border-[1.5px] border-input bg-card px-3.5 py-2.5 text-base text-foreground placeholder:text-muted-foreground/60 focus:border-primary focus:ring-3 focus:ring-accent focus:outline-none"
          />
        </div>

        <div className="rounded-control border border-border bg-muted/60 px-3.5 py-3 text-sm leading-relaxed text-foreground">
          {own ? (
            brand && (hasCompanyData(brand) || brand.logo) ? (
              <p>Sale con tu logo y los datos de tu empresa, sin la marca de InstalaCalc.</p>
            ) : (
              <p>
                Tu plan permite tu logo y los datos de tu empresa, pero aún no los has puesto.{" "}
                <Link href="/cuenta" className="font-medium underline underline-offset-4">
                  Ponerlos en tu cuenta
                </Link>
                .
              </p>
            )
          ) : user ? (
            <p>
              Sale con {brand && hasCompanyData(brand) ? "los datos de tu empresa y " : ""}la marca de InstalaCalc. Con Pro o
              con documentos sueltos sale con tu logo y sin marca.{" "}
              <Link href="/precios" className="font-medium underline underline-offset-4">
                Ver planes
              </Link>
              .
            </p>
          ) : (
            <p>
              Sale con la marca de InstalaCalc.{" "}
              <Link href="/cuenta" className="font-medium underline underline-offset-4">
                Entra en tu cuenta
              </Link>{" "}
              para que lleve los datos de tu empresa; con Pro o documentos sueltos, también tu logo.
            </p>
          )}
          <p className="mt-1.5 text-muted-foreground">
            Lleva un código de verificación con QR: guardamos los datos técnicos del cálculo y el nombre de tu empresa (no
            los de la obra) para que tu cliente pueda comprobar que nadie ha cambiado las cifras.{" "}
            <Link href="/privacidad#informes" className="font-medium underline underline-offset-4">
              Más sobre esto
            </Link>
            .
          </p>
        </div>
      </div>
    </Sheet>
  );
}
