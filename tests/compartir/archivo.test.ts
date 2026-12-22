import { describe, expect, it, vi } from "vitest";
import { canShareFiles, pdfFile, shareFile } from "@/lib/compartir/archivo";
import { budgetShareText, dossierShareText, panelShareText, testReportShareText, workOrderShareText } from "@/lib/compartir/textos";

const CHROME = "Google Inc.";
const SAFARI = "Apple Computer, Inc.";

function fakeNavigator(vendor: string, share: (data: ShareData) => Promise<void> = async () => {}, canShare: (data?: ShareData) => boolean = () => true) {
  return { vendor, share: vi.fn(share), canShare: vi.fn(canShare) };
}

const file = () => pdfFile(new Uint8Array([37, 80, 68, 70]), "presupuesto.pdf");

describe("enviar un PDF con el menú de compartir", () => {
  it("hace un PDF con su nombre y tipo", () => {
    const pdf = file();
    expect(pdf.name).toBe("presupuesto.pdf");
    expect(pdf.type).toBe("application/pdf");
    expect(pdf.size).toBe(4);
  });

  it("sabe si el navegador puede enviar archivos", () => {
    expect(canShareFiles({})).toBe(false);
    expect(canShareFiles(fakeNavigator(CHROME))).toBe(true);
    expect(canShareFiles(fakeNavigator(CHROME, undefined, () => false))).toBe(false);
    expect(canShareFiles(fakeNavigator(CHROME, undefined, () => { throw new TypeError("no"); }))).toBe(false);
  });

  it("fuera de Apple manda el archivo con el mensaje", async () => {
    const nav = fakeNavigator(CHROME);
    expect(await shareFile(file(), "Hola: te paso el presupuesto.", nav)).toBe("shared");
    expect(nav.share.mock.calls[0][0].text).toBe("Hola: te paso el presupuesto.");
    expect(nav.share.mock.calls[0][0].files).toHaveLength(1);
  });

  it("en Safari manda solo el archivo (con texto, algunas apps lo pierden)", async () => {
    const nav = fakeNavigator(SAFARI);
    expect(await shareFile(file(), "Hola", nav)).toBe("shared");
    expect(nav.share.mock.calls[0][0]).not.toHaveProperty("text");
  });

  it("distingue cancelar, pedir otro toque y fallar", async () => {
    const reject = (name: string) => async () => {
      throw new DOMException("x", name);
    };
    expect(await shareFile(file(), undefined, fakeNavigator(CHROME, reject("AbortError")))).toBe("cancelled");
    expect(await shareFile(file(), undefined, fakeNavigator(SAFARI, reject("NotAllowedError")))).toBe("needs-tap");
    expect(await shareFile(file(), undefined, fakeNavigator(CHROME, reject("DataError")))).toBe("failed");
    expect(await shareFile(file(), undefined, fakeNavigator(CHROME, undefined, () => false))).toBe("failed");
  });
});

describe("mensaje que acompaña al PDF", () => {
  it("presupuesto", () => {
    expect(budgetShareText({ client: "Ana", site: "C/ Mayor 3", reference: "P-12" })).toBe("Hola, Ana: te paso el presupuesto P-12 de C/ Mayor 3.");
    expect(budgetShareText({ client: " ", site: "", reference: "" })).toBe("Hola: te paso el presupuesto.");
  });

  it("parte, acta, memoria y cuadro", () => {
    expect(workOrderShareText({ client: "Luis", number: "2026-004", signed: true })).toBe("Hola, Luis: te paso el parte de trabajo 2026-004 firmado.");
    expect(testReportShareText({ title: "Local Pérez", date: "2026-12-22" })).toBe("Te paso el acta de pruebas de Local Pérez del 22/12/2026.");
    expect(dossierShareText("la memoria técnica", "")).toBe("Te paso la memoria técnica.");
    expect(panelShareText("Cuadro 1")).toBe("Te paso la hoja del cuadro «Cuadro 1».");
  });
});
