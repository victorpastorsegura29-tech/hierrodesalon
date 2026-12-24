"use client";

// En qué punto está el presupuesto con el cliente (borrador, enviado,
// aceptado, rechazado), su firma de aceptación en la pantalla y el paso al
// parte de trabajo cuando se acepta. Las reglas están en
// lib/presupuesto/aceptacion.ts.

import { useId, useState } from "react";
import { ClipboardList, PenLine, Unlock } from "lucide-react";
import { TextInput } from "@/app/documentos/campos";
import { ToggleField } from "@/components/calculadora/toggle-field";
import { SignaturePad } from "@/components/partes/signature-pad";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatNumber } from "@/lib/formato";
import type { Signature, WorkOrder } from "@/lib/partes/partes";
import { missingTraderNames, WithdrawalNotice, WithdrawalQuestion, WithdrawalStatus } from "./withdrawal";
import { lastValidDay, missingForAcceptance, STATUS_NAMES } from "@/lib/presupuesto/aceptacion";
import { EARLY_START_TEXT, type BudgetWithdrawal, type TraderDetails, type WithdrawalDays } from "@/lib/presupuesto/desistimiento";
import { BUDGET_STATUSES, type BudgetStatus, type SavedBudget } from "@/lib/presupuesto/guardados";
import { cn } from "@/lib/utils";

const euros = (value: number) => `${formatNumber(value, 2)} €`;
const day = (iso: string) => iso.split("-").reverse().join("/");
const localDay = (iso: string) => new Date(iso).toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" });

interface BudgetAcceptanceCardProps {
  budget: SavedBudget;
  /** Total con IVA tal como se ve ahora. */
  total: number;
  today: string;
  /** Partes de trabajo que ya han salido de este presupuesto. */
  orders: ReadonlyArray<Pick<WorkOrder, "id" | "number">>;
  onStatus: (status: BudgetStatus) => void;
  /** Datos de la empresa para la hoja de desistimiento, los escritos aquí y cuáles se pueden escribir. */
  trader: TraderDetails;
  typedTrader: TraderDetails;
  editableTrader: ReadonlyArray<keyof TraderDetails>;
  onTrader: (changes: Partial<TraderDetails>) => void;
  onWithdrawal: (days: WithdrawalDays | 0) => void;
  onSign: (signature: Signature, withdrawal: BudgetWithdrawal | null) => void;
  onUnsign: () => void;
}

/** Lo que se dice debajo del estado: cuándo cambió y hasta cuándo vale. */
function statusDetail(budget: SavedBudget, today: string): string {
  const last = lastValidDay(budget);
  const since = budget.statusAt ? ` el ${localDay(budget.statusAt)}` : "";
  const validity = last < today ? `La oferta caducó el ${day(last)}.` : `La oferta vale hasta el ${day(last)}.`;
  switch (budget.status) {
    case "enviado":
      return `Enviado${since}. ${validity}`;
    case "aceptado":
      return `Aceptado${since}.`;
    case "rechazado":
      return `Rechazado${since}.`;
    default:
      return `Al enviarlo con «Enviar» pasa solo a enviado. ${validity}`;
  }
}

export function BudgetAcceptanceCard({ budget, total, today, orders, trader, typedTrader, editableTrader, onStatus, onTrader, onWithdrawal, onSign, onUnsign }: BudgetAcceptanceCardProps) {
  const group = useId();
  const [signing, setSigning] = useState(false);
  const [image, setImage] = useState<string | null>(null);
  const [signer, setSigner] = useState("");
  const [earlyStart, setEarlyStart] = useState(false);
  const { acceptance, status } = budget;
  const missing = missingForAcceptance(budget);
  const { withdrawalDays } = budget.settings;
  /** Qué falta para poder firmar en la pantalla, además de lo del presupuesto. */
  const traderMissing = withdrawalDays ? missingTraderNames(trader) : "";
  const blocked = withdrawalDays === null ? "Antes contesta arriba quién contrata y dónde firma." : traderMissing ? `Antes escribe arriba ${traderMissing} de tu empresa.` : "";

  const close = () => {
    setSigning(false);
    setImage(null);
    setEarlyStart(false);
  };
  const sign = () => {
    if (!image) return;
    onSign({ image, signer: signer.trim().slice(0, 200), signedAt: new Date().toISOString() }, withdrawalDays ? { days: withdrawalDays, earlyStart, trader } : null);
    setSigner("");
    close();
  };

  return (
    <Card className="p-4 sm:p-6" data-status={status}>
      <h2 className="panel-title">Estado y firma del cliente</h2>

      {acceptance ? (
        <div className="mt-3 grid gap-3">
          <p className="inline-flex w-fit rounded-tag bg-ok-soft px-3 py-1 text-sm font-semibold text-ok-text">Aceptado y firmado</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- imagen local en data: URL */}
          <img src={acceptance.image} alt={`Firma de ${acceptance.signer || "el cliente"}`} className="w-full max-w-md rounded-control border border-border bg-white" />
          <p className="text-sm text-muted-foreground">
            <strong className="text-foreground">{acceptance.signer || "El cliente"}</strong> aceptó este presupuesto por <strong className="text-foreground">{euros(acceptance.total)}</strong> (IVA
            incluido) el {new Date(acceptance.signedAt).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" })}.
          </p>
          {acceptance.withdrawal ? <WithdrawalStatus withdrawal={acceptance.withdrawal} signedAt={acceptance.signedAt} today={today} /> : null}
        </div>
      ) : (
        <>
          <div role="radiogroup" aria-label="Estado del presupuesto" className="mt-3 grid grid-cols-2 rounded-control border-[1.5px] border-input bg-card p-[3px] sm:grid-cols-4">
            {BUDGET_STATUSES.map((option) => (
              <label
                key={option}
                className={cn(
                  "flex min-h-11 cursor-pointer items-center justify-center rounded-thumb border-2 px-2 text-[0.9375rem] font-medium transition-colors duration-150 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring",
                  option === status ? "border-primary bg-primary-soft font-bold text-foreground" : "border-transparent text-foreground hover:bg-muted",
                )}
              >
                <input type="radio" name={group} value={option} checked={option === status} onChange={() => onStatus(option)} className="sr-only" />
                {STATUS_NAMES[option]}
              </label>
            ))}
          </div>
          <p className="mt-2 text-sm leading-snug text-muted-foreground">{statusDetail(budget, today)}</p>
        </>
      )}

      {status === "aceptado" ? (
        <div className="mt-4 border-t border-border pt-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {/* Enlace normal: al salir de la página se guarda antes el presupuesto */}
            <a href={`/partes?presupuesto=${encodeURIComponent(budget.id)}`} className={buttonVariants({ variant: orders.length > 0 ? "outline" : "primary" })}>
              <ClipboardList aria-hidden />
              {orders.length > 0 ? "Hacer otro parte" : "Pasar a parte de trabajo"}
            </a>
            {orders.length > 0 ? (
              <p className="text-sm text-muted-foreground">
                {orders.length === 1 ? "Parte: " : "Partes: "}
                {orders.map((order, index) => (
                  <span key={order.id}>
                    {index > 0 ? ", " : ""}
                    <a href={`/partes?abrir=${encodeURIComponent(order.id)}`} className="font-semibold text-primary-text underline underline-offset-2">
                      {order.number}
                    </a>
                  </span>
                ))}
              </p>
            ) : (
              <p className="min-w-0 flex-1 basis-56 text-sm leading-snug text-muted-foreground">Sale con el cliente, la obra y la referencia, y la lista del material para marcar lo que pones.</p>
            )}
          </div>
        </div>
      ) : null}

      {/* Mientras firma el cliente no se ve: son avisos para el instalador */}
      {acceptance || status === "rechazado" || (signing && !blocked) ? null : (
        <div className="mt-4 border-t border-border pt-4">
          <WithdrawalQuestion value={withdrawalDays} trader={trader} typed={typedTrader} editable={editableTrader} onTrader={onTrader} onChange={onWithdrawal} />
        </div>
      )}

      {acceptance ? (
        <Button variant="ghost" size="compact" className="mt-4" onClick={onUnsign}>
          <Unlock aria-hidden />
          Quitar la firma para corregir
        </Button>
      ) : status === "rechazado" ? null : missing.length > 0 ? (
        <p className="mt-4 border-t border-border pt-4 text-sm text-muted-foreground">Para que el cliente lo firme aquí falta {missing.join(" y ")}.</p>
      ) : signing && !blocked ? (
        <div className="mt-4 grid max-w-xl gap-4 border-t border-border pt-4">
          <div className="rounded-control bg-muted p-4">
            <p className="text-sm text-muted-foreground">{[budget.settings.reference.trim() ? `Presupuesto ${budget.settings.reference.trim()}` : "Presupuesto", budget.settings.client.trim()].join(" · ")}</p>
            <p className="mt-1 font-mono text-2xl font-semibold">{euros(total)}</p>
            <p className="text-sm text-muted-foreground">IVA incluido</p>
            {budget.settings.conditions.trim() ? <p className="mt-3 border-t border-border pt-3 text-sm leading-relaxed whitespace-pre-line text-foreground">{budget.settings.conditions.trim()}</p> : null}
          </div>
          {withdrawalDays ? (
            <>
              <WithdrawalNotice days={withdrawalDays} trader={trader} />
              <ToggleField label="Quiero que empecéis ya, sin esperar a que acabe el plazo" detail={EARLY_START_TEXT} checked={earlyStart} onChange={setEarlyStart} />
            </>
          ) : null}
          <TextInput label="Nombre y DNI de quien firma" value={signer} onChange={setSigner} />
          <SignaturePad key={budget.id} onChange={setImage} />
          <div className="flex flex-wrap gap-2">
            <Button size="lg" onClick={sign} disabled={!image || signer.trim() === ""} className="flex-1 basis-56">
              <PenLine aria-hidden />
              Aceptar y firmar
            </Button>
            <Button variant="ghost" size="lg" onClick={close}>
              Ahora no
            </Button>
          </div>
          <p className="text-xs leading-snug text-muted-foreground">
            Al firmar, el cliente acepta las partidas, el importe y las condiciones de este presupuesto. Después no se puede cambiar sin quitar la firma, y la firma sale en el PDF.
            {withdrawalDays ? " También confirma que ha recibido y leído la información sobre el desistimiento, y que le parece bien recibirla, con la copia de lo firmado, en PDF. Si la prefiere en papel, imprímesela." : ""}
          </p>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-4">
          <Button variant="outline" onClick={() => setSigning(true)} disabled={blocked !== ""}>
            <PenLine aria-hidden />
            Firmar en esta pantalla
          </Button>
          <p className="min-w-0 flex-1 basis-56 text-sm leading-snug text-muted-foreground">
            {blocked || "El cliente ve el total y las condiciones, y firma con el dedo. Si firma en papel, el PDF lleva su hueco."}
          </p>
        </div>
      )}
    </Card>
  );
}
