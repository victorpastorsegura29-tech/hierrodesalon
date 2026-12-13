"use client";

import { useState } from "react";
import { CalculatorWorkspace } from "@/components/calculadora/calculator-workspace";
import { DataTable } from "@/components/calculadora/data-table";
import { Notice } from "@/components/calculadora/notice";
import { NumberField } from "@/components/calculadora/number-field";
import { ResultPanel } from "@/components/calculadora/result-panel";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import { calculateOutlets, outletsInputSchema, PROPERTY_TYPE_NAMES, type PropertyType } from "@/lib/calc/tomas-vivienda";
import { parseDecimal } from "@/lib/formato";
import { DWELLING_OUTLET_RULES } from "@/lib/normativa/ict";

const propertyOptions = (Object.keys(PROPERTY_TYPE_NAMES) as PropertyType[]).map((value) => ({
  value,
  label: PROPERTY_TYPE_NAMES[value],
}));

const columns = [
  { header: "Red" },
  { header: "Mínimo", numeric: true },
  { header: "Regla", className: "max-sm:hidden" },
];

const rules = DWELLING_OUTLET_RULES;
const perRooms = (roomsPerOutlet: number) => (roomsPerOutlet === 1 ? "Una por estancia" : `Una por cada ${roomsPerOutlet} estancias o fracción`);

/** Calculadora T2 · Tomas y registros por vivienda. El resultado se recalcula al escribir. */
export function OutletsCalculator() {
  const [propertyType, setPropertyType] = useState<PropertyType>("dwelling");
  const [rooms, setRooms] = useState("4");
  const [surface, setSurface] = useState("80");

  const roomCount = parseDecimal(rooms);
  const surfaceM2 = parseDecimal(surface);

  const parsed = outletsInputSchema.safeParse(
    propertyType === "dwelling" ? { propertyType, rooms: roomCount } : { propertyType, rooms: roomCount, surfaceM2 },
  );
  const outcome = parsed.success ? calculateOutlets(parsed.data) : null;
  const result = outcome?.ok ? outcome.result : null;
  const pending = outcome && !outcome.ok ? outcome.message : null;

  const roomsWarning =
    roomCount !== null && (roomCount < 1 || !Number.isInteger(roomCount))
      ? "Tiene que ser un número entero, como mínimo 1."
      : undefined;

  return (
    <CalculatorWorkspace
      notice={
        pending ? (
          <Notice tone="warn" title="Regla pendiente para locales y oficinas">
            {pending}
          </Notice>
        ) : undefined
      }
      form={
        <>
          <SegmentedField label="Tipo de inmueble" options={propertyOptions} value={propertyType} onChange={setPropertyType} />

          <NumberField
            label="Número de estancias"
            unit="uds"
            value={rooms}
            onChange={setRooms}
            help="Cuenta el salón, los dormitorios, la cocina y el resto de estancias. No cuentes los baños ni los trasteros."
            warning={roomsWarning}
          />

          {propertyType !== "dwelling" ? (
            <NumberField
              label="Superficie útil"
              unit="m²"
              value={surface}
              onChange={setSurface}
              help="Superficie útil del local o de la oficina, en metros cuadrados."
              warning={surfaceM2 !== null && surfaceM2 <= 0 ? "Tiene que ser mayor que cero." : undefined}
            />
          ) : null}
        </>
      }
      detailTitle="Tomas y registros mínimos"
      detail={
        result ? (
          <DataTable
            caption="Tomas y registros mínimos de la vivienda por cada red"
            columns={columns}
            rows={[
              {
                key: "rtv",
                cells: ["RTV (radio y televisión)", `${result.rtvOutlets} tomas`, `${perRooms(rules.rtv.roomsPerOutlet)}, mínimo ${rules.rtv.minimum}`],
              },
              {
                key: "pairs",
                cells: [
                  "Cable de pares trenzados",
                  `${result.twistedPairRegisters} registros`,
                  `${perRooms(rules.twistedPairRegisters.roomsPerOutlet)}, mínimo ${rules.twistedPairRegisters.minimum}`,
                ],
              },
              {
                key: "rj45",
                cells: [
                  "Conectores RJ45",
                  `${result.rj45Connectors} conectores`,
                  `${result.twistedPairDoubleRegisters} de los registros llevan base doble`,
                ],
              },
              {
                key: "coaxial",
                cells: [
                  "Cable coaxial (banda ancha)",
                  `${result.coaxialOutlets} tomas`,
                  `${perRooms(rules.coaxial.roomsPerOutlet)}, mínimo ${rules.coaxial.minimum}`,
                ],
              },
              {
                key: "rtr",
                cells: [
                  "Registro de terminación de red",
                  `${result.networkTerminationRegisters}`,
                  "Uno por vivienda, con los puntos de acceso al usuario (PAU)",
                ],
              },
            ].map((row) => ({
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
                <span key="rule" className="block min-w-[12rem] text-muted-foreground">{row.cells[2]}</span>,
              ],
            }))}
          />
        ) : (
          <p className="text-[0.9375rem] leading-relaxed text-muted-foreground">
            {pending ? "Sin resultado: la regla para este tipo de inmueble no está cargada." : "Completa los datos para ver la tabla."}
          </p>
        )
      }
      result={
        <ResultPanel
          result={result}
          secondary={
            result
              ? [
                  { label: "Tomas de RTV", value: `${result.rtvOutlets}` },
                  { label: "Registros de pares trenzados", value: `${result.twistedPairRegisters}` },
                  { label: "Conectores RJ45", value: `${result.rj45Connectors}` },
                  { label: "Tomas de coaxial", value: `${result.coaxialOutlets}` },
                  { label: "Registro de terminación de red", value: `${result.networkTerminationRegisters}` },
                ]
              : []
          }
          emptyMessage={pending ?? "Revisa los datos: hay algún campo vacío o con un valor que no es válido."}
        />
      }
    />
  );
}
