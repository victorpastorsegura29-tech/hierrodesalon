import { describe, expect, it } from "vitest";
import { emptyDossier } from "@/lib/documentos/expediente";
import { parseImageDataUrl, targetSize } from "@/lib/marca/imagen";
import { brandFromInstaller, emptyBrand, fillInstaller, fitLogo, hasCompanyData, isBrandEmpty, issuerLines, issuerName, LOGO_MAX_CHARS, parseBrand, type Brand } from "@/lib/marca/marca";
import { pngDataUrl, TEST_LOGO } from "./imagenes";

const BRAND: Brand = {
  ...emptyBrand(),
  logo: { ...TEST_LOGO },
  company: "Instalaciones Ejemplo, S.L.",
  companyId: "B00000000",
  registration: "46/12345",
  installerName: "Ana Ejemplo Ruiz",
  installerId: "00000000T",
  category: "IBTE",
  specialities: [1, 9],
  address: "C/ Mayor, 1",
  town: "Valencia",
  phone: "600 000 000",
  email: "ana@ejemplo.es",
  updatedAt: "2026-12-17T08:00:00.000Z",
};

describe("marca: validación", () => {
  it("acepta una marca completa y una vacía", () => {
    expect(parseBrand(BRAND)).toEqual(BRAND);
    expect(parseBrand(emptyBrand())).toEqual(emptyBrand());
    expect(isBrandEmpty(emptyBrand())).toBe(true);
    expect(isBrandEmpty(BRAND)).toBe(false);
    expect(isBrandEmpty(null)).toBe(true);
  });

  it("rellena lo que falte en una marca antigua o incompleta", () => {
    const parsed = parseBrand({ company: "Solo el nombre", updatedAt: "2026-12-17T08:00:00.000Z" });
    expect(parsed?.company).toBe("Solo el nombre");
    expect(parsed?.logo).toBeNull();
    expect(parsed?.category).toBe("IBTB");
    expect(hasCompanyData(parsed)).toBe(true);
  });

  it("rechaza un logo que no es PNG ni JPEG, o que pesa demasiado", () => {
    expect(parseBrand({ ...BRAND, logo: { src: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=", width: 10, height: 10 } })).toBeNull();
    expect(parseBrand({ ...BRAND, logo: { src: "https://ejemplo.es/logo.png", width: 10, height: 10 } })).toBeNull();
    expect(parseBrand({ ...BRAND, logo: { src: "data:image/png;base64,AAAA\" onload=\"x", width: 10, height: 10 } })).toBeNull();
    expect(parseBrand({ ...BRAND, logo: { src: `data:image/png;base64,${"A".repeat(LOGO_MAX_CHARS)}`, width: 10, height: 10 } })).toBeNull();
    expect(parseBrand({ ...BRAND, logo: { ...TEST_LOGO, width: 0 } })).toBeNull();
  });

  it("rechaza lo que no es una marca", () => {
    expect(parseBrand(null)).toBeNull();
    expect(parseBrand("texto")).toBeNull();
    expect(parseBrand({ ...BRAND, specialities: [0] })).toBeNull();
  });

  it("un dato demasiado largo se recorta: no se pierde la marca entera ni el logo", () => {
    const parsed = parseBrand({ ...BRAND, company: "x".repeat(250), registration: "9".repeat(70) });
    expect(parsed?.company).toBe("x".repeat(200));
    expect(parsed?.registration).toBe("9".repeat(60));
    expect(parsed?.logo).toEqual(BRAND.logo);
    expect(parsed?.email).toBe(BRAND.email);
  });
});

describe("marca: imagen", () => {
  it("lee los bytes de un PNG en «data:» y comprueba que lo es de verdad", () => {
    const parsed = parseImageDataUrl(pngDataUrl(4, 2));
    expect(parsed?.mime).toBe("image/png");
    expect(parsed && [...parsed.bytes.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    // Dice ser JPEG pero es un PNG: no se acepta
    expect(parseImageDataUrl(pngDataUrl(4, 2).replace("image/png", "image/jpeg"))).toBeNull();
    expect(parseImageDataUrl("data:image/png;base64,AAAA")).toBeNull();
    expect(parseImageDataUrl("data:text/html;base64,AAAA")).toBeNull();
    expect(parseImageDataUrl("no es una imagen")).toBeNull();
  });

  it("reduce las imágenes grandes sin deformarlas y no agranda las pequeñas", () => {
    expect(targetSize(1280, 640)).toEqual({ width: 640, height: 320 });
    expect(targetSize(2000, 500)).toEqual({ width: 640, height: 160 });
    expect(targetSize(500, 2000)).toEqual({ width: 80, height: 320 });
    expect(targetSize(200, 80)).toEqual({ width: 200, height: 80 });
    expect(targetSize(1, 5000)).toEqual({ width: 1, height: 320 });
  });

  it("encaja el logo en su hueco guardando la proporción", () => {
    expect(fitLogo({ width: 300, height: 100 }, 96, 27)).toEqual({ width: 81, height: 27 });
    expect(fitLogo({ width: 100, height: 300 }, 96, 27)).toEqual({ width: 9, height: 27 });
    const wide = fitLogo({ width: 1000, height: 100 }, 96, 27);
    expect(wide.width).toBe(96);
    expect(wide.height).toBeCloseTo(9.6);
  });
});

describe("marca: del perfil a los documentos", () => {
  it("rellena la empresa de un expediente nuevo, con categoría y modalidades", () => {
    const { installer, filled } = fillInstaller(emptyDossier("2026-12-17").installer, BRAND);
    expect(installer.company).toBe(BRAND.company);
    expect(installer.companyId).toBe(BRAND.companyId);
    expect(installer.registration).toBe(BRAND.registration);
    expect(installer.installerName).toBe(BRAND.installerName);
    expect(installer.phone).toBe(BRAND.phone);
    expect(installer.category).toBe("IBTE");
    expect(installer.specialities).toEqual([1, 9]);
    expect(filled).toContain("company");
    // No comparten la lista: cambiar una no cambia la otra
    expect(installer.specialities).not.toBe(BRAND.specialities);
  });

  it("no pisa lo que ya está escrito en el expediente", () => {
    const base = { ...emptyDossier("2026-12-17").installer, company: "Otra empresa", category: "IBTB" as const };
    const { installer, filled } = fillInstaller(base, BRAND);
    expect(installer.company).toBe("Otra empresa");
    expect(installer.category).toBe("IBTB");
    expect(installer.specialities).toEqual([]);
    expect(installer.phone).toBe(BRAND.phone);
    expect(filled).not.toContain("company");
  });

  it("sin marca, o si no hay nada que rellenar, devuelve el mismo objeto", () => {
    const base = emptyDossier("2026-12-17").installer;
    expect(fillInstaller(base, null).installer).toBe(base);
    expect(fillInstaller(base, emptyBrand()).installer).toBe(base);
    const full = fillInstaller(base, BRAND).installer;
    expect(fillInstaller(full, BRAND)).toEqual({ installer: full, filled: [] });
  });

  it("guarda la empresa de un expediente como marca sin perder el logo", () => {
    const installer = { ...emptyDossier("2026-12-17").installer, company: "  Nueva, S.L. ", phone: "961 000 000" };
    const brand = brandFromInstaller(installer, BRAND);
    expect(brand.company).toBe("Nueva, S.L.");
    expect(brand.phone).toBe("961 000 000");
    expect(brand.logo).toEqual(BRAND.logo);
    expect(parseBrand(brand)).not.toBeNull();
    expect(brandFromInstaller(installer, null).logo).toBeNull();
  });

  it("prepara el membrete: nombre y líneas solo con lo que hay", () => {
    expect(issuerName(BRAND)).toBe("Instalaciones Ejemplo, S.L.");
    expect(issuerName({ ...BRAND, company: " " })).toBe("Ana Ejemplo Ruiz");
    expect(issuerName(null)).toBe("");
    expect(issuerLines(BRAND)).toEqual(["NIF B00000000 · Empresa instaladora n.º 46/12345", "C/ Mayor, 1 · Valencia", "Tel. 600 000 000 · ana@ejemplo.es"]);
    expect(issuerLines({ ...emptyBrand(), phone: "600 000 000" })).toEqual(["Tel. 600 000 000"]);
    expect(issuerLines(emptyBrand())).toEqual([]);
    expect(issuerLines(null)).toEqual([]);
  });
});
