import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseBc3 } from "@/lib/presupuesto/importar/bc3";
import { guessSeparator, parseCsv } from "@/lib/presupuesto/importar/csv";
import { readTariffFile, type TariffFile } from "@/lib/presupuesto/importar/leer";
import {
  decimalStyle,
  guessMapping,
  importedSale,
  netCost,
  parseDiscount,
  parseMoney,
  parsePer,
  rowsToItems,
  tariffNameFromFile,
  type ImportedItem,
} from "@/lib/presupuesto/importar/tarifa-importada";
import { decodeBytes } from "@/lib/presupuesto/importar/texto";
import { readXlsx, xmlText } from "@/lib/presupuesto/importar/xlsx";
import { emptyCatalog } from "@/lib/presupuesto/catalogo";
import { adoptImported, refreshFromTariff } from "@/lib/presupuesto/tarifas-importadas";

const data = (name: string) => new Uint8Array(readFileSync(join(__dirname, "datos", name)));
const sheetItems = (file: TariffFile, per = 1) => {
  if (file.kind !== "sheet") throw new Error("se esperaba una hoja");
  return rowsToItems(file.sheets[file.sheetIndex].rows, file.mapping, per);
};
const byCode = (items: ImportedItem[], code: string) => items.find((item) => item.code === code)!;

describe("números de las tarifas", () => {
  it("lee importes con coma decimal, puntos de miles y el símbolo del euro", () => {
    expect(parseMoney("45,80")).toBe(45.8);
    expect(parseMoney("1.234,56 €")).toBe(1234.56);
    expect(parseMoney("6.250,00")).toBe(6250);
    expect(parseMoney(" 12 EUR")).toBe(12);
    expect(parseMoney(7.5)).toBe(7.5);
    expect(parseMoney("")).toBeNull();
    expect(parseMoney("consultar")).toBeNull();
    expect(parseMoney("12.50", "dot")).toBe(12.5);
    expect(parseMoney("1,234.50", "dot")).toBe(1234.5);
  });

  it("decide por la columna entera si el punto es decimal o de miles", () => {
    expect(decimalStyle(["45,80", "1.034,5", "6.250,00"])).toBe("comma");
    expect(decimalStyle(["1.234", "2.500"])).toBe("comma");
    expect(decimalStyle(["12.50", "0.453", "1.234"])).toBe("dot");
    expect(decimalStyle(["0.452", "1.200"])).toBe("dot");
    expect(decimalStyle([12.5, 3])).toBe("comma");
  });

  it("«precio por» admite cien, mil y sus letras", () => {
    expect(parsePer("100")).toBe(100);
    expect(parsePer("C")).toBe(100);
    expect(parsePer("M")).toBe(1000);
    expect(parsePer("m")).toBe(1);
    expect(parsePer("1.000")).toBe(1000);
    expect(parsePer("ud")).toBe(1);
    expect(parsePer(1000)).toBe(1000);
    expect(parsePer("")).toBeNull();
  });

  it("compra = tarifa menos descuento; venta = compra más margen, a céntimos", () => {
    const cable = { listPrice: 0.458, discountPercent: null };
    expect(netCost(cable, 40)).toBe(0.2748);
    expect(importedSale(cable, 40, 30)).toBe(0.36);
    // El descuento propio de la línea manda sobre el de la tarifa
    expect(netCost({ listPrice: 10, discountPercent: 50 }, 20)).toBe(5);
    expect(netCost({ listPrice: 10, discountPercent: null }, 150)).toBe(0);
  });

  it("el nombre de la tarifa sale del archivo", () => {
    expect(tariffNameFromFile("Tarifa_Almacen_2026.xlsx")).toBe("Tarifa Almacen 2026");
    expect(tariffNameFromFile(".csv")).toBe("Tarifa");
  });
});

describe("texto de los archivos", () => {
  it("UTF-8, windows-1252 y 850 de MS-DOS", () => {
    const word = "Interruptor automático, señal 2,5 mm²";
    expect(decodeBytes(new TextEncoder().encode(word))).toEqual({ text: word, charset: "utf-8" });
    expect(decodeBytes(Uint8Array.from([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(word)])).text).toBe(word);
    const ansi = Uint8Array.from(Buffer.from(word, "latin1"));
    expect(decodeBytes(ansi)).toEqual({ text: word, charset: "windows-1252" });
    // «señal» en 850: ñ es 0xA4
    const dos = Uint8Array.from([0x73, 0x65, 0xa4, 0x61, 0x6c, 0x20, 0xa0, 0x82]);
    expect(decodeBytes(dos, "cp850").text).toBe("señal áé");
  });

  it("CSV con punto y coma, comillas y saltos de línea dentro", () => {
    const text = 'Ref;Descripción;PVP\r\nA1;"Caja ""grande""; 100x100";1,20\r\nA2;"Tubo\nrígido";0,85\r\n\r\n';
    expect(guessSeparator(text)).toBe(";");
    expect(parseCsv(text)).toEqual([
      ["Ref", "Descripción", "PVP"],
      ["A1", 'Caja "grande"; 100x100', "1,20"],
      ["A2", "Tubo\nrígido", "0,85"],
    ]);
    expect(guessSeparator("a,b,c\n1,2,3\n4,5,6")).toBe(",");
    expect(guessSeparator("a\tb\tc\n1\t2,5\t3")).toBe("\t");
  });

  it("entidades y caracteres escapados del XML de Excel", () => {
    expect(xmlText("Caja &amp; tapa &lt;IP55&gt; &#211;valo &#x2126;_x000D_")).toBe("Caja & tapa <IP55> Óvalo \u2126 ");
  });
});

describe("tarifa en CSV de Excel en español", () => {
  it("encuentra la fila de títulos aunque haya un título encima, y divide el precio por 100 o 1.000", async () => {
    const file = await readTariffFile("tarifa-almacen.csv", data("tarifa-almacen.csv"));
    expect(file.kind).toBe("sheet");
    if (file.kind !== "sheet") return;
    expect(file.format).toBe("csv");
    // La fila vacía de debajo del título no cuenta: los títulos son la segunda fila con datos
    expect(file.mapping).toEqual({ headerRow: 1, columns: { description: 1, per: 5, unit: 3, code: 0, group: 2, price: 4 } });
    const { items, skipped } = sheetItems(file);
    expect(skipped).toBe(1);
    expect(items).toHaveLength(10);
    expect(byCode(items, "H07VK25AZ")).toEqual({ code: "H07VK25AZ", description: "Cable H07V-K 2,5 mm² azul (rollo 100 m)", unit: "m", listPrice: 0.458, group: "Cables", discountPercent: null, family: "cable" });
    expect(byCode(items, "RZ1K316").listPrice).toBe(6.25);
    expect(byCode(items, "DIF2P40").listPrice).toBe(103.45);
    expect(byCode(items, "S27BASE")).toMatchObject({ listPrice: 6.12, unit: "ud", family: "mechanism" });
    expect(byCode(items, "PIA2P16").family).toBe("board");
    expect(byCode(items, "CORR20").family).toBe("conduit");
    expect(byCode(items, "DL18W").family).toBe("lighting");
    expect(byCode(items, "MO-OF")).toMatchObject({ unit: "h", family: "labour" });
  });
});

/** Un ZIP sin comprimir, lo justo para probar archivos hechos a mano. */
function storedZip(files: Record<string, string>): Uint8Array {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBytes = Buffer.from(name);
    const body = Buffer.from(content);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt32LE(body.length, 18);
    head.writeUInt32LE(body.length, 22);
    head.writeUInt16LE(nameBytes.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt32LE(body.length, 20);
    entry.writeUInt32LE(body.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE(offset, 42);
    local.push(head, nameBytes, body);
    central.push(entry, nameBytes);
    offset += 30 + nameBytes.length + body.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...local, ...central, end]));
}

describe("tarifa en Excel (.xlsx)", () => {
  it("un Excel guardado con LibreOffice da lo mismo que su CSV", async () => {
    const xlsx = await readTariffFile("tarifa-almacen.xlsx", data("tarifa-almacen.xlsx"));
    const csv = await readTariffFile("tarifa-almacen.csv", data("tarifa-almacen.csv"));
    expect(xlsx.kind === "sheet" && xlsx.format).toBe("xlsx");
    expect(sheetItems(xlsx).items).toEqual(sheetItems(csv).items);
  });

  it("elige la hoja con la tarifa, lee texto con formato, descuentos por línea y unidades escritas de otra forma", async () => {
    const sheets = await readXlsx(data("tarifa-openpyxl.xlsx"));
    expect(sheets.map((sheet) => sheet.name)).toEqual(["Portada", "Tarifa"]);
    const file = await readTariffFile("tarifa.xlsx", data("tarifa-openpyxl.xlsx"));
    if (file.kind !== "sheet") throw new Error("hoja");
    expect(file.sheetIndex).toBe(1);
    expect(file.mapping).toEqual({ headerRow: 0, columns: { description: 2, discount: 5, unit: 6, code: 1, group: 3, price: 4 } });
    const { items } = sheetItems(file);
    expect(items).toEqual([
      { code: "A-001", description: "Caja de registro 100x100", unit: "ud", listPrice: 2.35, group: "Solera", discountPercent: 40, family: "mechanism" },
      { code: "A-002", description: "Cable coaxial 75 Ω blanco", unit: "m", listPrice: 0.89, group: "Televes", discountPercent: null, family: "telecom" },
      { code: "A-003", description: "Pantalla estanca LED 36 W", unit: "ud", listPrice: 24.9, group: "Ledvance", discountPercent: 35, family: "lighting" },
    ]);
  });

  it("un .xls o un .ods no se leen, con un aviso que dice qué hacer", async () => {
    await expect(readTariffFile("tarifa.xls", data("tarifa-almacen.xls"))).rejects.toThrow(/\.xlsx o como CSV/);
    await expect(readTariffFile("tarifa.ods", data("tarifa-almacen.ods"))).rejects.toThrow(/LibreOffice/);
    await expect(readTariffFile("vacio.csv", new Uint8Array())).rejects.toThrow(/vacío/);
    await expect(readTariffFile("foto.jpg", Uint8Array.from([1, 2, 3]))).rejects.toThrow(/no es una tarifa/);
  });

  it("sin títulos, adivina la descripción y el precio por el contenido", () => {
    const rows = [
      ["X1", "Caja estanca IP65 100x100", "3,10"],
      ["X2", "Regleta de conexión 12 polos", "0,95"],
      ["X3", "Brida negra 200 mm (bolsa de 100)", "4,50"],
    ];
    expect(guessMapping(rows)).toEqual({ headerRow: null, columns: { description: 1, price: 2 } });
    expect(rowsToItems(rows, guessMapping(rows)).items.map((item) => item.listPrice)).toEqual([3.1, 0.95, 4.5]);
  });

  it("un Excel que escribe las etiquetas con prefijo se lee igual", async () => {
    const xlsx = storedZip({
      "xl/workbook.xml": '<x:workbook xmlns:x="s" xmlns:r="r"><x:sheets><x:sheet name="Tarifa" sheetId="1" r:id="rId1"/></x:sheets></x:workbook>',
      "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="/xl/worksheets/hoja.xml"/></Relationships>',
      "xl/sharedStrings.xml": '<x:sst xmlns:x="s"><x:si><x:t>Descripción</x:t></x:si><x:si><x:t>PVP</x:t></x:si><x:si><x:t>Caja estanca</x:t></x:si></x:sst>',
      "xl/worksheets/hoja.xml":
        '<x:worksheet xmlns:x="s"><x:sheetData><x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="B1" t="s"><x:v>1</x:v></x:c></x:row><x:row r="2"><x:c r="A2" t="s"><x:v>2</x:v></x:c><x:c r="B2"><x:v>3.1</x:v></x:c></x:row></x:sheetData></x:worksheet>',
    });
    expect(await readXlsx(xlsx)).toEqual([{ name: "Tarifa", rows: [["Descripción", "PVP"], ["Caja estanca", 3.1]] }]);
  });

  it("con el lote en la unidad («100M»), el precio sale por metro; manda la columna «Precio por»", () => {
    const rows = [
      ["Descripción", "Unidad", "PVP"],
      ["Cable H07V-K 2,5 mm²", "100M", "39,90"],
      ["Cable H07V-K 4 mm²", "KM", "640,00"],
      ["Brida", "100UD", "5,00"],
      ["Cable en rollo", "ROLLO", "39,90"],
    ];
    const read = (per?: number) => rowsToItems(rows, guessMapping(rows), per).items.map((item) => [item.unit, item.listPrice]);
    expect(read()).toEqual([["m", 0.399], ["m", 0.64], ["ud", 0.05], ["ud", 39.9]]);
    // «El precio es por 100» para toda la tarifa: lo que ya dice su lote no se divide otra vez
    expect(read(100)).toEqual([["m", 0.399], ["m", 0.64], ["ud", 0.05], ["ud", 0.399]]);
    const both = [["Descripción", "Unidad", "Precio por", "PVP"], ["Cable H07V-K 2,5 mm²", "100M", "1", "0,40"]];
    expect(rowsToItems(both, guessMapping(both)).items[0]).toMatchObject({ unit: "m", listPrice: 0.4 });
  });

  it("al volver a importar, un cable que entró por unidades pasa a metros con su precio", () => {
    const rows = [["Referencia", "Descripción", "Unidad", "PVP"], ["C25", "Cable H07V-K 2,5 mm²", "100M", "39,90"]];
    const items = rowsToItems(rows, guessMapping(rows)).items;
    const old = adoptImported(emptyCatalog(), { ...items[0], unit: "ud", listPrice: 39.9 }, { name: "Almacén", discountPercent: 0 }, "2026-12-01T00:00:00.000Z")!;
    expect(old.article).toMatchObject({ unit: "ud", cost: 39.9 });
    const { catalog, updated } = refreshFromTariff(old.catalog, { name: "Almacén", discountPercent: 0, items }, "2026-12-02T00:00:00.000Z");
    expect(updated).toBe(1);
    expect(catalog.items[0]).toMatchObject({ unit: "m", cost: 0.399 });
  });

  it("descuentos seguidos («40+10»), en tanto por uno y los que no se entienden", () => {
    expect(["40+10", "40 % + 10 %", "50+10+5", "35", "0,45", "0,5 %", "12,5"].map((raw) => parseDiscount(raw, "comma"))).toEqual([46, 46, 57.25, 35, 45, 0.5, 12.5]);
    expect([0.45, 40, 120].map((raw) => parseDiscount(raw, "comma"))).toEqual([45, 40, 100]);
    expect(["s/tarifa", "40+x", "-5", ""].map((raw) => parseDiscount(raw, "comma"))).toEqual([null, null, null, null]);
    const rows = [
      ["Descripción", "PVP", "Dto"],
      ["Caja estanca", "10,00", "40+10"],
      ["Regleta", "10,00", "consultar"],
      ["Brida", "10,00", ""],
    ];
    const result = rowsToItems(rows, guessMapping(rows));
    expect(result.items.map((item) => netCost(item, 30))).toEqual([5.4, 7, 7]);
    expect(result.unreadDiscounts).toBe(1);
  });

  it("sin columna de unidad, el cable y el tubo van por metros y lo demás por unidades", () => {
    const rows = [
      ["Descripción", "PVP"],
      ["Cable H07V-K 2,5 mm² negro", "0,62"],
      ["Tubo corrugado 20 mm gris", "0,31"],
      ["Cable coaxial de TV blanco", "0,55"],
      ["Interruptor diferencial 2P 40 A 30 mA", "38,00"],
    ];
    expect(rowsToItems(rows, guessMapping(rows)).items.map((item) => item.unit)).toEqual(["m", "m", "m", "ud"]);
  });
});

describe("base de precios BC3 (FIEBDC-3)", () => {
  it("lee los conceptos con su capítulo, el texto largo y el primer precio; salta capítulos y lo que no tiene precio", async () => {
    const file = parseBc3(data("base-precios.bc3"));
    expect(file.charset).toBe("windows-1252");
    expect(file.title).toBe("Base de precios de prueba");
    expect(file.program).toBe("Programa de prueba 1.0");
    const result = await readTariffFile("base.bc3", data("base-precios.bc3"));
    if (result.kind !== "bc3") throw new Error("bc3");
    expect(result.skipped).toBe(1);
    expect(result.composite).toBe(1);
    expect(result.items.map((item) => item.code)).toEqual(["CAB25", "CAB15", "MEC01", "PUNTO", "MO001", "LARGO"]);
    expect(byCode(result.items, "CAB25")).toEqual({ code: "CAB25", description: "Conductor H07V-K 2,5 mm²", unit: "m", listPrice: 0.452, group: "Conductores", discountPercent: null, family: "cable" });
    expect(byCode(result.items, "CAB15").listPrice).toBe(0.3);
    expect(byCode(result.items, "MEC01")).toMatchObject({ group: "Mecanismos", family: "mechanism" });
    expect(byCode(result.items, "MO001")).toMatchObject({ description: "Oficial 1ª electricista", unit: "h", group: "Mano de obra", family: "labour" });
    expect(byCode(result.items, "LARGO").description).toBe("Texto largo que hace de descripción porque el resumen está vacío");
  });

  it("un BC3 antiguo en 850 de MS-DOS se lee con sus tildes", async () => {
    const result = await readTariffFile("vieja.bc3", data("tarifa-850.bc3"));
    if (result.kind !== "bc3") throw new Error("bc3");
    expect(result.title).toBe("Tarifa antigua");
    expect(result.items.map((item) => item.description)).toEqual(["Caja de registro empotrable 100×100 mm, marrón", "Tubo rígido de PVC Ø 20 mm, señalización"]);
    expect(result.items.map((item) => item.family)).toEqual(["mechanism", "conduit"]);
  });
});
