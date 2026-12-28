import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { siteConfig } from "@/config/sitio";
import { calculateVoltageDrop } from "@/lib/calc/caida-tension";
import { conclusionText, reportFileName, reportSummary, STATUS_TEXT, type CalcReport } from "@/lib/informes/informe";
import { calcReportPdf } from "@/lib/informes/pdf";
import {
  CODE_ALPHABET,
  formatReportCode,
  ipFingerprint,
  isReportCode,
  MAX_SUMMARY_CHARS,
  networkOf,
  newReportCode,
  normalizeReportCode,
  parseRegisterRequest,
  parseVerifiedReport,
  verifyUrl,
} from "@/lib/informes/verificacion";
import { emptyBrand, type Brand } from "@/lib/marca/marca";
import { FREE_MARK } from "@/lib/marca/pdf";
import { TEST_LOGO } from "../marca/imagenes";
import { pdfImageCount } from "../marca/leer-pdf";

// El informe PDF de las calculadoras: qué lleva, qué se guarda para el código
// de verificación (y qué no) y cómo se lee el código.

const BRAND: Brand = {
  ...emptyBrand(),
  logo: { ...TEST_LOGO },
  company: "Instalaciones Ejemplo, S.L.",
  companyId: "B00000000",
  address: "C/ Mayor, 1",
  town: "Valencia",
  updatedAt: "2026-12-17T08:00:00.000Z",
};

function sampleReport(overrides: Partial<CalcReport> = {}): CalcReport {
  return {
    calculator: {
      code: "E1",
      title: "Caída de tensión",
      description: "Caída de tensión de una línea monofásica o trifásica y comparación con el límite del REBT.",
      norm: "REBT · ITC-BT-19",
      path: "/electricidad/caida-de-tension",
    },
    date: new Date("2026-12-17T10:30:00Z"),
    obra: { client: "Vivienda de Ana García", address: "Calle Mayor, 3, Valencia", reference: "P-2026-041" },
    notes: "Línea al garaje por bandeja.",
    inputs: [
      { kind: "value", label: "Longitud de la línea", value: "25", unit: "m" },
      { kind: "value", label: "Potencia", value: "5750", unit: "W" },
      { kind: "heading", label: "Circuitos" },
      { kind: "value", label: "Secadora (Circuito C10)", value: "Sí", unit: "" },
    ],
    result: {
      label: "Caída de tensión",
      valueText: "2,36",
      unit: "%",
      status: "cumple",
      limit: { valueText: "3", unit: "%", label: "Límite en vivienda", reference: "ITC-BT-19" },
    },
    secondary: [{ label: "Caída en voltios", value: "5,43 V" }],
    steps: [
      { title: "Caída de tensión en voltios", formula: "e = 2 · L · P / (γ · S · U)", substitution: "e = 2 · 25 · 5750 / (48 · 4 · 230)", result: "6,51 V" },
    ],
    warnings: ["Dato poco habitual: revisa la longitud."],
    tables: [{ caption: "Circuitos", headers: ["Circuito", "Sección"], rows: [["C1", "1,5 mm²"], ["C2", "2,5 mm²"]] }],
    normativeVersion: "0.7.0-revision-parcial",
    reopen: "l=25&p=5750",
    ...overrides,
  };
}

async function pdfText(bytes: Uint8Array): Promise<{ pages: number; text: string; sheets: string[] }> {
  const document = await pdfjs.getDocument({ data: bytes.slice(), useSystemFonts: false }).promise;
  const sheets: string[] = [];
  for (let number = 1; number <= document.numPages; number += 1) {
    const page = await document.getPage(number);
    const content = await page.getTextContent();
    sheets.push(content.items.map((item) => ("str" in item ? item.str : "")).join("").replace(/\s+/g, " "));
  }
  return { pages: document.numPages, text: sheets.join(" "), sheets };
}

describe("código de verificación", () => {
  it("se escribe con 10 letras de un alfabeto sin letras que se confundan", () => {
    expect(CODE_ALPHABET).toHaveLength(32);
    expect(CODE_ALPHABET).not.toMatch(/[ILOU]/);
    for (let index = 0; index < 200; index += 1) expect(isReportCode(newReportCode())).toBe(true);
    expect(newReportCode(() => new Uint8Array(10).fill(33))).toBe("1111111111");
  });

  it("se lee aunque lo escriban con guiones, minúsculas u O en vez de 0", () => {
    expect(formatReportCode("K7Q2M9XA3B")).toBe("K7Q2M-9XA3B");
    expect(normalizeReportCode("k7q2m-9xa3b")).toBe("K7Q2M9XA3B");
    expect(normalizeReportCode(" K7Q2M 9XA3B ")).toBe("K7Q2M9XA3B");
    expect(normalizeReportCode("O0IL1-22222")).toBe("0011122222");
    expect(normalizeReportCode("K7Q2M-9XA3")).toBeNull();
    expect(normalizeReportCode("K7Q2M-9XA3U")).toBeNull();
    expect(verifyUrl(siteConfig.url, "K7Q2M9XA3B")).toBe("https://instalacalc.es/verificar?c=K7Q2M9XA3B");
  });
});

describe("resumen que se guarda", () => {
  it("lleva lo técnico y NO el cliente, la dirección de la obra ni las observaciones", () => {
    const summary = reportSummary(sampleReport());
    const json = JSON.stringify(summary);
    expect(json).not.toContain("Ana García");
    expect(json).not.toContain("Calle Mayor, 3");
    expect(json).not.toContain("P-2026-041");
    expect(json).not.toContain("bandeja");
    expect(summary.inputs).toEqual([
      ["Longitud de la línea", "25", "m"],
      ["Potencia", "5750", "W"],
      ["Circuitos · Secadora (Circuito C10)", "Sí", ""],
    ]);
    // Tras «Otros datos» los datos ya no llevan grupo delante
    const after = reportSummary(
      sampleReport({
        inputs: [
          { kind: "heading", label: "1. Planta 3" },
          { kind: "value", label: "Pérdida de derivación", value: "20", unit: "dB" },
          { kind: "heading", label: "Otros datos" },
          { kind: "value", label: "Pérdida de derivación", value: "16", unit: "dB" },
        ],
      }),
    );
    expect(after.inputs).toEqual([
      ["1. Planta 3 · Pérdida de derivación", "20", "dB"],
      ["Pérdida de derivación", "16", "dB"],
    ]);
    expect(summary.result).toMatchObject({ value: "2,36", unit: "%", status: "cumple", limit: { value: "3", reference: "ITC-BT-19" } });
    expect(summary.reopen).toBe("l=25&p=5750");
    expect(parseRegisterRequest({ summary, issuer: "Instalaciones Ejemplo, S.L." })).not.toBeNull();
  });

  it("el servidor rechaza resúmenes raros o demasiado grandes", () => {
    const summary = reportSummary(sampleReport());
    expect(parseRegisterRequest({ summary: { ...summary, v: 2 }, issuer: null })).toBeNull();
    expect(parseRegisterRequest({ summary: { ...summary, path: "https://otra.web" }, issuer: null })).toBeNull();
    expect(parseRegisterRequest({ summary: { ...summary, reopen: "a=1<script>" }, issuer: null })).toBeNull();
    expect(parseRegisterRequest({ summary: { ...summary, result: { ...summary.result, status: "aprobado" } }, issuer: null })).toBeNull();
    const huge = { ...summary, warnings: Array.from({ length: 20 }, () => "x".repeat(400)), inputs: Array.from({ length: 80 }, () => ["a".repeat(160), "b".repeat(200), "c"]) };
    expect(JSON.stringify(huge).length).toBeGreaterThan(MAX_SUMMARY_CHARS);
    expect(parseRegisterRequest({ summary: huge, issuer: null })).toBeNull();
    expect(parseRegisterRequest("no")).toBeNull();
  });

  it("un enlace para repetir el cálculo con caracteres extraños no se guarda", () => {
    expect(reportSummary(sampleReport({ reopen: "a=1\"><b>" })).reopen).toBeNull();
  });

  it("con más datos de los que caben, dice cuántos se quedan fuera", () => {
    const inputs = (count: number) => reportSummary(sampleReport({ inputs: Array.from({ length: count }, (_, index) => ({ kind: "value" as const, label: `Dato ${index + 1}`, value: "1", unit: "" })) })).inputs;
    expect(inputs(80)).toHaveLength(80);
    expect(inputs(80)[79][0]).toBe("Dato 80");
    const many = inputs(120);
    expect(many).toHaveLength(80);
    expect(many[78][0]).toBe("Dato 79");
    expect(many[79]).toEqual(["Datos que solo están en el PDF", "41 más: aquí caben los 79 primeros", ""]);
    expect(parseRegisterRequest({ summary: reportSummary(sampleReport()), issuer: null })).not.toBeNull();
  });

  it("lo que devuelve el servidor se valida antes de enseñarlo", () => {
    const summary = reportSummary(sampleReport());
    expect(parseVerifiedReport({ code: "K7Q2M9XA3B", createdAt: "2026-12-17T10:30:01.000Z", issuer: "Empresa", summary })).toMatchObject({ code: "K7Q2M9XA3B", issuer: "Empresa" });
    expect(parseVerifiedReport({ code: "malo", createdAt: "x", issuer: null, summary })).toBeNull();
    expect(parseVerifiedReport({ code: "K7Q2M9XA3B", createdAt: "x", issuer: null, summary: { v: 1 } })).toBeNull();
  });
});

describe("conclusión", () => {
  it("dice si cumple comparando con el límite y la norma", () => {
    const report = sampleReport();
    expect(STATUS_TEXT.cumple).toBe("CUMPLE");
    expect(conclusionText(report)).toBe("Caída de tensión: 2,36 %, dentro del límite de 3 % (ITC-BT-19).");
    expect(conclusionText(sampleReport({ result: { ...report.result, status: "no-cumple", valueText: "3,5" } }))).toContain("por encima del límite de 3 %");
    expect(conclusionText(sampleReport({ result: { ...report.result, limit: null, status: "informativo" } }))).toContain("no tiene un límite");
    // Sin cifra límite pero con comprobaciones de la norma (niveles de señal): no dice que no hay límite
    const ranged = conclusionText(sampleReport({ result: { ...report.result, limit: null, status: "cumple" } }));
    expect(ranged).toContain("Cumple las comprobaciones");
    expect(ranged).not.toContain("no tiene un límite");
  });

  it("si no cumple por otra cosa, no dice que pasa del límite", () => {
    const report = sampleReport();
    const other = conclusionText(sampleReport({ result: { ...report.result, status: "no-cumple", valueText: "0,49" } }));
    expect(other).toContain("dentro del límite de 3 %");
    expect(other).toContain("no cumple otra de las comprobaciones");
    // Con punto de miles también se compara bien
    const big = { ...report.result, status: "no-cumple" as const, valueText: "1.200", limit: { ...report.result.limit!, valueText: "800" } };
    expect(conclusionText(sampleReport({ result: big }))).toContain("por encima del límite");
  });

  it("el archivo se llama como la calculadora y el día", () => {
    expect(reportFileName(sampleReport())).toBe("informe-caida-de-tension-2026-12-17.pdf");
    // Nochevieja a las 23:30 en Canarias: dentro del PDF ya es 1 de enero, y en el nombre también
    expect(reportFileName(sampleReport({ date: new Date("2026-12-31T23:30:00Z") }))).toBe("informe-caida-de-tension-2027-01-01.pdf");
  });
});

describe("PDF del informe", () => {
  it("lleva todos los apartados, el código y el QR; en el plan gratuito, con la marca", async () => {
    const bytes = await calcReportPdf(sampleReport(), { brand: BRAND, own: false }, { code: "K7Q2M9XA3B" });
    if (process.env.PDF_DEBUG) (await import("node:fs")).writeFileSync("/tmp/informe-gratis.pdf", bytes);
    const { text } = await pdfText(bytes);
    for (const expected of [
      "INFORME DE CÁLCULO",
      "Nº K7Q2M-9XA3B",
      "Caída de tensión",
      "17/12/2026",
      "Vivienda de Ana García",
      "Calle Mayor, 3, Valencia",
      "P-2026-041",
      "1. Objeto del cálculo y normativa",
      "Normativa aplicada: REBT · ITC-BT-19.",
      "2. Datos de entrada",
      "Longitud de la línea",
      "5750 W",
      "Secadora (Circuito C10)",
      "3. Desarrollo del cálculo",
      "e = 2 · 25 · 5750 / (48 · 4 · 230)",
      "6,51 V",
      "4. Resultado y conclusión",
      "CUMPLE",
      "2,36 %",
      "dentro del límite de 3 % (ITC-BT-19)",
      "Caída en voltios",
      "Dato poco habitual",
      "5. Circuitos",
      "1,5 mm²",
      "6. Observaciones del instalador",
      "Línea al garaje por bandeja.",
      "Código de verificación",
      "instalacalc.es/verificar",
      "Página 1 de",
      "Datos normativos: versión 0.7.0-revision-parcial",
      FREE_MARK,
      "Instalaciones Ejemplo, S.L.",
    ]) {
      expect(text, expected).toContain(expected);
    }
    // Sin logo en el plan gratuito
    expect(await pdfImageCount(bytes)).toBe(0);
    // Los símbolos (γ, ·, ²) se dibujan, no salen como «?»
    expect(text).not.toContain("?");
  });

  it("con Pro o documentos sueltos: logo y sin la marca de InstalaCalc", async () => {
    const bytes = await calcReportPdf(sampleReport(), { brand: BRAND, own: true }, { code: "K7Q2M9XA3B" });
    if (process.env.PDF_DEBUG) (await import("node:fs")).writeFileSync("/tmp/informe-pro.pdf", bytes);
    const { text } = await pdfText(bytes);
    expect(text).not.toContain("Hecho con");
    expect(text).toContain("Instalaciones Ejemplo, S.L.");
    expect(await pdfImageCount(bytes)).toBe(1);
  });

  it("sin código lo dice, sin echar la culpa a la conexión: también puede fallar el servidor", async () => {
    const bytes = await calcReportPdf(sampleReport({ obra: { client: "", address: "", reference: "" }, notes: "" }), undefined, null);
    const { text } = await pdfText(bytes);
    expect(text).toContain("Sin código de verificación");
    expect(text).toContain("no lleva código de verificación: al descargarlo no se pudo guardar en la web");
    expect(text).not.toContain("Observaciones del instalador");
    expect(text).not.toContain("Cliente u obra");
  });

  it("un informe largo pasa de hoja con el pie y la numeración en todas", async () => {
    const rows = Array.from({ length: 90 }, (_, index) => [`C${index + 1}`, "2,5 mm²"]);
    const bytes = await calcReportPdf(sampleReport({ tables: [{ caption: "Circuitos", headers: ["Circuito", "Sección"], rows }] }), undefined, { code: "K7Q2M9XA3B" });
    const { pages, text } = await pdfText(bytes);
    expect(pages).toBeGreaterThan(1);
    expect(text).toContain(`Página ${pages} de ${pages}`);
    expect(text).toContain("C90");
  });

  it("ningún título se queda solo al pie: va en la hoja de su recuadro o de su tabla", async () => {
    const steps = sampleReport().steps;
    let paged = 0;
    for (let extra = 1; extra <= 24; extra += 1) {
      const inputs = Array.from({ length: extra }, (_, index) => ({ kind: "value" as const, label: `Dato ${index + 1}`, value: "1", unit: "" }));
      const bytes = await calcReportPdf(sampleReport({ inputs, steps: [...steps, ...steps, ...steps] }), undefined, { code: "K7Q2M9XA3B" });
      const { sheets } = await pdfText(bytes);
      const sheetOf = (needle: string) => sheets.findIndex((sheet) => sheet.includes(needle));
      expect(sheetOf("4. Resultado y conclusión"), `${extra} datos`).toBe(sheetOf("CUMPLE"));
      expect(sheetOf("5. Circuitos"), `${extra} datos`).toBe(sheetOf("1,5 mm²"));
      if (sheetOf("4. Resultado y conclusión") > 0) paged += 1;
    }
    // Que la prueba pase de verdad por el salto de hoja
    expect(paged).toBeGreaterThan(0);
    expect(paged).toBeLessThan(24);
  });

  it("con el resultado de verdad de la calculadora E1", async () => {
    const result = calculateVoltageDrop({
      lineType: "threePhase",
      load: { kind: "current", currentA: 32, powerFactor: 0.85 },
      lengthM: 40,
      sectionMm2: 6,
      material: "copper",
      insulation: "XLPE",
      stretch: "dwelling",
    } as Parameters<typeof calculateVoltageDrop>[0]);
    const bytes = await calcReportPdf(
      sampleReport({
        steps: result.steps,
        warnings: result.warnings.map((warning) => warning.message),
        result: { label: result.label, valueText: String(result.value), unit: result.unit, status: result.status, limit: null },
      }),
      undefined,
      { code: "K7Q2M9XA3B" },
    );
    const { text } = await pdfText(bytes);
    for (const step of result.steps) expect(text).toContain(step.title);
    expect(text).not.toContain("?");
  });
});

describe("huella del sitio", () => {
  it("las direcciones IPv6 de una misma conexión cuentan como una", () => {
    expect(networkOf("2001:db8:12:34:aaaa:bbbb:cccc:dddd")).toBe("2001:db8:12:34");
    expect(networkOf("2001:0DB8:0012:0034::1")).toBe("2001:db8:12:34");
    expect(networkOf("2001:db8::1")).toBe("2001:db8:0:0");
    expect(networkOf("2001:db8:12:35::1")).not.toBe(networkOf("2001:db8:12:34::1"));
  });
  it("una IPv4 queda igual, también escrita como IPv6", () => {
    expect(networkOf("203.0.113.7")).toBe("203.0.113.7");
    expect(networkOf("::ffff:203.0.113.7")).toBe("203.0.113.7");
  });
  it("la huella no enseña la dirección y cambia cada día", async () => {
    const one = await ipFingerprint("2001:db8:12:34::1", "2026-12-28");
    expect(one).toMatch(/^[0-9a-f]{24}$/);
    expect(await ipFingerprint("2001:db8:12:34:9::7", "2026-12-28")).toBe(one);
    expect(await ipFingerprint("2001:db8:12:34::1", "2026-12-29")).not.toBe(one);
  });
});
