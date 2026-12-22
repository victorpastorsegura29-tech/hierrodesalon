// Tu logo y los datos de tu empresa: se guardan una vez en la cuenta y salen
// solos en los documentos (memoria, presupuesto, acta de pruebas y parte de
// trabajo). Aquí no hay interfaz: tipos, validación y lo que se escribe en
// cada sitio.

import { z } from "zod";
import type { Installer } from "@/lib/documentos/tipos";
import { EMPTY_TRADER, type TraderDetails } from "@/lib/presupuesto/desistimiento";

const text = (max: number) => z.string().max(max).default("");

/** Tamaño máximo del logo ya preparado, en caracteres de su «data:» (unos 200 kB). */
export const LOGO_MAX_CHARS = 280_000;
/** Medidas máximas del logo ya preparado, en píxeles. */
export const LOGO_MAX_PX = { width: 640, height: 320 } as const;

export const logoSchema = z.object({
  /** Imagen PNG o JPEG en «data:image/...;base64,...». */
  src: z
    .string()
    .max(LOGO_MAX_CHARS)
    .regex(/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/),
  /** Medidas en píxeles: de ellas sale la proporción con la que se dibuja. */
  width: z.number().int().min(1).max(4000),
  height: z.number().int().min(1).max(4000),
});
export type BrandLogo = z.infer<typeof logoSchema>;

/** Largo máximo de cada dato de la empresa (lo que no quepa se recorta al guardar). */
export const BRAND_TEXT_LIMITS = {
  /** Nombre o razón social de la empresa instaladora. */
  company: 200,
  /** NIF de la empresa. */
  companyId: 40,
  /** Número con el que figura habilitada en su comunidad. */
  registration: 60,
  installerName: 200,
  installerId: 40,
  address: 300,
  town: 120,
  phone: 60,
  email: 200,
} as const;

type BrandTextField = keyof typeof BRAND_TEXT_LIMITS;

export const brandSchema = z.object({
  logo: logoSchema.nullable().default(null),
  company: text(BRAND_TEXT_LIMITS.company),
  companyId: text(BRAND_TEXT_LIMITS.companyId),
  registration: text(BRAND_TEXT_LIMITS.registration),
  installerName: text(BRAND_TEXT_LIMITS.installerName),
  installerId: text(BRAND_TEXT_LIMITS.installerId),
  category: z.enum(["IBTB", "IBTE"]).default("IBTB"),
  specialities: z.array(z.number().int().min(1).max(9)).max(9).default([]),
  address: text(BRAND_TEXT_LIMITS.address),
  town: text(BRAND_TEXT_LIMITS.town),
  phone: text(BRAND_TEXT_LIMITS.phone),
  email: text(BRAND_TEXT_LIMITS.email),
  /** Fecha ISO del último cambio. */
  updatedAt: z.string().max(40),
});
export type Brand = z.infer<typeof brandSchema>;

export function emptyBrand(): Brand {
  return {
    logo: null,
    company: "",
    companyId: "",
    registration: "",
    installerName: "",
    installerId: "",
    category: "IBTB",
    specialities: [],
    address: "",
    town: "",
    phone: "",
    email: "",
    updatedAt: new Date(0).toISOString(),
  };
}

/**
 * La misma marca con cada dato recortado a su largo máximo. Así un texto
 * demasiado largo (pegado de otro sitio) nunca hace que se pierda la marca
 * entera, logo incluido, al volver a leerla.
 */
export function clampBrand<T extends Partial<Record<BrandTextField, unknown>>>(brand: T): T {
  const next = { ...brand };
  for (const field of Object.keys(BRAND_TEXT_LIMITS) as BrandTextField[]) {
    const value = next[field];
    if (typeof value === "string" && value.length > BRAND_TEXT_LIMITS[field]) {
      (next as Record<BrandTextField, unknown>)[field] = value.slice(0, BRAND_TEXT_LIMITS[field]);
    }
  }
  return next;
}

/** Lee una marca guardada (de este aparato o de la cuenta); null si no vale. */
export function parseBrand(value: unknown): Brand | null {
  const parsed = brandSchema.safeParse(value !== null && typeof value === "object" ? clampBrand(value as Record<string, unknown>) : value);
  return parsed.success ? parsed.data : null;
}

const INSTALLER_TEXT_FIELDS = ["company", "companyId", "registration", "installerName", "installerId", "address", "town", "phone", "email"] as const;

/** true si no hay ni logo ni ningún dato escrito. */
export function isBrandEmpty(brand: Brand | null): boolean {
  if (!brand) return true;
  return brand.logo === null && INSTALLER_TEXT_FIELDS.every((field) => brand[field].trim() === "");
}

/** true si la marca tiene algún dato de la empresa (aparte del logo). */
export function hasCompanyData(brand: Brand | null): boolean {
  return brand !== null && INSTALLER_TEXT_FIELDS.some((field) => brand[field].trim() !== "");
}

/**
 * Rellena con los datos de la cuenta lo que esté vacío en la empresa
 * instaladora de un expediente. Lo ya escrito no se toca. Devuelve qué campos
 * ha rellenado (vacío si no ha cambiado nada).
 */
export function fillInstaller(installer: Installer, brand: Brand | null): { installer: Installer; filled: Array<keyof Installer> } {
  if (!brand) return { installer, filled: [] };
  const next: Installer = { ...installer, specialities: [...installer.specialities] };
  const filled: Array<keyof Installer> = [];
  for (const field of INSTALLER_TEXT_FIELDS) {
    if (next[field].trim() === "" && brand[field].trim() !== "") {
      next[field] = brand[field].trim();
      filled.push(field);
    }
  }
  // La categoría y las modalidades solo se copian si la empresa del expediente estaba sin empezar
  const untouched = INSTALLER_TEXT_FIELDS.every((field) => installer[field].trim() === "") && installer.specialities.length === 0;
  if (untouched && filled.length > 0) {
    next.category = brand.category;
    next.specialities = [...brand.specialities];
  }
  return { installer: filled.length > 0 ? next : installer, filled };
}

/** Los datos de la empresa de un expediente, como marca (para guardarlos en la cuenta desde allí). */
export function brandFromInstaller(installer: Installer, previous: Brand | null): Brand {
  return {
    ...(previous ?? emptyBrand()),
    company: installer.company.trim(),
    companyId: installer.companyId.trim(),
    registration: installer.registration.trim(),
    installerName: installer.installerName.trim(),
    installerId: installer.installerId.trim(),
    category: installer.category,
    specialities: [...installer.specialities],
    address: installer.address.trim(),
    town: installer.town.trim(),
    phone: installer.phone.trim(),
    email: installer.email.trim(),
  };
}

/** Nombre con el que firma los documentos: la empresa o, si no hay, el instalador. */
export function issuerName(brand: Brand | null): string {
  return brand ? brand.company.trim() || brand.installerName.trim() : "";
}

/**
 * Líneas del membrete, debajo del nombre: NIF y número de empresa, dirección,
 * teléfono y correo. Solo las que tienen algo.
 */
export function issuerLines(brand: Brand | null): string[] {
  if (!brand) return [];
  const join = (parts: string[]) => parts.map((part) => part.trim()).filter(Boolean).join(" · ");
  return [
    join([brand.companyId && `NIF ${brand.companyId.trim()}`, brand.registration && `Empresa instaladora n.º ${brand.registration.trim()}`]),
    join([brand.address, brand.town]),
    join([brand.phone && `Tel. ${brand.phone.trim()}`, brand.email]),
  ].filter(Boolean);
}

/** Los datos de la empresa que pide la hoja de desistimiento; en blanco los que no estén. */
export function brandTrader(brand: Brand | null): TraderDetails {
  if (!brand) return { ...EMPTY_TRADER };
  return { name: issuerName(brand), address: [brand.address.trim(), brand.town.trim()].filter(Boolean).join(", "), phone: brand.phone.trim(), email: brand.email.trim() };
}

/** Medidas del logo para que quepa en un hueco, sin deformarlo ni agrandarlo más de la cuenta. */
export function fitLogo(logo: Pick<BrandLogo, "width" | "height">, maxWidth: number, maxHeight: number): { width: number; height: number } {
  const scale = Math.min(maxWidth / logo.width, maxHeight / logo.height);
  return { width: logo.width * scale, height: logo.height * scale };
}
