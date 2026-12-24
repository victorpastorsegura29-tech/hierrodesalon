// Lo que pone en el frontal de cada aparato: su nombre, su calibre y, en los
// temporizados, los segundos que quedan. Lo usan el esquema y el 3D, para que
// los dos digan lo mismo (también al lector de pantalla).

import { DEVICES } from "./aparatos";
import type { Device } from "./modelo";

/** `counting`: segundos que le quedan al minutero, si está en marcha. */
export function deviceLines(device: Device, counting: number | null = null): string[] {
  const { name, ratingA } = device;
  switch (device.kind) {
    case "iga":
      return [name, `${ratingA} A`];
    case "id":
      return [name, `${ratingA} A`, `30 mA${device.rcdClass ? ` ${device.rcdClass}` : ""}`];
    case "pia":
      return [name, `C${ratingA}`];
    case "tele":
      return [name, "telerr."];
    case "mint":
      return [name, counting !== null ? `${counting} s` : `${device.seconds} s`];
    case "rele":
      return [name, "relé"];
    default:
      return [name, "contactor"];
  }
}

const PROTECTIONS: Record<string, string> = { iga: "Interruptor general automático", id: "Interruptor diferencial", pia: "Interruptor automático (PIA)" };

/** Qué aparato es, con todas las letras. */
export const deviceKindName = (device: Device): string => PROTECTIONS[device.kind] ?? DEVICES[device.kind].name;
