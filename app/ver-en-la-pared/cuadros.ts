// Los cuadros que se pueden enseñar en la pared: los que la persona tiene
// guardados en este dispositivo y las plantillas de /cuadro.

import { CUADROS_STORAGE_KEY, cuadroName, readStore } from "@/lib/cuadro/almacen";
import { CUADRO_STORAGE_KEY, setupOf, type CuadroDesign } from "@/lib/cuadro/diseno";
import { buildPanel } from "@/lib/cuadro/modelo";
import { TEMPLATES } from "@/lib/cuadro/plantillas";
import type { PanelModel } from "./piezas";

interface PanelOption {
  value: string;
  label: string;
}

function savedCuadros() {
  try {
    const [raw, legacy] = [localStorage.getItem(CUADROS_STORAGE_KEY), localStorage.getItem(CUADRO_STORAGE_KEY)];
    // Sin nada guardado saldría el de ejemplo, que ya está en las plantillas.
    return raw || legacy ? readStore(raw, legacy, new Date()).store.items : [];
  } catch {
    // El navegador no deja leer lo guardado: solo las plantillas.
    return [];
  }
}

const mine = (id: string) => `mio-${id}`;

export function panelOptions(): { label: string; options: PanelOption[] }[] {
  const saved = savedCuadros().map((item) => ({ value: mine(item.id), label: cuadroName(item) }));
  return [...(saved.length > 0 ? [{ label: "Tus cuadros", options: saved }] : []), { label: "De ejemplo", options: TEMPLATES.map(({ id, name }) => ({ value: id, label: name })) }];
}

const modelOf = (design: CuadroDesign, name: string): PanelModel => ({ panel: buildPanel(setupOf(design), design.extras), breakerModules: design.breakerModules, name });

/** El cuadro con ese nombre o, si no está en este dispositivo, el primero de ejemplo. */
export function panelModel(id: string): PanelModel {
  const saved = savedCuadros().find((item) => mine(item.id) === id);
  if (saved) return modelOf(saved.design, cuadroName(saved));
  const template = TEMPLATES.find((item) => item.id === id) ?? TEMPLATES[0];
  return modelOf(template.build(), template.name);
}
