// Un archivo que se ha elegido en otra página (un PDF escaneado que /planos no
// puede medir) y se quiere calcar: se pasa en memoria, sin guardarlo.

let pending: File | null = null;

/** Dirección que abre el editor con ese archivo para calcarlo. */
export const TRACE_HREF = "/planos/dibujar?calcar=1";

export function leaveForTracing(file: File | null): void {
  pending = file;
}

export function takePending(): File | null {
  const file = pending;
  pending = null;
  return file;
}
