"use client";

import { useState } from "react";
import { CalculatorWorkspace } from "@/components/calculadora/calculator-workspace";
import { DataTable } from "@/components/calculadora/data-table";
import { NumberField } from "@/components/calculadora/number-field";
import { ResultPanel } from "@/components/calculadora/result-panel";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import { calculateOutlets, outletsInputSchema, PROPERTY_TYPE_NAMES, type PropertyType } from "@/lib/calc/tomas-vivienda";
import { parseDecimal } from "@/lib/formato";
import { DWELLING_OUTLET_RULES, PREMISES_OUTLET_RULES } from "@/lib/normativa/ict";

const propertyOptions = (Object.keys(PROPERTY_TYPE_NAMES) as PropertyType[]).map((value) => ({
  value,
  label: PROPERTY_TYPE_NAMES[value],
}));

type LayoutOption = "defined" | "undefined";
const layoutOptions: ReadonlyArray<{ value: LayoutOption; label: string }> = [
  { value: "defined", label: "Definida" },
  { value: "undefined", label: "Sin definir" },
];

const columns = [
  { header: "Red" },
  { header: "Mínimo", numeric: true },
  { header: "Regla", className: "max-sm:hidden" },
];

const rules = DWELLING_OUTLET_RULES;
const registers = (count: number) => `${count} ${count === 1 ? "registro" : "registros"}`;

/** Calculadora T2 · Registros de toma por vivienda, local u oficina. El resultado se recalcula al escribir. */
export function OutletsCalculator() {
  const [propertyType, setPropertyType] = useState<PropertyType>("dwelling");
  const [rooms, setRooms] = useState("4");
  const [layout, setLayout] = useState<LayoutOption>("defined");

  const roomCount = parseDecimal(rooms);
  const isDwelling = propertyType === "dwelling";

  const layoutDefined = layout === "defined";
  const showRooms = isDwelling || layoutDefined;
  const parsed = outletsInputSchema.safeParse(
    isDwelling
      ? { propertyType, rooms: roomCount }
      : layoutDefined
        ? { propertyType, layoutDefined, rooms: roomCount }
        : { propertyType, layoutDefined },
  );
  const result = parsed.success ? calculateOutlets(parsed.data).result : null;

  const roomsWarning =
    roomCount !== null && (roomCount < 1 || !Number.isInteger(roomCount))
      ? "Tiene que ser un número entero, como mínimo 1."
      : undefined;

  const tableRows = result
    ? isDwelling
      ? [
          {
            key: "pairs",
            cells: [
              "Pares trenzados (RJ45)",
              registers(result.twistedPairRegisters),
              `${rules.perMainRoom.twistedPair} en cada estancia principal (o 1 con base doble) y ${rules.perOtherRoom.twistedPair} en cada una de las demás`,
            ],
          },
          {
            key: "tba",
            cells: ["Coaxial de TBA (banda ancha)", registers(result.tbaRegisters), `${rules.perMainRoom.tba} en cada estancia principal`],
          },
          {
            key: "rtv",
            cells: [
              "Coaxial de RTV (radio y televisión)",
              registers(result.rtvRegisters),
              `${rules.perOtherRoom.rtv} en cada estancia, mínimo ${rules.rtvMinimum}`,
            ],
          },
          {
            key: "fiber",
            cells: ["Fibra óptica", registers(result.fiberRegisters), "En una estancia principal, preferiblemente el salón"],
          },
          {
            key: "configurable",
            cells: ["Configurable", registers(result.configurableRegisters), "Junto al punto de acceso al usuario (PAU)"],
          },
        ]
      : layoutDefined
        ? [
            {
              key: "pairs",
              cells: [
                "Pares trenzados (RJ45)",
                registers(result.twistedPairRegisters),
                `${PREMISES_OUTLET_RULES.withLayout.twistedPairPerRoom} por estancia, con base doble`,
              ],
            },
            { key: "tba", cells: ["Coaxial de TBA (banda ancha)", registers(result.tbaRegisters), "Uno en el local"] },
            { key: "rtv", cells: ["Coaxial de RTV (radio y televisión)", registers(result.rtvRegisters), "Uno en el local"] },
          ]
        : [
            {
              key: "none",
              cells: ["Red interior de usuario", registers(0), "No se instala hasta que la propiedad defina las estancias"],
            },
          ]
    : [];

  return (
    <CalculatorWorkspace
      inputs={parsed.data}
      form={
        <>
          <SegmentedField label="Tipo de inmueble" options={propertyOptions} value={propertyType} onChange={setPropertyType} />

          {!isDwelling ? (
            <SegmentedField label="Distribución en planta" options={layoutOptions} value={layout} onChange={setLayout} />
          ) : null}

          {showRooms ? (
            <NumberField
              label="Número de estancias"
              unit="uds"
              value={rooms}
              onChange={setRooms}
              help={
                isDwelling
                  ? "Cuenta el salón, los dormitorios, la cocina y el resto de estancias. No cuentes los baños ni los trasteros."
                  : "Estancias del local u oficina según su distribución. No cuentes los baños ni los trasteros. Si es diáfano, pon 1."
              }
              warning={roomsWarning}
            />
          ) : null}
        </>
      }
      detailTitle="Registros de toma mínimos"
      detail={
        result ? (
          <DataTable
            caption="Registros de toma mínimos por cada red"
            columns={columns}
            rows={tableRows.map((row) => ({
              ...row,
              cells: [
                <span key="name" className="block">
                  {row.cells[0]}
                  {/* En el móvil la regla va debajo del nombre */}
                  <span className="mt-0.5 block text-[0.8125rem] leading-snug font-normal text-muted-foreground sm:hidden">
                    {row.cells[2]}
                  </span>
                </span>,
                row.cells[1],
                <span key="rule" className="block min-w-[12rem] text-muted-foreground">
                  {row.cells[2]}
                </span>,
              ],
            }))}
          />
        ) : (
          <p className="text-[0.9375rem] leading-relaxed text-muted-foreground">Completa los datos para ver la tabla.</p>
        )
      }
      result={
        <ResultPanel
          result={result}
          secondary={
            result
              ? [
                  { label: "Pares trenzados", value: `${result.twistedPairRegisters}` },
                  { label: "Coaxial de TBA", value: `${result.tbaRegisters}` },
                  { label: "Coaxial de RTV", value: `${result.rtvRegisters}` },
                  ...(isDwelling
                    ? [
                        { label: "Fibra óptica", value: `${result.fiberRegisters}` },
                        { label: "Configurable junto al PAU", value: `${result.configurableRegisters}` },
                      ]
                    : []),
                ]
              : []
          }
          emptyMessage="Revisa los datos: hay algún campo vacío o con un valor que no es válido."
        />
      }
    />
  );
}
