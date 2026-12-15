import type { ReactNode } from "react";
import { Info, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

interface NoticeProps {
  /** "info" para explicaciones; "warn" para algo que el usuario debe saber antes de fiarse del resultado. */
  tone?: "info" | "warn";
  title?: string;
  children: ReactNode;
  className?: string;
}

/**
 * Aviso destacado dentro de una calculadora (datos pendientes, datos de
 * prueba...). El de aviso va sobre el fondo suave del ámbar, con icono y texto
 * en su color de texto; el informativo es neutro. Sin franjas laterales.
 */
export function Notice({ tone = "info", title, children, className }: NoticeProps) {
  const Icon = tone === "warn" ? TriangleAlert : Info;
  return (
    <div
      role="note"
      className={cn(
        "flex items-start gap-3 rounded-control px-4 py-3.5 text-[0.9375rem] leading-relaxed",
        tone === "warn" ? "bg-warn-soft text-warn-text" : "border border-border bg-muted text-foreground",
        className,
      )}
    >
      <Icon aria-hidden className={cn("mt-0.5 size-5 shrink-0", tone === "info" && "text-muted-foreground")} />
      <div className="min-w-0">
        {title ? <p className="font-semibold">{title}</p> : null}
        <div className={cn(title && "mt-0.5")}>{children}</div>
      </div>
    </div>
  );
}
