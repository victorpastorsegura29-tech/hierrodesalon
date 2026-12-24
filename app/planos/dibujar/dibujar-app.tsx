"use client";

// Dibujar el plano: la entrada (empezar o seguir con uno guardado) y el editor.
// El plano abierto va en la dirección (?plano=...): así el botón de atrás cierra
// el editor y al recargar se sigue donde se estaba.

import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useEffectEvent, useMemo, useState, useSyncExternalStore } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { newDrawing, type PlanDrawing } from "@/lib/planos/dibujo/modelo";
import { drawingFromTemplate, type DrawingTemplate } from "@/lib/planos/dibujo/plantillas";
import { takePending } from "./calcar/pendiente";
import { Editor } from "./editor";
import { StartScreen } from "./inicio";
import { forgetBlanks, freeDrawingName, loadDrawing, newDrawingId, storeDrawing } from "./usar-dibujos";

const PATH = "/planos/dibujar";
const never = () => () => {};

export function DrawApp() {
  const inBrowser = useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-card" />}>
      {inBrowser ? <Draw /> : <Skeleton className="h-96 rounded-card" />}
    </Suspense>
  );
}

export interface StartOptions {
  template?: DrawingTemplate;
  /** Empezar calcando una imagen; `file`, si ya se ha elegido. */
  trace?: { file: File | null };
}

function Draw() {
  const params = useSearchParams();
  const openId = params.get("plano");
  /** El dibujo que se abre directamente en la ventana de calcar. */
  const [traced, setTraced] = useState<{ id: string; file: File | null } | null>(null);
  // Se lee una vez al abrir: a partir de ahí manda el editor.
  const opened = useMemo(() => (openId ? loadDrawing(openId) : null), [openId]);

  // También al salir con el botón de atrás.
  useEffect(() => forgetBlanks(openId), [openId]);

  const open = useCallback((drawing: PlanDrawing) => {
    // Sin el estado que ya hubiera: con él, Next no se entera del cambio de dirección.
    window.history.pushState({ dibujo: true }, "", `${PATH}?plano=${encodeURIComponent(drawing.id)}`);
  }, []);
  const start = useCallback(
    ({ template, trace }: StartOptions): boolean => {
      const id = newDrawingId();
      const drawing = template ? drawingFromTemplate(template, id, freeDrawingName(template.name), new Date()) : newDrawing(id, freeDrawingName(), new Date());
      if (storeDrawing(drawing)) return false;
      setTraced(trace ? { id, file: trace.file } : null);
      open(drawing);
      return true;
    },
    [open],
  );

  // Se llega con un archivo que no se podía medir: directo a calcarlo.
  const arriving = params.has("calcar");
  const onArrive = useEffectEvent(() => {
    window.history.replaceState(null, "", PATH);
    start({ trace: { file: takePending() } });
  });
  useEffect(() => {
    if (!arriving) return;
    const timer = window.setTimeout(() => onArrive(), 0);
    return () => window.clearTimeout(timer);
  }, [arriving]);

  const exit = useCallback(() => {
    // Si se entró desde la lista, se vuelve atrás; si se llegó por un enlace, se queda en la lista.
    if ((window.history.state as { dibujo?: boolean } | null)?.dibujo) window.history.back();
    else window.history.replaceState(null, "", PATH);
  }, []);

  return (
    <>
      <StartScreen onStart={start} onOpen={open} missing={openId !== null && opened === null} editing={opened !== null} />
      {opened ? <Editor key={opened.id} initial={opened} trace={traced?.id === opened.id ? traced : null} onSave={storeDrawing} onExit={exit} /> : null}
    </>
  );
}
