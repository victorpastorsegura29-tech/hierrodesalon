// Los planos dibujados en la copia de seguridad. Aquí va solo lo que hace falta
// para contarlos y juntar dos listas: las páginas que enseñan cuánto trabajo hay
// en el dispositivo no cargan con el dibujo entero. Lo demás se comprueba al
// abrirlo (`guardar.ts`), que salva lo que se entienda. La imagen que se calca no
// va en la copia: pesa mucho y el dibujo sirve igual sin ella.

export const DRAWINGS_STORAGE_KEY = "instalacalc:planos:dibujos:v1";

export interface StoredDrawing {
  id: string;
  updatedAt: string;
}

const isStored = (value: unknown): value is StoredDrawing => {
  const item = value as { id?: unknown; updatedAt?: unknown; rooms?: unknown } | null;
  return typeof item === "object" && item !== null && typeof item.id === "string" && item.id !== "" && typeof item.updatedAt === "string" && Array.isArray(item.rooms);
};

function parseStored(raw: string | null): StoredDrawing[] {
  if (!raw) return [];
  try {
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? list.filter(isStored) : [];
  } catch {
    return [];
  }
}

export const drawingsBackup = {
  storageKey: DRAWINGS_STORAGE_KEY,
  parseList: parseStored,
  id: (item: StoredDrawing) => item.id,
  at: (item: StoredDrawing) => item.updatedAt,
};
