"use client";

// Vista previa de los documentos del expediente (memoria, unifilar, cálculos
// y borrador del certificado) y descarga en PDF. La vista previa y el PDF
// salen del mismo modelo de página, así que coinciden.

import Link from "next/link";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Download, Maximize2, Minimize2 } from "lucide-react";
import { Notice } from "@/components/calculadora/notice";
import { LimitNotice } from "@/components/cuentas/limites";
import { Button } from "@/components/ui/button";
import { refreshAccount } from "@/lib/cuentas/cuenta";
import { limitsActive, requestDocument, sha256Hex, type LimitResult } from "@/lib/cuentas/limites";
import { buildDocuments, type DocumentSet } from "@/lib/documentos/documentos";
import { dossierIdentity, isExampleDossier } from "@/lib/documentos/huella";
import type { DocFile } from "@/lib/documentos/pagina";
import type { Dossier } from "@/lib/documentos/tipos";
import type { BrandLogo } from "@/lib/marca/marca";
import { refreshProjects } from "@/lib/proyectos/almacen";
import { cn } from "@/lib/utils";
import { SaveError, saveFile } from "./descargar";
import { PagePreview } from "./vista-pagina";

type TabId = "mtd" | "unifilar" | "calculos" | "certificado";

/** Nombre de archivo sin acentos ni espacios a partir del titular. */
function slug(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

/** Lo que queda del plan tras una descarga, en una frase. */
function allowanceText(result: Extract<LimitResult, { ok: true }>): string | null {
  if (result.source === "free" && result.freeLeft !== undefined) {
    return result.freeLeft === 0
      ? "Has usado los 2 documentos gratis de este mes. Este expediente lo puedes volver a descargar cuando quieras."
      : `Te queda ${result.freeLeft} documento gratis este mes. Este expediente lo puedes volver a descargar sin gastar otro.`;
  }
  if (result.source === "pack" && result.credits !== undefined) {
    return `Has usado un documento suelto: te ${result.credits === 1 ? "queda 1" : `quedan ${result.credits}`}.`;
  }
  return null;
}

interface DocumentsViewProps {
  set: DocumentSet;
  dossier: Dossier;
  /** Carpeta de la que cuelgan los impresos (vacía en la web). */
  assetBase: string;
  /** Logo guardado en la cuenta, lo incluya o no el plan. */
  logo?: BrandLogo | null;
  /** La vista previa ya va con el logo y sin la marca de InstalaCalc (Pro o expediente pagado). */
  ownBranding?: boolean;
  /** Hay alguien dentro: se le puede decir dónde poner su logo. */
  signedIn?: boolean;
  className?: string;
}

const FILE_OF: Record<TabId, (set: DocumentSet) => DocFile> = {
  mtd: (set) => set.mtd,
  unifilar: (set) => set.unifilar,
  calculos: (set) => set.calculations,
  certificado: (set) => set.certificate,
};

export function DocumentsView({ set, dossier, assetBase, logo = null, ownBranding = false, signedIn = false, className }: DocumentsViewProps) {
  const [tab, setTab] = useState<TabId>("mtd");
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState<"all" | "one" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<Extract<LimitResult, { ok: false }>["reason"] | null>(null);
  const [allowanceNote, setAllowanceNote] = useState<string | null>(null);

  const tabs: ReadonlyArray<{ id: TabId; label: string; file: DocFile }> = [
    { id: "mtd", label: "Memoria", file: set.mtd },
    { id: "unifilar", label: "Unifilar", file: set.unifilar },
    { id: "calculos", label: "Cálculos", file: set.calculations },
    { id: "certificado", label: "Certificado", file: set.certificate },
  ];
  const active = tabs.find((candidate) => candidate.id === tab) ?? tabs[0];
  const holder = slug(dossier.holder.name) || "expediente";

  const download = async (ids: ReadonlyArray<TabId>, fileName: string, which: "all" | "one") => {
    setBusy(which);
    setError(null);
    setBlocked(null);
    setAllowanceNote(null);
    try {
      // Con los pagos encendidos, cada expediente nuevo gasta uno de los
      // documentos del plan (los ejemplos no). Volver a descargarlo no gasta.
      // Con marca propia (logo del instalador y sin «Hecho con InstalaCalc»):
      // lo que ya enseña la vista previa, salvo que esta descarga diga otra cosa.
      let own = ownBranding;
      if (limitsActive() && !isExampleDossier(dossier)) {
        const allowance = await requestDocument(await sha256Hex(dossierIdentity(dossier)));
        if (!allowance.ok) {
          setBlocked(allowance.reason);
          return;
        }
        // Un expediente nuevo sale con tu marca si se paga con el plan o con un
        // documento suelto. Uno que ya se descargó en Gratis y se vuelve a
        // descargar siendo Pro también: Pro incluye siempre tu logo.
        own = allowance.source === "plan" || allowance.source === "pack" || (allowance.again === true && ownBranding);
        setAllowanceNote(allowanceText(allowance));
        // Lo pagado cambia lo que enseña la cuenta (documentos que quedan,
        // expedientes con logo) y si su proyecto queda «pagado» (sus actas,
        // partes y presupuestos ya se pueden guardar en la cuenta)
        void refreshAccount();
        void refreshProjects();
      }
      // Si la descarga sale distinta de la vista previa (se acaba de pagar con un
      // documento suelto, o el plan ha cambiado), se preparan otra vez las hojas.
      const source = own === ownBranding ? set : buildDocuments(dossier, { logo: own ? logo : null });
      const files = ids.map((id) => FILE_OF[id](source));
      // pdf-lib solo se descarga cuando se pide el primer PDF
      const { renderPdf } = await import("@/lib/documentos/pdf");
      const bytes = await renderPdf(
        files,
        async (url) => {
          const response = await fetch(`${assetBase}${url}`);
          if (!response.ok) throw new Error(`No se ha podido leer el impreso (${response.status})`);
          return new Uint8Array(await response.arrayBuffer());
        },
        { author: dossier.installer.company || dossier.installer.installerName || undefined, subject: "Instalación eléctrica en baja tensión", unbranded: own },
      );
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      await saveFile(fileName, new Blob([buffer], { type: "application/pdf" }));
    } catch (cause) {
      setError(cause instanceof SaveError ? cause.message : "No se ha podido generar el PDF. Comprueba la conexión y vuelve a intentarlo.");
    } finally {
      setBusy(null);
    }
  };

  // A pantalla completa: la página de debajo no se mueve y Escape la cierra
  useEffect(() => {
    if (!expanded) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExpanded(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [expanded]);

  const view = (
    <section
      id="documentos"
      aria-label="Documentos del expediente"
      className={cn(
        "scroll-mt-24 rounded-card border border-border bg-card shadow-card",
        expanded ? "fixed inset-0 z-50 flex flex-col overflow-hidden rounded-none border-0" : cn("flex flex-col", className),
      )}
    >
      <div className="flex items-center gap-2 border-b border-border px-3 py-2 sm:px-4">
        <div role="tablist" aria-label="Documento" className="-mx-1 flex min-w-0 flex-1 gap-1 overflow-x-auto px-1">
          {tabs.map((candidate) => (
            <button
              key={candidate.id}
              type="button"
              role="tab"
              id={`pestana-${candidate.id}`}
              aria-selected={candidate.id === active.id}
              aria-controls="panel-documento"
              onClick={() => setTab(candidate.id)}
              className={cn(
                "min-h-11 shrink-0 rounded-control px-2 text-[0.8125rem] font-semibold whitespace-nowrap transition-colors duration-150 sm:px-3 sm:text-sm",
                candidate.id === active.id ? "bg-primary-soft text-primary-text" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {candidate.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-label={expanded ? "Salir de la pantalla completa" : "Ver a pantalla completa"}
          title={expanded ? "Salir de la pantalla completa" : "Ver a pantalla completa"}
          aria-pressed={expanded}
          onClick={() => setExpanded((value) => !value)}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          {expanded ? <Minimize2 aria-hidden className="size-5" /> : <Maximize2 aria-hidden className="size-5" />}
        </button>
      </div>

      <div id="panel-documento" role="tabpanel" aria-labelledby={`pestana-${active.id}`} className="min-h-0 flex-1 overflow-y-auto bg-muted px-3 py-3 sm:px-4">
        {active.id === "mtd" && !set.officialForm ? (
          <Notice tone="warn" className="mb-3">
            Este es el modelo general, con el contenido mínimo de la ITC-BT-04. No es el impreso oficial de tu comunidad.
          </Notice>
        ) : null}
        {active.id === "certificado" && set.officialCertificate ? (
          <Notice tone="info" className="mb-3">
            Es el modelo oficial de tu comunidad, relleno con los datos del expediente. Revísalo antes de firmarlo: lo que certificas lo firmas tú.
          </Notice>
        ) : null}
        {active.id === "certificado"
          ? set.certificateNotes.map((note) => (
              <Notice key={note.code} tone={note.code.startsWith("overflow") ? "warn" : "info"} className="mb-3">
                {note.message}
              </Notice>
            ))
          : null}
        {active.id === "certificado" && !set.officialCertificate ? (
          <Notice tone="warn" className="mb-3">
            Es un borrador para preparar el certificado, no el documento oficial.
            {dossier.region === "valencia" ? " En la Comunitat Valenciana el certificado lo genera el trámite telemático de la Generalitat." : ""}
            {dossier.region === "andalucia" ? " En Andalucía el certificado es el modelo de la Junta de 2015 y se presenta por la tramitación telemática." : ""}
            {dossier.region === "madrid" ? " En la Comunidad de Madrid el certificado es el modelo oficial de 2022 y se presenta ante una EICI." : ""}
            {dossier.region === "cataluna" ? " En Cataluña el certificado es el modelo ELEC-1 y se adjunta a la declaración responsable en Canal Empresa." : ""}
            {dossier.region === "baleares" ? " En las Illes Balears el certificado es el modelo normalizado 02.030 y se presenta en la tramitación telemática de la UDIT." : ""}
            {dossier.region === "galicia" ? " En Galicia el certificado es el anexo del procedimiento IN614C y se presenta en la sede electrónica de la Xunta." : ""}
            {dossier.region === "asturias" ? " En Asturias el certificado se hace en la Plataforma CIE del Principado, con la memoria adjunta." : ""}
            {dossier.region === "castilla-la-mancha" ? " En Castilla-La Mancha el certificado es el modelo de la Junta y se presenta con la declaración responsable en su sede electrónica." : ""}
            {dossier.region === "cantabria" ? " En Cantabria el certificado es el modelo CI-BT (anexo IV) y se presenta, con la memoria, en el registro de instalaciones de baja tensión." : ""}
            {dossier.region === "navarra" ? " En Navarra el certificado es el modelo Fc7.09.009.BT y se presenta, con la memoria, en el registro de instalaciones de baja tensión." : ""}
            {dossier.region === "canarias" ? " En Canarias el certificado es el modelo CI BT y se presenta por la tramitación telemática del Gobierno de Canarias." : ""}
            {dossier.region === "aragon" ? " En Aragón el certificado es el modelo C0004 y se presenta con la comunicación de puesta en servicio." : ""}
          </Notice>
        ) : null}
        {active.id === "mtd"
          ? set.notes.map((note) => (
              <Notice key={note.code} tone={note.code === "project-needed" || note.code.startsWith("overflow") ? "warn" : "info"} className="mb-3">
                {note.message}
              </Notice>
            ))
          : null}
        {/* En el móvil las páginas se pasan de lado, con el dedo; en pantallas anchas van una debajo de otra */}
        <ol className={cn(expanded ? "mx-auto max-w-4xl space-y-3" : "-mx-3 flex snap-x snap-mandatory gap-3 overflow-x-auto px-3 pb-1 sm:-mx-4 sm:px-4 lg:mx-0 lg:block lg:space-y-3 lg:overflow-visible lg:px-0 lg:pb-0")}>
          {active.file.pages.map((page, index) => (
            <li key={index} className={cn(!expanded && active.file.pages.length > 1 && "w-[88%] shrink-0 snap-center lg:w-auto", !expanded && active.file.pages.length === 1 && "w-full shrink-0")}>
              <div className="overflow-hidden rounded-[3px] border border-border shadow-card">
                <PagePreview page={page} assetBase={assetBase} unbranded={ownBranding} />
              </div>
              <p className="mt-1 text-center text-xs text-muted-foreground">
                {active.file.title} · página {index + 1} de {active.file.pages.length}
              </p>
            </li>
          ))}
        </ol>
      </div>

      <div className="border-t border-border px-3 py-3 sm:px-4">
        {blocked ? <LimitNotice reason={blocked} kind="document" className="mb-3" /> : null}
        {allowanceNote ? (
          <p role="status" className="mb-2 text-sm text-muted-foreground">
            {allowanceNote}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="mb-2 text-sm font-medium text-bad-text">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="accent"
            size="compact"
            loading={busy === "all"}
            disabled={busy !== null}
            onClick={() => download(["mtd", "unifilar", "calculos"], `memoria-tecnica-${holder}.pdf`, "all")}
            className="flex-1"
          >
            <Download aria-hidden />
            Memoria completa (PDF)
          </Button>
          <Button
            variant="outline"
            size="compact"
            loading={busy === "one"}
            disabled={busy !== null}
            onClick={() => download([active.id], `${active.file.fileName}-${holder}.pdf`, "one")}
            className="flex-1"
          >
            <Download aria-hidden />
            Solo {active.label.toLowerCase()}
          </Button>
        </div>
        <p className="mt-2 text-xs leading-snug text-muted-foreground">
          La memoria completa lleva la memoria, el esquema unifilar y los cálculos. El PDF se crea en tu navegador.{" "}
          {ownBranding ? (
            logo ? (
              "Las hojas propias salen con tu logo y sin la marca de InstalaCalc; el impreso oficial no lleva logo."
            ) : (
              <>
                Sale sin la marca de InstalaCalc.{" "}
                <Link href="/cuenta" className="font-medium text-foreground underline underline-offset-4">
                  Sube tu logo en tu cuenta
                </Link>{" "}
                y saldrá en las hojas propias.
              </>
            )
          ) : signedIn ? (
            <>
              Tu logo sale con Pro y en los expedientes pagados con un documento suelto.{" "}
              <Link href="/precios" className="font-medium text-foreground underline underline-offset-4">
                Ver planes
              </Link>
            </>
          ) : null}
        </p>
      </div>
    </section>
  );

  // A pantalla completa se saca de la columna (que va pegada al desplazarse) para que tape también la cabecera
  return expanded ? createPortal(view, document.body) : view;
}
