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

/** Aviso destacado dentro de una calculadora (datos pendientes, datos de prueba...). */
export function Notice({ tone = "info", title, children, className }: NoticeProps) {
  const Icon = tone === "warn" ? TriangleAlert : Info;
  return (
    <div
      role="note"
      className={cn(
        "flex items-start gap-3 rounded-control border px-4 py-3.5 text-[0.9375rem] leading-relaxed",
        tone === "warn" ? "border-warn/40 bg-warn-soft text-warn-text" : "border-primary/25 bg-primary-soft text-foreground",
        className,
      )}
    >
      <Icon aria-hidden className={cn("mt-0.5 size-5 shrink-0", tone === "info" && "text-primary-text")} />
      <div className="min-w-0">
        {title ? <p className="font-semibold">{title}</p> : null}
        <div className={cn(title && "mt-0.5")}>{children}</div>
      </div>
    </div>
  );
}
