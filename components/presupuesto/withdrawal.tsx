"use client";

// Derecho de desistimiento en el presupuesto: la pregunta al instalador (quién
// contrata y dónde firma), los datos de su empresa que pide la hoja, lo que lee
// el cliente antes de firmar y hasta cuándo puede echarse atrás. La norma y los
// textos oficiales están en lib/presupuesto/desistimiento.ts.

import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { TextInput } from "@/app/documentos/campos";
import { ToggleField } from "@/components/calculadora/toggle-field";
import { Button } from "@/components/ui/button";
import {
  CONSUMER_LAW_URL,
  GUARANTEE_REMINDER,
  lastWithdrawalDay,
  missingTraderFields,
  TRADER_LIMITS,
  withdrawalNotice,
  type BudgetWithdrawal,
  type TraderDetails,
  type WithdrawalDays,
} from "@/lib/presupuesto/desistimiento";
import { cn } from "@/lib/utils";

const day = (iso: string) => iso.split("-").reverse().join("/");

const FIELD_NAMES: Readonly<Record<keyof TraderDetails, { label: string; missing: string }>> = {
  name: { label: "Nombre de tu empresa o el tuyo", missing: "el nombre" },
  address: { label: "Dirección completa", missing: "la dirección" },
  phone: { label: "Teléfono", missing: "el teléfono" },
  email: { label: "Correo", missing: "el correo" },
};

/** «la dirección, el teléfono y el correo», según lo que falte. */
export function missingTraderNames(trader: TraderDetails): string {
  const names = missingTraderFields(trader).map((field) => FIELD_NAMES[field].missing);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} y ${names.at(-1)}` : (names[0] ?? "");
}

interface WithdrawalQuestionProps {
  value: WithdrawalDays | 0 | null;
  onChange: (value: WithdrawalDays | 0) => void;
  /** Los datos de la empresa con los que sale la hoja. */
  trader: TraderDetails;
  /** Los que se escriben aquí, tal como están escritos. */
  typed: TraderDetails;
  /** Cuáles se pueden escribir aquí: los demás salen de los datos de la empresa en la cuenta. */
  editable: ReadonlyArray<keyof TraderDetails>;
  onTrader: (changes: Partial<TraderDetails>) => void;
}

/** Lo que contesta el instalador antes de dar el PDF o de pedir la firma. */
export function WithdrawalQuestion({ value, onChange, trader, typed, editable, onTrader }: WithdrawalQuestionProps) {
  const group = useId();
  const consumer = value === 14 || value === 30;
  const incomplete = missingTraderFields(trader).length > 0;
  // Abierto, sigue abierto aunque ya esté todo: si no, se cerraría a la primera letra del último dato
  const [editing, setEditing] = useState(false);
  if (consumer && incomplete && !editing) setEditing(true);
  const options = [
    { id: "particular", checked: consumer, days: 14 as const, label: "Un particular, fuera de tu local", detail: "En su casa, en la obra o a distancia. También una comunidad de vecinos." },
    { id: "empresa", checked: value === 0, days: 0 as const, label: "Una empresa o un autónomo para su negocio, o alguien en tu local", detail: "No tiene plazo para echarse atrás." },
  ];

  return (
    <fieldset className="min-w-0" data-withdrawal={value ?? "sin contestar"}>
      <legend className="text-[0.9375rem] font-semibold">¿Quién contrata y dónde firma?</legend>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {options.map((option) => (
          <label
            key={option.id}
            className={cn(
              "flex min-h-12 cursor-pointer items-start gap-3 rounded-control border-[1.5px] px-3.5 py-2.5 transition-colors duration-150 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring",
              option.checked ? "border-primary bg-primary-soft" : "border-input bg-card hover:border-muted-foreground/50",
            )}
          >
            <input type="radio" name={group} value={option.id} checked={option.checked} onChange={() => onChange(option.days)} className="sr-only" />
            <span aria-hidden className={cn("mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border-[1.5px]", option.checked ? "border-primary" : "border-input")}>
              <span className={cn("size-2.5 rounded-full", option.checked ? "bg-primary" : "bg-transparent")} />
            </span>
            <span className="min-w-0">
              <span className="block text-[0.9375rem] leading-snug font-medium">{option.label}</span>
              <span className="block text-sm leading-snug text-muted-foreground">{option.detail}</span>
            </span>
          </label>
        ))}
      </div>

      {value === null ? (
        <p className="mt-2 text-sm leading-snug text-muted-foreground">
          Contéstalo antes de darle el PDF o de pedirle la firma: a un particular que no firma en tu local hay que avisarle por escrito de que puede echarse atrás.
        </p>
      ) : null}

      {consumer ? (
        <div className="mt-3 grid gap-3">
          <ToggleField label="Fuiste a su casa sin que te llamara" detail="Entonces tiene 30 días para echarse atrás, no 14." checked={value === 30} onChange={(checked) => onChange(checked ? 30 : 14)} />
          <p className="text-sm leading-relaxed text-muted-foreground">
            Puede echarse atrás en <strong className="text-foreground">{value} días</strong> sin dar explicaciones, y la ley te obliga a decírselo por escrito antes de que firme. El PDF lleva al final la hoja
            oficial y el formulario: dáselo en papel, o envíaselo si le parece bien. Si no lo avisas, el plazo se alarga doce meses.
          </p>
          {editing ? (
            <div className="grid gap-3 rounded-control bg-muted p-4">
              <p className="text-sm leading-snug text-muted-foreground">
                {incomplete ? `En la hoja tienen que ir los datos de tu empresa y falta ${missingTraderNames(trader)}.` : "Datos de tu empresa que salen en la hoja."} Se guardan para los siguientes presupuestos.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                {editable.map((field) => (
                  <TextInput
                    key={field}
                    label={FIELD_NAMES[field].label}
                    value={typed[field]}
                    onChange={(next) => onTrader({ [field]: next.slice(0, TRADER_LIMITS[field]) })}
                    type={field === "phone" ? "tel" : field === "email" ? "email" : "text"}
                    autoComplete={field === "phone" ? "tel" : field === "email" ? "email" : "off"}
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <p className="min-w-0 text-sm leading-snug break-words text-muted-foreground">
                En la hoja sale: {trader.name}, {trader.address}, {trader.phone}, {trader.email}.
              </p>
              {editable.length > 0 ? (
                <Button variant="ghost" size="compact" onClick={() => setEditing(true)}>
                  Cambiar
                </Button>
              ) : null}
            </div>
          )}
          <details className="group text-sm leading-relaxed text-muted-foreground">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-control font-semibold text-foreground outline-ring focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
              <span className="min-w-0">¿Reparación urgente, venta de un aparato u obra nueva?</span>
              <ChevronDown aria-hidden className="size-4 shrink-0 transition-transform duration-150 group-open:rotate-180" />
            </summary>
            <ul className="grid list-disc gap-2 pb-2 pl-5">
              <li>
                <strong className="text-foreground">Reparación urgente:</strong> si te llamó para eso, no puede echarse atrás de la reparación, pero tienes que decírselo por escrito antes. Ponlo en las
                condiciones. Con lo demás que le hagas o le vendas en esa visita sí puede.
              </li>
              <li>
                <strong className="text-foreground">Venta:</strong> si lo principal es el aparato y ponerlo es lo de menos, el plazo cuenta desde que lo recibe, no desde la firma. Esta hoja no vale para eso.
              </li>
              <li>
                <strong className="text-foreground">Obra nueva o reforma integral de un edificio:</strong> la ley la deja fuera de este plazo.
              </li>
            </ul>
          </details>
          <a href={CONSUMER_LAW_URL} target="_blank" rel="noopener noreferrer" className="w-fit text-sm font-semibold text-primary-text underline underline-offset-2">
            Lo que dice la ley (BOE, artículos 97 a 108)
          </a>
        </div>
      ) : null}
    </fieldset>
  );
}

/** Lo que lee el cliente antes de firmar: el texto oficial entero, no un resumen. */
export function WithdrawalNotice({ days, trader }: { days: WithdrawalDays; trader: TraderDetails }) {
  return (
    <div className="rounded-control border border-border p-4" data-withdrawal-notice>
      {withdrawalNotice(days, trader).map((block, index) => (
        <div key={block.title} className={index > 0 ? "mt-4" : undefined}>
          <h3 className="text-lg leading-tight font-bold">{block.title}</h3>
          {block.paragraphs.map((paragraph) => (
            <p key={paragraph} className="mt-2 text-sm leading-relaxed break-words">
              {paragraph}
            </p>
          ))}
        </div>
      ))}
      <p className="mt-4 text-sm leading-relaxed">{GUARANTEE_REMINDER}</p>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">El formulario de desistimiento va al final del PDF.</p>
    </div>
  );
}

/** Con el presupuesto ya firmado: hasta cuándo puede echarse atrás y qué conviene hacer. */
export function WithdrawalStatus({ withdrawal, signedAt, today }: { withdrawal: BudgetWithdrawal; signedAt: string; today: string }) {
  const last = lastWithdrawalDay(signedAt, withdrawal.days);
  if (!last) return null;
  if (last < today) return <p className="text-sm text-muted-foreground">El plazo para echarse atrás acabó el {day(last)}.</p>;
  return (
    <div className="grid gap-1 rounded-control bg-warn-soft px-4 py-3 text-sm leading-relaxed text-warn-text" data-withdrawal-status>
      <p>
        <strong>Puede echarse atrás hasta el {day(last)}.</strong> Si ese día es festivo, hasta el siguiente laborable.{" "}
        {withdrawal.earlyStart
          ? "Ha pedido que empieces ya: si se echa atrás a medias, te paga la parte hecha, y con el trabajo terminado ya no puede."
          : "No ha pedido que empieces antes: lo que hagas antes no tiene que pagártelo si se echa atrás."}
      </p>
      <p>Dale su copia del PDF firmado, en papel o enviándosela: la ley lo pide.</p>
    </div>
  );
}
