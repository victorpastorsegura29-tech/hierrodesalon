import { parseDecimal } from "@/lib/formato";
import { lineToQuery, type LinePrefill } from "./encadenar";

// Solo se añaden estos campos al historial. Los enlaces entre herramientas
// siguen usando lineToQuery y no heredan opciones de otra calculadora.
export function savedLineQuery(line: LinePrefill, fields: Record<string, string>) {
  const params = new URLSearchParams(lineToQuery({ ...line, origin: "Cálculo guardado" }));
  for (const [key, value] of Object.entries(fields)) {
    if (value && value.length <= 32) params.set(key, value);
  }
  return params.toString();
}

/** Con estos orígenes la dirección trae todos los datos del cálculo: el historial y el informe PDF. */
const SAVED_ORIGINS: ReadonlySet<string | null> = new Set(["Cálculo guardado", "informe PDF"]);

export function savedLineOptions(params: URLSearchParams) {
  if (!SAVED_ORIGINS.has(params.get("de")) || !params.has("lin")) return undefined;
  const number = (key: string) => {
    const text = params.get(key);
    return text && text.length <= 32 && parseDecimal(text) !== null ? text : undefined;
  };
  return {
    current: number("amp"),
    power: number("pot"),
    unit: params.get("unidad") === "kW" ? "kW" : "W",
    factor: number("cos"),
    appliance: params.get("aparato"),
    material: params.get("mat") === "aluminium" ? "aluminium" : "copper",
    insulation: params.get("ais") === "XLPE" ? "XLPE" : "PVC",
    method: params.get("met"),
    ambient: number("temp"),
    grouped: number("grupo"),
    arrangement: params.get("disp")?.slice(0, 24),
    buriedCable: params.get("cable") === "multiCore" ? "multiCore" : "singleCore",
    soil: number("terreno"),
    depth: number("prof"),
    length: number("l")?.replace(".", ","),
    section: number("s")?.replace(".", ","),
  } as const;
}

export type SavedLineOptions = ReturnType<typeof savedLineOptions>;
