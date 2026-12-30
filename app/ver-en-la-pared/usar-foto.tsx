"use client";

// Hacer la foto de la pared, o elegir una que ya esté hecha, y abrirla.

import { useRef, useState, type ChangeEvent, type RefObject } from "react";
import { countError } from "@/lib/medida/cliente";
import type { WallPhoto } from "./foto/abrir";

const FAILED = "No se ha podido abrir esa foto. Prueba con otra.";

export function useWallPhoto() {
  const [photo, setPhoto] = useState<WallPhoto | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  /** Cambia de foto o, con `null`, la cierra. La que había se suelta. */
  const change = (next: WallPhoto | null) => {
    if (photo) URL.revokeObjectURL(photo.image.url);
    setPhoto(next);
  };

  const open = async (file: File) => {
    setBusy(true);
    setProblem(null);
    try {
      // Lo que lee la foto pesa: se pide al hacer falta.
      const { openWallPhoto, OpenImageError } = await import("./foto/abrir");
      try {
        change(await openWallPhoto(file));
      } catch (cause) {
        // Un archivo que no es una foto, o que está roto, no es un fallo de la web.
        if (!(cause instanceof OpenImageError)) throw cause;
        setProblem(cause.message);
      }
    } catch (cause) {
      countError(cause);
      setProblem(FAILED);
    } finally {
      setBusy(false);
    }
  };

  return {
    photo,
    change,
    busy,
    problem,
    take: () => camera.current?.click(),
    choose: () => gallery.current?.click(),
    /** Los campos de archivo, que no se ven: van en cualquier sitio de la página. */
    inputs: (
      <>
        <PhotoInput ref={camera} capture onPick={open} />
        <PhotoInput ref={gallery} onPick={open} />
      </>
    ),
  };
}

/** Campo de archivo escondido: se abre desde un botón. `capture`: directo a la cámara. */
export function PhotoInput({ ref, capture = false, onPick }: { ref: RefObject<HTMLInputElement | null>; capture?: boolean; onPick: (file: File) => void }) {
  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Que se pueda volver a elegir la misma.
    event.target.value = "";
    if (file) onPick(file);
  };
  return <input ref={ref} type="file" accept="image/*" capture={capture ? "environment" : undefined} className="sr-only" tabIndex={-1} aria-hidden onChange={pick} />;
}
