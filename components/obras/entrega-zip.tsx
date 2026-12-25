"use client";

// «Descargar todo (ZIP)» en la ficha de una obra: el presupuesto, la memoria, el
// certificado y las instrucciones para el titular, las actas y los partes con sus fotos, cada uno con el mismo
// PDF que da su herramienta. Se hace en el navegador. La memoria gasta un
// documento del plan si la obra es nueva: entonces sale sin marcar y se avisa.

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { FolderDown } from "lucide-react";
import { SaveError, saveFile } from "@/app/documentos/descargar";
import { Notice } from "@/components/calculadora/notice";
import { LimitNotice } from "@/components/cuentas/limites";
import { useAccount } from "@/components/cuentas/use-account";
import { useBrand } from "@/components/marca/use-brand";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { TestReport } from "@/lib/acta/acta";
import { hasOwnBranding } from "@/lib/cuentas/cuenta";
import { limitsActive, sha256Hex, type LimitResult } from "@/lib/cuentas/limites";
import { canChoose, costText, identityFields, spendsCredit } from "@/lib/documentos/descargas";
import { buildDocuments, memoryFiles } from "@/lib/documentos/documentos";
import { DOSSIER_DRAFT_KEY, parseDossier } from "@/lib/documentos/expediente";
import { dossierIdentity, isExampleDossier } from "@/lib/documentos/huella";
import { claimDocument, downloadCost, type DownloadCost } from "@/lib/documentos/permiso";
import type { Dossier } from "@/lib/documentos/tipos";
import type { Photo } from "@/lib/fotos/fotos";
import { photosForPdf } from "@/lib/fotos/para-pdf";
import { brandTrader } from "@/lib/marca/marca";
import { countError } from "@/lib/medida/cliente";
import { browserStorage } from "@/lib/obras/agenda-obras";
import { deliveryItems, hasDelivery, uniqueNames, zipName, type DeliveryItem } from "@/lib/obras/entrega";
import type { ObraFicha } from "@/lib/obras/ficha";
import type { WorkOrder } from "@/lib/partes/partes";
import { installerTrader, mergeTrader } from "@/lib/presupuesto/desistimiento";
import type { SavedBudget } from "@/lib/presupuesto/guardados";
import { buildBudget } from "@/lib/presupuesto/presupuesto";
import { readTariffData } from "@/lib/presupuesto/tarifa";
import { cn } from "@/lib/utils";
import { createZip } from "@/lib/zip";

/** ¿Es de un proyecto de la cuenta con el expediente pagado? (Entonces sale con el logo propio.) */
export interface PaidChecks {
  budget: (budget: SavedBudget) => boolean;
  report: (report: TestReport) => boolean;
  order: (order: WorkOrder) => boolean;
}

interface ObraZipProps {
  ficha: ObraFicha;
  paid: PaidChecks;
  className?: string;
}

const MEMORIA = "memoria";
/** Los PDF que salen del expediente: la memoria completa, el certificado y las instrucciones para el titular. */
const MEMORIA_FILES = 3;

function Row({ title, detail, checked, disabled = false, onChange, children }: { title: string; detail: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void; children?: React.ReactNode }) {
  return (
    <li className="py-1">
      <label className={cn("flex min-h-11 items-start gap-3 py-2 text-[0.9375rem] leading-snug", disabled ? "text-muted-foreground" : "cursor-pointer text-foreground")}>
        <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} className="mt-0.5 size-5 shrink-0 accent-primary" />
        <span className="min-w-0 break-words">
          <span className="font-medium">{title}</span>
          <span className="block text-sm text-muted-foreground">{detail}</span>
        </span>
      </label>
      {children ? <div className="pb-2 pl-8 text-sm leading-relaxed">{children}</div> : null}
    </li>
  );
}

export function ObraZip({ ficha, paid, className }: ObraZipProps) {
  const [open, setOpen] = useState(false);
  const items = useMemo(() => deliveryItems(ficha), [ficha]);
  if (!hasDelivery(items, ficha.memoria)) return null;
  return (
    <div className={className}>
      <Button variant="outline" size="compact" className="min-h-11" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <FolderDown aria-hidden />
        Descargar todo (ZIP)
      </Button>
      {open ? <ZipPanel ficha={ficha} items={items} paid={paid} onClose={() => setOpen(false)} /> : null}
    </div>
  );
}

function ZipPanel({ ficha, items, paid, onClose }: { ficha: ObraFicha; items: DeliveryItem[]; paid: PaidChecks; onClose: () => void }) {
  const { account } = useAccount();
  const { brand } = useBrand();
  const dossier = ficha.memoria?.dossier ?? null;
  const missing = ficha.memoria?.missing ?? 0;
  /** Lo que se ha marcado o desmarcado a mano; lo demás va como venga. */
  const [choices, setChoices] = useState<Record<string, boolean>>({});
  const [cost, setCost] = useState<DownloadCost | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<Extract<LimitResult, { ok: false }>["reason"] | null>(null);
  const [done, setDone] = useState<string | null>(null);
  /** Pudiendo elegir, gastar un documento suelto (con su logo) en vez de uno gratis. */
  const [withLogo, setWithLogo] = useState(true);

  useEffect(() => {
    if (!dossier) return;
    let cancelled = false;
    void downloadCost(dossier, account).then((next) => {
      if (!cancelled) setCost(next);
    });
    return () => {
      cancelled = true;
    };
  }, [dossier, account]);

  const canMemoria = dossier !== null && (cost?.kind === "libre" || cost?.kind === "gasta");
  // Solo va marcada de entrada si no gasta nada
  const withMemoria = canMemoria && (choices[MEMORIA] ?? cost?.kind === "libre");
  const chosen = items.filter((item) => choices[item.key] ?? item.selected);
  const count = chosen.length + (withMemoria ? MEMORIA_FILES : 0);
  const choose = (key: string) => (checked: boolean) => {
    setDone(null);
    setChoices((current) => ({ ...current, [key]: checked }));
  };

  /** La memoria completa, el certificado y las instrucciones para el titular, igual que en Memorias. Es lo último: solo se gasta el documento si lo demás ha salido. */
  const memoriaFiles = async (source: Dossier) => {
    const key = await sha256Hex(dossierIdentity(source)).catch(() => null);
    const included = hasOwnBranding(account, key);
    let own = included;
    if (limitsActive() && !isExampleDossier(source)) {
      const claim = await claimDocument(source, included, cost?.kind === "gasta" && (canChoose(cost) ? withLogo : spendsCredit(cost)));
      if (!claim.ok) return claim;
      own = claim.own;
    }
    const set = buildDocuments(source, { logo: own ? (brand?.logo ?? null) : null });
    const { renderPdf } = await import("@/lib/documentos/pdf");
    const load = async (url: string) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`No se ha podido leer el impreso (${response.status})`);
      return new Uint8Array(await response.arrayBuffer());
    };
    const meta = { author: source.installer.company || source.installer.installerName || undefined, subject: "Instalación eléctrica en baja tensión", unbranded: own };
    return {
      ok: true as const,
      files: [
        { name: "memoria-tecnica.pdf", bytes: await renderPdf(memoryFiles(set), load, meta) },
        { name: set.officialCertificate ? "certificado.pdf" : "certificado-borrador.pdf", bytes: await renderPdf([set.certificate], load, meta) },
        { name: `${set.instructions().fileName}.pdf`, bytes: await renderPdf([set.instructions()], load, meta) },
      ],
    };
  };

  const download = async () => {
    setBusy(true);
    setError(null);
    setBlocked(null);
    setDone(null);
    let doing = "";
    let memoriaStarted = false;
    let lostPhotos = 0;
    try {
      const branding = (own: boolean) => ({ brand, own: account?.pro === true || (account !== null && own) });
      const photosOf = async (photos: ReadonlyArray<Photo>) => {
        const found = await photosForPdf(photos).catch(() => []);
        lostPhotos += photos.length - found.length;
        return found;
      };
      // La empresa, como en Presupuestos: la de la cuenta y, si falta algo, la escrita allí o la de la memoria
      const ownTrader = readTariffData().catalog.trader ?? installerTrader(parseDossier(browserStorage()?.getItem(DOSSIER_DRAFT_KEY) ?? "")?.installer);
      const trader = mergeTrader(brandTrader(brand), ownTrader);
      const [{ budgetPdf }, { testReportPdf }, { workOrderPdf }] = await Promise.all([import("@/lib/presupuesto/pdf"), import("@/lib/acta/pdf"), import("@/lib/partes/pdf")]);
      const names = uniqueNames(chosen.map((item) => item.fileName));
      const files: Array<{ name: string; bytes: Uint8Array }> = [];
      for (const [index, item] of chosen.entries()) {
        doing = item.title;
        let bytes: Uint8Array;
        if (item.kind === "presupuesto") {
          const { budget } = item;
          bytes = await budgetPdf({
            budget: buildBudget(budget.extract, budget.settings),
            settings: budget.settings,
            extract: budget.extract,
            date: new Date(`${budget.date}T12:00:00`),
            issuer: ownTrader.name.trim() || undefined,
            branding: branding(paid.budget(budget)),
            acceptance: budget.acceptance,
            trader,
          });
        } else if (item.kind === "acta") {
          bytes = await testReportPdf(item.report, undefined, branding(paid.report(item.report)), await photosOf(item.report.photos));
        } else {
          bytes = await workOrderPdf(item.order, undefined, branding(paid.order(item.order)), await photosOf(item.order.photos));
        }
        files.push({ name: names[index], bytes });
      }
      if (withMemoria && dossier) {
        doing = "la memoria";
        memoriaStarted = true;
        const memoria = await memoriaFiles(dossier);
        if (!memoria.ok) {
          setBlocked(memoria.reason);
          return;
        }
        files.unshift(...memoria.files);
      }
      doing = "el ZIP";
      await saveFile(zipName(ficha), createZip(files));
      setDone(
        `ZIP descargado con ${files.length === 1 ? "1 documento" : `${files.length} documentos`}.${
          lostPhotos > 0 ? ` ${lostPhotos === 1 ? "1 foto no está" : `${lostPhotos} fotos no están`} en este dispositivo y no ${lostPhotos === 1 ? "sale" : "salen"}: descarga ese parte o esa acta donde se ${lostPhotos === 1 ? "hizo" : "hicieron"}.` : ""
        }`,
      );
      // La obra ya está contada: la próxima vez no gasta
      if (withMemoria) setCost({ kind: "libre" });
    } catch (cause) {
      countError(cause);
      setError(
        cause instanceof SaveError
          ? cause.message
          : `No se ha podido preparar el ZIP (ha fallado ${doing || "al empezar"}). ${memoriaStarted ? "Comprueba la conexión y vuelve a pulsar: la misma obra no se cuenta dos veces." : "Vuelve a pulsar, o quítalo de la lista."}`,
      );
    } finally {
      setBusy(false);
    }
  };

  const identity = dossier ? identityFields(dossier) : null;
  const memoriaDetail =
    cost === null
      ? "Comprobando tu plan…"
      : cost.kind === "invitado"
        ? "Para incluirlos hace falta una cuenta gratis."
        : cost.kind === "agotado"
          ? "Ya has usado los documentos de tu plan este mes."
          : missing > 0
            ? `Le ${missing === 1 ? "falta 1 dato" : `faltan ${missing} datos`}: saldrá con ${missing === 1 ? "ese hueco" : "esos huecos"}.`
            : "Completos.";

  return (
    <Card className="mt-3 p-4 sm:p-5">
      <h2 className="panel-title">Todo lo de la obra en un archivo</h2>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Cada documento va en su PDF, con las fotos dentro. Tus costes y tu margen no salen. Se prepara en tu dispositivo.</p>
      <fieldset disabled={busy} className="mt-2">
        <legend className="sr-only">Qué va en el ZIP</legend>
        <ul className="divide-y divide-border">
          {dossier ? (
            <Row title="Memoria, certificado e instrucciones para el titular" detail={memoriaDetail} checked={withMemoria} disabled={!canMemoria} onChange={choose(MEMORIA)}>
              {cost?.kind === "invitado" ? (
                <Link href="/cuenta?siguiente=documentos" className="font-semibold text-foreground underline underline-offset-4">
                  Entrar o crear cuenta
                </Link>
              ) : cost?.kind === "agotado" ? (
                <Link href="/precios" className="font-semibold text-foreground underline underline-offset-4">
                  Ver planes
                </Link>
              ) : cost?.kind === "gasta" && identity ? (
                <div className={cn(withMemoria && "rounded-control border-[1.5px] border-foreground p-3")}>
                  <p className="text-foreground">{costText(cost)}</p>
                  {withMemoria ? (
                    <>
                      {canChoose(cost) ? (
                        <label className="mt-1 flex min-h-11 items-center gap-2.5 font-medium text-foreground">
                          <input type="checkbox" checked={withLogo} onChange={(event) => setWithLogo(event.target.checked)} className="size-5 shrink-0 accent-primary" />
                          Con mi logo: gasta 1 documento suelto
                        </label>
                      ) : null}
                      <p className="mt-1 text-muted-foreground">Compruébalo antes: si después cambias uno de estos datos, cuenta como otra obra.</p>
                      <dl className="mt-1.5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
                        {identity.fields.map((field) => (
                          <div key={field.label} className="contents">
                            <dt className="text-muted-foreground">{field.label}</dt>
                            <dd className={cn("min-w-0 font-semibold break-words", field.value ? "text-foreground" : "text-warn-text")}>{field.value || "Sin poner"}</dd>
                          </div>
                        ))}
                      </dl>
                    </>
                  ) : null}
                </div>
              ) : null}
            </Row>
          ) : null}
          {items.map((item) => (
            <Row key={item.key} title={item.title} detail={item.detail} checked={choices[item.key] ?? item.selected} onChange={choose(item.key)} />
          ))}
        </ul>
      </fieldset>
      {blocked ? <LimitNotice reason={blocked} kind="document" className="mt-3" /> : null}
      {error ? (
        <p role="alert" className="mt-3 text-sm font-medium text-bad-text">
          {error}
        </p>
      ) : null}
      {done ? (
        <Notice tone="info" className="mt-3">
          <span role="status">{done}</span>
        </Notice>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="accent" size="compact" loading={busy} disabled={count === 0} onClick={download} className="max-sm:flex-1">
          <FolderDown aria-hidden />
          {busy ? "Preparando…" : `Descargar ${count === 1 ? "1 documento" : `${count} documentos`}`}
        </Button>
        <Button variant="ghost" size="compact" disabled={busy} onClick={onClose}>
          Cerrar
        </Button>
      </div>
    </Card>
  );
}
