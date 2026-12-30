// Tests del diccionario de nombres: qué se entiende por muro, por enchufe,
// por cocina... Cada fila es un nombre que podría venir en un plano real.

import { describe, expect, it } from "vitest";
import {
  classifyLayer,
  classifyRoomLabel,
  classifySymbol,
  explicitCircuit,
  isOpeningBlock,
  layerPointKind,
  normalizeName,
  type LayerRole,
  type PointKind,
  type RoomType,
} from "@/lib/planos/clasificar";

describe("normalizeName", () => {
  it.each([
    ["E-ILUMINACIÓN_Pl.Baja", "e iluminacion pl baja"],
    ["TC16A", "tc 16 a"],
    ["PuntoLuz", "punto luz"],
    ["  BAÑO  ", "bano"],
    ["A-WALL", "a wall"],
    ["Base 25A cocina", "base 25 a cocina"],
  ])("%s → %s", (raw, expected) => {
    expect(normalizeName(raw)).toBe(expected);
  });
});

describe("classifyLayer", () => {
  const cases: Array<[string, LayerRole]> = [
    ["MUROS", "wall"],
    ["Muros exteriores", "wall"],
    ["A-WALL", "wall"],
    ["A-WALL-PATT", "ignore"],
    ["PAREDES", "wall"],
    ["TABIQUES", "wall"],
    ["Tabiquería", "wall"],
    ["ARQ-MUROS", "wall"],
    ["CERRAMIENTOS", "wall"],
    ["FACHADA", "wall"],
    ["ALBAÑILERIA", "wall"],
    ["ESTRUCTURA", "wall"],
    ["PILARES", "wall"],
    ["PLANTA BAJA", "wall"],
    ["MURS", "wall"],
    ["ENVANS", "wall"],
    ["PARETS", "wall"],
    ["HORMAK", "wall"],
    ["PORTES", "opening"],
    ["FINESTRES", "opening"],
    ["LEIHOAK", "opening"],
    ["PUERTAS", "opening"],
    ["A-DOOR", "opening"],
    ["VENTANAS", "opening"],
    ["A-GLAZ", "opening"],
    ["CARPINTERIA", "opening"],
    ["Carpintería exterior", "opening"],
    ["ARQ_PUERTAS", "opening"],
    ["ELECTRICIDAD", "electrical"],
    ["INST. ELECTRICA", "electrical"],
    ["Instalación eléctrica", "electrical"],
    ["E-POWR", "electrical"],
    ["E-LITE", "electrical"],
    ["ALUMBRADO", "electrical"],
    ["ILUMINACION", "electrical"],
    ["FUERZA", "electrical"],
    ["ENCHUFES", "electrical"],
    ["MECANISMOS", "electrical"],
    ["ELEC-C3", "electrical"],
    ["MOBILIARIO", "furniture"],
    ["A-FURN", "furniture"],
    ["SANITARIOS", "furniture"],
    ["ARQ_MOBILIARIO", "furniture"],
    ["FONTANERIA", "furniture"],
    ["PAVIMENTO", "furniture"],
    ["COTAS", "ignore"],
    ["ACOTACION", "ignore"],
    ["A-ANNO-DIMS", "ignore"],
    ["TEXTOS", "ignore"],
    ["Rótulos", "ignore"],
    ["EJES", "ignore"],
    ["TRAMA MUROS", "ignore"],
    ["MUROS-COTAS", "ignore"],
    ["Defpoints", "ignore"],
    ["MARCO", "ignore"],
    ["CAJETIN", "ignore"],
    ["LEYENDA", "ignore"],
    ["0", "other"],
    ["Capa1", "other"],
    ["Layer 2", "other"],
  ];
  it.each(cases)("%s → %s", (name, role) => {
    expect(classifyLayer(name)).toBe(role);
  });
});

describe("classifySymbol · por el nombre del bloque en una capa eléctrica", () => {
  const cases: Array<[string, PointKind]> = [
    // Cuadro
    ["CUADRO", "panel"],
    ["CUADRO_GENERAL", "panel"],
    ["CGMP", "panel"],
    ["Cuadro eléctrico", "panel"],
    ["CONSUMER_UNIT", "panel"],
    ["SUBCUADRO", "panel"],
    // Puntos de luz
    ["PUNTO_LUZ", "light"],
    ["Punto de luz", "light"],
    ["PUNTO DE LUZ CONMUTADO", "light"],
    ["LUMINARIA", "light"],
    ["DOWNLIGHT_LED", "light"],
    ["PLAFON", "light"],
    ["PL", "light"],
    ["LUZ", "light"],
    ["APLIQUE", "light"],
    ["FLUORESCENTE 2x36", "light"],
    ["LUZ_EMERGENCIA", "light"],
    ["LIGHT_POINT", "light"],
    ["FOCO", "light"],
    // Interruptores
    ["INTERRUPTOR", "switch"],
    ["Interruptor simple", "switch"],
    ["CONMUTADOR", "switch"],
    ["CRUZAMIENTO", "switch"],
    ["PULSADOR", "switch"],
    ["INT", "switch"],
    ["CONM", "switch"],
    ["LIGHT_SWITCH", "switch"],
    ["REGULADOR", "switch"],
    ["DETECTOR_PRESENCIA", "switch"],
    // Bases de enchufe
    ["ENCHUFE", "socket"],
    ["ENCHUFE_DOBLE", "socket"],
    ["Base enchufe 16A", "socket"],
    ["TC16A", "socket"],
    ["TC", "socket"],
    ["TOMA_CORRIENTE", "socket"],
    ["TOMACORRIENTE", "socket"],
    ["SCHUKO", "socket"],
    ["BASE_16A", "socket"],
    ["SOCKET_16A", "socket"],
    ["TOMA FRIGORIFICO", "socket"],
    ["TC_EXTRACTOR", "socket"],
    ["ENCHUFE BAÑO", "wetSocket"],
    ["TOMA_BANO", "wetSocket"],
    ["BASE 16A COCINA", "wetSocket"],
    // Circuitos de aparatos
    ["TOMA_COCINA", "cooker"],
    ["TC25A", "cooker"],
    ["Base 25A cocina", "cooker"],
    ["TOMA HORNO", "cooker"],
    ["VITRO", "cooker"],
    ["COOKER_OUTLET", "cooker"],
    ["TOMA_LAVADORA", "washer"],
    ["TC_LAVAVAJILLAS", "washer"],
    ["TOMA TERMO", "washer"],
    ["WASHING_MACHINE", "washer"],
    ["TOMA_SECADORA", "dryer"],
    ["DRYER", "dryer"],
    ["TOMA_CALEFACCION", "heating"],
    ["RADIADOR ELECTRICO", "heating"],
    ["Emisor térmico", "heating"],
    ["TOMA_AIRE_ACONDICIONADO", "airConditioning"],
    ["TC_AA", "airConditioning"],
    ["SPLIT", "airConditioning"],
    ["A/A", "airConditioning"],
    ["DOMOTICA", "automation"],
    // Telecomunicaciones
    ["TOMA_TV", "telecom"],
    ["Toma de TV", "telecom"],
    ["RJ45", "telecom"],
    ["TOMA_TELEFONO", "telecom"],
    ["TOMA DATOS", "telecom"],
    ["TV", "telecom"],
    // Lo que no se cablea
    ["TOMA DE TIERRA", "ignored"],
    ["CAJA_REGISTRO", "ignored"],
    ["TERMOSTATO", "ignored"],
    ["TIMBRE", "ignored"],
    ["WALLBOX", "ev"],
    // Circuito escrito a mano
    ["C2", "socket"],
    ["C1", "light"],
    ["C10", "dryer"],
  ];
  it.each(cases)("%s → %s", (name, kind) => {
    expect(classifySymbol(name, "ELECTRICIDAD")?.kind).toBe(kind);
  });
});

describe("classifySymbol · el contexto importa", () => {
  it("los nombres claramente eléctricos valen en cualquier capa", () => {
    for (const name of ["ENCHUFE", "INTERRUPTOR", "LUMINARIA", "CUADRO", "PUNTO_LUZ", "CONMUTADOR", "TOMA_TV"]) {
      expect(classifySymbol(name, "0"), name).not.toBeNull();
    }
  });

  it("los muebles y aparatos dibujados en planta no son símbolos", () => {
    for (const name of ["LAVADORA", "HORNO", "TV", "COCINA", "FRIGORIFICO", "LAMPARA", "SOFA", "CAMA_150", "MESA", "INODORO", "SPLIT"]) {
      expect(classifySymbol(name, "0"), name).toBeNull();
      expect(classifySymbol(name, "MOBILIARIO"), name).toBeNull();
    }
  });

  it("en una capa de mobiliario no hay símbolos, se llamen como se llamen", () => {
    expect(classifySymbol("ENCHUFE", "MOBILIARIO")).toBeNull();
  });

  it("una palabra eléctrica al lado deshace la duda", () => {
    expect(classifySymbol("TOMA_HORNO", "0")?.kind).toBe("cooker");
    expect(classifySymbol("ENCHUFE_LAVADORA", "0")?.kind).toBe("washer");
    expect(classifySymbol("PUNTO_TV", "0")?.kind).toBe("telecom");
  });

  it("un pilar llamado C1 no es un circuito", () => {
    expect(classifySymbol("C1", "ESTRUCTURA")).toBeNull();
    expect(classifySymbol("C1", "0")).toBeNull();
  });

  it("si el bloque no dice nada, vale el atributo", () => {
    expect(classifySymbol("MEC", "INST_ELECTRICA", { TIPO: "BASE 16A" })).toEqual({ kind: "socket", matchedBy: "attribute" });
    expect(classifySymbol("SIMB", "0", { DESCRIPCION: "Punto de luz" })).toEqual({ kind: "light", matchedBy: "attribute" });
  });

  it("y si tampoco, la capa", () => {
    expect(classifySymbol("S04", "ELEC-ENCHUFES")).toEqual({ kind: "socket", matchedBy: "layer" });
    expect(classifySymbol("S02", "ALUMBRADO")).toEqual({ kind: "light", matchedBy: "layer" });
    expect(classifySymbol("S05", "ELEC-C3")).toEqual({ kind: "cooker", matchedBy: "layer" });
    expect(classifySymbol("S99", "ELECTRICIDAD")).toBeNull();
  });
});

describe("layerPointKind y explicitCircuit", () => {
  it("deduce el tipo de punto de la capa", () => {
    expect(layerPointKind("ENCHUFES")).toBe("socket");
    expect(layerPointKind("E-FUERZA")).toBe("socket");
    expect(layerPointKind("PUNTOS DE LUZ")).toBe("light");
    expect(layerPointKind("ELECTRICIDAD")).toBeNull();
  });

  it("lee el circuito escrito en el bloque, en un atributo o en la capa", () => {
    expect(explicitCircuit("TOMA_C5", "ELECTRICIDAD")).toBe("C5");
    expect(explicitCircuit("ENCHUFE", "ELECTRICIDAD", { CIRCUITO: "C2" })).toBe("C2");
    expect(explicitCircuit("S05", "ELEC-C10")).toBe("C10");
    expect(explicitCircuit("TC16A", "E-FUERZA")).toBeNull();
    expect(explicitCircuit("ENCHUFE", "ELECTRICIDAD")).toBeNull();
  });
});

describe("isOpeningBlock", () => {
  it.each(["PUERTA", "PUERTA_80", "Puerta de paso", "DOOR_SINGLE", "VENTANA 120", "WINDOW", "CORREDERA"])("%s es carpintería", (name) => {
    expect(isOpeningBlock(name)).toBe(true);
  });
  it.each(["ENCHUFE", "SOFA", "P80", "MEC"])("%s no lo es", (name) => {
    expect(isOpeningBlock(name)).toBe(false);
  });
});

describe("classifyRoomLabel", () => {
  const cases: Array<[string, RoomType | null]> = [
    ["COCINA", "kitchen"],
    ["Cocina-office", "kitchen"],
    ["BAÑO", "bathroom"],
    ["BAÑO 2", "bathroom"],
    ["ASEO", "bathroom"],
    ["WC", "bathroom"],
    ["SALÓN", "living"],
    ["SALON-COMEDOR", "living"],
    ["ESTAR", "living"],
    ["DORMITORIO 1", "bedroom"],
    ["HABITACIÓN PRINCIPAL", "bedroom"],
    ["Dorm. 2", "bedroom"],
    ["PASILLO", "hall"],
    ["DISTRIBUIDOR", "hall"],
    ["VESTÍBULO", "hall"],
    ["RECIBIDOR", "hall"],
    ["TERRAZA", "other"],
    ["LAVADERO", "other"],
    ["TRASTERO", "other"],
    // Catalán, gallego y euskera
    ["CUINA", "kitchen"],
    ["BANY 1", "bathroom"],
    ["SALA DE BANY", "bathroom"],
    ["MENJADOR", "living"],
    ["DORMITORI 2", "bedroom"],
    ["HABITACIÓ", "bedroom"],
    ["PASSADÍS", "hall"],
    ["REBEDOR", "hall"],
    ["SAFAREIG", "other"],
    ["BALCÓ", "other"],
    ["TERRASSA", "other"],
    ["COCIÑA", "kitchen"],
    ["SUKALDEA", "kitchen"],
    ["KOMUNA", "bathroom"],
    ["BAINUGELA", "bathroom"],
    ["BAINU GELA", "bathroom"],
    ["EGONGELA", "living"],
    ["LOGELA 2", "bedroom"],
    ["KORRIDOREA", "hall"],
    ["12,50 m²", null],
    ["3.25", null],
    ["PLANTA DE DISTRIBUCIÓN E INSTALACIÓN ELÉCTRICA DE LA VIVIENDA", null],
    ["ESCALA 1:50", null],
  ];
  it.each(cases)("%s → %s", (text, type) => {
    expect(classifyRoomLabel(text)).toBe(type);
  });
});
