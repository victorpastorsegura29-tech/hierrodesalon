"use client";

import { useState } from "react";
import { CalculatorWorkspace } from "@/components/calculadora/calculator-workspace";
import { DataTable } from "@/components/calculadora/data-table";
import { FromQuery } from "@/components/calculadora/from-query";
import { fieldIssue } from "@/components/calculadora/field-issue";
import { NumberField } from "@/components/calculadora/number-field";
import { ResultPanel, type SecondaryValue } from "@/components/calculadora/result-panel";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import { ToggleField } from "@/components/calculadora/toggle-field";
import { calculateIctConduits, ictConduitInputSchema, plainSize, sizeText, type IctConduitResult } from "@/lib/calc/canalizaciones-ict";
import { readSavedFields, savedFieldsQuery, savedOption } from "@/lib/enlaces/campos-guardados";
import { parseDecimal } from "@/lib/formato";
import { SINGLE_ROOM } from "@/lib/normativa/ict-canalizaciones";

const buildingOptions = [
  { value: "flats", label: "Bloque de pisos" },
  { value: "houses", label: "Unifamiliares" },
] as const;
const mountingOptions = [
  { value: "embedded", label: "Empotrada" },
  { value: "surface", label: "Superficie" },
  { value: "buried", label: "Enterrada" },
] as const;

const start = {
  building: "flats",
  pau: "14",
  floors: "5",
  perFloor: "3",
  verticals: "1",
  largest: "",
  perRegister: "2",
  common: "yes",
  external: "10",
  link: "12",
  mounting: "embedded",
  secondary: "8",
};
type Fields = typeof start;

function fromSaved(saved: Record<string, string | undefined>): Fields {
  return {
    ...start,
    ...Object.fromEntries((["pau", "floors", "perFloor", "verticals", "largest", "perRegister", "external", "link", "secondary"] as const).map((key) => [key, saved[key] ?? start[key]])),
    building: savedOption(saved.building, ["flats", "houses"], "flats"),
    common: savedOption(saved.common, ["yes", "no"], "yes"),
    mounting: savedOption(saved.mounting, ["embedded", "surface", "buried"], "embedded"),
  };
}

const wholeWarning = (text: string) => {
  const value = parseDecimal(text);
  return value !== null && (value < 1 || !Number.isInteger(value)) ? "Tiene que ser un número entero, como mínimo 1." : undefined;
};

const columns = [{ header: "Elemento" }, { header: "Mínimo" }, { header: "Detalle", className: "max-sm:hidden" }];

/** Calculadora T3 · Canalizaciones de la ICT. Los datos pueden venir de un cálculo guardado. */
export function IctConduitsCalculator() {
  return (
    <FromQuery fallback={<IctConduitsForm />}>
      {(params) => {
        const saved = readSavedFields(params);
        return <IctConduitsForm initial={saved ? fromSaved(saved) : undefined} />;
      }}
    </FromQuery>
  );
}

function IctConduitsForm({ initial }: { initial?: Fields }) {
  const [fields, setFields] = useState<Fields>(initial ?? start);
  const set = (key: keyof Fields) => (value: string) => setFields((current) => ({ ...current, [key]: value }));
  const { building, pau, floors, perFloor, verticals, largest, perRegister, common, external, link, mounting, secondary } = fields;
  const isFlats = building === "flats";
  const small = SINGLE_ROOM.smallWithoutCommonAreas.upToPau;

  const parsed = ictConduitInputSchema.safeParse({
    building,
    pau: parseDecimal(pau),
    externalM: parseDecimal(external),
    linkM: parseDecimal(link),
    linkMounting: mounting,
    secondaryM: parseDecimal(secondary),
    ...(isFlats
      ? { floors: parseDecimal(floors), pauPerFloor: parseDecimal(perFloor), verticals: parseDecimal(verticals), pauLargestVertical: largest.trim() === "" ? undefined : parseDecimal(largest) }
      : { pauPerRegister: parseDecimal(perRegister), commonAreas: common === "yes" }),
  });
  const result = parsed.success ? calculateIctConduits(parsed.data) : null;

  return (
    <CalculatorWorkspace
      inputs={parsed.data}
      origin={initial ? "Guardado" : "Ejemplo"}
      clearExample={() => setFields((current) => ({ ...current, pau: "", floors: "", perFloor: "", largest: "", perRegister: "", external: "", link: "", secondary: "" }))}
      form={
        <>
          <SegmentedField label="Tipo de edificación" options={buildingOptions} value={building as "flats" | "houses"} onChange={set("building")} />
          <NumberField
            label="Usuarios en total"
            unit="uds"
            value={pau}
            onChange={set("pau")}
            help="Suma viviendas, locales, oficinas y estancias comunes, como el salón de la comunidad. Cada una cuenta como un usuario (PAU)."
            warning={wholeWarning(pau) ?? fieldIssue(parsed, "pau")}
          />
          {isFlats ? (
            <>
              <div className="grid gap-5 sm:grid-cols-2 sm:gap-4">
                <NumberField label="Plantas, contando la baja" unit="uds" value={floors} onChange={set("floors")} help="Plantas del edificio sobre el suelo, con la baja incluida." warning={wholeWarning(floors) ?? fieldIssue(parsed, "floors")} />
                <NumberField
                  label="Usuarios por planta"
                  unit="uds"
                  value={perFloor}
                  onChange={set("perFloor")}
                  help="Los de la planta que más tiene, en cada escalera."
                  warning={wholeWarning(perFloor) ?? fieldIssue(parsed, "pauPerFloor")}
                />
              </div>
              <NumberField
                label="Escaleras o verticales"
                unit="uds"
                value={verticals}
                onChange={set("verticals")}
                help="Cada una lleva su canalización principal. Si no dices otra cosa, los usuarios se reparten por igual."
                suggestions={["1", "2", "3"]}
                suggestionsLabel="Número de verticales habitual"
                warning={wholeWarning(verticals) ?? fieldIssue(parsed, "verticals")}
              />
              {(parseDecimal(verticals) ?? 1) > 1 ? (
                <NumberField
                  label="Usuarios de la escalera mayor"
                  unit="uds"
                  value={largest}
                  onChange={set("largest")}
                  help="Solo si las escaleras son desiguales: los de la que más tiene. Déjalo vacío para repartirlos por igual."
                  warning={wholeWarning(largest) ?? fieldIssue(parsed, "pauLargestVertical")}
                />
              ) : null}
            </>
          ) : (
            <>
              <NumberField
                label="Viviendas por registro secundario"
                unit="uds"
                value={perRegister}
                onChange={set("perRegister")}
                help="Cuántas viviendas salen de cada registro de la canalización principal. Lo normal es una pareja."
                warning={wholeWarning(perRegister) ?? fieldIssue(parsed, "pauPerRegister")}
              />
              {(parseDecimal(pau) ?? 0) <= small ? (
                <ToggleField
                  label="Hay zonas comunes"
                  detail={`Cambia el recinto con ${small} usuarios o menos`}
                  checked={common === "yes"}
                  onChange={(checked) => set("common")(checked ? "yes" : "no")}
                />
              ) : null}
            </>
          )}
          <div className="grid gap-5 sm:grid-cols-2 sm:gap-4">
            <NumberField label="Canalización externa" unit="m" value={external} onChange={set("external")} help="De la arqueta de entrada de la calle hasta el edificio." warning={fieldIssue(parsed, "externalM")} />
            <NumberField label="Canalización de enlace" unit="m" value={link} onChange={set("link")} help="De la entrada del edificio hasta el recinto inferior, o el único." warning={fieldIssue(parsed, "linkM")} />
          </div>
          <SegmentedField label="Cómo va la de enlace" options={mountingOptions} value={mounting as "embedded" | "surface" | "buried"} onChange={set("mounting")} />
          <NumberField
            label="Del registro secundario a la vivienda más lejana"
            unit="m"
            value={secondary}
            onChange={set("secondary")}
            help="Metros de la canalización secundaria más larga. Con más de 15 m hacen falta registros de paso."
            warning={fieldIssue(parsed, "secondaryM")}
          />
        </>
      }
      detailTitle="Mínimos de cada tramo"
      detail={
        result ? (
          <DataTable
            caption="Mínimos de cada canalización, registro y recinto"
            columns={columns}
            rows={result.items.map((item) => ({
              key: item.id,
              cells: [
                <span key="name" className="block">
                  {item.name}
                  <span className="mt-0.5 block text-xs font-normal text-muted-foreground max-sm:hidden">{item.reference}</span>
                  {/* En el móvil el detalle va debajo del nombre */}
                  <span className="mt-0.5 block text-[0.8125rem] leading-snug font-normal text-muted-foreground sm:hidden">
                    {item.note} {item.reference}.
                  </span>
                </span>,
                <span key="minimum" className="block min-w-[7rem] font-medium text-foreground">
                  {item.minimum}
                </span>,
                <span key="note" className="block min-w-[12rem] text-muted-foreground">
                  {item.note}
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
          reopenQuery={savedFieldsQuery({
            building,
            pau,
            external,
            link,
            mounting,
            secondary,
            ...(isFlats ? { floors, perFloor, verticals, largest } : { perRegister, common }),
          })}
          recommendation={result ? { text: "Son los mínimos del reglamento. El proyecto de la ICT puede pedir más, y manda sobre esta tabla." } : undefined}
          secondary={result ? secondaryValues(result) : []}
          emptyMessage="Revisa los datos: hay algún campo vacío o que no es válido."
        />
      }
    />
  );
}

function secondaryValues(result: IctConduitResult): SecondaryValue[] {
  const { rooms } = result;
  const minimum = (id: string) => result.items.find((item) => item.id === id)?.minimum ?? "";
  return [
    { label: "Canalización externa", value: minimum("external") },
    { label: "Arqueta de entrada", value: minimum("entry") },
    ...(rooms.double ? [{ label: "RITI y RITS (mm)", value: plainSize(rooms.double) }] : []),
    ...(rooms.single ? [{ label: rooms.double ? "O un RITU (mm)" : "RITU (mm)", value: plainSize(rooms.single) }] : []),
    ...(rooms.extended ? [{ label: "O un RITU-A (mm)", value: plainSize(rooms.extended) }] : []),
    { label: "Registros secundarios", value: sizeText(result.secondaryRegister) },
  ];
}
