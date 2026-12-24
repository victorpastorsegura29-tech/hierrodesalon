"use client";

// Lo que cambia el ambiente del modelo 3D: de noche, los muebles y, con un
// edificio entero a la vista, su fachada. Como la barra de vistas, no carga el
// visor: habla con él a través de `viewStore`. En el móvil va recogido en un
// menú, para no quitarle sitio al modelo.

import { useId, useSyncExternalStore, type ComponentType } from "react";
import { Building2, Check, Ellipsis, Moon, Sofa } from "lucide-react";
import { cn } from "@/lib/utils";
import { viewStore } from "./estado";
import { useMenu } from "./menu";

type Icon = ComponentType<{ className?: string; "aria-hidden"?: boolean }>;

interface Tool {
  key: string;
  label: string;
  Icon: Icon;
  pressed: boolean;
  onPress: () => void;
}

function useTools(): Tool[] {
  const { night, furniture, facade, block } = useSyncExternalStore(viewStore.subscribe, viewStore.get, viewStore.get);
  return [
    // Con varias plantas a la vez no se ponen muebles: su sitio lo ocupa la fachada.
    block
      ? { key: "facade", label: "Fachada", Icon: Building2, pressed: facade, onPress: () => viewStore.setFacade(!facade) }
      : { key: "furniture", label: "Muebles", Icon: Sofa, pressed: furniture, onPress: () => viewStore.setFurniture(!furniture) },
    { key: "night", label: "De noche", Icon: Moon, pressed: night, onPress: () => viewStore.setNight(!night) },
  ];
}

/** Pantalla ancha: cada cosa con su botón. */
export function ToolButtons() {
  const tools = useTools();
  return tools.map((tool) => (
    <button
      key={tool.key}
      type="button"
      aria-pressed={tool.pressed}
      onClick={tool.onPress}
      className={cn(
        "inline-flex min-h-11 items-center gap-2 rounded-control border-[1.5px] px-3 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-sm:hidden [&_svg]:size-[1.125rem] [&_svg]:shrink-0",
        tool.pressed ? "border-primary bg-primary text-primary-foreground" : "border-input bg-card text-foreground hover:bg-muted",
      )}
    >
      <tool.Icon aria-hidden />
      {tool.label}
    </button>
  ));
}

/** Móvil: un solo botón que las despliega. */
export function ToolsMenu() {
  const tools = useTools();
  const menuId = useId();
  const { open, setOpen, close, triggerRef, menuRef, onKeyDown } = useMenu('[role="menuitemcheckbox"]');
  return (
    // Siempre a la derecha: en una pantalla muy estrecha pasa a otra fila y su menú se abriría fuera.
    <div className="relative ml-auto sm:hidden">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label="Más opciones del modelo"
        onClick={() => setOpen((value) => !value)}
        className="grid size-11 place-items-center rounded-control border-[1.5px] border-input bg-card text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&_svg]:size-5"
      >
        <Ellipsis aria-hidden />
      </button>
      {open ? (
        <div ref={menuRef} id={menuId} role="menu" aria-label="Más opciones del modelo" onKeyDown={onKeyDown} className="absolute top-full right-0 z-30 mt-1.5 w-56 rounded-control border border-border bg-card p-1 shadow-raised">
          {tools.map((tool) => (
            <button
              key={tool.key}
              type="button"
              role="menuitemcheckbox"
              aria-checked={tool.pressed}
              onClick={() => {
                close();
                tool.onPress();
              }}
              className={cn(
                "flex min-h-11 w-full items-center gap-2.5 rounded-thumb px-2.5 text-left text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring [&_svg]:size-[1.125rem] [&_svg]:shrink-0",
                tool.pressed ? "bg-primary-soft text-foreground" : "text-foreground hover:bg-muted",
              )}
            >
              <tool.Icon aria-hidden className={tool.pressed ? "text-primary" : "text-muted-foreground"} />
              <span className="flex-1">{tool.label}</span>
              {tool.pressed ? <Check aria-hidden className="text-primary" /> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
