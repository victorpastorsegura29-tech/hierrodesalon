"use client";

import { useId, useState } from "react";
import { CopyPlus, Ellipsis, Pencil, Plus, Trash2 } from "lucide-react";
import { cuadroName, MAX_CUADROS, type CuadroStore } from "@/lib/cuadro/almacen";
import { defaultDesign, withPlan, type CuadroDesign } from "@/lib/cuadro/diseno";
import type { EditorMessage } from "@/lib/cuadro/editor";
import { snapshotFromExtract } from "@/lib/cuadro/origen";
import { TEMPLATES } from "@/lib/cuadro/plantillas";
import { planPanelProblem, type PlanExtract } from "@/lib/planos/extracto";
import { cn } from "@/lib/utils";
import { control } from "./configuracion";
import { toolButton, toolButtonPrimary } from "./estilos";

interface CuadroBarProps {
  /** Los cuadros guardados, con el abierto al día. */
  store: CuadroStore;
  /** Último plano medido que hay en el dispositivo. */
  extract: PlanExtract | null;
  onSelect: (id: string) => void;
  onAdd: (design: CuadroDesign, message: EditorMessage) => void;
  onDuplicate: () => void;
  onRename: (name: string) => void;
  onRemove: () => void;
}

type Mode = "new" | "rename" | "remove" | null;

/** Botón de la barra: en el móvil, el icono encima del texto para que quepan los cuatro. */
const barButton = cn(toolButton, "min-h-12 max-sm:flex-col max-sm:gap-0.5 max-sm:px-1 max-sm:py-1.5 max-sm:text-[0.75rem]");

const templateButton = "rounded-control border-[1.5px] border-input bg-card p-3 text-left transition-colors duration-[120ms] hover:border-foreground hover:bg-muted";

/** Nombres para la lista: si dos cuadros se llaman igual, el segundo lleva «(2)». */
function listNames(store: CuadroStore): Map<string, string> {
  const seen = new Map<string, number>();
  const names = new Map<string, string>();
  for (const item of store.items) {
    const name = cuadroName(item);
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    names.set(item.id, count > 1 ? `${name} (${count})` : name);
  }
  return names;
}

/** Los cuadros guardados en el dispositivo: abrir otro, empezar uno, copiarlo, ponerle nombre o borrarlo. */
export function CuadroBar({ store, extract, onSelect, onAdd, onDuplicate, onRename, onRemove }: CuadroBarProps) {
  const id = useId();
  const [mode, setMode] = useState<Mode>(null);
  const open = store.items.find((item) => item.id === store.current) ?? store.items[0];
  const [draft, setDraft] = useState("");
  // En el móvil, duplicar, renombrar y borrar van plegados para que el cuadro quede arriba
  const [more, setMore] = useState(false);
  const names = listNames(store);
  const openName = names.get(open.id) ?? cuadroName(open);
  const full = store.items.length >= MAX_CUADROS;
  const toggle = (next: Exclude<Mode, null>) => {
    if (next === "rename") setDraft(open.name);
    setMode((current) => (current === next ? null : next));
  };
  const start = (design: CuadroDesign, text: string) => {
    setMode(null);
    onAdd(design, { tone: "ok", text });
  };

  return (
    <section aria-label="Tus cuadros" className="mt-3 rounded-card border border-border bg-card p-3 sm:mt-8 sm:p-4">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 sm:basis-60">
          <label htmlFor={`${id}-open`} className="label-instrument mb-1.5 block text-muted-foreground">
            Cuadro abierto
            {store.items.length > 1 ? ` · tienes ${store.items.length} guardados` : ""}
          </label>
          <select id={`${id}-open`} className={cn(control, "font-semibold")} value={open.id} onChange={(event) => onSelect(event.target.value)}>
            {store.items.map((item) => (
              <option key={item.id} value={item.id}>
                {names.get(item.id)}
              </option>
            ))}
          </select>
        </div>
        <button type="button" className={cn(barButton, toolButtonPrimary)} aria-expanded={mode === "new"} disabled={full} onClick={() => toggle("new")}>
          <Plus aria-hidden />
          Nuevo
        </button>
        <button type="button" className={cn(barButton, "w-12 sm:hidden")} aria-expanded={more} onClick={() => setMore((open) => !open)}>
          <Ellipsis aria-hidden />
          Más
        </button>
        <div className={cn("grid basis-full grid-cols-3 gap-1.5 sm:flex sm:basis-auto sm:gap-2", !more && "max-sm:hidden")}>
          <button type="button" className={barButton} disabled={full} onClick={onDuplicate}>
            <CopyPlus aria-hidden />
            Duplicar
          </button>
          <button type="button" className={barButton} aria-expanded={mode === "rename"} onClick={() => toggle("rename")}>
            <Pencil aria-hidden />
            Renombrar
          </button>
          <button type="button" className={barButton} aria-expanded={mode === "remove"} onClick={() => toggle("remove")}>
            <Trash2 aria-hidden />
            Borrar
          </button>
        </div>
      </div>
      {full ? <p className="mt-2 text-sm text-muted-foreground">Ya hay {MAX_CUADROS} cuadros guardados. Borra alguno para empezar otro.</p> : null}

      {mode === "new" ? (
        <div className="mt-3 border-t border-border pt-3">
          <p className="text-[0.9375rem] font-semibold text-foreground">Empieza con una instalación parecida y ajústala</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {extract && extract.circuits.length > 0 && planPanelProblem(extract) === null ? (
              <button
                type="button"
                className={cn(templateButton, "border-foreground")}
                onClick={() => start(withPlan(defaultDesign(), snapshotFromExtract(extract)), `Cuadro nuevo con los circuitos de «${extract.unitName}», del plano medido. Pulsa «Cablear todo» o cablea tú borna a borna.`)}
              >
                <span className="block font-semibold text-foreground">Tu plano medido: {extract.unitName}</span>
                <span className="mt-0.5 block text-sm text-muted-foreground">{extract.circuits.length} circuitos con sus PIA y sus secciones, tal como salen del plano.</span>
              </button>
            ) : null}
            {TEMPLATES.map((template) => (
              <button
                key={template.id}
                type="button"
                className={templateButton}
                onClick={() => start(template.build(), `Cuadro nuevo: ${template.name.toLowerCase()}. Ajusta la instalación y pulsa «Cablear todo» o cablea tú borna a borna.`)}
              >
                <span className="block font-semibold text-foreground">{template.name}</span>
                <span className="mt-0.5 block text-sm text-muted-foreground">{template.hint}</span>
              </button>
            ))}
          </div>
          <p className="mt-2 text-sm text-muted-foreground">El cuadro que tienes abierto se queda guardado como está.</p>
        </div>
      ) : null}

      {mode === "rename" ? (
        <form
          className="mt-3 flex flex-wrap items-end gap-2 border-t border-border pt-3"
          onSubmit={(event) => {
            event.preventDefault();
            onRename(draft);
            setMode(null);
          }}
        >
          <div className="min-w-0 flex-1 basis-60">
            <label htmlFor={`${id}-name`} className="mb-1 block text-sm font-medium text-foreground">
              Nombre del cuadro (la obra o el cliente)
            </label>
            <input id={`${id}-name`} className={control} value={draft} maxLength={60} autoFocus placeholder={cuadroName({ ...open, name: "" })} onChange={(event) => setDraft(event.target.value)} />
          </div>
          <button type="submit" className={cn(toolButton, "min-h-12", toolButtonPrimary)}>
            Guardar nombre
          </button>
          <button type="button" className={cn(toolButton, "min-h-12")} onClick={() => setMode(null)}>
            Cancelar
          </button>
          <p className="basis-full text-sm text-muted-foreground">Sale en la lista, en el PDF y en el presupuesto. Vacío, el cuadro se llama como su instalación.</p>
        </form>
      ) : null}

      {mode === "remove" ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
          <p className="min-w-0 flex-1 basis-60 text-[0.9375rem] text-foreground">
            ¿Borrar «{openName}» con sus cables? No se puede deshacer.{store.items.length === 1 ? " Es el único: en su lugar queda el piso de ejemplo." : ""}
          </p>
          <button
            type="button"
            className={cn(toolButton, "min-h-12 border-bad-text font-semibold text-bad-text")}
            onClick={() => {
              setMode(null);
              onRemove();
            }}
          >
            <Trash2 aria-hidden />
            Sí, borrarlo
          </button>
          <button type="button" className={cn(toolButton, "min-h-12")} onClick={() => setMode(null)}>
            No, dejarlo
          </button>
        </div>
      ) : null}

      {store.unreadable.length > 0 ? (
        <p className="mt-3 rounded-control bg-muted px-3 py-2.5 text-sm leading-relaxed text-foreground">
          {store.unreadable.length === 1 ? "Hay 1 cuadro guardado" : `Hay ${store.unreadable.length} cuadros guardados`} que esta versión no sabe abrir. No se ha borrado: sigue en este dispositivo.
        </p>
      ) : null}
    </section>
  );
}
