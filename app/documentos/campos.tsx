"use client";

// Campos del formulario de la memoria y del certificado. Son más bajos que
// los de las calculadoras (44 px en vez de 52) porque aquí hay muchos datos
// seguidos; mantienen los mismos colores, bordes y foco.

import { useId, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { statusMeta } from "@/components/calculadora/status";
import type { ComplianceStatus } from "@/lib/calc/tipos";
import { parseDecimal, thousandsNotice } from "@/lib/formato";
import { cn } from "@/lib/utils";

const CONTROL =
  "h-11 w-full rounded-control border-[1.5px] border-input bg-card px-3 text-[0.9375rem] font-medium text-foreground transition-[border-color,box-shadow] duration-150 placeholder:font-normal placeholder:text-muted-foreground/60 focus:border-primary focus:ring-3 focus:ring-accent focus:outline-none";

const LABEL = "mb-1 block text-[0.8125rem] leading-tight font-medium text-muted-foreground";

function Hint({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="mt-1 text-xs leading-snug text-muted-foreground">
      {children}
    </p>
  );
}

interface TextInputProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  hint?: string;
  className?: string;
  inputMode?: "text" | "email" | "tel" | "numeric";
  autoComplete?: string;
  /** Valores habituales que el navegador ofrece al escribir. */
  suggestions?: ReadonlyArray<string>;
  type?: "text" | "date" | "email" | "tel";
  /** La etiqueta solo para lectores de pantalla (dentro de una tabla con cabecera). */
  hideLabel?: boolean;
}

export function TextInput({ label, value, onChange, placeholder, hint, className, inputMode, autoComplete = "off", suggestions, type = "text", hideLabel }: TextInputProps) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className={hideLabel ? "sr-only" : LABEL}>
        {label}
      </label>
      <input
        id={id}
        type={type}
        enterKeyHint="next"
        inputMode={inputMode}
        autoComplete={autoComplete}
        value={value}
        placeholder={placeholder}
        list={suggestions ? `${id}-list` : undefined}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(event) => onChange(event.target.value)}
        className={CONTROL}
      />
      {suggestions ? (
        <datalist id={`${id}-list`}>
          {suggestions.map((suggestion) => (
            <option key={suggestion} value={suggestion} />
          ))}
        </datalist>
      ) : null}
      {hint ? <Hint id={`${id}-hint`}>{hint}</Hint> : null}
    </div>
  );
}

interface AreaInputProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  hint?: string;
  rows?: number;
  className?: string;
}

export function AreaInput({ label, value, onChange, placeholder, hint, rows = 2, className }: AreaInputProps) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <textarea
        id={id}
        rows={rows}
        value={value}
        placeholder={placeholder}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(event) => onChange(event.target.value)}
        className={cn(CONTROL, "h-auto resize-y py-2 leading-snug")}
      />
      {hint ? <Hint id={`${id}-hint`}>{hint}</Hint> : null}
    </div>
  );
}

/** Número como texto para editarlo: con coma decimal y sin puntos de millar (el punto se lee como decimal). */
function numberText(value: number | null): string {
  if (value === null) return "";
  return String(Number(value.toFixed(4))).replace(".", ",");
}

/** Lo que se puede escribir en un campo numérico. Sin el signo menos: ninguno de estos datos puede ser negativo. */
export function numberCharacters(text: string): string {
  return text.replace(/[^\d.,\s]/g, "");
}

interface NumberInputProps {
  label: string;
  /** Unidad visible dentro del campo. */
  unit?: string;
  value: number | null;
  onChange: (value: number | null) => void;
  hint?: string;
  placeholder?: string;
  className?: string;
  /** Valores normalizados que se ofrecen al escribir. */
  suggestions?: ReadonlyArray<number>;
  /** La etiqueta solo para lectores de pantalla (dentro de una tabla con cabecera). */
  hideLabel?: boolean;
}

/**
 * Campo numérico: guarda un número (o `null` si está vacío) y admite coma o
 * punto. Mientras se escribe enseña el texto tal cual; al salir, el número
 * ya leído.
 */
export function NumberInput({ label, unit, value, onChange, hint, placeholder, className, suggestions, hideLabel }: NumberInputProps) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? numberText(value);
  const invalid = draft !== null && draft.trim() !== "" && parseDecimal(draft) === null;
  // «1.500» se lee 1,5: el aviso sigue al salir del campo, mientras valga ese número
  const [doubt, setDoubt] = useState<{ notice: string; value: number | null } | null>(null);
  const notice = doubt !== null && (draft !== null || doubt.value === value) ? doubt.notice : null;
  return (
    <div className={className}>
      <label htmlFor={id} className={hideLabel ? "sr-only" : LABEL}>
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type="text"
          enterKeyHint="next"
          inputMode="decimal"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          value={shown}
          placeholder={placeholder}
          list={suggestions ? `${id}-list` : undefined}
          aria-invalid={invalid || undefined}
          aria-describedby={[hint ? `${id}-hint` : null, notice ? `${id}-notice` : null].filter(Boolean).join(" ") || undefined}
          onFocus={(event) => {
            setDraft(numberText(value));
            event.target.select();
          }}
          onBlur={() => {
            setDraft(null);
            // El que ha quedado: quien usa el campo puede redondear lo escrito
            if (doubt) setDoubt({ ...doubt, value });
          }}
          onChange={(event) => {
            const text = numberCharacters(event.target.value);
            setDraft(text);
            const number = parseDecimal(text);
            const thousands = thousandsNotice(text);
            setDoubt(thousands ? { notice: thousands, value: number } : null);
            onChange(number);
          }}
          className={cn(CONTROL, "font-mono", unit && (unit.length <= 2 ? "pr-8" : "pr-12"), invalid && "border-bad focus:border-bad focus:ring-bad/25")}
        />
        {unit ? (
          <span aria-hidden className="pointer-events-none absolute inset-y-0 right-3 flex items-center font-mono text-xs font-medium text-muted-foreground">
            {unit}
          </span>
        ) : null}
      </div>
      {suggestions ? (
        <datalist id={`${id}-list`}>
          {suggestions.map((suggestion) => (
            <option key={suggestion} value={numberText(suggestion)} />
          ))}
        </datalist>
      ) : null}
      {notice ? (
        <p id={`${id}-notice`} role="status" className="mt-1 text-xs leading-snug font-medium text-warn-text">
          {notice}
        </p>
      ) : null}
      {hint ? <Hint id={`${id}-hint`}>{hint}</Hint> : null}
    </div>
  );
}

interface SelectInputProps<T extends string> {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: ReadonlyArray<{ value: T; label: string }>;
  hint?: string;
  className?: string;
}

export function SelectInput<T extends string>({ label, value, onChange, options, hint, className }: SelectInputProps<T>) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <div className="relative">
        <select
          id={id}
          value={value}
          aria-describedby={hint ? `${id}-hint` : undefined}
          onChange={(event) => onChange(event.target.value as T)}
          className={cn(CONTROL, "appearance-none truncate pr-9")}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" />
      </div>
      {hint ? <Hint id={`${id}-hint`}>{hint}</Hint> : null}
    </div>
  );
}

interface ChoiceInputProps<T extends string> {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: ReadonlyArray<{ value: T; label: string }>;
  className?: string;
}

/** Dos o tres opciones a la vista, como botones contiguos. */
export function ChoiceInput<T extends string>({ label, value, onChange, options, className }: ChoiceInputProps<T>) {
  const id = useId();
  return (
    <div className={className}>
      <span id={id} className={LABEL}>
        {label}
      </span>
      <div role="radiogroup" aria-labelledby={id} className="flex h-[3.25rem] rounded-control border-[1.5px] border-input bg-card p-[3px]">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={option.value === value}
            onClick={() => onChange(option.value)}
            className={cn(
              "min-w-0 flex-1 truncate rounded-thumb border-2 px-2 text-sm font-medium transition-colors duration-150",
              option.value === value ? "border-primary bg-primary-soft font-bold text-foreground" : "border-transparent text-foreground hover:bg-muted",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

interface CheckInputProps {
  label: string;
  detail?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  className?: string;
}

/** Casilla de verificación con toda la fila pulsable. */
export function CheckInput({ label, detail, checked, onChange, className }: CheckInputProps) {
  return (
    <label className={cn("flex min-h-11 cursor-pointer items-start gap-3 rounded-control px-1 py-2 text-[0.9375rem] leading-snug text-foreground", className)}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="mt-0.5 size-5 shrink-0 rounded-[5px] border-[1.5px] border-input accent-primary"
      />
      <span className="min-w-0">
        <span className="font-medium">{label}</span>
        {detail ? <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{detail}</span> : null}
      </span>
    </label>
  );
}

/** Rejilla de campos: una columna en el móvil y varias a partir de tableta. */
export function FieldGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("grid grid-cols-2 gap-x-3 gap-y-3 sm:grid-cols-4", className)}>{children}</div>;
}

/** Título pequeño que separa grupos de campos dentro de un apartado. */
export function GroupTitle({ children, detail }: { children: ReactNode; detail?: string }) {
  return (
    <div className="mt-5 mb-2.5 border-t border-border pt-4 first:mt-0 first:border-t-0 first:pt-0">
      <h4 className="text-[0.9375rem] font-semibold text-foreground">{children}</h4>
      {detail ? <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{detail}</p> : null}
    </div>
  );
}

/** Punto de color del semáforo, con el texto del estado para lectores de pantalla. */
export function StatusDot({ status, className }: { status: ComplianceStatus; className?: string }) {
  if (status === "informativo") return null;
  const meta = statusMeta[status];
  return (
    <span className={cn("inline-flex shrink-0 items-center", className)}>
      <span aria-hidden className={cn("size-3 rounded-full", meta.barClass)} />
      <span className="sr-only">{meta.label}</span>
    </span>
  );
}

interface FormSectionProps {
  /** Ancla del apartado, para saltar a él desde las comprobaciones. */
  id: string;
  /** Número de orden que se ve junto al título. */
  step: number;
  title: string;
  /** Resumen de lo ya escrito, visible con el apartado cerrado. */
  summary?: string;
  status?: ComplianceStatus | null;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}

/** Apartado del formulario que se abre y se cierra. */
export function FormSection({ id, step, title, summary, status, open, onToggle, children }: FormSectionProps) {
  const panelId = `${id}-panel`;
  return (
    <section id={id} className="scroll-mt-24 rounded-card border border-border bg-card shadow-card">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={onToggle}
          className="flex min-h-14 w-full items-center gap-3 rounded-card px-4 py-3 text-left sm:px-5"
        >
          <span aria-hidden className="font-display w-5 shrink-0 text-center text-2xl leading-none font-extrabold text-primary-text">
            {step}
          </span>
          <span className="min-w-0 flex-1">
            <span className="font-display block text-[1.3125rem] leading-tight font-extrabold text-foreground">{title}</span>
            {summary && !open ? <span className="mt-0.5 block truncate font-sans text-sm tracking-normal text-muted-foreground">{summary}</span> : null}
          </span>
          {status && status !== "informativo" ? <StatusDot status={status} /> : null}
          <ChevronDown aria-hidden className={cn("size-5 shrink-0 text-muted-foreground transition-transform duration-200", open && "rotate-180")} />
        </button>
      </h3>
      <div id={panelId} hidden={!open} className="border-t border-border px-4 pt-4 pb-5 sm:px-5">
        {children}
      </div>
    </section>
  );
}
