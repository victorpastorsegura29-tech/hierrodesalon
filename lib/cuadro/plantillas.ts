// Plantillas para empezar un cuadro sin teclear: instalaciones de partida
// habituales que luego se ajustan.
//
// Las de vivienda solo describen la vivienda (estancias, superficie y lo que
// tendrá): los circuitos, los calibres y los diferenciales los saca la tabla 1
// de la ITC-BT-25 como en cualquier otro cuadro. Las de local llevan calibres
// y secciones de partida habituales, que no son de la norma: hay que
// ajustarlos al cálculo de cada local.

import { defaultDesign, starterBench, type CuadroDesign } from "./diseno";
import type { DwellingInput, PremisesInput, RoomEntry } from "./origen";

export interface Template {
  id: string;
  name: string;
  /** Qué trae, en una línea. */
  hint: string;
  kind: "dwelling" | "premises";
  build: () => CuadroDesign;
}

function dwelling(areaM2: number, rooms: RoomEntry[], extra: Partial<DwellingInput> = {}): CuadroDesign {
  const base = defaultDesign();
  return { ...base, ...starterBench(), source: "dwelling", dwelling: { ...base.dwelling, areaM2, rooms, ...extra } };
}

function premises(input: PremisesInput): CuadroDesign {
  return { ...defaultDesign(), ...starterBench(), source: "premises", premises: input };
}

const circuit = (index: number, use: string, breakerA: number, sectionMm2: number) => ({ id: `L${index}`, use, breakerA, sectionMm2 });

export const TEMPLATES: readonly Template[] = [
  {
    id: "piso",
    name: "Piso de tres dormitorios",
    hint: "85 m², electrificación básica: C1 a C5 en un diferencial.",
    kind: "dwelling",
    build: () => defaultDesign(),
  },
  {
    id: "piso-clima",
    name: "Piso con aire y calefacción",
    hint: "95 m² con calefacción eléctrica y aire acondicionado: electrificación elevada.",
    kind: "dwelling",
    build: () =>
      dwelling(
        95,
        [
          { kind: "hall", size: 5 },
          { kind: "living", size: 24 },
          { kind: "kitchen", size: 11 },
          { kind: "bedroom", size: 14 },
          { kind: "bedroom", size: 11 },
          { kind: "bedroom", size: 10 },
          { kind: "bathroom", size: 5 },
          { kind: "bathroom", size: 4 },
          { kind: "corridor", size: 7 },
          { kind: "terrace", size: 6 },
        ],
        { heating: true, airConditioning: true },
      ),
  },
  {
    id: "unifamiliar",
    name: "Unifamiliar con recarga de coche",
    hint: "180 m² con garaje, aire, secadora y punto de recarga con su diferencial.",
    kind: "dwelling",
    build: () =>
      dwelling(
        180,
        [
          { kind: "hall", size: 7 },
          { kind: "living", size: 32 },
          { kind: "kitchen", size: 15 },
          { kind: "bedroom", size: 16 },
          { kind: "bedroom", size: 12 },
          { kind: "bedroom", size: 12 },
          { kind: "bedroom", size: 10 },
          { kind: "bathroom", size: 6 },
          { kind: "bathroom", size: 5 },
          { kind: "bathroom", size: 4 },
          { kind: "corridor", size: 9 },
          { kind: "terrace", size: 12 },
          { kind: "garage", size: 28 },
        ],
        { airConditioning: true, dryer: true, ev: true },
      ),
  },
  {
    id: "estudio",
    name: "Estudio",
    hint: "38 m² en una sola estancia con cocina y baño.",
    kind: "dwelling",
    build: () =>
      dwelling(38, [
        { kind: "hall", size: 3 },
        { kind: "living", size: 22 },
        { kind: "kitchen", size: 6 },
        { kind: "bathroom", size: 4 },
      ]),
  },
  {
    id: "local",
    name: "Local comercial",
    hint: "Sala, escaparate, emergencia, tomas, rótulo y climatización. Ajusta calibres a tu cálculo.",
    kind: "premises",
    build: () =>
      premises({
        mainBreakerA: 40,
        rcdRatingA: null,
        circuits: [
          circuit(1, "Alumbrado de sala", 10, 1.5),
          circuit(2, "Alumbrado de escaparate", 10, 1.5),
          circuit(3, "Alumbrado de emergencia", 10, 1.5),
          circuit(4, "Tomas de corriente de sala", 16, 2.5),
          circuit(5, "Tomas de mostrador y caja", 16, 2.5),
          circuit(6, "Rótulo luminoso", 10, 1.5),
          circuit(7, "Climatización", 25, 6),
          circuit(8, "Termo y aseo", 16, 2.5),
        ],
      }),
  },
  {
    id: "oficina",
    name: "Oficina",
    hint: "Dos zonas de alumbrado, emergencia, puestos de trabajo, informática y climatización.",
    kind: "premises",
    build: () =>
      premises({
        mainBreakerA: 40,
        rcdRatingA: null,
        circuits: [
          circuit(1, "Alumbrado zona 1", 10, 1.5),
          circuit(2, "Alumbrado zona 2", 10, 1.5),
          circuit(3, "Alumbrado de emergencia", 10, 1.5),
          circuit(4, "Tomas de puestos zona 1", 16, 2.5),
          circuit(5, "Tomas de puestos zona 2", 16, 2.5),
          circuit(6, "Informática y comunicaciones", 16, 2.5),
          circuit(7, "Climatización", 25, 6),
          circuit(8, "Office y aseo", 16, 2.5),
        ],
      }),
  },
];

export function findTemplate(id: string): Template | undefined {
  return TEMPLATES.find((template) => template.id === id);
}
