"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { History, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { versions, versionScope, type Version } from "@/lib/dispositivo/versiones";

interface Props<T> {
  documentId: string;
  description: string;
  value: unknown;
  parse: (data: unknown) => T | null;
  restore: (value: T) => void;
}

export function Versiones<T>({ documentId, description, value, parse, restore }: Props<T>) {
  const dialog = useRef<HTMLDialogElement>(null);
  const current = useRef(value);
  useLayoutEffect(() => { current.current = value; }, [value]);
  const [rows, setRows] = useState<Version[]>([]);
  const [name, setName] = useState("");
  const [scope, setScope] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [recovered, setRecovered] = useState(false);
  const [message, setMessage] = useState("");
  const [choice, setChoice] = useState<{ row: Version; remove: boolean } | null>(null);

  async function run(operation: "list" | "save" | "confirm") {
    setRecovered(false);
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const key = versionScope(documentId);
      if (operation === "list") {
        setScope(key);
        setRows([]);
        setChoice(null);
        setName("");
        dialog.current?.showModal();
        setRows(await versions(key));
        return;
      }
      if (key !== scope) {
        setError("Ha cambiado la cuenta. Cierra y vuelve a abrir el historial.");
        return;
      }
      if (choice?.remove) {
        setRows(await versions(key, { remove: choice.row.id }));
        setChoice(null);
        return;
      }
      const data = JSON.stringify(value);
      const previous = choice ? parse(JSON.parse(choice.row.data)) : null;
      if (!parse(JSON.parse(data)) || (choice && !previous)) {
        setError("No se puede leer esta versión. Se conserva el trabajo actual.");
        return;
      }
      const save = { scope: key, name: choice ? "Antes de recuperar" : name.trim(), date: Date.now(), data };
      setRows(await versions(key, { save }));
      setName("");
      setChoice(null);
      if (previous) {
        if (!dialog.current?.open || JSON.stringify(current.current) !== data || versionScope(documentId) !== key) {
          setError("El trabajo ha cambiado. Vuelve a elegir la versión.");
          return;
        }
        restore(previous);
        dialog.current.close();
        setRecovered(true);
        setMessage("Versión recuperada. La anterior está en el historial.");
      } else {
        setMessage("Versión guardada en este dispositivo.");
      }
    } catch {
      setError("No se pudo completar la operación. Comprueba el espacio y los permisos del navegador.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-w-0">
      <Button variant="outline" size="compact" onClick={() => run("list")} disabled={busy}>
        <History aria-hidden /> Versiones
      </Button>
      {recovered && <p role="status" className="mt-1 text-sm">{message}</p>}
      <dialog ref={dialog} aria-label="Historial de versiones" onCancel={event => { if (busy) event.preventDefault(); }}
        className="m-auto max-h-[85dvh] w-[min(30rem,94vw)] overflow-y-auto rounded-card border border-border bg-card p-4 text-foreground shadow-raised backdrop:bg-black/50">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold">Historial de versiones</h2>
          <button type="button" className="grid size-11 shrink-0 place-items-center" aria-label="Cerrar historial" disabled={busy} onClick={() => dialog.current?.close()}><X aria-hidden /></button>
        </div>
        <p className="mb-4 text-sm text-muted-foreground">{description} Las versiones se guardan en este navegador y van en la copia de seguridad (página «Copia»). No se suben a tu cuenta.</p>
        {choice ? (
          <div className="space-y-3">
            <p className="break-words font-semibold">{choice.remove ? "¿Borrar" : "¿Recuperar"} «{choice.row.name}»?</p>
            <p className="text-sm">{choice.remove ? "Se eliminará esta versión del historial." : "Antes guardaremos una copia del estado actual. La recuperación se aplicará como una edición y se sincronizará si corresponde."}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="compact" disabled={busy} onClick={() => run("confirm")}>{choice.remove ? "Sí, borrar" : "Sí, recuperar"}</Button>
              <Button variant="outline" size="compact" disabled={busy} onClick={() => setChoice(null)}>Cancelar</Button>
            </div>
          </div>
        ) : (
          <>
            <label className="block text-sm font-medium">Nombre de la versión
              <input value={name} onChange={event => setName(event.target.value)} maxLength={70} disabled={busy}
                onKeyDown={event => {
                  // Sin <form>, para no meter uno dentro del formulario de la página
                  if (event.key !== "Enter" || event.nativeEvent.isComposing || busy || !name.trim()) return;
                  event.preventDefault();
                  void run("save");
                }}
                placeholder="Ej. Primera visita" className="mt-1 mb-2 min-h-12 w-full rounded-control border border-input bg-card px-3 text-base" />
            </label>
            <Button size="compact" disabled={busy || !name.trim()} onClick={() => run("save")}>Guardar versión</Button>
            <ul className="mt-4 divide-y divide-border">
              {rows.map(row => (
                <li key={row.id} className="py-3">
                  <p className="break-words font-semibold">{row.name}</p>
                  <p className="text-sm text-muted-foreground">{new Date(row.date).toLocaleString("es-ES")}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button variant="outline" size="compact" disabled={busy} onClick={() => setChoice({ row, remove: false })}>Recuperar</Button>
                    <Button variant="ghost" size="compact" disabled={busy} onClick={() => setChoice({ row, remove: true })}>Borrar versión</Button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
        {message && <p role="status">{message}</p>}
        {busy && <p role="status">Procesando…</p>}
        {error && <p role="alert" className="mt-3 text-sm text-bad-text">{error}</p>}
      </dialog>
    </div>
  );
}
