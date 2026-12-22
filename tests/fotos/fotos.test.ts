import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { emptyReport, parseReports, REPORTS_STORAGE_KEY } from "@/lib/acta/acta";
import { testReportPdf } from "@/lib/acta/pdf";
import { buildBackup, readBackup } from "@/lib/dispositivo/copia";
import { jpegFromBase64, photosThatFit, readBackupPhotos, toBase64 } from "@/lib/fotos/copia";
import { fitPhoto, MAX_CAPTION, MAX_PHOTOS, photosSchema, type Photo } from "@/lib/fotos/fotos";
import { emptyWorkOrder, MAX_MATERIALS, parseWorkOrders, workOrderFromBudget } from "@/lib/partes/partes";
import { workOrderPdf } from "@/lib/partes/pdf";
import { TEST_JPEG } from "../marca/jpeg";
import { hex, pdfDrawing, pdfImageCount } from "../marca/leer-pdf";

const TODAY = "2026-12-22";
const photo = (id: string, caption = ""): Photo => ({ id, caption, width: 1600, height: 1200 });
const bytes = () => jpegFromBase64(TEST_JPEG) as ArrayBuffer;

describe("fotos de partes y actas", () => {
  it("se reducen sin deformarse y nunca se agrandan", () => {
    expect(fitPhoto(4032, 3024)).toEqual({ width: 1600, height: 1200 });
    expect(fitPhoto(3024, 4032)).toEqual({ width: 1200, height: 1600 });
    expect(fitPhoto(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitPhoto(9000, 2)).toEqual({ width: 1600, height: 1 });
  });

  it("se leen con el parte, con un máximo, y una ficha mala no pierde el parte", () => {
    const order = { ...emptyWorkOrder([], TODAY), client: "Ana", photos: Array.from({ length: MAX_PHOTOS + 3 }, (_, index) => photo(`f${index}`, "x".repeat(MAX_CAPTION + 9))) };
    const [read] = parseWorkOrders(JSON.stringify([order]));
    expect(read.photos).toHaveLength(MAX_PHOTOS);
    expect(read.photos[0].caption).toHaveLength(MAX_CAPTION);
    const [broken] = parseWorkOrders(JSON.stringify([{ ...order, photos: "nada" }]));
    expect([broken.client, broken.photos]).toEqual(["Ana", []]);
    expect(photosSchema.parse(undefined)).toEqual([]);
  });

  it("salen al final del PDF del parte y del acta, con su pie, seis por hoja", async () => {
    const order = { ...emptyWorkOrder([], TODAY), client: "Ana", work: "Cambio de cuadro" };
    const plain = await workOrderPdf(order);
    const list = Array.from({ length: 7 }, (_, index) => ({ bytes: bytes(), caption: index === 0 ? "Cuadro terminado" : "" }));
    const withPhotos = await workOrderPdf(order, "", undefined, list);
    expect((await PDFDocument.load(withPhotos)).getPageCount()).toBe((await PDFDocument.load(plain)).getPageCount() + 2);
    expect(await pdfImageCount(withPhotos)).toBe((await pdfImageCount(plain)) + 7);
    expect(pdfDrawing(withPhotos)).toContain(hex("Cuadro terminado"));
    const report = emptyReport(TODAY);
    const acta = await testReportPdf(report, "", undefined, list.slice(0, 1));
    expect(await pdfImageCount(acta)).toBe((await pdfImageCount(await testReportPdf(report))) + 1);
  });
});

describe("fotos en la copia de seguridad", () => {
  it("van y vuelven igual, y lo que no es un JPEG se rechaza", () => {
    const original = new Uint8Array(100_000).map((_, index) => index % 251);
    original.set([0xff, 0xd8, 0xff], 0);
    const back = jpegFromBase64(toBase64(original.buffer as ArrayBuffer));
    expect(back && Buffer.from(back).equals(Buffer.from(original))).toBe(true);
    expect(jpegFromBase64("no es base64 !!")).toBeNull();
    expect(jpegFromBase64(btoa("<svg onload=x>"))).toBeNull();
  });

  it("si no caben todas, entran las más recientes", () => {
    const list = [
      { id: "vieja", size: 60, createdAt: "2026-01-01" },
      { id: "nueva", size: 60, createdAt: "2026-12-01" },
      { id: "media", size: 30, createdAt: "2026-06-01" },
    ];
    expect([...photosThatFit(list, 100)]).toEqual(["nueva", "media"]);
    expect(photosThatFit(list, 1000).size).toBe(3);
  });

  it("la copia con fotos se lee como la de siempre, y sin las que no se entienden", () => {
    const store = new Map([[REPORTS_STORAGE_KEY, "[]"]]);
    const backup = buildBackup({ getItem: (key) => store.get(key) ?? null }, new Date("2026-12-22T10:00:00Z"));
    const text = JSON.stringify(backup);
    const plain = readBackup(text);
    expect(plain.ok && plain.photos).toEqual([]);
    const good = { id: "f1", owner: "parte", ownerId: "p1", width: 24, height: 16, createdAt: "2026-12-22T10:00:00.000Z", jpeg: TEST_JPEG };
    const read = readBackup(`${text.slice(0, text.lastIndexOf("}"))},"photos":[${JSON.stringify(good)},{"id":3}]}`);
    expect(read.ok && read.photos).toEqual([good]);
    expect(read.ok && read.backup).toEqual(backup);
    expect(readBackupPhotos("nada")).toEqual([]);
  });
});

describe("listas que no se pierden", () => {
  it("un parte con demasiado texto o demasiado material se recorta, y uno ilegible no se lleva a los demás", () => {
    const good = { ...emptyWorkOrder([], TODAY), client: "Ana" };
    const long = {
      ...good,
      id: "largo",
      work: "y".repeat(50_000),
      materials: Array.from({ length: MAX_MATERIALS + 20 }, (_, index) => ({ id: `m${index}`, description: "z".repeat(900), quantity: 1, unit: "ud", budgetLineId: null })),
    };
    const list = parseWorkOrders(JSON.stringify([good, { id: 7 }, long]));
    expect(list.map((item) => item.id)).toEqual([good.id, "largo"]);
    expect(list[1].materials).toHaveLength(MAX_MATERIALS);
    expect(list[1].work.length).toBeLessThan(50_000);
  });

  it("un acta con textos larguísimos sigue ahí", () => {
    const report = { ...emptyReport(TODAY), notes: "n".repeat(90_000), title: "t".repeat(5_000) };
    const list = parseReports(JSON.stringify([report, null]));
    expect(list).toHaveLength(1);
    expect(list[0].title.length).toBeLessThan(5_000);
  });
});

describe("del presupuesto aceptado al parte", () => {
  it("lleva el cliente, la obra, la referencia y a qué presupuesto pertenece", () => {
    const settings = { client: " Ana Pérez ", clientPhone: "600 000 000", clientAddress: "C/ Sol, 1", site: "", reference: "2026/07" };
    const order = workOrderFromBudget([], { id: "b1", projectId: "p1", installationId: "i1", settings }, TODAY);
    expect(order).toMatchObject({ client: "Ana Pérez", address: "C/ Sol, 1", phone: "600 000 000", budgetReference: "2026/07", budgetId: "b1", projectId: "p1", installationId: "i1", number: "P-2026-001", materials: [], signature: null });
    expect(parseWorkOrders(JSON.stringify([order]))).toEqual([order]);
  });
});
