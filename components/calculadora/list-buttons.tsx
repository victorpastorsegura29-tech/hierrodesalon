"use client";

import type { ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";

/** Botón "Añadir..." de las listas de las calculadoras (locales, plantas...). */
export function AddButton({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-control border-[1.5px] border-dashed border-input px-4 text-[0.9375rem] font-semibold text-primary-text transition-colors duration-150 hover:border-primary hover:bg-primary-soft active:scale-[0.99] disabled:pointer-events-none disabled:opacity-50"
    >
      <Plus aria-hidden className="size-5" />
      {children}
    </button>
  );
}

/** Botón cuadrado de icono para quitar un elemento de una lista. */
export function IconButton({
  label,
  onClick,
  disabled,
  children,
  className,
}: {
  /** Texto para lectores de pantalla: "Quitar el local 2". */
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "inline-flex size-12 shrink-0 items-center justify-center rounded-control border-[1.5px] border-input bg-card text-muted-foreground transition-colors duration-150 hover:border-muted-foreground/60 hover:text-foreground active:scale-95 disabled:pointer-events-none disabled:opacity-40",
        className,
      )}
    >
      {children ?? <Trash2 aria-hidden className="size-5" />}
    </button>
  );
}
