"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, CircleAlert } from "lucide-react";
import { Card } from "@/components/ui/card";
import { NumberField } from "@/components/calculadora/number-field";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import { SelectField } from "@/components/calculadora/select-field";
import { ToggleField, ToggleGroup } from "@/components/calculadora/toggle-field";
import { calculateDocRequirement, docRequirementInputSchema, type DocRequirementInput } from "@/lib/calc/mtd-proyecto";
import { KIND_NAMES } from "@/lib/documentos/modelos/hojas";
import { parseDecimal } from "@/lib/formato";
import { MAJOR_MODIFICATION_TEXT } from "@/lib/normativa/itc-bt-04";
import { cn } from "@/lib/utils";

type Kind = DocRequirementInput["kind"];
type Work = DocRequirementInput["work"];

const kindGroups = [
  {
    label: "Viviendas y edificios",
    options: (["dwelling", "detachedDwelling", "commonServices"] as const).map((value) => ({ value, label: KIND_NAMES[value] })),
  },
  {
    label: "Locales e industria",
    options: (["premises", "publicPremises", "industry"] as const).map((value) => ({ value, label: KIND_NAMES[value] })),
  },
  {
    label: "Otras",
    options: (["garageNatural", "garageForced", "outdoorLighting", "temporaryWorks"] as const).map((value) => ({
      value,
      label: KIND_NAMES[value],
    })),
  },
];

const workOptions = [
  { value: "new", label: "Nueva" },
  { value: "extension", label: "Ampliación" },
  { value: "modification", label: "Modificación" },
] as const;

/** Lo que hay que saber de la instalación que ya existe: puede que el instalador no lo sepa. */
type Answer = "yes" | "no" | "unknown";
const answerOptions = [
  { value: "yes", label: "Sí" },
  { value: "no", label: "No" },
  { value: "unknown", label: "No lo sé" },
] as const;
const answerValue = (answer: Answer) => (answer === "unknown" ? null : answer === "yes");

/** Calculadora E12 · ¿Memoria técnica de diseño o proyecto? */
export function DocRequirementCalculator() {
  const [kind, setKind] = useState<Kind>("dwelling");
  const [work, setWork] = useState<Work>("new");
  const [hadProject, setHadProject] = useState<Answer>("unknown");
  const [previousPower, setPreviousPower] = useState("");
  const [major, setMajor] = useState<Answer>("unknown");
  const [power, setPower] = useState("9,2");
  const [spaces, setSpaces] = useState("");
  const [humidOrDusty, setHumidOrDusty] = useState(false);
  const [pumps, setPumps] = useState(false);
  const [pumpsPower, setPumpsPower] = useState("");
  const [wet, setWet] = useState(false);
  const [generators, setGenerators] = useState(false);
  const [generatorsPower, setGeneratorsPower] = useState("");
  const [fireRisk, setFireRisk] = useState(false);
  const [pool, setPool] = useState(false);
  const [poolPower, setPoolPower] = useState("");
  const [ev, setEv] = useState(false);
  const [evPower, setEvPower] = useState("7,4");
  const [evOutdoor, setEvOutdoor] = useState(false);
  const [evMode4, setEvMode4] = useState(false);
  const [evExistingGarage, setEvExistingGarage] = useState(false);

  const isGarage = kind === "garageNatural" || kind === "garageForced";
  /** Campo de potencia: vacío = `null` (no se sabe); un texto que no es un número invalida el cálculo. */
  const optionalKw = (text: string) => (text.trim() === "" ? null : (parseDecimal(text) ?? Number.NaN));
  const parsed = docRequirementInputSchema.safeParse({
    kind,
    work,
    hadProject: work === "extension" ? answerValue(hadProject) : null,
    previousProjectKw: work === "extension" && hadProject === "yes" ? optionalKw(previousPower) : null,
    majorModification: work === "modification" ? answerValue(major) : null,
    powerKw: optionalKw(power),
    parkingSpaces: isGarage && spaces.trim() !== "" ? parseDecimal(spaces) : null,
    humidOrDusty,
    waterPumps: pumps ? { powerKw: optionalKw(pumpsPower) } : null,
    wet,
    generators,
    generatorsKw: generators ? optionalKw(generatorsPower) : null,
    fireRisk,
    pool: pool ? "pool" : null,
    poolKw: pool ? optionalKw(poolPower) : null,
    ev: ev
      ? { powerKw: optionalKw(evPower), outdoor: evOutdoor, mode4: evMode4, existingResidentialGarage: isGarage && evExistingGarage }
      : null,
  });
  const result = parsed.success ? calculateDocRequirement(parsed.data) : null;
  const isProject = result?.document === "project";
  const headline = !result ? "—" : isProject ? "Proyecto" : result.undecided ? "Falta un dato" : "Memoria técnica de diseño";
  const inspection = result?.inspection.required ? "Con inspección inicial (OCA)" : result?.inspection.unsure ? "Inspección inicial por confirmar" : "Sin inspección inicial";

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,25rem)] lg:gap-8">
      <Card className="line-form grid gap-5 p-4 max-sm:border-0 max-sm:bg-transparent max-sm:p-0 sm:p-6">
        <h2 className="panel-title">Datos</h2>
        <SelectField label="Tipo de instalación" groups={kindGroups} value={kind} onChange={setKind} />
        <SegmentedField label="Actuación" options={workOptions} value={work} onChange={setWork} />
        {work === "extension" ? (
          <SegmentedField label="¿La instalación se hizo con proyecto?" options={answerOptions} value={hadProject} onChange={setHadProject} />
        ) : null}
        {work === "extension" && hadProject === "yes" ? (
          <NumberField
            label="Potencia prevista en ese proyecto"
            unit="kW"
            value={previousPower}
            onChange={setPreviousPower}
            help="La del último proyecto. Si ya se amplió después sin proyecto, esas ampliaciones también cuentan."
          />
        ) : null}
        {work === "modification" ? (
          <div>
            <SegmentedField label="¿Es una modificación de importancia?" options={answerOptions} value={major} onChange={setMajor} />
            <p className="mt-1.5 text-sm text-muted-foreground">Es {MAJOR_MODIFICATION_TEXT}.</p>
          </div>
        ) : null}
        <NumberField
          label={work === "extension" ? "Potencia prevista total, con la ampliación" : "Potencia prevista"}
          unit="kW"
          value={power}
          onChange={setPower}
          help="La de la previsión de cargas (ITC-BT-10). En edificios de viviendas, la de cada caja general de protección."
          suggestions={["5,75", "9,2", "14,49"]}
          suggestionsLabel="Potencias habituales de vivienda en kW"
        />
        {isGarage ? (
          <NumberField
            label="Plazas de aparcamiento"
            unit="plazas"
            value={spaces}
            onChange={setSpaces}
            help="Con ventilación natural, más de 5 plazas pide proyecto. Desde 25 plazas, inspección inicial."
          />
        ) : null}
        <ToggleGroup label="Tiene además">
          <ToggleField label="Locales húmedos, polvorientos o corrosivos" detail="Grupo b" checked={humidOrDusty} onChange={setHumidOrDusty} />
          <ToggleField label="Bombas de agua" detail="De extracción o elevación · grupo b" checked={pumps} onChange={setPumps} />
          <ToggleField label="Locales mojados" detail="Grupo c" checked={wet} onChange={setWet} />
          <ToggleField label="Generadores o convertidores" detail="O cables calefactores fuera de vivienda · grupo c" checked={generators} onChange={setGenerators} />
          <ToggleField label="Riesgo de incendio o explosión" detail="Grupo l" checked={fireRisk} onChange={setFireRisk} />
          <ToggleField label="Piscina o fuente" detail="Grupo n" checked={pool} onChange={setPool} />
          <ToggleField label="Recarga de vehículo eléctrico" detail="Grupo z" checked={ev} onChange={setEv} />
        </ToggleGroup>
        {pumps ? (
          <NumberField
            label="Potencia de las bombas de agua"
            unit="kW"
            value={pumpsPower}
            onChange={setPumpsPower}
            help="La de las bombas, no la de la vivienda o el local. Pide proyecto por encima de 10 kW."
          />
        ) : null}
        {generators ? (
          <NumberField
            label="Potencia de los generadores o convertidores"
            unit="kW"
            value={generatorsPower}
            onChange={setGeneratorsPower}
            help="La del grupo electrógeno, el inversor o los cables calefactores, no la de la vivienda o el local. Pide proyecto por encima de 10 kW."
          />
        ) : null}
        {pool ? (
          <NumberField
            label="Potencia de la piscina o fuente"
            unit="kW"
            value={poolPower}
            onChange={setPoolPower}
            help="La de su depuradora, focos y demás equipos. Pide proyecto por encima de 5 kW."
          />
        ) : null}
        {ev ? (
          <div className="grid gap-3 rounded-control border border-border p-3 sm:p-4">
            <NumberField label="Potencia de la recarga" unit="kW" value={evPower} onChange={setEvPower} help="Suma de los puntos de recarga." />
            <ToggleField label="En el exterior" checked={evOutdoor} onChange={setEvOutdoor} />
            <ToggleField label="Con estaciones de modo de carga 4" detail="Carga rápida en corriente continua" checked={evMode4} onChange={setEvMode4} />
            {isGarage ? (
              <ToggleField
                label="Solo se instala la recarga, en un garaje que ya existe"
                detail="De un edificio de viviendas: el garaje no obliga a hacer proyecto"
                checked={evExistingGarage}
                onChange={setEvExistingGarage}
              />
            ) : null}
          </div>
        ) : null}
      </Card>

      <section aria-label="Resultado" aria-live="polite" className="lg:sticky lg:top-24">
        <Card className="overflow-hidden">
          <div data-theme="dark" className="bg-display p-5 text-on-display lg:p-6">
            <p className="label-instrument text-on-display-muted">Documentación</p>
            <p className="mt-2 font-display text-[2.25rem] leading-none font-extrabold">
              {headline}
            </p>
            {result ? (
              <p
                className={cn(
                  "mt-3 inline-flex rounded-tag px-2.5 py-1 text-xs font-semibold",
                  result.inspection.required || result.inspection.unsure ? "bg-warn-soft text-warn-text" : "bg-ok-soft text-ok-text",
                )}
              >
                {inspection}
              </p>
            ) : null}
          </div>
          {result ? (
            <div className="grid gap-4 p-4 text-[0.9375rem] leading-relaxed lg:p-6">
              <p className="text-foreground">{result.summary}</p>
              {result.findings.length > 0 ? (
                <ul className="grid gap-2 text-sm">
                  {result.findings.map((finding) => (
                    <li key={finding.group} className="rounded-control bg-muted px-3 py-2">
                      <span className="font-semibold text-foreground">
                        Grupo {finding.group} · {finding.limitText}
                      </span>
                      <span className="block text-muted-foreground">{finding.reason}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {result.inspection.required ? (
                <div className="text-sm">
                  <p className="font-semibold text-foreground">Inspección inicial (ITC-BT-05, apdo. 4.1):</p>
                  <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                    {result.inspection.reasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {result.pending.length > 0 ? (
                <ul className="grid gap-1.5 rounded-control bg-warn-soft px-3 py-2.5 text-sm text-warn-text">
                  {result.pending.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
                      {item}
                    </li>
                  ))}
                </ul>
              ) : null}
              <Link
                href="/documentos"
                className="inline-flex min-h-12 items-center justify-between gap-2 rounded-control border-[1.5px] border-input px-4 font-semibold text-foreground hover:bg-muted"
              >
                {isProject ? "Preparar el boletín (CIE)" : "Hacer la memoria y el boletín"}
                <ArrowRight aria-hidden className="size-5" />
              </Link>
              <p className="text-xs text-muted-foreground">
                Herramienta de ayuda. La comunidad autónoma puede pedir documentación adicional.
              </p>
            </div>
          ) : (
            <p className="p-4 text-[0.9375rem] text-muted-foreground lg:p-6">Revisa los datos: hay algún número que no es válido.</p>
          )}
        </Card>
      </section>
    </div>
  );
}
