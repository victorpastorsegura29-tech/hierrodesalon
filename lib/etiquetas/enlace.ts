// Enlace de E5 (circuitos de una vivienda) a las etiquetas del cuadro.
// Los datos de la vivienda viajan en la dirección para que la página de
// etiquetas salga ya rellena: /electricidad/etiquetas-cuadro?sup=90&luz=20...

import {
  dwellingCircuitsInputSchema,
  type DwellingCircuitsInput,
} from "@/lib/calc/circuitos-vivienda";

/** Vivienda de partida si la dirección no trae datos: la misma que abre E5. */
export const DEFAULT_DWELLING: DwellingCircuitsInput = {
  surfaceM2: 90,
  lightPoints: 20,
  generalSockets: 18,
  wetSockets: 5,
  electricHeating: false,
  airConditioning: false,
  dryer: false,
  automation: false,
  evCharging: false,
};

/** Equipos y su abreviatura en la dirección. */
const EQUIPMENT_KEYS = {
  electricHeating: "cal",
  airConditioning: "aa",
  dryer: "sec",
  automation: "dom",
  evCharging: "ve",
} as const;

type EquipmentField = keyof typeof EQUIPMENT_KEYS;

/** Parte de la dirección (sin "?") con los datos de la vivienda. */
export function dwellingToQuery(input: DwellingCircuitsInput): string {
  const params = new URLSearchParams({
    sup: String(input.surfaceM2),
    luz: String(input.lightPoints),
    tg: String(input.generalSockets),
    tbc: String(input.wetSockets),
  });
  const equipment = (Object.keys(EQUIPMENT_KEYS) as EquipmentField[])
    .filter((field) => input[field])
    .map((field) => EQUIPMENT_KEYS[field]);
  if (equipment.length > 0) params.set("eq", equipment.join(","));
  return params.toString();
}

/**
 * Lee los datos de la vivienda de la dirección. Si falta alguno o no es
 * válido, devuelve `null` y la página usa la vivienda de partida.
 */
export function dwellingFromQuery(
  search: string | URLSearchParams,
): DwellingCircuitsInput | null {
  const params =
    typeof search === "string" ? new URLSearchParams(search) : search;
  if (!params.has("sup")) return null;
  const equipment = new Set(
    (params.get("eq") ?? "").split(",").filter(Boolean),
  );
  const number = (key: string) => {
    const raw = params.get(key);
    return raw === null || raw.trim() === "" ? Number.NaN : Number(raw);
  };
  const candidate = {
    surfaceM2: number("sup"),
    lightPoints: number("luz"),
    generalSockets: number("tg"),
    wetSockets: number("tbc"),
    ...Object.fromEntries(
      (Object.keys(EQUIPMENT_KEYS) as EquipmentField[]).map((field) => [
        field,
        equipment.has(EQUIPMENT_KEYS[field]),
      ]),
    ),
  };
  const parsed = dwellingCircuitsInputSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}
