// Los cuadros que se pueden enseñar en la pared: los que la persona tiene
// guardados en este dispositivo, las plantillas de /cuadro y el que venga en el
// enlace. Los suyos van escritos enteros (lib/pared/cuadro), no por su número:
// así la dirección y el código QR valen en cualquier otro dispositivo.

import { CUADROS_STORAGE_KEY, cuadroName, readStore } from "@/lib/cuadro/almacen";
import { CUADRO_STORAGE_KEY, setupOf, type CuadroDesign } from "@/lib/cuadro/diseno";
import { buildPanel } from "@/lib/cuadro/modelo";
import { TEMPLATES } from "@/lib/cuadro/plantillas";
import { packPanel, unpackPanel, type PanelModel } from "@/lib/pared/cuadro";

export interface PanelGroup {
  label: string;
  options: { value: string; label: string }[];
}

const modelOf = (design: CuadroDesign, name: string): PanelModel => ({ panel: buildPanel(setupOf(design), design.extras), breakerModules: design.breakerModules, name });

function savedCuadros(): PanelModel[] {
  try {
    const [raw, legacy] = [localStorage.getItem(CUADROS_STORAGE_KEY), localStorage.getItem(CUADRO_STORAGE_KEY)];
    // Sin nada guardado saldría el de ejemplo, que ya está en las plantillas.
    return raw || legacy ? readStore(raw, legacy, new Date()).store.items.map((item) => modelOf(item.design, cuadroName(item))) : [];
  } catch {
    // El navegador no deja leer lo guardado: solo las plantillas.
    return [];
  }
}

export function panelGroups(): PanelGroup[] {
  // Dos iguales y con el mismo nombre se ven igual: sale uno.
  const saved = [...new Map(savedCuadros().map((model) => [packPanel(model), model.name]))].map(([value, label]) => ({ value, label }));
  return [...(saved.length > 0 ? [{ label: "Tus cuadros", options: saved }] : []), { label: "De ejemplo", options: TEMPLATES.map(({ id, name }) => ({ value: id, label: name })) }];
}

/** Con el que viene en el enlace, si no es ninguno de esos. */
export function withLinked(groups: readonly PanelGroup[], id: string): readonly PanelGroup[] {
  if (groups.some(({ options }) => options.some(({ value }) => value === id))) return groups;
  const linked = unpackPanel(id);
  return linked ? [{ label: "El del enlace", options: [{ value: id, label: linked.name || "Cuadro" }] }, ...groups] : groups;
}

/** El cuadro elegido o, si no se entiende, el primero de ejemplo. */
export function panelModel(id: string): PanelModel {
  const [first] = TEMPLATES;
  const template = TEMPLATES.find((item) => item.id === id);
  return (template ? null : unpackPanel(id)) ?? modelOf((template ?? first).build(), (template ?? first).name);
}
