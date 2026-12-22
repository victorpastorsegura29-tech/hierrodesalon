"use client";

// Plantillas de presupuesto: guardar el que está abierto con un nombre y
// empezar uno nuevo con sus partidas (ver lib/presupuesto/plantillas.ts).

import { useState } from "react";
import { Copy, Trash2, X } from "lucide-react";
import { TextInput } from "@/app/documentos/campos";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatNumber } from "@/lib/formato";
import { MAX_TEMPLATE_NAME, type SavedBudget } from "@/lib/presupuesto/guardados";
import { templateNamed } from "@/lib/presupuesto/plantillas";
import { cn } from "@/lib/utils";

interface BudgetTemplatesProps {
  templates: ReadonlyArray<SavedBudget>;
  /** ¿El presupuesto abierto tiene partidas que guardar? */
  canSave: boolean;
  onUse: (template: SavedBudget) => void;
  /** Guarda el presupuesto abierto como plantilla. Devuelve un texto si no se ha podido. */
  onSave: (name: string) => string | null;
  onDelete: (template: SavedBudget) => void;
  onClose: () => void;
}

export function BudgetTemplates({ templates, canSave, onUse, onSave, onDelete, onClose }: BudgetTemplatesProps) {
  const [name, setName] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  /** Plantilla que se ha pedido borrar: se confirma antes. */
  const [deleting, setDeleting] = useState<string | null>(null);
  const clean = name.trim();
  const existing = clean ? templateNamed(templates, clean) : undefined;

  const save = () => {
    const problem = onSave(clean);
    setNote(problem ? { ok: false, text: problem } : { ok: true, text: existing ? `«${clean}» lleva ahora las partidas de este presupuesto.` : `Guardada como «${clean}».` });
    if (!problem) setName("");
  };

  return (
    <Card className="p-4 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-foreground">Plantillas</h2>
          <p className="mt-0.5 text-sm leading-snug text-muted-foreground">Las partidas y las condiciones de un trabajo que repites, sin cliente ni obra.</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Cerrar las plantillas" className="-mt-1 -mr-1 inline-flex size-11 shrink-0 items-center justify-center rounded-control hover:bg-muted">
          <X aria-hidden className="size-5" />
        </button>
      </div>

      {templates.length > 0 ? (
        <ul className="mt-3 divide-y divide-border border-y border-border">
          {templates.map((template) => (
            <li key={template.id} data-template={template.template ?? ""} className={cn("flex items-center gap-x-3 gap-y-1 py-2", deleting === template.id && "flex-wrap")}>
              <span className="min-w-0 flex-1">
                <span className="block text-[0.9375rem] font-semibold break-words text-foreground">{template.template}</span>
                <span className="block text-sm text-muted-foreground">
                  {template.settings.extras.length === 1 ? "1 partida" : `${template.settings.extras.length} partidas`} · {formatNumber(template.total, 2)} €
                </span>
              </span>
              {deleting === template.id ? (
                <>
                  <Button
                    size="compact"
                    variant="outline"
                    onClick={() => {
                      onDelete(template);
                      setDeleting(null);
                    }}
                  >
                    Sí, borrarla
                  </Button>
                  <Button size="compact" variant="ghost" onClick={() => setDeleting(null)}>
                    No
                  </Button>
                </>
              ) : (
                <>
                  <Button size="compact" variant="outline" className="shrink-0" onClick={() => onUse(template)}>
                    <Copy aria-hidden />
                    Usar
                  </Button>
                  <button
                    type="button"
                    onClick={() => setDeleting(template.id)}
                    aria-label={`Borrar la plantilla ${template.template ?? ""}`}
                    className="inline-flex size-11 shrink-0 items-center justify-center rounded-control text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <Trash2 aria-hidden className="size-5" />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">Todavía no tienes ninguna. Prepara un presupuesto que repitas a menudo, por ejemplo un cambio de cuadro, y guárdalo aquí con un nombre.</p>
      )}

      {canSave ? (
        <form
          className="mt-4 flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (clean) save();
          }}
        >
          <TextInput
            className="min-w-0 flex-1 basis-56"
            label="Guardar el presupuesto abierto como plantilla"
            placeholder="Cambio de cuadro, vivienda básica"
            value={name}
            onChange={(value) => {
              setName(value.slice(0, MAX_TEMPLATE_NAME));
              setNote(null);
            }}
          />
          <Button type="submit" size="compact" disabled={!clean}>
            {existing ? "Sustituir la que hay" : "Guardar plantilla"}
          </Button>
        </form>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">Para guardar una, el presupuesto abierto necesita alguna partida.</p>
      )}
      {note ? (
        <p role={note.ok ? "status" : "alert"} className={note.ok ? "mt-2 text-sm font-medium text-ok-text" : "mt-2 text-sm font-medium text-bad-text"}>
          {note.text}
        </p>
      ) : null}
    </Card>
  );
}
