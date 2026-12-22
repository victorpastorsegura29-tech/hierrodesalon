"use client";

import { useState } from "react";
import { FilePlus2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { MEMORIA_HANDOFF_KEY, serializeHandoff, type LineHandoff, type PanelHandoff } from "@/lib/documentos/traer";
import { cn } from "@/lib/utils";

/** Texto del botón según dónde va la línea en la memoria. */
export function toMemoriaLabel(target: LineHandoff["target"]): string {
  if (target === "di") return "Llevar a la memoria como derivación individual";
  if (target === "lga") return "Llevar a la memoria como LGA";
  return "Añadir este circuito a la memoria";
}

export const TO_MEMORIA_HINT = "Se añade al expediente que tengas abierto en Memorias, con «Deshacer».";

/**
 * «Añadir este circuito a la memoria»: deja el circuito (o el cuadro) en el
 * navegador y abre Memorias, que lo pone en el expediente abierto con un aviso
 * y «Deshacer».
 */
export function ToMemoriaButton({
  handoff,
  label,
  hint,
  variant = "outline",
  size = "compact",
  block = true,
  className,
}: {
  /** Se pide al pulsar: así lleva siempre los datos de ese momento. `null` si no se puede. */
  handoff: () => LineHandoff | PanelHandoff | null;
  label: string;
  /** Línea pequeña debajo: «Se añade al expediente que tengas abierto en Memorias». */
  hint?: string;
  variant?: "primary" | "accent" | "outline" | "ghost";
  size?: "default" | "lg" | "compact";
  block?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [going, setGoing] = useState(false);

  const send = () => {
    const data = handoff();
    if (!data) return;
    try {
      window.localStorage.setItem(MEMORIA_HANDOFF_KEY, serializeHandoff(data));
    } catch {
      setError("Este navegador no deja guardar datos (¿modo privado?). Apunta los datos a mano en Memorias.");
      return;
    }
    setGoing(true);
    router.push("/documentos");
  };

  return (
    <div className={cn("grid gap-1", className)}>
      <Button variant={variant} size={size} block={block} loading={going} onClick={send}>
        <FilePlus2 aria-hidden />
        {label}
      </Button>
      {error ? (
        <p role="alert" className="text-sm text-bad-text">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs leading-snug text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}
