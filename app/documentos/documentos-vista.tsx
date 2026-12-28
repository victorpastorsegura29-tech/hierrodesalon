"use client";

// Vista previa de los documentos del expediente (memoria, unifilar, cálculos,
// certificado e instrucciones para el titular) y descarga en PDF. La vista previa y el PDF
// salen del mismo modelo de página, así que coinciden.

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, Maximize2, Minimize2, Send } from "lucide-react";
import { Notice } from "@/components/calculadora/notice";
import { useCanShareFiles } from "@/components/compartir/send-button";
import { ReportProblemLink } from "@/components/contacto/aviso-fallo";
import { LimitNotice } from "@/components/cuentas/limites";
import { useAccount } from "@/components/cuentas/use-account";
import { Button } from "@/components/ui/button";
import { pdfFile, shareFile } from "@/lib/compartir/archivo";
import { dossierShareText } from "@/lib/compartir/textos";
import { limitsActive, type LimitResult } from "@/lib/cuentas/limites";
import { storedUser } from "@/lib/cuentas/sesion-local";
import { canChoose, costText, identityFields, spendsCredit, type DocumentBalance } from "@/lib/documentos/descargas";
import { buildDocuments, memoryFiles, templateFiles, type DocumentSet } from "@/lib/documentos/documentos";
import { dossierIdentity, isExampleDossier } from "@/lib/documentos/huella";
import type { DocFile, DocPage } from "@/lib/documentos/pagina";
import { claimDocument, downloadCost } from "@/lib/documentos/permiso";
import type { AgendaLink, Dossier } from "@/lib/documentos/tipos";
import type { BrandLogo } from "@/lib/marca/marca";
import { countError } from "@/lib/medida/cliente";
import { keepFormsOffline } from "@/lib/offline/impresos-cliente";
import { cn } from "@/lib/utils";
import { AgendaAfterDownload } from "./agenda-obra";
import { SaveError, saveFile } from "./descargar";
import { PagePreview } from "./vista-pagina";

type TabId = "mtd" | "unifilar" | "croquis" | "calculos" | "certificado" | "instrucciones";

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
  if (result.source === "pack" && result.again) return "Esta obra ya está pagada: volver a descargarla no gasta nada.";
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

/** Lo que se ha pedido: descargar o enviar, la memoria completa o la hoja que se ve. */
interface Request {
  what: "complete" | TabId;
  fileName: string;
  which: "all" | "one" | "share";
  /** Gastar un documento suelto, para que salga con su logo. */
  credit?: boolean;
}

/** Una obra nueva a la espera de que se confirme antes de gastar un documento. */
type Pending = Request & DocumentBalance;

const RETRY_FREE = "Esta obra ya está contada: vuelve a pulsar y no se gasta otro documento.";

/** Tiempo que vale un PDF ya hecho a la espera del segundo toque para enviarlo. */
const READY_FOR_MS = 2 * 60_000;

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
  /** Se ha apuntado la obra en la agenda: la memoria queda unida a ella. */
  onAgendaLinked?: (link: AgendaLink) => void;
  className?: string;
}

/** Las pestañas, en el orden en que se entregan los papeles. El croquis, solo si el expediente sale de un plano. */
const tabsOf = (set: DocumentSet): Array<{ id: TabId; label: string; file: () => DocFile }> => {
  const { sketch } = set;
  return [
    { id: "mtd", label: "Memoria", file: () => set.mtd },
    { id: "unifilar", label: "Unifilar", file: () => set.unifilar },
    ...(sketch ? [{ id: "croquis" as const, label: "Croquis", file: () => sketch }] : []),
    { id: "calculos", label: "Cálculos", file: () => set.calculations },
    { id: "certificado", label: "Certificado", file: () => set.certificate },
    { id: "instrucciones", label: "Instrucciones", file: set.instructions },
  ];
};

const filesOf = (set: DocumentSet, what: Request["what"]): DocFile[] => (what === "complete" ? memoryFiles(set) : tabsOf(set).filter((tab) => tab.id === what).map((tab) => tab.file()));

/** Una hoja del documento. Su impreso de fondo, que pesa unos 100 KB, no se pide hasta que la hoja está a punto de verse. */
function SheetPreview({ page, assetBase, unbranded }: { page: DocPage; assetBase: string; unbranded: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || near) return;
    const observer = new IntersectionObserver((entries) => entries.some((entry) => entry.isIntersecting) && setNear(true), { rootMargin: "400px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [near]);
  const shown = useMemo(() => (near ? page : { ...page, template: undefined }), [near, page]);
  return (
    <div ref={ref} className="overflow-hidden rounded-[3px] border border-border shadow-card">
      <PagePreview page={shown} assetBase={assetBase} unbranded={unbranded} />
    </div>
  );
}

export function DocumentsView({ set, dossier, assetBase, logo = null, ownBranding = false, signedIn = false, onAgendaLinked, className }: DocumentsViewProps) {
  const [tab, setTab] = useState<TabId>("mtd");
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState<Request["which"] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<Extract<LimitResult, { ok: false }>["reason"] | null>(null);
  const [allowanceNote, setAllowanceNote] = useState<string | null>(null);

  const tabs = tabsOf(set);
  const active = tabs.find((candidate) => candidate.id === tab) ?? tabs[0];
  const activeFile = active.file();
  const holder = slug(dossier.holder.name) || "expediente";

  // El impreso oficial de esta comunidad se guarda en el dispositivo para poder
  // sacar el PDF sin cobertura (los de las demás, solo si se pide en /instalar).
  const formFiles = useMemo(() => templateFiles(set).join("\n"), [set]);
  useEffect(() => {
    if (formFiles) keepFormsOffline(formFiles.split("\n"));
  }, [formFiles]);

  const { account } = useAccount();
  const canShare = useCanShareFiles();
  const [pending, setPending] = useState<Pending | null>(null);
  // PDF ya hecho cuando el navegador pidió un segundo toque para abrir el menú de enviar
  const [shareReady, setShareReady] = useState<{ file: File; text: string; dossier: Dossier } | null>(null);
  const confirmRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (pending) confirmRef.current?.focus();
  }, [pending]);

  useEffect(() => {
    if (!shareReady) return;
    const timer = window.setTimeout(() => setShareReady(null), READY_FOR_MS);
    return () => window.clearTimeout(timer);
  }, [shareReady]);

  const resetMessages = () => {
    setError(null);
    setBlocked(null);
    setAllowanceNote(null);
    setShareReady(null);
  };

  // Obra ya hecha gratis de quien tiene documentos sueltos: se puede pasar a su logo
  const [upgrade, setUpgrade] = useState<{ identity: string; credits: number } | null>(null);
  const workIdentity = useMemo(() => dossierIdentity(dossier), [dossier]);
  useEffect(() => {
    if (!limitsActive() || ownBranding || !account || account.credits === 0) return;
    let cancelled = false;
    void downloadCost(dossier, account).then((cost) => {
      if (!cancelled) setUpgrade({ identity: workIdentity, credits: cost.kind === "libre" ? (cost.credits ?? 0) : 0 });
    });
    return () => {
      cancelled = true;
    };
    // Al terminar una descarga (`busy`) la obra puede haber pasado a estar hecha.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo cuenta la obra, no cada cambio del expediente
  }, [workIdentity, account, ownBranding, busy]);
  const upgradeCredits = !ownBranding && account && account.credits > 0 && upgrade?.identity === workIdentity ? upgrade.credits : 0;

  const shareText = (what: Request["what"]) => dossierShareText(what === "instrucciones" ? "las instrucciones de uso de la instalación eléctrica" : "la memoria técnica", dossier.site.address);

  /** Obra (por su huella) de la que se acaba de descargar o enviar algo: se ofrece apuntarla en la agenda. */
  const [deliveredFor, setDeliveredFor] = useState<string | null>(null);
  const share = async (file: File, text: string) => {
    const outcome = await shareFile(file, text);
    if (outcome === "needs-tap") setShareReady({ file, text, dossier });
    else {
      setShareReady(null);
      if (outcome === "failed") setError("No se ha podido abrir el menú para enviar. Descarga el PDF y adjúntalo.");
      if (outcome === "shared") setDeliveredFor(dossierIdentity(dossier));
    }
  };

  // Antes de gastar un documento en una obra nueva se enseña con qué datos se
  // reconoce y se pide que se confirme. Las obras ya descargadas, los ejemplos,
  // Pro y quien no ha entrado van directos (no gastan o no pagan por obra).
  const start = async (request: Request) => {
    resetMessages();
    setPending(null);
    if (limitsActive() && !isExampleDossier(dossier) && storedUser() !== null) {
      setBusy(request.which);
      const cost = await downloadCost(dossier, account);
      setBusy(null);
      // Sin nada que gastar no se pregunta: la base dirá que no y se enseña cómo seguir
      if (cost.kind === "gasta") {
        setPending({ ...request, freeLeft: cost.freeLeft, credits: cost.credits, credit: spendsCredit(cost) });
        return;
      }
    }
    await run(request);
  };

  const run = async ({ what, fileName, which, credit = false }: Request) => {
    setPending(null);
    resetMessages();
    setBusy(which);
    let counted = false;
    try {
      // Con los pagos encendidos, cada expediente nuevo gasta uno de los
      // documentos del plan (los ejemplos no). Volver a descargarlo no gasta.
      // Con marca propia (logo del instalador y sin «Hecho con InstalaCalc»):
      // lo que ya enseña la vista previa, salvo que esta descarga diga otra cosa.
      let own = ownBranding;
      if (limitsActive() && !isExampleDossier(dossier)) {
        const claim = await claimDocument(dossier, ownBranding, credit);
        if (!claim.ok) {
          setBlocked(claim.reason);
          return;
        }
        counted = true;
        own = claim.own;
        setAllowanceNote(allowanceText(claim.allowance));
      }
      // Si la descarga sale distinta de la vista previa (se acaba de pagar con un
      // documento suelto, o el plan ha cambiado), se preparan otra vez las hojas.
      const source = own === ownBranding ? set : buildDocuments(dossier, { logo: own ? logo : null });
      const files = filesOf(source, what);
      // pdf-lib solo se descarga cuando se pide el primer PDF
      const { renderPdf } = await import("@/lib/documentos/pdf");
      const bytes = await renderPdf(
        files,
        async (url) => {
          // Se pregunta siempre si ha cambiado: un impreso viejo guardado no casa con las casillas nuevas
          const response = await fetch(`${assetBase}${url}`, { cache: "no-cache" });
          if (!response.ok) throw new Error(`No se ha podido leer el impreso (${response.status})`);
          return new Uint8Array(await response.arrayBuffer());
        },
        { author: dossier.installer.company || dossier.installer.installerName || undefined, subject: "Instalación eléctrica en baja tensión", unbranded: own },
      );
      if (which === "share") await share(pdfFile(bytes, fileName), shareText(what));
      else {
        const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        await saveFile(fileName, new Blob([buffer], { type: "application/pdf" }));
        setDeliveredFor(dossierIdentity(dossier));
      }
    } catch (cause) {
      countError(cause);
      const message = cause instanceof SaveError ? cause.message : counted ? "No se ha podido crear el PDF." : "No se ha podido generar el PDF. Comprueba la conexión y vuelve a intentarlo.";
      setError(counted ? `${message} ${RETRY_FREE}` : message);
    } finally {
      setBusy(null);
    }
  };

  const fullRequest: Request = { what: "complete", fileName: `memoria-tecnica-${holder}.pdf`, which: "all" };
  const activeRequest: Request = { what: active.id, fileName: `${activeFile.fileName}-${holder}.pdf`, which: "one" };
  /** Las instrucciones son para el cliente: desde su pestaña se envían ellas y no la memoria. */
  const sendsInstructions = active.id === "instrucciones";
  const identity = identityFields(dossier);
  const missingIdentity = identity.fields.filter((field) => field.value === "");
  const readyToShare = shareReady !== null && shareReady.dossier === dossier ? shareReady : null;

  // A pantalla completa: la página de debajo ni se mueve ni recibe el foco, y Escape la cierra
  const rootRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const root = rootRef.current;
    if (!expanded || !root) return;
    const behind = [...document.body.children].filter((element): element is HTMLElement => element instanceof HTMLElement && element !== root && !element.inert && !element.matches("script, style, next-route-announcer"));
    for (const element of behind) element.inert = true;
    root.focus({ preventScroll: true });
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExpanded(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      for (const element of behind) element.inert = false;
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [expanded]);
  // Al salir, el foco vuelve al botón con el que se entró
  const toggleRef = useRef<HTMLButtonElement>(null);
  const wasExpanded = useRef(false);
  useEffect(() => {
    if (wasExpanded.current && !expanded) toggleRef.current?.focus({ preventScroll: true });
    wasExpanded.current = expanded;
  }, [expanded]);

  const view = (
    <section
      ref={rootRef}
      id="documentos"
      aria-label="Documentos del expediente"
      {...(expanded ? { role: "dialog", "aria-modal": true, tabIndex: -1 } : {})}
      className={cn(
        "scroll-mt-24 rounded-card border border-border bg-card shadow-card",
        expanded ? "fixed inset-0 z-50 flex flex-col overflow-hidden rounded-none border-0 outline-none" : cn("flex flex-col", className),
      )}
    >
      <div className="flex items-start gap-2 border-b border-border px-3 py-2 sm:px-4">
        {/* Son cinco o seis: si no caben en una fila, van en dos, que se vean todas */}
        <div role="tablist" aria-label="Documento" className="-mx-1 flex min-w-0 flex-1 flex-wrap gap-1 px-1">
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
                "min-h-11 shrink-0 rounded-thumb border-2 px-2 text-[0.8125rem] font-semibold whitespace-nowrap transition-colors duration-150 sm:text-sm",
                candidate.id === active.id ? "border-primary bg-primary-soft font-bold text-foreground" : "border-transparent text-foreground hover:bg-muted",
              )}
            >
              {candidate.label}
            </button>
          ))}
        </div>
        <button
          ref={toggleRef}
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
        {active.id === "croquis" && set.sketchInForm ? (
          <Notice tone="info" className="mb-3">
            Este croquis ya va dibujado dentro del impreso. Aquí lo tienes en hoja aparte, por si te lo piden suelto.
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
            {dossier.region === "canarias" ? " En Canarias el certificado es el modelo CI BT y se presenta por la tramitación telemática del Gobierno de Canarias." : ""}
            {dossier.region === "aragon" ? " En Aragón el certificado es el modelo C0004 y se presenta con la comunicación de puesta en servicio." : ""}
          </Notice>
        ) : null}
        {active.id === "instrucciones" ? (
          <>
            <Notice tone="info" className="mb-3">
              Para el titular, junto con el certificado: el REBT las pide en cualquier instalación (art. 19). No van en la memoria completa, se descargan aparte.
            </Notice>
            {set.instructionNotes.map((note) => (
              <Notice key={note.code} tone="warn" className="mb-3">
                {note.message}
              </Notice>
            ))}
          </>
        ) : null}
        {active.id === "mtd"
          ? set.notes.map((note) => (
              <Notice key={note.code} tone={note.code === "project-needed" || note.code.startsWith("overflow") ? "warn" : "info"} className="mb-3">
                {note.message}
              </Notice>
            ))
          : null}
        {/* En el móvil las páginas se pasan de lado, con el dedo; en pantallas anchas van una debajo de otra */}
        <ol tabIndex={0} aria-label="Páginas del documento" className={cn(expanded ? "mx-auto max-w-4xl space-y-3" : "-mx-3 flex snap-x snap-mandatory gap-3 overflow-x-auto px-3 pb-1 sm:-mx-4 sm:px-4 lg:mx-0 lg:block lg:space-y-3 lg:overflow-visible lg:px-0 lg:pb-0")}>
          {activeFile.pages.map((page, index) => (
            <li key={index} className={cn(!expanded && activeFile.pages.length > 1 && "w-[88%] shrink-0 snap-center lg:w-auto", !expanded && activeFile.pages.length === 1 && "w-full shrink-0")}>
              <SheetPreview page={page} assetBase={assetBase} unbranded={ownBranding} />
              <p className="mt-1 text-center text-xs text-muted-foreground">
                {activeFile.title} · página {index + 1} de {activeFile.pages.length}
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
        {pending ? (
          <div role="group" aria-labelledby="confirmar-obra" className="mb-3 rounded-control border-[1.5px] border-foreground bg-card p-3.5">
            <h3 id="confirmar-obra" ref={confirmRef} tabIndex={-1} className="text-xl leading-tight font-bold text-foreground outline-none">
              Comprueba la obra antes de {pending.which === "share" ? "enviarla" : "descargarla"}
            </h3>
            <p className="mt-1 text-sm leading-relaxed text-foreground">{costText(pending)}</p>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              La obra se reconoce por estos tres datos. Volver a descargarla no gasta nada, pero si después cambias uno, aunque sea una errata, cuenta como otra obra.
            </p>
            <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
              {identity.fields.map((field) => (
                <div key={field.label} className="contents">
                  <dt className="text-muted-foreground">{field.label}</dt>
                  <dd className={cn("min-w-0 break-words font-semibold", field.value ? "text-foreground" : "text-warn-text")}>{field.value || "Sin poner"}</dd>
                </div>
              ))}
            </dl>
            {identity.empty ? (
              <Notice tone="warn" className="mt-3">
                Sin NIF, dirección ni código postal, cada cambio que hagas en el expediente cuenta como una obra nueva. Rellénalos antes.
              </Notice>
            ) : missingIdentity.length > 0 ? (
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Si pones {missingIdentity.length === 1 ? "este dato" : "estos datos"} después, también contará como otra obra.
              </p>
            ) : null}
            <div className="mt-3 flex flex-wrap gap-2">
              {canChoose(pending) ? (
                <>
                  <Button variant="accent" size="compact" onClick={() => run({ ...pending, credit: true })} className="flex-1 basis-full">
                    Con mi logo: gasta 1 suelto
                  </Button>
                  <Button variant="outline" size="compact" onClick={() => run(pending)} className="flex-1 basis-full">
                    Gratis, con la marca de InstalaCalc
                  </Button>
                </>
              ) : (
                <Button variant="accent" size="compact" onClick={() => run(pending)} className="flex-1">
                  {pending.which === "share" ? <Send aria-hidden /> : <Download aria-hidden />}
                  {pending.which === "share" ? "Sí, enviar" : "Sí, descargar"}
                </Button>
              )}
              <Button
                variant="outline"
                size="compact"
                onClick={() => {
                  setPending(null);
                  setExpanded(false);
                  document.getElementById(identity.fields[0].value ? "emplazamiento" : "titular")?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
                className="flex-1"
              >
                Revisar los datos
              </Button>
            </div>
          </div>
        ) : null}
        {readyToShare ? (
          <div className="mb-3">
            <Button variant="primary" size="compact" block onClick={() => share(readyToShare.file, readyToShare.text)}>
              <Send aria-hidden />
              Enviar ahora
            </Button>
            <p role="status" className="mt-1.5 text-sm text-muted-foreground">
              El PDF ya está hecho: pulsa otra vez para elegir dónde enviarlo.
            </p>
          </div>
        ) : null}
        {upgradeCredits > 0 && !pending ? (
          <div className="mb-3 rounded-control border border-border bg-muted p-3 text-sm leading-relaxed text-foreground">
            <p>Esta obra se hizo gratis y lleva la marca de InstalaCalc. Con un documento suelto (te {upgradeCredits === 1 ? "queda 1" : `quedan ${upgradeCredits}`}) sale con tu logo.</p>
            <Button variant="outline" size="compact" className="mt-2" disabled={busy !== null} onClick={() => run({ ...fullRequest, credit: true })}>
              <Download aria-hidden />
              Gastar 1 y descargar con mi logo
            </Button>
          </div>
        ) : null}
        {/* Mientras se confirma, los botones de la pregunta son los únicos */}
        <div className={cn("flex flex-wrap gap-2", pending && "hidden")}>
          <Button variant="accent" size="compact" loading={busy === "all"} disabled={busy !== null} onClick={() => start(fullRequest)} className={cn("flex-1 max-sm:basis-full", canShare && "basis-full")}>
            <Download aria-hidden />
            Memoria completa (PDF)
          </Button>
          <Button
            variant="outline"
            size="compact"
            loading={busy === "one"}
            disabled={busy !== null}
            onClick={() => start(activeRequest)}
            className="flex-1"
          >
            <Download aria-hidden />
            Solo {active.label.toLowerCase()}
          </Button>
          {canShare ? (
            <Button variant="outline" size="compact" loading={busy === "share"} disabled={busy !== null} onClick={() => start({ ...(sendsInstructions ? activeRequest : fullRequest), which: "share" })} className="flex-1">
              <Send aria-hidden />
              {sendsInstructions ? "Enviar instrucciones" : "Enviar"}
            </Button>
          ) : null}
        </div>
        <p className="mt-2 text-xs leading-snug text-muted-foreground">
          La memoria completa lleva la memoria, el esquema unifilar{set.sketch && !set.sketchInForm ? ", el croquis del trazado" : ""} y los cálculos. El PDF se crea en tu navegador.{" "}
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
        {deliveredFor !== null && deliveredFor === dossierIdentity(dossier) && onAgendaLinked && !isExampleDossier(dossier) ? (
          <div className="mt-3">
            <AgendaAfterDownload
              dossier={dossier}
              installedPowerW={set.result.installedPowerW}
              inspectionRequired={set.documentation.inspection.required}
              onLinked={onAgendaLinked}
            />
          </div>
        ) : null}
        <ReportProblemLink details={() => [`Comunidad: ${dossier.region}`, `Hoja que se ve: ${active.label}`]} />
      </div>
    </section>
  );

  // A pantalla completa se saca de la columna (que va pegada al desplazarse) para que tape también la cabecera
  return expanded ? createPortal(view, document.body) : view;
}
