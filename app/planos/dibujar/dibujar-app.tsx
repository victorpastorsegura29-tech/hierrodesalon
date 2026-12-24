"use client";

// Dibujar el plano: la entrada (empezar o seguir con uno guardado) y el editor.
// El plano abierto va en la dirección (?plano=...): así el botón de atrás cierra
// el editor y al recargar se sigue donde se estaba.

import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useMemo, useSyncExternalStore } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { newDrawing, type PlanDrawing } from "@/lib/planos/dibujo/modelo";
import { drawingFromTemplate, type DrawingTemplate } from "@/lib/planos/dibujo/plantillas";
import { Editor } from "./editor";
import { StartScreen } from "./inicio";
import { freeDrawingName, loadDrawing, newDrawingId, storeDrawing } from "./usar-dibujos";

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

function Draw() {
  const openId = useSearchParams().get("plano");
  // Se lee una vez al abrir: a partir de ahí manda el editor.
  const opened = useMemo(() => (openId ? loadDrawing(openId) : null), [openId]);

  const open = useCallback((drawing: PlanDrawing) => {
    // Sin el estado que ya hubiera: con él, Next no se entera del cambio de dirección.
    window.history.pushState({ dibujo: true }, "", `${PATH}?plano=${encodeURIComponent(drawing.id)}`);
  }, []);
  const start = useCallback(
    (template?: DrawingTemplate): boolean => {
      const id = newDrawingId();
      const drawing = template ? drawingFromTemplate(template, id, freeDrawingName(template.name), new Date()) : newDrawing(id, freeDrawingName(), new Date());
      if (storeDrawing(drawing)) return false;
      open(drawing);
      return true;
    },
    [open],
  );
  const exit = useCallback(() => {
    // Si se entró desde la lista, se vuelve atrás; si se llegó por un enlace, se queda en la lista.
    if ((window.history.state as { dibujo?: boolean } | null)?.dibujo) window.history.back();
    else window.history.replaceState(null, "", PATH);
  }, []);

  return (
    <>
      <StartScreen onStart={start} onOpen={open} missing={openId !== null && opened === null} />
      {opened ? <Editor key={opened.id} initial={opened} onSave={storeDrawing} onExit={exit} /> : null}
    </>
  );
}
