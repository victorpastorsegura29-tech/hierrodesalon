// Lo que cada comunidad pide en su impreso cuando el expediente no es el de
// ejemplo: con línea general, con varios diferenciales, con proyecto, con
// riesgos especiales... y los avisos que lo acompañan.

import { describe, expect, it } from "vitest";
import { buildDocuments, type DocumentSet } from "@/lib/documentos/documentos";
import { exampleDossier, newRcd } from "@/lib/documentos/expediente";
import { P2 as ANDALUCIA } from "@/lib/documentos/modelos/andalucia/casillas";
import { P1 as ARAGON } from "@/lib/documentos/modelos/aragon/casillas";
import { CALC, CALC_ROWS, P1 as CANARIAS, P5 as CANARIAS_MEMORY } from "@/lib/documentos/modelos/canarias/casillas";
import { P2 as CANTABRIA } from "@/lib/documentos/modelos/cantabria/casillas";
import { P1 as CLM } from "@/lib/documentos/modelos/castilla-la-mancha/casillas";
import { CERT_CLM_CELLS } from "@/lib/documentos/modelos/castilla-la-mancha/certificado";
import { ELEC2 } from "@/lib/documentos/modelos/cataluna/casillas";
import { bt20Code, electrodeKind } from "@/lib/documentos/modelos/comunes";
import { P1 as EUSKADI } from "@/lib/documentos/modelos/euskadi/casillas";
import { CERT_LA_RIOJA_CELLS } from "@/lib/documentos/modelos/la-rioja/certificado";
import { laRiojaItcs } from "@/lib/documentos/modelos/la-rioja/mtd";
import { MTD_MADRID_FIELDS } from "@/lib/documentos/modelos/madrid/mtd-campos";
import { P7 as MURCIA } from "@/lib/documentos/modelos/murcia/casillas";
import { CERT_MURCIA_CELLS } from "@/lib/documentos/modelos/murcia/certificado";
import { P1 as NAVARRA } from "@/lib/documentos/modelos/navarra/casillas";
import { MTD_VALENCIA_FIELDS } from "@/lib/documentos/modelos/valencia/mtd-campos";
import { Flow, measure, type DocFile, type FormField } from "@/lib/documentos/pagina";
import type { Circuit, Dossier, RegionCode } from "@/lib/documentos/tipos";

const DATE = "2026-12-14";

function premises(region: RegionCode, change: (dossier: Dossier) => void = () => undefined): Dossier {
  const dossier = { ...exampleDossier("premises", DATE), region };
  change(dossier);
  return dossier;
}

/** Con CGP y línea general de 60 kW, y fusibles de 100 A en la caja. */
function withLga(dossier: Dossier): void {
  dossier.link.cgp = { present: true, location: "Fachada", feed: "underground", mounting: "niche", scheme: "CGP-9", ratedA: 160, fuseA: 100 };
  Object.assign(dossier.link.lga, { present: true, lineType: "threePhase", powerW: 60000, powerFactor: 1, lengthM: 20, sectionMm2: 50, material: "copper", insulation: "XLPE", method: "B", cable: "RZ1-K (AS) 0,6/1 kV", system: "Tubo empotrado", conduitMm: 125 });
}

/** Un general de 300 mA con dos de 30 mA debajo. */
function generalAndTwo(dossier: Dossier): void {
  dossier.board.mainRcd = { present: true, ratedA: 40, sensitivityMa: 300 };
  dossier.board.rcds = [newRcd("a", 40), newRcd("b", 40)];
  dossier.circuits.forEach((circuit, index) => (circuit.rcdId = index % 2 ? "a" : "b"));
}

function inField(file: DocFile, field: FormField): string {
  return file.pages[field.page - 1].items
    .flatMap((item) => (item.kind === "text" && item.x >= field.x - 1 && item.x <= field.x + field.w + 1 && item.y > field.y && item.y <= field.y + field.h + 1 ? [item.text] : []))
    .join(" ");
}

function crossed(file: DocFile, field: FormField): boolean {
  return file.pages[field.page - 1].items.some((item) => item.kind === "line" && item.x1 >= field.x - 1 && item.x1 <= field.x + field.w + 1 && item.y1 >= field.y - 1 && item.y1 <= field.y + field.h + 1);
}

const texts = (file: DocFile): string[] => file.pages.flatMap((page) => page.items.flatMap((item) => (item.kind === "text" ? [item.text] : [])));
const note = (notes: DocumentSet["notes"], code: string) => notes.find((item) => item.code === code)?.message;

/** Tantos circuitos de fuerza como se pida, con más caída cuanto más largos, y un alumbrado al final con la menor de todas. */
function manyCircuits(dossier: Dossier, power: number): void {
  const base = dossier.circuits.find((circuit) => circuit.use === "power")!;
  const light = dossier.circuits.find((circuit) => circuit.use === "lighting")!;
  dossier.circuits = [
    ...Array.from({ length: power }, (_, index): Circuit => ({ ...structuredClone(base), id: `f${index}`, code: `F${index + 1}`, powerW: 2000, lengthM: 20 + index })),
    { ...structuredClone(light), id: "luz", code: "A1", powerW: 100, lengthM: 5 },
  ];
}

describe("línea general de alimentación en los impresos", () => {
  it("Andalucía: el apartado de la LGA lleva la potencia de la línea, y en blanco si no la hay", () => {
    expect(inField(buildDocuments(premises("andalucia", withLga)).mtd, ANDALUCIA.lgaPowerKw)).toBe("60");
    expect(inField(buildDocuments(premises("andalucia")).mtd, ANDALUCIA.lgaPowerKw)).toBe("");
  });

  it("Canarias: el fusible de la LGA es el de la CGP y la caída acumulada de cada fila cuenta con ella", () => {
    const dossier = premises("canarias", withLga);
    const { mtd, result } = buildDocuments(dossier);
    const lga = CALC_ROWS[CALC.lga];
    expect(inField(mtd, lga.fuseA)).toBe("100");
    const drops = texts(mtd);
    const worst = result.circuits.find((entry) => entry.circuit.id === result.worstPowerId)!;
    const total = result.lga!.dropPercent! + worst.totalDropPercent!;
    expect(drops).toContain(total.toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  });

  it("en la fila de la LGA va el fusible de la CGP", () => {
    // Un calibre que no sale en ningún otro sitio del expediente, y con otro escrito en la línea
    const rows = (region: RegionCode) =>
      texts(
        buildDocuments(
          premises(region, (dossier) => {
            withLga(dossier);
            dossier.link.cgp.fuseA = 97;
            dossier.link.lga.protectionA = 83;
          }),
        ).mtd,
      );
    for (const region of ["madrid", "navarra", "euskadi", "aragon", "castilla-la-mancha", "canarias"] as const) {
      expect(rows(region), region).toContain("97");
      expect(rows(region), region).not.toContain("83");
    }
  });

  it("Canarias avisa de los circuitos que pasan de su caída acumulada, y solo de esos", () => {
    const over = premises("canarias", (dossier) => {
      withLga(dossier);
      dossier.link.lga.lengthM = 60;
      dossier.circuits[0].lengthM = 45;
    });
    const message = note(buildDocuments(over).notes, "canarias-accumulated-drop");
    expect(message).toContain("Pasa A1.");
    expect(note(buildDocuments(premises("canarias")).notes, "canarias-accumulated-drop")).toBeUndefined();
  });

  it("Baleares avisa de que la instalación de enlace va en otro impreso", () => {
    expect(note(buildDocuments(premises("baleares", withLga)).notes, "baleares-link")).toContain("02.232");
    expect(note(buildDocuments(premises("baleares", (dossier) => (dossier.link.meters.inScope = false))).notes, "baleares-link")).toBeUndefined();
  });
});

describe("diferenciales en una casilla única", () => {
  it("Euskadi, Aragón y Castilla-La Mancha escriben la sensibilidad del general y la de los de debajo", () => {
    expect(inField(buildDocuments(premises("euskadi", generalAndTwo)).mtd, EUSKADI.rcdMa)).toBe("300 / 30");
    expect(inField(buildDocuments(premises("aragon", generalAndTwo)).mtd, ARAGON.sensitivityMa)).toBe("300 / 30");
    expect(inField(buildDocuments(premises("castilla-la-mancha", generalAndTwo)).mtd, CLM.rcdMa).replace(/\s+/g, " ")).toBe("300 / 30");
  });

  it("Murcia pone en el recuadro central el general y los que cuelgan de él", () => {
    const { mtd } = buildDocuments(premises("murcia", generalAndTwo));
    // Sin alumbrado exterior no va la hoja 3: la del esquema se busca por su interruptor general
    const sheet = mtd.pages.find((page) => page.items.some((item) => item.kind === "text" && item.text.startsWith("IGA ")))!;
    const box = inField({ ...mtd, pages: [sheet] }, { ...MURCIA.rcds[1], page: 1 });
    expect(box).toContain("40 A / 300 mA");
    expect(box).toContain("2 × ID 40 A / 30 mA");
  });

  it("Madrid dice en los avisos que deja en blanco el diferencial si hay varios y ninguno general", () => {
    expect(note(buildDocuments(premises("madrid")).notes, "madrid-blanks")).toContain("sensibilidad del diferencial");
    expect(note(buildDocuments(premises("madrid", generalAndTwo)).notes, "madrid-blanks")).not.toContain("sensibilidad del diferencial");
  });

  it("el borrador del certificado lista cada diferencial con su intensidad y su sensibilidad", () => {
    const { certificate } = buildDocuments(
      premises("general", (dossier) => {
        generalAndTwo(dossier);
        dossier.board.rcds[1].ratedA = 63;
      }),
    );
    const all = texts(certificate).join(" ");
    expect(all).toContain("General 40 A / 300 mA");
    expect(all).toContain("ID1: 40 A / 30 mA");
    expect(all).toContain("ID2: 63 A / 30 mA");
  });
});

describe("puesta a tierra", () => {
  it("Madrid cuenta las picas escritas con letra y marca el anillo como malla", () => {
    const earth = (electrode: string) => buildDocuments(premises("madrid", (dossier) => (dossier.link.earth.electrode = electrode))).mtd;
    expect(inField(earth("Dos picas de acero cobreado de 2 m"), MTD_MADRID_FIELDS.Texto41 as FormField)).toBe("2");
    expect(inField(earth("Anillo de cobre desnudo de 35 mm²"), MTD_MADRID_FIELDS.Texto43 as FormField)).toBe("Sí");
    // ITC-BT-18, apdo. 3.1: «anillos o mallas metálicas»
    expect(electrodeKind("Anillo de cobre desnudo")).toMatchObject({ type: "Mallas" });
  });

  it("Canarias marca 12 V en locales mojados y en alumbrado exterior, 24 V en húmedos y 50 V en el resto", () => {
    const marks = (change?: (dossier: Dossier) => void) => {
      const { mtd } = buildDocuments(premises("canarias", change));
      return [CANARIAS.safety12, CANARIAS.safety24, CANARIAS.safety50].map((field) => crossed(mtd, field));
    };
    expect(marks()).toEqual([false, false, true]);
    expect(marks((dossier) => (dossier.specialPremises = [{ type: "humid", description: "Lavandería" }]))).toEqual([false, true, false]);
    expect(marks((dossier) => (dossier.specialPremises = [{ type: "wet", description: "Lavadero" }]))).toEqual([true, false, false]);
    expect(marks((dossier) => (dossier.kind = "outdoorLighting"))).toEqual([true, false, false]);
    expect(marks((dossier) => (dossier.link.earth.conductiveLocation = true))).toEqual([false, true, false]);
  });
});

describe("certificados con proyecto", () => {
  // Un local de pública concurrencia precisa proyecto (ITC-BT-04, apdo. 3.1)
  const project = (region: RegionCode, change: (dossier: Dossier) => void = () => undefined) =>
    buildDocuments(
      premises(region, (dossier) => {
        dossier.kind = "publicPremises";
        change(dossier);
      }),
    );

  it("Murcia y La Rioja no dan al instalador como autor del proyecto", () => {
    const murcia = project("murcia");
    expect(murcia.documentation.document).toBe("project");
    expect(inField(murcia.certificate, CERT_MURCIA_CELLS.author)).toBe("");
    expect(inField(murcia.certificate, CERT_MURCIA_CELLS.documentDate)).toBe("");
    expect(note(murcia.certificateNotes, "murcia-certificate-blanks")).toContain("quién lo ha redactado");
    const rioja = project("la-rioja");
    expect(inField(rioja.certificate, CERT_LA_RIOJA_CELLS.author)).toBe("");
    expect(note(rioja.certificateNotes, "la-rioja-certificate-blanks")).toContain("quién ha redactado el proyecto");
  });

  it("si firma un técnico va su nombre, y en una memoria sigue yendo el instalador", () => {
    const technician = (dossier: Dossier) => (dossier.designer = { ...dossier.designer, signs: true, name: "Técnica Ejemplo" });
    expect(inField(project("murcia", technician).certificate, CERT_MURCIA_CELLS.author)).toBe("Técnica Ejemplo");
    expect(inField(project("la-rioja", technician).certificate, CERT_LA_RIOJA_CELLS.author)).toBe("Técnica Ejemplo");
    const memoria = premises("murcia");
    expect(inField(buildDocuments(memoria).certificate, CERT_MURCIA_CELLS.author)).toBe(memoria.installer.installerName);
  });

  it("Castilla-La Mancha no pone un número de la lista de instalaciones sin proyecto si hace falta proyecto", () => {
    const industry = (fireRisk: boolean) =>
      inField(
        buildDocuments(
          premises("castilla-la-mancha", (dossier) => {
            dossier.kind = "industry";
            dossier.site.use = "Taller";
            dossier.supply.plannedPowerW = 15000;
            dossier.fireRisk = fireRisk;
          }),
        ).certificate,
        CERT_CLM_CELLS.use,
      );
    expect(industry(false)).toMatch(/^33\. Industria/);
    expect(industry(true)).toBe("Taller");
  });
});

describe("códigos de uso y de instalación", () => {
  it("una industria con polvo no lleva el código de industria en general", () => {
    const dusty = (dossier: Dossier) => {
      dossier.kind = "industry";
      dossier.site.use = "Carpintería";
      dossier.specialPremises = [{ type: "dusty", description: "Zona de lijado" }];
    };
    const plain = (dossier: Dossier) => {
      dusty(dossier);
      dossier.specialPremises = [];
    };
    expect(inField(buildDocuments(premises("aragon", plain)).mtd, ARAGON.use)).toContain("14A");
    expect(inField(buildDocuments(premises("aragon", dusty)).mtd, ARAGON.use)).toBe("Carpintería");
    expect(inField(buildDocuments(premises("euskadi", plain)).mtd, EUSKADI.useCode)).toBe("A1");
    expect(inField(buildDocuments(premises("euskadi", dusty)).mtd, EUSKADI.useCode)).toBe("");
    expect(inField(buildDocuments(premises("castilla-la-mancha", dusty)).certificate, CERT_CLM_CELLS.use)).toBe("Carpintería");
  });

  it("un tubo sobre la pared es un tubo, y un conducto de obra un hueco de la construcción", () => {
    const code = (system: string) => bt20Code({ system, method: "B" });
    expect(code("Tubo rígido sobre la pared")).toBe("T.P.");
    expect(code("Tubo grapado")).toBe("T.P.");
    expect(code("Enterrada bajo tubo")).toBe("ENTR.");
    expect(code("Conductores fijados directamente sobre la pared")).toBe("F.D.P.");
    expect(code("Conducto cerrado de obra de fábrica")).toBe("I.H.C.");
  });

  it("La Rioja: un garaje de más de 5 plazas lleva la ITC-BT-29 (apdo. 4.2)", () => {
    const garage = (parkingSpaces: number | null) =>
      laRiojaItcs(
        premises("la-rioja", (dossier) => {
          dossier.kind = "garageNatural";
          dossier.fireRisk = false;
          dossier.site.parkingSpaces = parkingSpaces;
        }),
      );
    expect(garage(20)).toContain("29");
    expect(garage(null)).toContain("29");
    expect(garage(4)).not.toContain("29");
  });
});

describe("avisos del impreso", () => {
  it("Canarias habla de la otra memoria si hay generación renovable", () => {
    expect(note(buildDocuments(premises("canarias", (dossier) => (dossier.supply.inverterKw = 5))).notes, "canarias-renewables")).toContain("MTDER");
    expect(note(buildDocuments(premises("canarias", (dossier) => (dossier.supply.inverterKw = null))).notes, "canarias-renewables")).toBeUndefined();
  });

  it("Cantabria avisa de que su impreso no es el de las industrias", () => {
    const industry = buildDocuments(premises("cantabria", (dossier) => (dossier.kind = "industry")));
    expect(note(industry.notes, "cantabria-industry")).toBeDefined();
    expect(note(industry.certificateNotes, "cantabria-industry")).toBeDefined();
    expect(note(buildDocuments(premises("cantabria")).notes, "cantabria-industry")).toBeUndefined();
  });

  it("Navarra y Murcia dicen que la K impresa no es la de los cálculos", () => {
    for (const region of ["navarra", "murcia"] as const) expect(note(buildDocuments(premises(region)).notes, "printed-conductivity")).toContain("48 en cobre");
    expect(note(buildDocuments(premises("aragon")).notes, "printed-conductivity")).toBeUndefined();
  });
});

describe("tablas y textos que tienen que caber", () => {
  it("Valencia: con más circuitos que filas, los peores de alumbrado y de fuerza están siempre", () => {
    const { mtd, result } = buildDocuments(premises("valencia", (dossier) => manyCircuits(dossier, 11)));
    expect(result.worstLightingId).toBe("luz");
    const names = Array.from({ length: 9 }, (_, index) => inField(mtd, (MTD_VALENCIA_FIELDS as Record<string, FormField>)[`TE2_F${index + 1}_C1`]));
    expect(names.some((name) => name.startsWith("A1"))).toBe(true);
    expect(names.some((name) => name.startsWith("F11"))).toBe(true);
    expect(names.at(-1)).toBe("Resto: 4 circuitos");
  });

  it("Canarias: la memoria descriptiva va entre los renglones impresos", () => {
    const { mtd } = buildDocuments(premises("canarias"));
    const { memory, memoryLines } = CANARIAS_MEMORY;
    const lines = mtd.pages[memory.page - 1].items.flatMap((item) => (item.kind === "text" && item.y > memory.y && item.y < memory.y + memory.h ? [item] : []));
    expect(lines.length).toBeGreaterThan(5);
    // Renglones de puntos medidos en el impreso: el primero a 176 pt y luego cada 23
    for (const line of lines) {
      const toRule = ((((line.y - 176) % 23) + 23) % 23) as number;
      // Ni las mayúsculas (6,5 pt) tocan el renglón de arriba ni los rabos el de abajo
      expect(toRule > 7 && toRule < 21, `«${line.text}» a ${toRule.toFixed(1)} pt del renglón`).toBe(true);
    }
    expect(memoryLines.count * memoryLines.pitch).toBeLessThanOrEqual(memory.h);
  });

  it("Cataluña: la línea general no cruza el texto de los diferenciales", () => {
    const { mtd } = buildDocuments(
      premises("cataluna", (dossier) => {
        manyCircuits(dossier, 10);
        dossier.board.rcds = [newRcd("a", 40), newRcd("b", 40), newRcd("c", 40)];
        dossier.circuits.forEach((circuit, index) => (circuit.rcdId = ["a", "b", "c"][index % 3]));
      }),
    );
    const label = mtd.pages[2].items.find((item) => item.kind === "text" && item.text === "3 × 40 A / 30 mA");
    if (label?.kind !== "text") throw new Error("Falta el texto de los diferenciales");
    expect(Math.abs(label.x - ELEC2.mainX)).toBeGreaterThan(measure(label.text, label.size) / 2 + 1);
  });

  it("Madrid: la clase de instalación cabe entera en «Uso de inst.»", () => {
    for (const kind of ["publicPremises", "commonServices", "garageNatural", "garageForced"] as const) {
      const { mtd, notes } = buildDocuments(premises("madrid", (dossier) => (dossier.kind = kind)));
      expect(inField(mtd, MTD_MADRID_FIELDS.Texto18 as FormField)).not.toContain("…");
      expect(note(notes, "overflow-Texto18")).toBeUndefined();
    }
  });

  it("hojas propias: un título no se queda solo al pie, se va con lo que le sigue", () => {
    const flow = new Flow({ width: 595, height: 842, margin: 40, label: "Prueba", decorate: () => 60, footer: 40 });
    flow.paragraph("Antes");
    flow.y = flow.bottom - 40;
    flow.heading("5. Protecciones");
    flow.fields([{ label: "Interruptor general", value: "40 A" }]);
    const found = flow.pages.map((page) => page.items.flatMap((item) => (item.kind === "text" ? [item.text] : [])));
    expect(found).toEqual([["Antes"], ["5. Protecciones", "INTERRUPTOR GENERAL", "40 A"]]);
    // Con sitio de sobra no se mueve nada
    flow.heading("6. Comprobaciones");
    flow.paragraph("Cumple");
    expect(flow.pages).toHaveLength(2);
  });

  it("memoria propia y borrador del certificado: la firma nunca se queda sola en su hoja, por largas que sean las notas", () => {
    const pageOf = (file: DocFile, start: RegExp) => file.pages.findIndex((page) => page.items.some((item) => item.kind === "text" && start.test(item.text)));
    for (let words = 0; words <= 800; words += 20) {
      const { mtd, certificate } = buildDocuments(
        premises("general", (dossier) => {
          dossier.locationNote = "acceso ".repeat(words);
          dossier.verification.notes = "medida ".repeat(words);
        }),
      );
      expect(pageOf(mtd, /^Firma:/), `memoria, ${words}`).toBe(pageOf(mtd, /que suscribe declara/));
      expect(pageOf(certificate, /^Firma del instalador/), `certificado, ${words}`).toBe(pageOf(certificate, /^IBT[BE] · Categoría/));
    }
  });

  it("Navarra: el uso acaba antes del ejemplo impreso, y en Cantabria la vía y la empresa caen en su celda", () => {
    expect(NAVARRA.use.x + NAVARRA.use.w).toBeLessThanOrEqual(318.4);
    expect(CANTABRIA.company.w).toBeGreaterThan(110);
  });
});
