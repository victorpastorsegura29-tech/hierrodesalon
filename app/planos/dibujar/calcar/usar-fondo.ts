"use client";

import { useEffect, useMemo, useState } from "react";
import { magnetOf, type Magnet } from "@/lib/planos/calco/iman";
import { inkBox, shrinkToGray, type Gray } from "@/lib/planos/calco/imagen";
import { growBox, type Box } from "@/lib/planos/dibujo/geometria";
import type { DrawnUnderlay } from "@/lib/planos/dibujo/modelo";
import { openPhoto, release } from "./abrir-imagen";
import { getUnderlay } from "./fondos";

/** Lado de la imagen en la que se buscan las paredes, en puntos: a un centímetro por punto en una vivienda corriente. */
const MAGNET_SIDE = 2000;

export interface LoadedUnderlay {
  url: string;
  /** Las paredes que se ven en ella. */
  magnet: Magnet;
  /** Dónde está el dibujo, en metros: la hoja sin sus márgenes. */
  ink: Box;
}

/** Aire que se deja alrededor del dibujo, en metros. */
const INK_MARGIN_M = 0.6;

/** La imagen que se calca, traída de este dispositivo. `missing`: aquí no está. */
export function useUnderlay(underlay: DrawnUnderlay | undefined): { loaded: LoadedUnderlay | null; missing: boolean } {
  const id = underlay?.imageId ?? null;
  const [state, setState] = useState<{ id: string; image: { url: string; gray: Gray } | null } | null>(null);

  useEffect(() => {
    if (id === null) return;
    let alive = true;
    let url: string | null = null;
    void (async () => {
      let image: { url: string; gray: Gray } | null = null;
      try {
        const stored = await getUnderlay(id);
        if (stored) {
          const opened = await openPhoto(new Blob([stored.bytes], { type: "image/jpeg" }));
          if (!alive) return release(opened);
          url = opened.url;
          image = { url, gray: shrinkToGray(opened.picture, MAGNET_SIDE) };
        }
      } catch {
        // Sin la imagen se sigue dibujando igual.
      }
      if (alive) setState({ id, image });
    })();
    return () => {
      alive = false;
      if (!url) return;
      URL.revokeObjectURL(url);
      // Si vuelve (al deshacer), se abre otra vez: esa dirección ya no vale.
      setState((current) => (current?.id === id ? null : current));
    };
  }, [id]);

  const current = state && state.id === id ? state : null;
  const image = current?.image ?? null;
  const { x = 0, y = 0, width = 1, height = 1, metersPerPixel = 1 } = underlay ?? {};
  const ink = useMemo(() => (image ? inkBox(image.gray) : null), [image]);
  const loaded = useMemo(() => {
    if (!image) return null;
    const [w, h] = [width * metersPerPixel, height * metersPerPixel];
    const whole = { minX: x, minY: y, maxX: x + w, maxY: y + h };
    return { url: image.url, magnet: magnetOf(image.gray, { x, y, width, metersPerPixel }), ink: ink ? growBox({ minX: x + ink.minX * w, minY: y + ink.minY * h, maxX: x + ink.maxX * w, maxY: y + ink.maxY * h }, INK_MARGIN_M) : whole };
  }, [image, ink, x, y, width, height, metersPerPixel]);
  return { loaded, missing: current !== null && image === null };
}
