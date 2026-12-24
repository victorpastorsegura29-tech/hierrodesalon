"use client";

import { useEffect, useRef, type MouseEvent } from "react";
import { Button } from "@/components/ui/button";

/** Dos botones grandes para cuando el dedo cae entre dos bornas. */
export function TerminalChooser({ options, onChoose, onClose }: { options: { id: string; label: string }[]; onChoose: (id: string) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  // Un doble toque en el cuadro no debe elegir (ni cerrar) lo que aún no se ha visto.
  const openedAt = useRef(0);
  const tooSoon = (event: MouseEvent) => event.detail > 0 && event.timeStamp - openedAt.current < 400;
  useEffect(() => {
    openedAt.current = performance.now();
    dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="que-borna"
      onClose={onClose}
      // Tocar fuera de la hoja la cierra.
      onClick={(event) => event.target === event.currentTarget && !tooSoon(event) && onClose()}
      className="mx-auto mt-auto mb-0 w-full max-w-md rounded-t-card border border-border bg-card p-0 text-foreground shadow-raised backdrop:bg-black/40 sm:mb-auto sm:rounded-card"
    >
      <div className="flex flex-col gap-2 p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
        <h2 id="que-borna" className="text-base font-bold">
          ¿Qué borna?
        </h2>
        {options.map((option) => (
          <Button key={option.id} variant="outline" className="h-auto min-h-16 justify-start text-left text-base whitespace-normal" onClick={(event) => !tooSoon(event) && onChoose(option.id)}>
            {option.label}
          </Button>
        ))}
        <Button variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
      </div>
    </dialog>
  );
}
