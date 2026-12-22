"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button, type ButtonProps } from "./button";

interface DeleteButtonProps extends Pick<ButtonProps, "className" | "size" | "block"> {
  onConfirm: () => void;
  label?: string;
  /** Lo que pide al pulsarlo la primera vez. */
  confirmLabel?: string;
}

/**
 * Botón de borrar en dos pasos, sin ventanas del navegador. Si lo que se borra
 * puede cambiar sin salir de la página, se monta con `key` = su id: así el
 * «pulsa otra vez» de uno no vale para el siguiente.
 */
export function DeleteButton({ onConfirm, label = "Borrar", confirmLabel = "Pulsa otra vez para borrar", ...props }: DeleteButtonProps) {
  const [armed, setArmed] = useState(false);
  const press = () => {
    if (!armed) {
      setArmed(true);
      return;
    }
    setArmed(false);
    onConfirm();
  };
  return (
    <Button variant="ghost" {...props} onClick={press} onBlur={() => setArmed(false)}>
      <Trash2 aria-hidden />
      {armed ? confirmLabel : label}
    </Button>
  );
}
