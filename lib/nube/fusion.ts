// Poner de acuerdo una lista de este aparato (actas, partes, presupuestos) con
// la de la cuenta. Aquí solo se decide QUÉ hay que hacer (bajar, subir,
// borrar); no se toca nada. Gana siempre el cambio más nuevo, y un borrado
// cuenta como un cambio más.

/** Fecha de un elemento que no se ha tocado nunca (recién creado y vacío): no se sube. */
export const NEVER = new Date(0).toISOString();

/**
 * Fecha de último cambio en el formato de la cuenta (ISO con milisegundos y
 * «Z»), para poder compararlas como texto. Lo que no sea una fecha cuenta como
 * «nunca tocado».
 */
export function isoAt(value: string): string {
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : NEVER;
}

/** Lo que hace falta saber de cada elemento: quién es y cuándo cambió por última vez. */
export interface Dated {
  id: string;
  /** Fecha ISO del último cambio. */
  at: string;
}

export interface RemoteEntry extends Dated {
  /** En la cuenta está borrado (queda la marca para que los demás aparatos lo sepan). */
  deleted: boolean;
}

export interface ListPlan {
  /** Elementos de la cuenta que hay que traer (nuevos o más recientes). */
  download: string[];
  /** Elementos de este aparato que hay que mandar (nuevos o más recientes). */
  upload: string[];
  /** Elementos borrados desde otro aparato: se quitan de este. */
  removeLocal: string[];
  /** Elementos borrados en este aparato: se borran de la cuenta, con la fecha del borrado. */
  removeRemote: Dated[];
  /** Borrados de este aparato que ya no hay que recordar. */
  forget: string[];
}

/**
 * `local`: lo que hay en este aparato. `deleted`: lo borrado aquí que aún no
 * se ha dicho a la cuenta (id → fecha del borrado). `remote`: el índice de la cuenta.
 */
export function planListSync(local: ReadonlyArray<Dated>, deleted: Readonly<Record<string, string>>, remote: ReadonlyArray<RemoteEntry>): ListPlan {
  const plan: ListPlan = { download: [], upload: [], removeLocal: [], removeRemote: [], forget: [] };
  const here = new Map(local.map((item) => [item.id, item]));
  const there = new Set<string>();

  for (const entry of remote) {
    there.add(entry.id);
    const mine = here.get(entry.id);
    const deletedAt = deleted[entry.id];

    if (mine) {
      // Está aquí: si además figuraba como borrado, es que se volvió a crear; ese borrado ya no cuenta
      if (deletedAt !== undefined) plan.forget.push(entry.id);
      if (entry.deleted) {
        // Borrado en otro aparato: gana el borrado salvo que aquí se cambiara después
        if (entry.at >= mine.at) plan.removeLocal.push(entry.id);
        else plan.upload.push(entry.id);
      } else if (entry.at > mine.at) plan.download.push(entry.id);
      else if (mine.at > entry.at) plan.upload.push(entry.id);
      continue;
    }

    if (deletedAt !== undefined) {
      // Borrado aquí: se borra de la cuenta salvo que allí se cambiara después de borrarlo
      if (entry.deleted) plan.forget.push(entry.id);
      else if (deletedAt >= entry.at) plan.removeRemote.push({ id: entry.id, at: deletedAt });
      else {
        plan.download.push(entry.id);
        plan.forget.push(entry.id);
      }
      continue;
    }

    if (!entry.deleted) plan.download.push(entry.id);
  }

  for (const item of local) {
    // Lo que nunca se ha tocado (un acta nueva en blanco) no se manda
    if (!there.has(item.id) && item.at > NEVER) plan.upload.push(item.id);
  }
  for (const id of Object.keys(deleted)) {
    if (!there.has(id) && !plan.forget.includes(id)) plan.forget.push(id);
  }
  return plan;
}

/**
 * De lo que habría que bajar, lo que se trae a este aparato: lo nuevo, solo si
 * queda entre los `max` más recientes (para no llenarlo con años de trabajo);
 * lo que ya está aquí se pone siempre al día, por antiguo que sea.
 */
export function downloadsThatFit(plan: ListPlan, local: ReadonlyArray<Dated>, remote: ReadonlyArray<RemoteEntry>, max: number): string[] {
  const wanted = new Set(plan.download);
  if (wanted.size === 0) return [];
  const gone = new Set(plan.removeLocal);
  const remoteAt = new Map(remote.map((entry) => [entry.id, entry.at]));
  const all: Dated[] = [
    ...local.filter((item) => !gone.has(item.id) && !wanted.has(item.id)),
    ...plan.download.map((id) => ({ id, at: remoteAt.get(id) ?? NEVER })),
  ];
  all.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  const kept = new Set(all.slice(0, max).map((item) => item.id));
  const here = new Set(local.map((item) => item.id));
  return plan.download.filter((id) => here.has(id) || kept.has(id));
}
