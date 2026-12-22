"use client";

// Fotos de un parte o de un acta: hacerlas con el móvil o elegirlas, ponerles
// un pie y quitarlas. Se reducen y se guardan en este dispositivo
// (lib/fotos); el parte solo guarda su ficha.
//
// Se monta con `key` = id del parte: si se abre otro mientras se prepara una
// foto, esa foto no acaba en el que no es.

import { useEffect, useRef, useState } from "react";
import { Camera, ImageOff, ImagePlus, Trash2 } from "lucide-react";
import { TextInput } from "@/app/documentos/campos";
import { Button } from "@/components/ui/button";
import { persistQuietly } from "@/lib/dispositivo/persistir";
import { deletePhoto, getPhotos, PhotoStoreError, putPhoto, type PhotoOwner } from "@/lib/fotos/almacen";
import { CAPTION_SUGGESTIONS, MAX_CAPTION, MAX_PHOTOS, newPhotoId, type Photo } from "@/lib/fotos/fotos";
import { PhotoReadError, reducePhoto } from "@/lib/fotos/reducir";

interface PhotoFieldProps {
  owner: PhotoOwner;
  ownerId: string;
  photos: ReadonlyArray<Photo>;
  onChange: (recipe: (photos: Photo[]) => Photo[]) => void;
  /** Firmado: se ven, pero no se cambian. */
  disabled?: boolean;
}

/** Dirección de cada imagen para enseñarla; null si no está en este dispositivo. */
type Shown = Record<string, string | null>;

export function PhotoField({ owner, ownerId, photos, onChange, disabled = false }: PhotoFieldProps) {
  const [shown, setShown] = useState<Shown>({});
  const [busy, setBusy] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  const urls = useRef(new Map<string, string>());
  // Lo último que hay, para no pasarse del máximo si se eligen muchas a la vez
  const latest = useRef({ count: photos.length, disabled });
  useEffect(() => {
    latest.current = { count: photos.length, disabled };
  }, [photos.length, disabled]);

  useEffect(() => {
    alive.current = true;
    const made = urls.current;
    return () => {
      alive.current = false;
      for (const url of made.values()) URL.revokeObjectURL(url);
      made.clear();
    };
  }, []);

  const show = (id: string, bytes: ArrayBuffer | null) => {
    let url: string | null = null;
    if (bytes) {
      url = urls.current.get(id) ?? URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
      urls.current.set(id, url);
    }
    setShown((current) => ({ ...current, [id]: url }));
  };

  const pending = photos.filter((photo) => shown[photo.id] === undefined).map((photo) => photo.id).join(" ");
  useEffect(() => {
    if (!pending) return;
    const ids = pending.split(" ");
    let current = true;
    getPhotos(ids)
      .catch(() => new Map<string, never>())
      .then((found) => {
        if (current && alive.current) for (const id of ids) show(id, found.get(id)?.bytes ?? null);
      });
    return () => {
      current = false;
    };
  }, [pending]);

  const add = async (files: File[]) => {
    setError(null);
    const room = MAX_PHOTOS - latest.current.count;
    if (files.length > room) setError(room > 0 ? `Caben ${MAX_PHOTOS} fotos: se añaden las ${room} primeras.` : `Caben ${MAX_PHOTOS} fotos. Quita alguna para añadir otra.`);
    const chosen = files.slice(0, Math.max(0, room));
    setBusy(chosen.length);
    for (const file of chosen) {
      try {
        const reduced = await reducePhoto(file);
        const id = newPhotoId();
        await putPhoto({ id, owner, ownerId, ...reduced, createdAt: new Date().toISOString() });
        if (!alive.current || latest.current.disabled) {
          // Se ha abierto otro parte o se ha firmado mientras tanto: esta foto no es de nadie
          await deletePhoto(id);
          break;
        }
        persistQuietly();
        show(id, reduced.bytes);
        onChange((list) => [...list, { id, caption: "", width: reduced.width, height: reduced.height }].slice(0, MAX_PHOTOS));
      } catch (cause) {
        if (!alive.current) return;
        setError(cause instanceof PhotoReadError || cause instanceof PhotoStoreError ? cause.message : "No se ha podido añadir la foto.");
      }
      setBusy((left) => Math.max(0, left - 1));
    }
    if (alive.current) setBusy(0);
  };

  const remove = (id: string) => {
    onChange((list) => list.filter((photo) => photo.id !== id));
    void deletePhoto(id).catch(() => {});
  };

  const pick = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    if (files.length > 0) void add(files);
  };

  const elsewhere = photos.filter((photo) => shown[photo.id] === null).length;
  const full = photos.length >= MAX_PHOTOS;

  return (
    <div className="grid gap-4">
      {photos.length > 0 ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map((photo, index) => {
            const url = shown[photo.id];
            const name = photo.caption.trim() || `foto ${index + 1}`;
            return (
              <li key={photo.id} data-photo={photo.id} className="grid content-start gap-2 rounded-control border border-border p-2">
                <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-[6px] bg-muted">
                  {url ? (
                    // eslint-disable-next-line @next/next/no-img-element -- imagen de este dispositivo
                    <img src={url} alt={`Foto: ${name}`} className="size-full object-contain" />
                  ) : url === null ? (
                    <span className="flex flex-col items-center gap-1.5 px-2 text-center text-xs leading-snug text-muted-foreground">
                      <ImageOff aria-hidden className="size-6" />
                      Está en otro dispositivo
                    </span>
                  ) : null}
                  {disabled ? null : (
                    <button
                      type="button"
                      onClick={() => remove(photo.id)}
                      aria-label={`Quitar ${name}`}
                      className="absolute top-1 right-1 inline-flex size-11 items-center justify-center rounded-control border border-border bg-card text-foreground hover:bg-muted"
                    >
                      <Trash2 aria-hidden className="size-5" />
                    </button>
                  )}
                </div>
                {/* Sin título a la vista: en el móvil hay dos fotos por fila y el campo se queda sin sitio */}
                <TextInput
                  hideLabel
                  label={`Pie de la foto ${index + 1}`}
                  placeholder="Pie de foto"
                  value={photo.caption}
                  suggestions={CAPTION_SUGGESTIONS}
                  onChange={(value) => onChange((list) => list.map((item) => (item.id === photo.id ? { ...item, caption: value.slice(0, MAX_CAPTION) } : item)))}
                />
              </li>
            );
          })}
        </ul>
      ) : null}

      {disabled ? (
        photos.length === 0 ? (
          <p className="text-sm text-muted-foreground">Sin fotos.</p>
        ) : null
      ) : (
        <div className="flex flex-wrap gap-3">
          {/* Con ratón no hay cámara que abrir: solo se eligen archivos */}
          <Button variant="outline" className="hidden pointer-coarse:inline-flex" onClick={() => camera.current?.click()} disabled={full} loading={busy > 0}>
            <Camera aria-hidden />
            Hacer una foto
          </Button>
          <Button variant="outline" onClick={() => gallery.current?.click()} disabled={full} loading={busy > 0}>
            <ImagePlus aria-hidden />
            Elegir fotos
          </Button>
          <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={pick} />
          <input ref={gallery} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden onChange={pick} />
        </div>
      )}

      {error ? (
        <p role="alert" className="text-sm font-medium text-bad-text">
          {error}
        </p>
      ) : null}
      {elsewhere > 0 ? (
        <p className="text-sm leading-snug text-warn-text">
          {elsewhere === 1 ? "1 foto se hizo en otro dispositivo y no saldrá" : `${elsewhere} fotos se hicieron en otro dispositivo y no saldrán`} en el PDF que descargues aquí. Descárgalo desde aquel.
        </p>
      ) : null}
      <p className="text-xs leading-snug text-muted-foreground">
        Hasta {MAX_PHOTOS}. Salen al final del PDF. Se quedan en este dispositivo: no se suben a tu cuenta ni a ningún sitio, y al reducirlas se les quita la ubicación.
      </p>
    </div>
  );
}
