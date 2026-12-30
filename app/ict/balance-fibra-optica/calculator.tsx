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
import {
  buildingFiberInputSchema,
  calculateBuildingFiber,
  calculateFiberCount,
  calculateFiberLink,
  fiberCountInputSchema,
  fiberLinkInputSchema,
  splitterLossDb,
  type BuildingFiberResult,
  type FiberCountResult,
  type FiberLinkResult,
} from "@/lib/calc/fibra-optica";
import { readSavedFields, savedFieldsQuery, savedOption } from "@/lib/enlaces/campos-guardados";
import { formatCompact, formatNumber, parseDecimal } from "@/lib/formato";
import { BUILDING_FIBER_ATTENUATION, FIBER_DEMAND, FIBER_TYPICAL, SC_APC_CONNECTION_DB } from "@/lib/normativa/ict-fibra";

const modeOptions = [
  { value: "building", label: "Red del edificio", detail: "de RITI a roseta" },
  { value: "link", label: "Con divisores", detail: "hasta el equipo" },
  { value: "count", label: "Cuántas fibras", detail: "cable de reparto" },
] as const;
type Mode = (typeof modeOptions)[number]["value"];

const waveOptions = BUILDING_FIBER_ATTENUATION.wavelengthsNm.map((value) => ({ value: String(value), label: `${value} nm` }));
/** Para escribir un número en un campo: con coma y sin separador de miles. */
const asText = (value: number, decimals = 2) => formatCompact(value, decimals).replace(/\./g, "");
const waveLoss = (wave: string) => asText(FIBER_TYPICAL.attenuationDbPerKm[Number(wave) as 1310 | 1490 | 1550]);

const splitterRatios = [1, 2, 4, 8, 16, 32, 64];
const splitterOptions = splitterRatios.map((outputs) => ({ value: String(outputs), label: outputs === 1 ? "Sin divisor" : `1:${outputs}` }));
const splitterText = (outputs: string) => asText(splitterLossDb(Number(outputs)), 1);

const start = {
  mode: "building",
  wave: "1310",
  length: "60",
  km: "2,5",
  fiber: waveLoss("1310"),
  connections: "2",
  connection: asText(SC_APC_CONNECTION_DB.mean),
  splices: "2",
  splice: asText(FIBER_TYPICAL.spliceDb),
  first: "4",
  firstLoss: splitterText("4"),
  second: "16",
  secondLoss: splitterText("16"),
  power: String(FIBER_TYPICAL.transmitterDbm),
  sensitivity: String(FIBER_TYPICAL.receiverDbm.sensitivity),
  overload: String(FIBER_TYPICAL.receiverDbm.overload),
  margin: String(FIBER_TYPICAL.marginDb),
  dwellings: "24",
  premises: "1",
  open: "0",
  openFloors: "1",
  common: "yes",
};
type Fields = typeof start;

function fromSaved(saved: Record<string, string | undefined>): Fields {
  const { mode, wave, first, second, common, ...numbers } = start;
  return {
    ...(Object.fromEntries(Object.entries(numbers).map(([key, value]) => [key, saved[key] ?? value])) as typeof numbers),
    mode: savedOption(saved.mode, ["building", "link", "count"], mode as Mode),
    wave: savedOption(saved.wave, waveOptions.map((option) => option.value), wave),
    first: savedOption(saved.first, splitterOptions.map((option) => option.value), first),
    second: savedOption(saved.second, splitterOptions.map((option) => option.value), second),
    common: savedOption(saved.common, ["yes", "no"], common),
  };
}

const COUNT_KEYS = ["dwellings", "premises", "open", "openFloors", "common"] as const;
const LOSS_KEYS = ["wave", "fiber", "connections", "connection", "splices", "splice"] as const;
const LINK_KEYS = ["km", "first", "firstLoss", "second", "secondLoss", "power", "sensitivity", "overload", "margin"] as const;

/** Calculadora T4 · Fibra óptica. Los datos pueden venir de un cálculo guardado. */
export function FiberCalculator() {
  return (
    <FromQuery fallback={<FiberForm />}>
      {(params) => {
        const saved = readSavedFields(params);
        return <FiberForm initial={saved ? fromSaved(saved) : undefined} />;
      }}
    </FromQuery>
  );
}

function FiberForm({ initial }: { initial?: Fields }) {
  const [fields, setFields] = useState<Fields>(initial ?? start);
  const set = (key: keyof Fields) => (value: string) => setFields((current) => ({ ...current, [key]: value }));
  const number = (key: keyof Fields) => parseDecimal(fields[key]);
  const mode = fields.mode as Mode;

  const km = number("km");
  const path = {
    lengthM: mode === "link" ? (km === null ? null : km * 1000) : number("length"),
    attenuationDbPerKm: number("fiber"),
    connections: number("connections"),
    connectionDb: number("connection"),
    splices: number("splices"),
    spliceDb: number("splice"),
  };
  const splitters = ([["first", "firstLoss"], ["second", "secondLoss"]] as const).filter(([ratio]) => fields[ratio] !== "1").map(([, loss]) => number(loss));

  const building = mode === "building" ? buildingFiberInputSchema.safeParse(path) : null;
  const link =
    mode === "link"
      ? fiberLinkInputSchema.safeParse({
          ...path,
          splittersDb: splitters,
          transmitterDbm: number("power"),
          sensitivityDbm: number("sensitivity"),
          overloadDbm: number("overload"),
          marginDb: number("margin"),
        })
      : null;
  const count =
    mode === "count"
      ? fiberCountInputSchema.safeParse({
          dwellings: number("dwellings"),
          premises: number("premises"),
          undefinedPremisesM2: number("open"),
          undefinedFloors: (number("open") ?? 0) > 0 ? number("openFloors") : 1,
          commonAreas: fields.common === "yes",
        })
      : null;

  // El tope de la longitud está en metros y aquí se escribe en kilómetros
  const kmIssue = km !== null && km > 100 ? "Como máximo, 100." : fieldIssue(link, "lengthM");

  const buildingResult = building?.success ? calculateBuildingFiber(building.data) : null;
  const linkResult = link?.success ? calculateFiberLink(link.data) : null;
  const countResult = count?.success ? calculateFiberCount(count.data) : null;

  const savedKeys = mode === "count" ? COUNT_KEYS : mode === "link" ? [...LOSS_KEYS, ...LINK_KEYS] : [...LOSS_KEYS, "length" as const];
  const reopenQuery = savedFieldsQuery({ mode, ...Object.fromEntries(savedKeys.map((key) => [key, fields[key]])) });

  const chooseWave = (wave: string) => setFields((current) => ({ ...current, wave, fiber: waveLoss(wave) }));
  const chooseSplitter = (key: "first" | "second") => (outputs: string) =>
    setFields((current) => ({ ...current, [key]: outputs, [`${key}Loss`]: splitterText(outputs) }));

  return (
    <CalculatorWorkspace
      inputs={building?.data ?? link?.data ?? count?.data}
      origin={initial ? "Guardado" : "Ejemplo"}
      clearExample={() => setFields((current) => ({ ...current, length: "", km: "", dwellings: "", premises: "", open: "" }))}
      form={
        <>
          <SegmentedField label="Qué quieres saber" options={modeOptions} value={mode} onChange={set("mode")} />
          {mode === "count" ? (
            <>
              <div className="grid gap-5 sm:grid-cols-2 sm:gap-4">
                <NumberField label="Viviendas" unit="uds" value={fields.dwellings} onChange={set("dwellings")} help="Las que atiende esta vertical. Con varias verticales, haz el cálculo de cada una." warning={fieldIssue(count, "dwellings")} />
                <NumberField label="Locales y oficinas" unit="uds" value={fields.premises} onChange={set("premises")} help="Los que ya tienen hecha la distribución en estancias. Si no hay, pon 0." warning={fieldIssue(count, "premises")} />
              </div>
              <NumberField
                label="Locales sin distribuir"
                unit="m²"
                value={fields.open}
                onChange={set("open")}
                help={`Superficie de los locales que aún no tienen la distribución definida. Se prevé una acometida cada ${FIBER_DEMAND.premises.undefinedAreaM2} m², o ${FIBER_DEMAND.officeBuilding.undefinedDrops} cada ${FIBER_DEMAND.officeBuilding.undefinedAreaM2} m² si no hay viviendas. Si no hay, pon 0.`}
                warning={fieldIssue(count, "undefinedPremisesM2")}
              />
              {(number("open") ?? 0) > 0 ? (
                <NumberField
                  label="Plantas de esos locales"
                  unit="uds"
                  value={fields.openFloors}
                  onChange={set("openFloors")}
                  help="Entre cuántas plantas se reparte esa superficie. Los metros que sobran cuentan en cada planta, así que con más plantas salen más acometidas."
                  warning={fieldIssue(count, "undefinedFloors")}
                />
              ) : null}
              <ToggleField
                label="Hay instalaciones o estancias comunes"
                detail={`Suma ${FIBER_DEMAND.commonDrops} acometidas para el edificio`}
                checked={fields.common === "yes"}
                onChange={(checked) => set("common")(checked ? "yes" : "no")}
              />
            </>
          ) : (
            <>
              {mode === "building" ? (
                <NumberField
                  label="Fibra, del recinto a la roseta"
                  unit="m"
                  value={fields.length}
                  onChange={set("length")}
                  help="Metros de fibra hasta la vivienda más lejana."
                  warning={fieldIssue(building ?? link, "lengthM")}
                />
              ) : (
                <NumberField label="Longitud de la fibra" unit="km" value={fields.km} onChange={set("km")} help="Del equipo que emite al que recibe." suggestions={["1", "2,5", "5", "10"]} suggestionsLabel="Longitudes en kilómetros" warning={kmIssue} />
              )}
              <SegmentedField label="Longitud de onda" options={waveOptions} value={fields.wave} onChange={chooseWave} />
              <NumberField
                label="Atenuación de la fibra"
                unit="dB/km"
                value={fields.fiber}
                onChange={set("fiber")}
                help="Valor habitual de catálogo para esa longitud de onda. Cámbialo por el de la ficha de tu cable."
                warning={fieldIssue(building ?? link, "attenuationDbPerKm")}
              />
              <div className="grid grid-cols-2 gap-4">
                <NumberField
                  label="Conexiones"
                  unit="uds"
                  value={fields.connections}
                  onChange={set("connections")}
                  help={mode === "building" ? "Parejas de conectores enfrentados: una en el recinto y otra en la roseta." : "Parejas de conectores enfrentados en todo el camino."}
                  warning={fieldIssue(building ?? link, "connections")}
                />
                <NumberField
                  label="Cada una"
                  unit="dB"
                  value={fields.connection}
                  onChange={set("connection")}
                  help={`En la ICT, una conexión SC/APC pierde ${formatCompact(SC_APC_CONNECTION_DB.mean)} dB de media y ${formatCompact(SC_APC_CONNECTION_DB.max)} dB como mucho.`}
                  warning={fieldIssue(building ?? link, "connectionDb")}
                />
                <NumberField label="Empalmes" unit="uds" value={fields.splices} onChange={set("splices")} help="Empalmes por fusión o mecánicos del camino. Si no hay, pon 0." warning={fieldIssue(building ?? link, "splices")} />
                <NumberField label="Cada uno" unit="dB" value={fields.splice} onChange={set("splice")} help="Un empalme por fusión bien hecho suele quedar en 0,1 dB o menos. Uno mecánico pierde más." warning={fieldIssue(building ?? link, "spliceDb")} />
              </div>
            </>
          )}
          {mode === "link" ? (
            <>
              {(["first", "second"] as const).map((key) => (
                <div key={key} className="grid grid-cols-2 items-end gap-4">
                  <SelectField label={key === "first" ? "Primer divisor" : "Segundo divisor"} options={splitterOptions} value={fields[key]} onChange={chooseSplitter(key)} />
                  {fields[key] !== "1" ? (
                    <NumberField
                      label="Su pérdida"
                      unit="dB"
                      value={fields[`${key}Loss`]}
                      onChange={set(`${key}Loss`)}
                      help={`Orientativa: la ideal, 10 · log N, más ${formatCompact(FIBER_TYPICAL.splitterExcessDbPerLevel)} dB por cada nivel. Pon la de la ficha del divisor.`}
                      warning={fieldIssue(link, `splittersDb.${key === "second" && fields.first !== "1" ? 1 : 0}`)}
                    />
                  ) : null}
                </div>
              ))}
              <NumberField
                label="Potencia del equipo que emite"
                unit="dBm"
                value={fields.power}
                onChange={set("power")}
                signed
                help="La de la ficha del equipo, o la que mides a su salida con el medidor de potencia."
                warning={fieldIssue(link, "transmitterDbm")}
              />
              <div className="grid gap-5 sm:grid-cols-2 sm:gap-4">
                <NumberField
                  label="Sensibilidad del receptor"
                  unit="dBm"
                  value={fields.sensitivity}
                  onChange={set("sensitivity")}
                  signed
                  help="La potencia más baja con la que funciona. En la ficha del equipo, casi siempre en negativo."
                  warning={fieldIssue(link, "sensitivityDbm")}
                />
                <NumberField
                  label="Potencia máxima que admite"
                  unit="dBm"
                  value={fields.overload}
                  onChange={set("overload")}
                  signed
                  help="Por encima, el receptor se satura. En la ficha sale como saturación u «overload»."
                  warning={fieldIssue(link, "overloadDbm")}
                />
              </div>
              <NumberField label="Margen que quieres dejar" unit="dB" value={fields.margin} onChange={set("margin")} help="Reserva para reparaciones, suciedad y envejecimiento de los equipos." suggestions={["2", "3", "5"]} suggestionsLabel="Márgenes habituales en dB" warning={fieldIssue(link, "marginDb")} />
            </>
          ) : null}
        </>
      }
      result={
        <ResultPanel
          result={buildingResult ?? linkResult ?? countResult}
          reopenQuery={reopenQuery}
          recommendation={{
            text: buildingResult ? buildingText(buildingResult) : linkResult ? linkText(linkResult, number("margin") ?? 0) : countResult ? countText(countResult) : "",
          }}
          secondary={buildingResult ? buildingValues(buildingResult) : linkResult ? linkValues(linkResult) : countResult ? countValues(countResult) : []}
          emptyMessage="Revisa los datos: hay algún campo vacío o que no es válido."
        />
      }
    />
  );
}

const db = (value: number) => `${formatNumber(value, 2)} dB`;

function buildingText({ status, worstDb }: BuildingFiberResult): string {
  const { maxDb, recommendedDb } = BUILDING_FIBER_ATTENUATION;
  if (status === "no-cumple") return "Pasa del máximo. Quita empalmes, repasa los conectores o busca un camino más corto.";
  if (status === "limite") return `Cumple, pero pasa de los ${formatCompact(recommendedDb)} dB que recomienda el reglamento.`;
  return worstDb > maxDb
    ? "Cumple con conexiones normales. Si alguna queda en el máximo del reglamento, ya no: mide cada una."
    : "Cumple aunque todas las conexiones queden en el máximo que admite el reglamento. Compruébalo midiendo a 1310, 1490 y 1550 nm.";
}

function buildingValues({ loss, worstDb }: BuildingFiberResult): SecondaryValue[] {
  return [
    { label: "Fibra", value: db(loss.fiberDb) },
    { label: "Conexiones", value: db(loss.connectionsDb) },
    { label: "Empalmes", value: db(loss.splicesDb) },
    { label: "Recomendado", value: `${formatCompact(BUILDING_FIBER_ATTENUATION.recommendedDb)} dB o menos` },
    { label: "Con las peores conexiones", value: db(worstDb) },
  ];
}

function linkText(result: FiberLinkResult, marginDb: number): string {
  if (result.attenuatorDb > 0) return `Llega demasiada potencia y el receptor se satura. Pon un atenuador de ${formatNumber(Math.ceil(result.attenuatorDb), 0)} dB o más.`;
  if (result.slackDb < 0) return `Faltan ${formatNumber(-result.slackDb, 1)} dB para que el receptor funcione. Baja la división o quita pérdidas.`;
  if (result.slackDb < marginDb) return `Funciona, pero solo sobran ${formatNumber(result.slackDb, 1)} dB y quieres dejar ${formatCompact(marginDb)}.`;
  return `En la roseta deberías medir unos ${formatNumber(result.receivedDbm, 1)} dBm. Si lees bastante menos, busca una curva cerrada o un conector sucio.`;
}

function linkValues({ loss, slackDb }: FiberLinkResult): SecondaryValue[] {
  return [
    { label: "Atenuación total", value: db(loss.totalDb) },
    { label: "Fibra", value: db(loss.fiberDb) },
    { label: "Conexiones y empalmes", value: db(loss.connectionsDb + loss.splicesDb) },
    { label: "Divisores", value: db(loss.splittersDb) },
    { label: "Margen sobre la sensibilidad", value: `${formatNumber(slackDb, 1)} dB` },
  ];
}

function countText({ fibers, directDrops, offices }: FiberCountResult): string {
  const { preferredMaxFibers, directDropsMaxPau } = FIBER_DEMAND;
  const kind = offices ? `Sin viviendas se cuenta como edificio de locales u oficinas: ${FIBER_DEMAND.officeBuilding.drops} acometidas por local. ` : "";
  const cable =
    kind +
    (    fibers > preferredMaxFibers
      ? `Reparte las fibras en varios cables: el reglamento prefiere que no pasen de ${preferredMaxFibers} cada uno.`
      : `Pon el cable multifibra normalizado de ${fibers} fibras o el siguiente.`);
  return directDrops ? `${cable} Con ${directDropsMaxPau.flats} usuarios o menos también puedes ir con cables de 2 fibras directos desde el recinto.` : cable;
}

function countValues({ drops, demand, fibers }: FiberCountResult): SecondaryValue[] {
  return [
    { label: "Acometidas", value: String(drops) },
    { label: "Fibras previstas", value: String(demand) },
    { label: "De reserva", value: String(fibers - demand) },
  ];
}
