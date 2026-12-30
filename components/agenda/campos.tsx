"use client";

import { useId, type InputHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

// Campos de texto de la agenda, con el mismo aspecto que los de las
// calculadoras: 52 px de alto, borde marcado para verse al sol.

const inputClass =
  "w-full rounded-control border-[1.5px] border-input bg-card px-3.5 text-base text-foreground transition-[border-color,box-shadow] duration-150 placeholder:text-muted-foreground/70 focus:border-primary focus:ring-3 focus:ring-accent focus:outline-none aria-invalid:border-bad aria-invalid:focus:border-bad aria-invalid:focus:ring-bad/25";

interface FieldShellProps {
  label: string;
  hint?: string;
  className?: string;
  id: string;
  children: React.ReactNode;
}

function FieldShell({ label, hint, className, id, children }: FieldShellProps) {
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-[0.9375rem] font-medium text-foreground">
        {label}
      </label>
      {children}
      {hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-sm leading-snug text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
}

export function TextField({ label, value, onChange, hint, className, type = "text", ...props }: TextFieldProps) {
  const id = useId();
  return (
    <FieldShell label={label} hint={hint} className={className} id={id}>
      <input
        id={id}
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-describedby={[props["aria-invalid"] ? FORM_ERROR_ID : null, hint ? `${id}-hint` : null].filter(Boolean).join(" ") || undefined}
        className={cn(inputClass, "h-[3.25rem]")}
        {...props}
      />
    </FieldShell>
  );
}

interface TextAreaFieldProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "onChange" | "value"> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
}

export function TextAreaField({ label, value, onChange, hint, className, rows = 3, ...props }: TextAreaFieldProps) {
  const id = useId();
  return (
    <FieldShell label={label} hint={hint} className={className} id={id}>
      <textarea
        id={id}
        rows={rows}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className={cn(inputClass, "resize-y py-3 leading-relaxed")}
        {...props}
      />
    </FieldShell>
  );
}

/** Id del mensaje de error, para que el campo que falla lo nombre. Solo hay un formulario abierto a la vez. */
export const FORM_ERROR_ID = "error-del-formulario";

/** Mensaje de error de un formulario. */
export function FormError({ children }: { children: React.ReactNode }) {
  return (
    <p id={FORM_ERROR_ID} role="alert" className="rounded-control border border-bad/40 bg-bad-soft px-3.5 py-2.5 text-[0.9375rem] font-medium text-bad-text">
      {children}
    </p>
  );
}
