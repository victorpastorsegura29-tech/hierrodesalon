"use client";

import { useState } from "react";
import { CalculatorWorkspace } from "@/components/calculadora/calculator-workspace";
import { FromQuery } from "@/components/calculadora/from-query";
import { fieldIssue } from "@/components/calculadora/field-issue";
import { NumberField } from "@/components/calculadora/number-field";
import { ResultPanel, type SecondaryValue } from "@/components/calculadora/result-panel";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import { SelectField } from "@/components/calculadora/select-field";
import { ToggleField } from "@/components/calculadora/toggle-field";
import { calculateEarth, earthInputSchema, findTerrain, type EarthResult, type EarthTargetId } from "@/lib/calc/puesta-a-tierra";
import { readSavedFields, savedFieldsQuery, savedOption } from "@/lib/enlaces/campos-guardados";
import { formatCompact, formatNumber, parseDecimal } from "@/lib/formato";
import { EARTH_TARGETS, TERRAIN_MEANS, TERRAIN_RANGES, type TerrainResistivity } from "@/lib/normativa/itc-bt-18";
import { RCD_COMMON_SENSITIVITIES_MA } from "@/lib/normativa/pruebas";

const terrainKindOptions = [
  { value: "type", label: "Tipo de terreno", detail: "tablas del REBT" },
  { value: "resistivity", label: "Resistividad", detail: "si la conoces" },
  { value: "testRod", label: "Pica de prueba", detail: "medida en la obra" },
] as const;

const range = (terrain: TerrainResistivity) =>
  terrain.minOhmM === terrain.maxOhmM ? `${formatCompact(terrain.maxOhmM)} Ω·m` : `${formatCompact(terrain.minOhmM)} a ${formatCompact(terrain.maxOhmM)} Ω·m`;
const terrainOption = (terrain: TerrainResistivity) => ({ value: terrain.id, label: `${terrain.name} · ${range(terrain)}` });
const terrainGroups = [
  { label: "Valores medios (tabla 4)", options: TERRAIN_MEANS.map(terrainOption) },
  { label: "Según el terreno (tabla 3)", options: TERRAIN_RANGES.map(terrainOption) },
];

const electrodeOptions = [
  { value: "conductorRods", label: "Conductor enterrado con picas" },
  { value: "conductor", label: "Conductor enterrado" },
  { value: "rods", label: "Picas" },
  { value: "plates", label: "Placas" },
] as const;
type Electrode = (typeof electrodeOptions)[number]["value"];

const shapeOptions = [
  { value: "ring", label: "Anillo cerrado", detail: "bajo la cimentación" },
  { value: "line", label: "En línea", detail: "en una zanja" },
] as const;
const positionOptions = [
  { value: "vertical", label: "Vertical", detail: "la recomendada" },
  { value: "horizontal", label: "Horizontal", detail: "el doble de resistencia" },
] as const;
const clearingOptions = [
  { value: "fast", label: "En 5 s o menos", detail: "1.200 V" },
  { value: "slow", label: "En más de 5 s", detail: "250 V" },
] as const;

const targetIds = Object.keys(EARTH_TARGETS) as EarthTargetId[];
type Target = EarthTargetId | "rcd" | "custom";
const targetOptions: { value: Target; label: string }[] = [
  ...targetIds.map((id) => ({ value: id as Target, label: `${EARTH_TARGETS[id].name} · ${EARTH_TARGETS[id].ohm} Ω` })),
  { value: "rcd", label: "La que admite el diferencial" },
  { value: "custom", label: "Otro valor" },
];

const start = {
  terrainKind: "type",
  terrain: "poor",
  ohmM: "300",
  testOhm: "120",
  testLength: "2",
  electrode: "conductorRods",
  conductorLength: "40",
  shape: "ring",
  rods: "2",
  rodLength: "2",
  plates: "1",
  plateWidth: "1",
  plateHeight: "0,5",
  position: "vertical",
  target: "building",
  sensitivity: "30",
  conductive: "no",
  custom: "20",
  transformer: "no",
  faultCurrent: "500",
  clearing: "fast",
};
type Fields = typeof start;

/** Los campos que intervienen en este cálculo: son los que se guardan y los que se calculan. */
function usedFields(fields: Fields): Partial<Fields> {
  const { terrainKind, electrode, target, transformer } = fields;
  const pick = <K extends keyof Fields>(...keys: K[]) => Object.fromEntries(keys.map((key) => [key, fields[key]])) as Pick<Fields, K>;
  return {
    ...pick("terrainKind", "electrode", "target", "transformer"),
    ...(terrainKind === "type" ? pick("terrain") : terrainKind === "resistivity" ? pick("ohmM") : pick("testOhm", "testLength")),
    ...(electrode === "conductor" || electrode === "conductorRods" ? pick("conductorLength", "shape") : {}),
    ...(electrode === "rods" || electrode === "conductorRods" ? pick("rods", "rodLength") : {}),
    ...(electrode === "plates" ? pick("plates", "plateWidth", "plateHeight", "position") : {}),
    ...(target === "rcd" ? pick("sensitivity", "conductive") : target === "custom" ? pick("custom") : {}),
    ...(transformer === "yes" ? pick("faultCurrent", "clearing") : {}),
  };
}

function toInput(fields: Fields) {
  const number = (key: keyof Fields) => parseDecimal(fields[key]);
  const { terrainKind, electrode, target } = fields;
  return {
    terrain:
      terrainKind === "type"
        ? { kind: "type", id: fields.terrain }
        : terrainKind === "resistivity"
          ? { kind: "resistivity", ohmM: number("ohmM") }
          : { kind: "testRod", ohm: number("testOhm"), lengthM: number("testLength") },
    conductor: electrode === "conductor" || electrode === "conductorRods" ? { lengthM: number("conductorLength"), ring: fields.shape === "ring" } : undefined,
    rods: electrode === "rods" || electrode === "conductorRods" ? { count: number("rods"), lengthM: number("rodLength") } : undefined,
    plates:
      electrode === "plates"
        ? { count: number("plates"), widthM: number("plateWidth"), heightM: number("plateHeight"), position: fields.position }
        : undefined,
    target:
      target === "rcd"
        ? { kind: "rcd", sensitivityMa: number("sensitivity"), conductive: fields.conductive === "yes" }
        : target === "custom"
          ? { kind: "custom", ohm: number("custom") }
          : { kind: "reference", id: target },
    transformer: fields.transformer === "yes" ? { faultCurrentA: number("faultCurrent"), slowClearing: fields.clearing === "slow" } : undefined,
  };
}

const values = <T extends string>(options: ReadonlyArray<{ value: T }>) => options.map((option) => option.value);

/** Campos de un cálculo guardado, con las opciones comprobadas (la dirección se puede escribir a mano). */
function fromSaved(saved: Record<string, string | undefined>): Fields {
  const numbers = Object.fromEntries(
    (["ohmM", "testOhm", "testLength", "conductorLength", "rods", "rodLength", "plates", "plateWidth", "plateHeight", "sensitivity", "custom", "faultCurrent"] as const).map((key) => [
      key,
      saved[key] ?? start[key],
    ]),
  );
  return {
    ...start,
    ...numbers,
    terrainKind: savedOption(saved.terrainKind, values(terrainKindOptions), "type"),
    terrain: saved.terrain && findTerrain(saved.terrain) ? saved.terrain : start.terrain,
    electrode: savedOption(saved.electrode, values(electrodeOptions), "conductorRods"),
    shape: savedOption(saved.shape, values(shapeOptions), "ring"),
    position: savedOption(saved.position, values(positionOptions), "vertical"),
    target: savedOption(saved.target, values(targetOptions), "building"),
    conductive: savedOption(saved.conductive, ["no", "yes"], "no"),
    transformer: savedOption(saved.transformer, ["no", "yes"], "no"),
    clearing: savedOption(saved.clearing, values(clearingOptions), "fast"),
  };
}

/** Calculadora E6 · Puesta a tierra. Los datos pueden venir de un cálculo guardado. */
export function EarthCalculator() {
  return (
    <FromQuery fallback={<EarthForm />}>
      {(params) => {
        const saved = readSavedFields(params);
        return <EarthForm initial={saved ? fromSaved(saved) : undefined} />;
      }}
    </FromQuery>
  );
}

function EarthForm({ initial }: { initial?: Fields }) {
  const [fields, setFields] = useState<Fields>(initial ?? start);
  const set = (key: keyof Fields) => (value: string) => setFields((current) => ({ ...current, [key]: value }));
  const { terrainKind, electrode, target } = fields;

  const parsed = earthInputSchema.safeParse(toInput(fields));
  const result = parsed.success ? calculateEarth(parsed.data) : null;

  return (
    <CalculatorWorkspace
      inputs={parsed.data}
      origin={initial ? "Guardado" : "Ejemplo"}
      clearExample={() => setFields((current) => ({ ...current, conductorLength: "", rods: "", plates: "", ohmM: "", testOhm: "" }))}
      form={
        <>
          <SegmentedField label="Qué sabes del terreno" options={terrainKindOptions} value={terrainKind as (typeof terrainKindOptions)[number]["value"]} onChange={set("terrainKind")} />
          {terrainKind === "type" ? (
            <SelectField
              label="Terreno"
              groups={terrainGroups}
              value={fields.terrain}
              onChange={set("terrain")}
              hint="Si la tabla da un margen, se calcula con el valor más alto, que es el peor."
            />
          ) : terrainKind === "resistivity" ? (
            <NumberField
              label="Resistividad del terreno"
              unit="Ω·m"
              value={fields.ohmM}
              onChange={set("ohmM")}
              help="La del estudio geotécnico o la que mida el telurómetro. Entre 50 Ω·m en tierra fértil y 3.000 Ω·m en roca o arena seca."
              suggestions={["50", "100", "300", "500", "1000", "3000"]}
              suggestionsLabel="Resistividades habituales en Ω·m"
              warning={fieldIssue(parsed, "terrain.ohmM")}
            />
          ) : (
            <>
              <NumberField
                label="Resistencia medida en la pica"
                unit="Ω"
                value={fields.testOhm}
                onChange={set("testOhm")}
                help="Clava una pica en la obra y mide su resistencia de tierra con el telurómetro. De ahí sale la resistividad del terreno."
                warning={fieldIssue(parsed, "terrain.ohm")}
              />
              <NumberField
                label="Parte clavada de esa pica"
                unit="m"
                value={fields.testLength}
                onChange={set("testLength")}
                help="Metros de pica que están dentro del terreno."
                suggestions={["1", "1,5", "2"]}
                suggestionsLabel="Longitudes habituales en metros"
                warning={fieldIssue(parsed, "terrain.lengthM")}
              />
            </>
          )}

          <SelectField label="Toma de tierra" options={electrodeOptions} value={electrode as Electrode} onChange={set("electrode")} />
          {electrode === "conductor" || electrode === "conductorRods" ? (
            <>
              <NumberField
                label="Longitud del conductor enterrado"
                unit="m"
                value={fields.conductorLength}
                onChange={set("conductorLength")}
                help="Conductor de cobre desnudo en contacto con el terreno. En un edificio es el anillo que recorre el perímetro."
                warning={fieldIssue(parsed, "conductor.lengthM")}
              />
              <SegmentedField label="Cómo va el conductor" options={shapeOptions} value={fields.shape as "ring" | "line"} onChange={set("shape")} />
            </>
          ) : null}
          {electrode === "rods" || electrode === "conductorRods" ? (
            <div className="grid gap-5 sm:grid-cols-2 sm:gap-4">
              <NumberField
                label="Número de picas"
                unit="uds"
                value={fields.rods}
                onChange={set("rods")}
                help="Picas unidas entre sí. Cuentan enteras si están separadas al menos el doble de su longitud."
                warning={fieldIssue(parsed, "rods.count")}
              />
              <NumberField
                label="Longitud de cada pica"
                unit="m"
                value={fields.rodLength}
                onChange={set("rodLength")}
                help="Parte clavada en el terreno. Las habituales son de 2 m."
                suggestions={["1,5", "2"]}
                suggestionsLabel="Longitudes habituales en metros"
                warning={fieldIssue(parsed, "rods.lengthM")}
              />
            </div>
          ) : null}
          {electrode === "plates" ? (
            <>
              <NumberField
                label="Número de placas"
                unit="uds"
                value={fields.plates}
                onChange={set("plates")}
                help="Placas unidas entre sí."
                warning={fieldIssue(parsed, "plates.count")}
              />
              <div className="grid grid-cols-2 gap-4">
                <NumberField label="Ancho de la placa" unit="m" value={fields.plateWidth} onChange={set("plateWidth")} help="Las medidas recomendadas son 1 × 0,5 m o 1 × 1 m." warning={fieldIssue(parsed, "plates.widthM")} />
                <NumberField label="Alto de la placa" unit="m" value={fields.plateHeight} onChange={set("plateHeight")} help="Las medidas recomendadas son 1 × 0,5 m o 1 × 1 m." warning={fieldIssue(parsed, "plates.heightM")} />
              </div>
              <SegmentedField label="Posición de la placa" options={positionOptions} value={fields.position as "vertical" | "horizontal"} onChange={set("position")} />
            </>
          ) : null}

          <SelectField label="Resistencia que buscas" options={targetOptions} value={target as Target} onChange={set("target")} />
          {target === "rcd" ? (
            <>
              <NumberField
                label="Sensibilidad del diferencial"
                unit="mA"
                value={fields.sensitivity}
                onChange={set("sensitivity")}
                help="La del diferencial menos sensible de los que protegen la instalación."
                suggestions={RCD_COMMON_SENSITIVITIES_MA.map(String)}
                suggestionsLabel="Sensibilidades habituales en miliamperios"
                warning={fieldIssue(parsed, "target.sensitivityMa")}
              />
              <ToggleField
                label="Local húmedo, mojado, a la intemperie o de obra"
                detail="Se calcula con 24 V en vez de 50 V"
                checked={fields.conductive === "yes"}
                onChange={(checked) => set("conductive")(checked ? "yes" : "no")}
              />
            </>
          ) : null}
          {target === "custom" ? (
            <NumberField label="Resistencia máxima" unit="Ω" value={fields.custom} onChange={set("custom")} help="La que te pida el proyecto o la compañía." warning={fieldIssue(parsed, "target.ohm")} />
          ) : null}

          <ToggleField
            label="Hay un centro de transformación cerca"
            detail="Calcula la separación entre las dos tierras"
            checked={fields.transformer === "yes"}
            onChange={(checked) => set("transformer")(checked ? "yes" : "no")}
          />
          {fields.transformer === "yes" ? (
            <>
              <NumberField
                label="Intensidad de defecto a tierra en alta tensión"
                unit="A"
                value={fields.faultCurrent}
                onChange={set("faultCurrent")}
                help="La da la compañía distribuidora para ese centro. 500 A es solo un ejemplo de la guía del Ministerio."
                warning={fieldIssue(parsed, "transformer.faultCurrentA")}
              />
              <SegmentedField label="La protección de alta tensión corta" options={clearingOptions} value={fields.clearing as "fast" | "slow"} onChange={set("clearing")} />
            </>
          ) : null}
        </>
      }
      result={
        <ResultPanel
          result={result}
          reopenQuery={savedFieldsQuery(usedFields(fields) as Record<string, string>)}
          recommendation={result ? recommend(result, electrode as Electrode, (field, value) => set(field)(value)) : undefined}
          secondary={result ? secondaryValues(result) : []}
          emptyMessage="Revisa los datos: hay algún campo vacío o que no es válido."
        />
      }
    />
  );
}

const ohm = (value: number) => `${formatNumber(value, value < 10 ? 2 : 1)} Ω`;

function recommend(result: EarthResult, electrode: Electrode, apply: (field: "rods" | "conductorLength" | "plates", value: string) => void) {
  const { suggestion, limitOhm } = result;
  if (result.status !== "no-cumple") {
    return { text: "Es una estimación. Al acabar hay que medir la tierra con el telurómetro, y es esa medida la que vale." };
  }
  if (!suggestion) {
    return {
      text: `Con este terreno no se llega a ${ohm(limitOhm)} con una cantidad razonable. ${electrode === "rods" || electrode === "plates" ? "Prueba con un conductor enterrado con picas" : "Prueba con picas más largas"} o consulta a un técnico.`,
    };
  }
  const value = String(suggestion.value);
  if (suggestion.field === "rods") {
    const spacing = result.rodSpacingM;
    return {
      text: `Con ${value} picas quedaría en ${ohm(suggestion.ohm)}${spacing ? `, separadas al menos ${formatCompact(spacing)} m` : ""}.`,
      actionLabel: `Poner ${value} picas`,
      onAction: () => apply("rods", value),
    };
  }
  if (suggestion.field === "plates") {
    return { text: `Con ${value} placas quedaría en ${ohm(suggestion.ohm)}.`, actionLabel: `Poner ${value} placas`, onAction: () => apply("plates", value) };
  }
  return {
    text: `Con ${value} m de conductor quedaría en ${ohm(suggestion.ohm)}.`,
    actionLabel: `Poner ${value} m`,
    onAction: () => apply("conductorLength", value),
  };
}

function secondaryValues(result: EarthResult): SecondaryValue[] {
  const { rangeOhm, rodSpacingM, transformerDistanceM, maxSensitivityMa } = result;
  const largest = RCD_COMMON_SENSITIVITIES_MA.findLast((sensitivity) => sensitivity <= maxSensitivityMa.normal);
  return [
    { label: "Resistividad del terreno", value: `${formatCompact(result.resistivityOhmM, 1)} Ω·m` },
    ...(rangeOhm ? [{ label: "Según el terreno, de", value: `${ohm(rangeOhm.min)} a ${ohm(rangeOhm.max)}` }] : []),
    ...(rodSpacingM ? [{ label: "Separación entre picas", value: `${formatCompact(rodSpacingM)} m o más` }] : []),
    { label: "Diferencial que admite (50 V)", value: largest ? `${largest} mA o más sensible` : "Ninguno habitual" },
    ...(transformerDistanceM ? [{ label: "Distancia al transformador", value: `${formatNumber(transformerDistanceM, 1)} m` }] : []),
  ];
}
