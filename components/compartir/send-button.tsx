"use client";

// Botón «Enviar»: hace el PDF y abre el menú de compartir del dispositivo
// (WhatsApp, correo...) con el archivo ya adjunto. Solo aparece donde el
// navegador sabe compartir archivos; en los demás queda la descarga de siempre.

import { useEffect, useState, useSyncExternalStore } from "react";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { canShareFiles, shareFile } from "@/lib/compartir/archivo";
import { countError } from "@/lib/medida/cliente";

/** Tiempo que vale un PDF ya hecho a la espera del segundo toque. */
const READY_FOR_MS = 2 * 60_000;

// Lo que sabe hacer el navegador no cambia mientras la página está abierta
let shares: boolean | null = null;
const sharesFiles = () => (shares ??= canShareFiles());
const noChanges = () => () => {};
const never = () => false;

/** ¿Puede este navegador enviar un PDF con el menú de compartir? (false al pintar en el servidor) */
export function useCanShareFiles(): boolean {
  return useSyncExternalStore(noChanges, sharesFiles, never);
}

interface SendButtonProps {
  /** Hace el archivo; null si no se puede (el propio editor ya enseña por qué). */
  prepare: () => Promise<File | null>;
  /** Texto que acompaña al archivo donde no se pierde (Android, Windows). */
  text?: string;
  /** Cambia cuando cambia lo que se envía: un PDF preparado antes deja de valer. */
  stamp?: string;
  label?: string;
  variant?: "primary" | "outline" | "ghost";
  size?: "default" | "lg" | "compact";
  block?: boolean;
  disabled?: boolean;
  className?: string;
  /** Se ha enviado de verdad (se eligió a quién y no se canceló). */
  onSent?: () => void;
}

export function SendButton({ prepare, text, stamp, label = "Enviar", variant = "outline", size = "default", block = false, disabled = false, className, onSent }: SendButtonProps) {
  const supported = useCanShareFiles();
  const [busy, setBusy] = useState(false);
  // PDF ya hecho cuando el navegador pidió un segundo toque para abrir el menú
  const [ready, setReady] = useState<{ file: File; stamp?: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  // El PDF preparado caduca: si se tarda en volver a pulsar, se rehace con lo último
  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => setReady(null), READY_FOR_MS);
    return () => window.clearTimeout(timer);
  }, [ready]);

  if (!supported) return null;
  const pending = ready !== null && ready.stamp === stamp ? ready.file : null;

  const send = async () => {
    setProblem(null);
    let file = pending;
    if (!file) {
      setBusy(true);
      try {
        file = await prepare();
      } catch (cause) {
        countError(cause);
        file = null;
        setProblem("No se ha podido preparar el PDF. Vuelve a intentarlo o descárgalo.");
      } finally {
        setBusy(false);
      }
      if (!file) return;
    }
    const outcome = await shareFile(file, text);
    if (outcome === "needs-tap") {
      setReady({ file, stamp });
      return;
    }
    setReady(null);
    if (outcome === "shared") onSent?.();
    if (outcome === "failed") setProblem("No se ha podido abrir el menú para enviar. Descarga el PDF y adjúntalo.");
  };

  return (
    <div className={block ? "w-full" : undefined}>
      <Button type="button" variant={pending ? "primary" : variant} size={size} block={block} loading={busy} disabled={disabled} onClick={send} className={className}>
        <Send aria-hidden />
        {pending ? "Enviar ahora" : label}
      </Button>
      {pending ? (
        <p role="status" className="mt-1.5 text-sm text-muted-foreground">
          El PDF ya está hecho: pulsa otra vez para elegir dónde enviarlo.
        </p>
      ) : null}
      {problem ? (
        <p role="alert" className="mt-1.5 text-sm font-medium text-bad-text">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
