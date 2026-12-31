"use client";

// Apartados del formulario del expediente (todos menos el de circuitos, que
// va en su archivo). Cada apartado recibe el expediente y la función que lo
// cambia; no guardan nada por su cuenta.

import Link from "next/link";
import { Plus, Trash2 } from "lucide-react";
import { Notice } from "@/components/calculadora/notice";
import { RegionExampleButton } from "@/components/documentos/ejemplo-diferido";
import { Button } from "@/components/ui/button";
import { formatCompact } from "@/lib/formato";
import { isDwelling, type DossierResult } from "@/lib/documentos/calculo";
import { provinceFromPostalCode, provinceToFill } from "@/lib/documentos/codigo-postal";
import { REGIONS } from "@/lib/documentos/documentos";
import { usualRcdRating } from "@/lib/calc/reparto-diferenciales";
import { gradeDefaults, newRcd, setInsulation, setMeasuredEarth } from "@/lib/documentos/expediente";
import { KIND_NAMES, METER_NAMES, OTHER_INSTALLATION_NAMES, SPECIAL_PREMISES_NAMES, WORK_NAMES } from "@/lib/documentos/modelos/hojas";
import type { DocFile } from "@/lib/documentos/pagina";
import { inspectionSummary, type DocumentationResult } from "@/lib/documentos/requisitos";
import type {
  Dossier,
  EvScheme,
  ExistingInstallation,
  InstallationKind,
  Line,
  LinkLine,
  MeterPlacement,
  OtherInstallationType,
  RcdType,
  RegionCode,
  SpecialPremisesType,
  WorkKind,
} from "@/lib/documentos/tipos";
import { INSTALLER_SPECIALITIES, MAJOR_MODIFICATION_TEXT } from "@/lib/normativa/itc-bt-04";
import { STANDARD_BREAKER_RATINGS_A } from "@/lib/normativa/rebt";
import { AreaInput, CheckInput, ChoiceInput, FieldGrid, GroupTitle, NumberInput, SelectInput, TextInput } from "./campos";
import { SketchField } from "./croquis";
import { SavedCompanyNote } from "./empresa-guardada";
import { LineAdvancedFields, LineSummary, SECTION_SUGGESTIONS, SYSTEM_SUGGESTIONS } from "./lineas";
import type { UpdateDossier } from "./tipos";

interface SectionProps {
  dossier: Dossier;
  update: UpdateDossier;
}

const BREAKER_SUGGESTIONS: ReadonlyArray<number> = STANDARD_BREAKER_RATINGS_A;

const KIND_OPTIONS = (Object.keys(KIND_NAMES) as InstallationKind[]).map((kind) => ({ value: kind, label: KIND_NAMES[kind] }));
const WORK_OPTIONS = (Object.keys(WORK_NAMES) as WorkKind[]).map((work) => ({ value: work, label: WORK_NAMES[work] }));

/** Lo que se pregunta de la instalación que ya existe: puede que el instalador no lo sepa. */
type Answer = "yes" | "no" | "unknown";
const ANSWER_OPTIONS: ReadonlyArray<{ value: Answer; label: string }> = [
  { value: "yes", label: "Sí" },
  { value: "no", label: "No" },
  { value: "unknown", label: "No lo sé" },
];
const answerOf = (value: boolean | null): Answer => (value === null ? "unknown" : value ? "yes" : "no");
const answerValue = (answer: Answer) => (answer === "unknown" ? null : answer === "yes");

const REGION_OPTIONS = REGIONS.map((region) => ({ value: region.code, label: region.name }));
const METER_OPTIONS = (Object.keys(METER_NAMES) as MeterPlacement[]).map((placement) => ({ value: placement, label: METER_NAMES[placement] }));
const RCD_TYPES: ReadonlyArray<{ value: RcdType; label: string }> = [
  { value: "AC", label: "AC" },
  { value: "A", label: "A" },
  { value: "F", label: "F" },
  { value: "B", label: "B" },
];
const EV_SCHEMES: ReadonlyArray<EvScheme> = ["1a", "1b", "1c", "2", "3a", "3b", "4a", "4b"];

function kwToW(value: number | null): number | null {
  return value === null ? null : Math.round(value * 1000);
}

function wToKw(value: number | null): number | null {
  return value === null ? null : value / 1000;
}

// ---------------------------------------------------------------------------
// 1 · Comunidad y tipo de instalación
// ---------------------------------------------------------------------------

export function KindSection({ dossier, update, documentation }: SectionProps & { documentation: DocumentationResult }) {
  const dwelling = isDwelling(dossier.kind);
  const garage = dossier.kind === "garageNatural" || dossier.kind === "garageForced";
  const region = REGIONS.find((candidate) => candidate.code === dossier.region) ?? REGIONS[0];
  const { existing } = dossier;
  const updateExisting = (changes: Partial<ExistingInstallation>) => update((draft) => void Object.assign(draft.existing, changes));

  const setKind = (kind: InstallationKind) =>
    update((draft) => {
      const wasDwelling = isDwelling(draft.kind);
      draft.kind = kind;
      // El uso se rellena solo mientras sea el nombre de la clase anterior
      if (draft.site.use.trim() === "" || draft.site.use === "Vivienda" || Object.values(KIND_NAMES).includes(draft.site.use)) {
        draft.site.use = isDwelling(kind) ? "Vivienda" : KIND_NAMES[kind];
      }
      // En una vivienda no se enseña esta casilla: marcada en otra clase, seguiría contando
      if (isDwelling(kind)) draft.fireRisk = false;
      if (isDwelling(kind) && !wasDwelling) {
        draft.supply.lineType = "singlePhase";
        draft.supply.plannedPowerW = gradeDefaults(draft.supply.grade).plannedPowerW;
      }
    });

  return (
    <div>
      <FieldGrid>
        <SelectInput
          label="Comunidad autónoma"
          value={dossier.region}
          onChange={(value: RegionCode) => update((draft) => void (draft.region = value))}
          options={REGION_OPTIONS}
          className="col-span-2"
        />
        <SelectInput label="Clase de instalación" value={dossier.kind} onChange={setKind} options={KIND_OPTIONS} className="col-span-2" />
        <SelectInput label="Actuación" value={dossier.work} onChange={(value) => update((draft) => void (draft.work = value))} options={WORK_OPTIONS} className="col-span-2" />
        {dossier.work === "extension" ? (
          <ChoiceInput
            label="¿La instalación se hizo con proyecto?"
            value={answerOf(existing.hadProject)}
            onChange={(value) => updateExisting({ hadProject: answerValue(value) })}
            options={ANSWER_OPTIONS}
            className="col-span-2"
          />
        ) : null}
        {dossier.work === "extension" && existing.hadProject ? (
          <NumberInput
            label="Potencia prevista en ese proyecto"
            unit="kW"
            value={existing.projectKw}
            onChange={(value) => updateExisting({ projectKw: value })}
            hint="La del último proyecto. Si ya se amplió después sin proyecto, esas ampliaciones también cuentan."
            className="col-span-2"
          />
        ) : null}
        {dossier.work === "modification" ? (
          <div className="col-span-2">
            <ChoiceInput
              label="¿Es una modificación de importancia?"
              value={answerOf(existing.majorModification)}
              onChange={(value) => updateExisting({ majorModification: answerValue(value) })}
              options={ANSWER_OPTIONS}
            />
            <p className="mt-1.5 text-xs leading-snug text-muted-foreground">Es {MAJOR_MODIFICATION_TEXT}.</p>
          </div>
        ) : null}
        <ChoiceInput
          label="Suministro"
          value={dossier.supply.lineType}
          onChange={(value) =>
            update((draft) => {
              draft.supply.lineType = value;
              draft.link.di.lineType = value;
              if (value === "singlePhase") for (const circuit of draft.circuits) circuit.lineType = "singlePhase";
            })
          }
          options={[
            { value: "singlePhase", label: "Monofásico" },
            { value: "threePhase", label: "Trifásico" },
          ]}
          className="col-span-2"
        />
        {dwelling ? (
          <ChoiceInput
            label="Grado de electrificación"
            value={dossier.supply.grade}
            onChange={(grade) =>
              update((draft) => {
                draft.supply.grade = grade;
                const defaults = gradeDefaults(grade);
                draft.supply.plannedPowerW = defaults.plannedPowerW;
                draft.board.mainBreakerA = defaults.mainBreakerA;
              })
            }
            options={[
              { value: "basic", label: "Básica" },
              { value: "high", label: "Elevada" },
            ]}
            className="col-span-2"
          />
        ) : null}
        <NumberInput
          label={dossier.work === "extension" ? "Potencia prevista total, con la ampliación" : "Potencia prevista"}
          unit="kW"
          value={wToKw(dossier.supply.plannedPowerW)}
          onChange={(value) => update((draft) => void (draft.supply.plannedPowerW = kwToW(value)))}
          hint={dwelling ? "5,75 kW en básica y 9,2 kW en elevada, como mínimo." : "La máxima que la instalación podrá dar a sus receptores."}
          className="col-span-2"
        />
        {garage ? (
          <NumberInput
            label="Plazas de aparcamiento"
            value={dossier.site.parkingSpaces}
            onChange={(value) => update((draft) => void (draft.site.parkingSpaces = value))}
            className="col-span-2"
          />
        ) : null}
      </FieldGrid>
      {!dwelling ? (
        <CheckInput
          label="Local con riesgo de incendio o explosión"
          detail="Clase I o II según la ITC-BT-29. Precisa proyecto sea cual sea la potencia."
          checked={dossier.fireRisk}
          onChange={(checked) => update((draft) => void (draft.fireRisk = checked))}
          className="mt-2"
        />
      ) : null}

      <div className="mt-3 rounded-control bg-muted px-3.5 py-3 text-sm leading-snug">
        <p className="font-semibold text-foreground">{documentation.document === "project" ? "Precisa proyecto" : documentation.undecided ? "Falta un dato para saber si basta la memoria" : "Basta la memoria técnica de diseño"}</p>
        <p className="mt-1 text-muted-foreground">{documentation.summary}</p>
        {documentation.findings.map((finding) => (
          <p key={finding.group} className="mt-1 text-muted-foreground">
            Grupo {finding.group} ({finding.limitText}): {finding.reason}
          </p>
        ))}
        <p className="mt-1 text-muted-foreground">{inspectionSummary(documentation.inspection)}</p>
        {documentation.pending.map((item) => (
          <p key={item} className="mt-1 font-medium text-warn-text">
            {item}
          </p>
        ))}
      </div>
      <p className="mt-3 text-xs leading-snug text-muted-foreground">
        <span className="font-semibold text-foreground">{region.name}.</span> Memoria: {region.mtd} Certificado: {region.certificate}
      </p>
      <RegionExampleButton region={dossier.region} className="mt-3 max-sm:w-full" />
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2 · Titular
// ---------------------------------------------------------------------------

export function HolderSection({ dossier, update }: SectionProps) {
  const { holder, representative, site } = dossier;
  const canCopy = site.address.trim() !== "" && holder.address.trim() === "";
  return (
    <div>
      {canCopy ? (
        <Button
          variant="outline"
          size="compact"
          className="mb-3"
          onClick={() =>
            update((draft) => {
              draft.holder.address = draft.site.address;
              draft.holder.postalCode = draft.site.postalCode;
              draft.holder.town = draft.site.town;
              draft.holder.province = draft.site.province;
            })
          }
        >
          Es la misma dirección que la de la instalación
        </Button>
      ) : null}
      <FieldGrid>
        <TextInput label="Apellidos y nombre o razón social" value={holder.name} onChange={(value) => update((draft) => void (draft.holder.name = value))} className="col-span-2 sm:col-span-3" autoComplete="name" />
        <TextInput label="NIF o NIE" value={holder.idNumber} onChange={(value) => update((draft) => void (draft.holder.idNumber = value))} className="col-span-2 sm:col-span-1" />
        <TextInput label="Domicilio" value={holder.address} onChange={(value) => update((draft) => void (draft.holder.address = value))} className="col-span-2 sm:col-span-3" autoComplete="street-address" />
        <TextInput
          label="Código postal"
          value={holder.postalCode}
          onChange={(value) =>
            update((draft) => {
              draft.holder.postalCode = value;
              // La provincia sale del código postal
              draft.holder.province = provinceToFill(value, draft.holder.province) ?? draft.holder.province;
            })
          }
          inputMode="numeric"
          autoComplete="postal-code"
        />
        <TextInput label="Localidad" value={holder.town} onChange={(value) => update((draft) => void (draft.holder.town = value))} className="col-span-1 sm:col-span-2" />
        <TextInput label="Provincia" value={holder.province} onChange={(value) => update((draft) => void (draft.holder.province = value))} className="col-span-2" />
        <TextInput label="Correo electrónico" type="email" inputMode="email" value={holder.email} onChange={(value) => update((draft) => void (draft.holder.email = value))} className="col-span-2" autoComplete="email" />
        <TextInput label="Teléfono" type="tel" inputMode="tel" value={holder.phone} onChange={(value) => update((draft) => void (draft.holder.phone = value))} className="col-span-2" autoComplete="tel" />
        <TextInput label="Representante (si procede)" value={representative.name} onChange={(value) => update((draft) => void (draft.representative.name = value))} className="col-span-2 sm:col-span-3" />
        <TextInput label="NIF del representante" value={representative.idNumber} onChange={(value) => update((draft) => void (draft.representative.idNumber = value))} className="col-span-2 sm:col-span-1" />
      </FieldGrid>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3 · Emplazamiento y suministro
// ---------------------------------------------------------------------------

export function SiteSection({ dossier, update }: SectionProps) {
  const { site, supply, holder } = dossier;
  const canCopy = holder.address.trim() !== "" && (site.address !== holder.address || site.town !== holder.town);
  // El impreso tiene que ser el de la comunidad donde está la instalación
  const province = provinceFromPostalCode(site.postalCode);
  const regionForSite = province && province.region !== dossier.region ? REGIONS.find((candidate) => candidate.code === province.region) : undefined;
  return (
    <div>
      {canCopy ? (
        <Button
          variant="outline"
          size="compact"
          className="mb-3"
          onClick={() =>
            update((draft) => {
              draft.site.address = draft.holder.address;
              draft.site.postalCode = draft.holder.postalCode;
              draft.site.town = draft.holder.town;
              draft.site.province = draft.holder.province;
            })
          }
        >
          Es la misma dirección que la del titular
        </Button>
      ) : null}
      <FieldGrid>
        <TextInput label="Emplazamiento (calle, plaza y número)" value={site.address} onChange={(value) => update((draft) => void (draft.site.address = value))} className="col-span-2 sm:col-span-3" />
        <TextInput
          label="Código postal"
          value={site.postalCode}
          onChange={(value) =>
            update((draft) => {
              draft.site.postalCode = value;
              // La provincia sale del código postal
              draft.site.province = provinceToFill(value, draft.site.province) ?? draft.site.province;
            })
          }
          inputMode="numeric"
        />
        <TextInput label="Localidad" value={site.town} onChange={(value) => update((draft) => void (draft.site.town = value))} className="col-span-1 sm:col-span-2" />
        <TextInput label="Provincia" value={site.province} onChange={(value) => update((draft) => void (draft.site.province = value))} className="col-span-2" />
        <TextInput label="Referencia catastral" value={site.cadastralRef} onChange={(value) => update((draft) => void (draft.site.cadastralRef = value))} className="col-span-2" />
        <TextInput label="Teléfono del emplazamiento" type="tel" inputMode="tel" value={site.phone} onChange={(value) => update((draft) => void (draft.site.phone = value))} className="col-span-2" />
        <TextInput label="Uso al que se destina" value={site.use} onChange={(value) => update((draft) => void (draft.site.use = value))} className="col-span-2" />
        <NumberInput label="Superficie" unit="m²" value={site.surfaceM2} onChange={(value) => update((draft) => void (draft.site.surfaceM2 = value))} />
        <TextInput label="Aforo" value={site.capacity} onChange={(value) => update((draft) => void (draft.site.capacity = value))} />
        <TextInput label="Empresa distribuidora" value={supply.distributor} onChange={(value) => update((draft) => void (draft.supply.distributor = value))} className="col-span-2" />
        <TextInput label="CUPS (si ya existe)" value={supply.cups} onChange={(value) => update((draft) => void (draft.supply.cups = value))} className="col-span-2" />
      </FieldGrid>
      {province && regionForSite ? (
        <Notice tone="warn" className="mt-3">
          <p>
            El código postal {site.postalCode.trim()} es de {province.name} ({province.community}):{" "}
            {province.region === "general"
              ? `${province.community} no tiene impreso que rellenar y se usa el modelo general.`
              : province.region === "ceuta"
                ? "el certificado va en su impreso y la memoria, en el modelo general."
                : "la memoria y el certificado van en el impreso de esa comunidad."}
          </p>
          <Button variant="outline" size="compact" className="mt-2" onClick={() => update((draft) => void (draft.region = province.region))}>
            {province.region === "general" ? "Usar el modelo general" : `Usar el impreso de ${regionForSite.name}`}
          </Button>
        </Notice>
      ) : null}
      <GroupTitle detail="Solo si la instalación lleva placas solares.">Autoconsumo</GroupTitle>
      <FieldGrid>
        <NumberInput label="Potencia del inversor" unit="kW" value={supply.inverterKw} onChange={(value) => update((draft) => void (draft.supply.inverterKw = value))} className="col-span-2" />
        <TextInput
          label="Módulos y potencia pico"
          value={supply.solarModules}
          onChange={(value) => update((draft) => void (draft.supply.solarModules = value))}
          placeholder="8 × 450 Wp"
          className="col-span-2"
        />
      </FieldGrid>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4 · Empresa instaladora y firma de la memoria
// ---------------------------------------------------------------------------

export function InstallerSection({ dossier, update }: SectionProps) {
  const { installer, designer } = dossier;
  return (
    <div>
      <FieldGrid>
        <TextInput label="Empresa instaladora" value={installer.company} onChange={(value) => update((draft) => void (draft.installer.company = value))} className="col-span-2 sm:col-span-3" autoComplete="organization" />
        <TextInput label="NIF de la empresa" value={installer.companyId} onChange={(value) => update((draft) => void (draft.installer.companyId = value))} className="col-span-2 sm:col-span-1" />
        <TextInput label="N.º de empresa instaladora" value={installer.registration} onChange={(value) => update((draft) => void (draft.installer.registration = value))} className="col-span-2" hint="El de tu habilitación en la comunidad." />
        <TextInput label="Teléfono" type="tel" inputMode="tel" value={installer.phone} onChange={(value) => update((draft) => void (draft.installer.phone = value))} className="col-span-2" />
        <TextInput label="Instalador que firma" value={installer.installerName} onChange={(value) => update((draft) => void (draft.installer.installerName = value))} className="col-span-2 sm:col-span-3" />
        <TextInput label="NIF del instalador" value={installer.installerId} onChange={(value) => update((draft) => void (draft.installer.installerId = value))} className="col-span-2 sm:col-span-1" />
        <TextInput label="Domicilio de la empresa" value={installer.address} onChange={(value) => update((draft) => void (draft.installer.address = value))} className="col-span-2" />
        <TextInput label="Localidad" value={installer.town} onChange={(value) => update((draft) => void (draft.installer.town = value))} className="col-span-2 sm:col-span-1" />
        <TextInput label="Correo electrónico" type="email" inputMode="email" value={installer.email} onChange={(value) => update((draft) => void (draft.installer.email = value))} className="col-span-2 sm:col-span-1" />
        <ChoiceInput
          label="Categoría (ITC-BT-03)"
          value={installer.category}
          onChange={(value) => update((draft) => void (draft.installer.category = value))}
          options={[
            { value: "IBTB", label: "Básica (IBTB)" },
            { value: "IBTE", label: "Especialista (IBTE)" },
          ]}
          className="col-span-2 sm:col-span-4"
        />
      </FieldGrid>
      <SavedCompanyNote installer={installer} />
      {installer.category === "IBTE" ? (
        <div className="mt-2">
          <p className="text-[0.8125rem] font-medium text-muted-foreground">Modalidades de especialista</p>
          {INSTALLER_SPECIALITIES.map((name, index) => {
            const number = index + 1;
            return (
              <CheckInput
                key={name}
                label={`${number}. ${name}`}
                checked={installer.specialities.includes(number)}
                onChange={(checked) =>
                  update((draft) => {
                    const current = draft.installer.specialities.filter((value) => value !== number);
                    draft.installer.specialities = checked ? [...current, number].sort((a, b) => a - b) : current;
                  })
                }
              />
            );
          })}
        </div>
      ) : null}

      <GroupTitle detail="La memoria la firma el instalador habilitado o un técnico titulado competente (ITC-BT-04, apdo. 2.2).">Quién firma la memoria</GroupTitle>
      <CheckInput label="La firma un técnico titulado competente" checked={designer.signs} onChange={(checked) => update((draft) => void (draft.designer.signs = checked))} />
      {designer.signs ? (
        <FieldGrid className="mt-1">
          <TextInput label="Nombre del técnico" value={designer.name} onChange={(value) => update((draft) => void (draft.designer.name = value))} className="col-span-2" />
          <TextInput label="N.º de colegiado" value={designer.collegiateNumber} onChange={(value) => update((draft) => void (draft.designer.collegiateNumber = value))} />
          <TextInput label="Colegio" value={designer.college} onChange={(value) => update((draft) => void (draft.designer.college = value))} />
        </FieldGrid>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 5 · Instalación de enlace y puesta a tierra
// ---------------------------------------------------------------------------

function LinkLineFields({ line, onChange, fuse }: { line: LinkLine; onChange: (recipe: (line: LinkLine) => void) => void; fuse: { label: string; value: number | null; onChange: (value: number | null) => void } | null }) {
  return (
    <FieldGrid>
      <NumberInput label="Sección de fase" unit="mm²" value={line.sectionMm2} onChange={(value) => onChange((draft) => void (draft.sectionMm2 = value))} suggestions={SECTION_SUGGESTIONS} />
      <NumberInput label="Longitud" unit="m" value={line.lengthM} onChange={(value) => onChange((draft) => void (draft.lengthM = value))} />
      <NumberInput label="Tubo" unit="mm" value={line.conduitMm} onChange={(value) => onChange((draft) => void (draft.conduitMm = value))} />
      {fuse ? <NumberInput label={fuse.label} unit="A" value={fuse.value} onChange={fuse.onChange} suggestions={BREAKER_SUGGESTIONS} /> : null}
      <TextInput label="Sistema de instalación" value={line.system} onChange={(value) => onChange((draft) => void (draft.system = value))} suggestions={SYSTEM_SUGGESTIONS} className="col-span-2" />
      <LineAdvancedFields line={line} onChange={(recipe) => onChange((draft) => recipe(draft as Line))} />
    </FieldGrid>
  );
}

export function LinkSection({ dossier, update, result }: SectionProps & { result: DossierResult }) {
  const { link } = dossier;
  const concentrated = link.meters.placement === "concentratedRoom" || link.meters.placement === "concentratedCabinet";
  return (
    <div>
      <GroupTitle detail="Se calcula con la potencia prevista y la protege el interruptor general del cuadro.">Derivación individual</GroupTitle>
      <LinkLineFields
        line={link.di}
        onChange={(recipe) => update((draft) => recipe(draft.link.di))}
        fuse={{ label: "Fusibles de seguridad", value: link.di.protectionA, onChange: (value) => update((draft) => void (draft.link.di.protectionA = value)) }}
      />
      <LineSummary result={result.di} className="mt-3" />

      <GroupTitle detail="De dónde salen los contadores decide el límite de caída de tensión de la derivación individual.">Contadores</GroupTitle>
      <FieldGrid>
        <SelectInput
          label="Colocación"
          value={link.meters.placement}
          onChange={(value) => update((draft) => void (draft.link.meters.placement = value))}
          options={METER_OPTIONS}
          className="col-span-2 sm:col-span-4"
        />
        {link.meters.placement === "other" ? (
          <TextInput label="Dónde" value={link.meters.otherPlace} onChange={(value) => update((draft) => void (draft.link.meters.otherPlace = value))} className="col-span-2 sm:col-span-4" />
        ) : null}
        {concentrated ? (
          <>
            <NumberInput label="Centralizaciones" value={link.meters.centralisations} onChange={(value) => update((draft) => void (draft.link.meters.centralisations = value))} />
            <NumberInput label="Contadores en total" value={link.meters.totalMeters} onChange={(value) => update((draft) => void (draft.link.meters.totalMeters = value))} />
            <NumberInput label="Interruptor de maniobra" unit="A" value={link.meters.mainSwitchA} onChange={(value) => update((draft) => void (draft.link.meters.mainSwitchA = value))} />
            <TextInput label="Extintor móvil" value={link.meters.extinguisher} onChange={(value) => update((draft) => void (draft.link.meters.extinguisher = value))} placeholder="21B" />
          </>
        ) : null}
      </FieldGrid>
      <CheckInput
        label="Los contadores se instalan con esta memoria"
        detail="Déjalo sin marcar si ya existen o son del edificio: su apartado del impreso quedará en blanco."
        checked={link.meters.inScope}
        onChange={(checked) => update((draft) => void (draft.link.meters.inScope = checked))}
        className="mt-1"
      />

      <GroupTitle detail="Solo si se ejecutan con esta memoria (un edificio o un suministro nuevo).">Caja general de protección y línea general</GroupTitle>
      <CheckInput label="Se instala la caja general de protección" checked={link.cgp.present} onChange={(checked) => update((draft) => void (draft.link.cgp.present = checked))} />
      {link.cgp.present ? (
        <FieldGrid className="mt-1 mb-2">
          <TextInput label="Emplazamiento" value={link.cgp.location} onChange={(value) => update((draft) => void (draft.link.cgp.location = value))} className="col-span-2" />
          <SelectInput
            label="Acometida"
            value={link.cgp.feed ?? ""}
            onChange={(value) => update((draft) => void (draft.link.cgp.feed = value === "" ? null : value))}
            options={[
              { value: "", label: "Sin indicar" },
              { value: "overhead", label: "Aérea" },
              { value: "underground", label: "Subterránea" },
            ]}
          />
          <SelectInput
            label="Montaje"
            value={link.cgp.mounting ?? ""}
            onChange={(value) => update((draft) => void (draft.link.cgp.mounting = value === "" ? null : value))}
            options={[
              { value: "", label: "Sin indicar" },
              { value: "surface", label: "Superficial" },
              { value: "niche", label: "Nicho en pared" },
            ]}
          />
          <TextInput label="Esquema normalizado" value={link.cgp.scheme} onChange={(value) => update((draft) => void (draft.link.cgp.scheme = value))} placeholder="CGP-7" className="col-span-2" />
          <NumberInput label="Intensidad nominal" unit="A" value={link.cgp.ratedA} onChange={(value) => update((draft) => void (draft.link.cgp.ratedA = value))} />
          <NumberInput label="Fusibles" unit="A" value={link.cgp.fuseA} onChange={(value) => update((draft) => void (draft.link.cgp.fuseA = value))} />
        </FieldGrid>
      ) : null}
      <CheckInput label="Se instala la línea general de alimentación" checked={link.lga.present} onChange={(checked) => update((draft) => void (draft.link.lga.present = checked))} />
      {link.lga.present ? (
        <div className="mt-1">
          <FieldGrid className="mb-3">
            <NumberInput
              label="Potencia de la línea"
              unit="kW"
              value={wToKw(link.lga.powerW)}
              onChange={(value) => update((draft) => void (draft.link.lga.powerW = kwToW(value)))}
              className="col-span-2"
            />
            <SelectInput
              label="Alimentación"
              value={link.lga.lineType}
              onChange={(value) => update((draft) => void (draft.link.lga.lineType = value))}
              options={[
                { value: "threePhase", label: "Trifásica (400 V)" },
                { value: "singlePhase", label: "Monofásica (230 V)" },
              ]}
              className="col-span-2"
            />
          </FieldGrid>
          {/* La protegen los fusibles de la CGP: solo se piden aquí si la caja no se instala con esta memoria */}
          <LinkLineFields
            line={link.lga}
            onChange={(recipe) => update((draft) => recipe(draft.link.lga))}
            fuse={link.cgp.present ? null : { label: "Fusibles de la CGP", value: link.cgp.fuseA, onChange: (value) => update((draft) => void (draft.link.cgp.fuseA = value)) }}
          />
          {result.lga ? <LineSummary result={result.lga} className="mt-3" /> : null}
        </div>
      ) : null}

      <GroupTitle>Puesta a tierra</GroupTitle>
      <FieldGrid>
        <TextInput label="Electrodo" value={link.earth.electrode} onChange={(value) => update((draft) => void (draft.link.earth.electrode = value))} placeholder="Dos picas de acero cobreado de 2 m" className="col-span-2 sm:col-span-4" />
        <TextInput label="Línea de enlace con tierra" value={link.earth.bondConductor} onChange={(value) => update((draft) => void (draft.link.earth.bondConductor = value))} placeholder="Cobre desnudo de 35 mm²" className="col-span-2 sm:col-span-3" />
        <NumberInput label="Resistencia prevista" unit="Ω" value={link.earth.resistanceOhm} onChange={(value) => update((draft) => void (draft.link.earth.resistanceOhm = value))} className="col-span-2 sm:col-span-1" />
      </FieldGrid>
      <CheckInput
        label="Local o emplazamiento conductor"
        detail="La tensión de contacto se limita a 24 V en vez de 50 V (ITC-BT-18, apdo. 9)."
        checked={link.earth.conductiveLocation}
        onChange={(checked) => update((draft) => void (draft.link.earth.conductiveLocation = checked))}
        className="mt-1"
      />
      {result.earth.maxResistanceOhm !== null && result.earth.worstSensitivityMa !== null ? (
        <p className="mt-2 rounded-control bg-muted px-3 py-2.5 font-mono text-[0.8125rem] font-medium text-foreground">
          Resistencia máxima {formatCompact(result.earth.maxResistanceOhm, 0)} Ω ({result.earth.limitV} V con el diferencial de {formatCompact(result.earth.worstSensitivityMa)} mA)
        </p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 6 · Cuadro general
// ---------------------------------------------------------------------------

export function BoardSection({ dossier, update, result }: SectionProps & { result: DossierResult }) {
  const { board } = dossier;
  return (
    <div>
      <FieldGrid>
        <TextInput label="Situación del cuadro" value={board.location} onChange={(value) => update((draft) => void (draft.board.location = value))} placeholder="Recibidor, junto a la puerta" className="col-span-2 sm:col-span-4" />
        <NumberInput label="Interruptor general (IGA)" unit="A" value={board.mainBreakerA} onChange={(value) => update((draft) => void (draft.board.mainBreakerA = value))} suggestions={BREAKER_SUGGESTIONS} className="col-span-1 sm:col-span-2" />
        <NumberInput label="Poder de corte" unit="kA" value={board.mainBreakingKa} onChange={(value) => update((draft) => void (draft.board.mainBreakingKa = value))} className="col-span-1 sm:col-span-2" />
      </FieldGrid>
      {result.maxAdmissiblePowerW !== null ? (
        <p className="mt-2 text-xs leading-snug text-muted-foreground">Con ese interruptor la potencia máxima admisible es de {formatCompact(result.maxAdmissiblePowerW / 1000, 3)} kW.</p>
      ) : null}

      <GroupTitle detail="Cada circuito se asigna a uno de ellos en el apartado de circuitos.">Diferenciales</GroupTitle>
      {board.rcds.length === 0 ? <p className="mb-2 text-sm text-muted-foreground">Todavía no hay ninguno.</p> : null}
      <ul className="space-y-2">
        {board.rcds.map((rcd, index) => (
          <li key={rcd.id} className="grid grid-cols-[2.5rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_2.75rem] items-end gap-2">
            <span className="flex h-11 items-center font-mono text-sm font-semibold text-foreground">ID{index + 1}</span>
            <NumberInput label="Intensidad" unit="A" value={rcd.ratedA} onChange={(value) => update((draft) => void (draft.board.rcds[index].ratedA = value))} suggestions={[25, 40, 63, 80, 100]} />
            <NumberInput label="Sensibilidad" unit="mA" value={rcd.sensitivityMa} onChange={(value) => update((draft) => void (draft.board.rcds[index].sensitivityMa = value))} suggestions={[10, 30, 100, 300, 500]} />
            <SelectInput label="Tipo" value={rcd.type} onChange={(value) => update((draft) => void (draft.board.rcds[index].type = value))} options={RCD_TYPES} />
            <button
              type="button"
              aria-label={`Quitar el diferencial ID${index + 1}`}
              title="Quitar"
              onClick={() => update((draft) => void draft.board.rcds.splice(index, 1))}
              className="inline-flex size-11 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Trash2 aria-hidden className="size-4" />
            </button>
          </li>
        ))}
      </ul>
      <Button variant="outline" size="compact" className="mt-3" onClick={() => update((draft) => void draft.board.rcds.push(newRcd(undefined, usualRcdRating(draft.board.mainBreakerA))))}>
        <Plus aria-hidden />
        Añadir diferencial
      </Button>
      <CheckInput
        label="Hay además un diferencial general aguas arriba"
        checked={board.mainRcd.present}
        onChange={(checked) => update((draft) => void (draft.board.mainRcd.present = checked))}
        className="mt-2"
      />
      {board.mainRcd.present ? (
        <FieldGrid className="mt-1">
          <NumberInput label="Intensidad" unit="A" value={board.mainRcd.ratedA} onChange={(value) => update((draft) => void (draft.board.mainRcd.ratedA = value))} className="col-span-1 sm:col-span-2" />
          <NumberInput label="Sensibilidad" unit="mA" value={board.mainRcd.sensitivityMa} onChange={(value) => update((draft) => void (draft.board.mainRcd.sensitivityMa = value))} className="col-span-1 sm:col-span-2" />
        </FieldGrid>
      ) : null}

      <GroupTitle>Sobretensiones</GroupTitle>
      <FieldGrid>
        <TextInput
          label="Descargador en el origen"
          value={board.surge}
          onChange={(value) => update((draft) => void (draft.board.surge = value))}
          placeholder="Tipo 2, In 20 kA, Up 1,5 kV"
          hint="Déjalo vacío si no se instala."
          className="col-span-2"
        />
        <TextInput label="Otros niveles de protección" value={board.surgeOtherLevels} onChange={(value) => update((draft) => void (draft.board.surgeOtherLevels = value))} className="col-span-2" />
      </FieldGrid>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 8 · Baños, locales especiales y otras instalaciones
// ---------------------------------------------------------------------------

const SPECIAL_TYPES = Object.keys(SPECIAL_PREMISES_NAMES) as SpecialPremisesType[];
const OTHER_TYPES = Object.keys(OTHER_INSTALLATION_NAMES) as OtherInstallationType[];

export function SpecialSection({ dossier, update }: SectionProps) {
  const { bathroom, pool, ev } = dossier;
  return (
    <div>
      <GroupTitle detail="Qué se puede poner en cada volumen (ITC-BT-27). Los textos de partida resumen la tabla 1 y se pueden cambiar.">Baños y duchas</GroupTitle>
      <CheckInput label="La instalación tiene baño o ducha" checked={bathroom.present} onChange={(checked) => update((draft) => void (draft.bathroom.present = checked))} />
      {bathroom.present ? (
        <div className="mt-1 space-y-3">
          {bathroom.volumes.map((volume, index) => (
            <FieldGrid key={index}>
              <TextInput
                label={`Volumen ${index}: mecanismos`}
                value={volume.mechanisms}
                onChange={(value) => update((draft) => void (draft.bathroom.volumes[index].mechanisms = value))}
                className="col-span-2"
              />
              <TextInput
                label={`Volumen ${index}: otros aparatos fijos`}
                value={volume.devices}
                onChange={(value) => update((draft) => void (draft.bathroom.volumes[index].devices = value))}
                className="col-span-2"
              />
            </FieldGrid>
          ))}
          <CheckInput label="Hay conexión equipotencial suplementaria" checked={bathroom.equipotential} onChange={(checked) => update((draft) => void (draft.bathroom.equipotential = checked))} />
          <TextInput label="Partes conductoras accesibles" value={bathroom.accessibleParts} onChange={(value) => update((draft) => void (draft.bathroom.accessibleParts = value))} placeholder="Tuberías metálicas, marco de la mampara" />
        </div>
      ) : null}

      <GroupTitle detail="Marca los que haya y di qué dependencia es (ITC-BT-30).">Locales de características especiales</GroupTitle>
      {SPECIAL_TYPES.map((type) => {
        const entry = dossier.specialPremises.find((candidate) => candidate.type === type);
        return (
          <div key={type}>
            <CheckInput
              label={SPECIAL_PREMISES_NAMES[type]}
              checked={Boolean(entry)}
              onChange={(checked) =>
                update((draft) => {
                  draft.specialPremises = draft.specialPremises.filter((candidate) => candidate.type !== type);
                  if (checked) draft.specialPremises.push({ type, description: "" });
                })
              }
            />
            {entry ? (
              <TextInput
                label="Local o dependencia"
                value={entry.description}
                onChange={(value) =>
                  update((draft) => {
                    const target = draft.specialPremises.find((candidate) => candidate.type === type);
                    if (target) target.description = value;
                  })
                }
                className="mb-2 ml-8"
              />
            ) : null}
          </div>
        );
      })}

      <GroupTitle detail="Las del apartado C.13 del impreso. Algunas cambian si hace falta proyecto.">Otras instalaciones</GroupTitle>
      {OTHER_TYPES.map((type) => {
        const entry = dossier.otherInstallations.find((candidate) => candidate.type === type);
        return (
          <div key={type}>
            <CheckInput
              label={OTHER_INSTALLATION_NAMES[type]}
              checked={Boolean(entry)}
              onChange={(checked) =>
                update((draft) => {
                  draft.otherInstallations = draft.otherInstallations.filter((candidate) => candidate.type !== type);
                  if (checked) draft.otherInstallations.push({ type, description: "", powerKw: null });
                })
              }
            />
            {entry ? (
              <FieldGrid className="mb-2 ml-8">
                <TextInput
                  label="Breve descripción"
                  value={entry.description}
                  onChange={(value) =>
                    update((draft) => {
                      const target = draft.otherInstallations.find((candidate) => candidate.type === type);
                      if (target) target.description = value;
                    })
                  }
                  className="col-span-2 sm:col-span-3"
                />
                <NumberInput
                  label="Potencia"
                  unit="kW"
                  value={entry.powerKw}
                  onChange={(value) =>
                    update((draft) => {
                      const target = draft.otherInstallations.find((candidate) => candidate.type === type);
                      if (target) target.powerKw = value;
                    })
                  }
                  className="col-span-2 sm:col-span-1"
                />
              </FieldGrid>
            ) : null}
          </div>
        );
      })}

      <GroupTitle detail="ITC-BT-31.">Piscinas y fuentes</GroupTitle>
      <CheckInput label="Hay piscina o fuente ornamental" checked={pool.present} onChange={(checked) => update((draft) => void (draft.pool.present = checked))} />
      {pool.present ? (
        <div className="mt-1 space-y-3">
          <FieldGrid>
            <ChoiceInput
              label="Qué es"
              value={pool.kind}
              onChange={(value) => update((draft) => void (draft.pool.kind = value))}
              options={[
                { value: "pool", label: "Piscina" },
                { value: "fountain", label: "Fuente" },
              ]}
              className="col-span-2"
            />
            <NumberInput label="Potencia" unit="kW" value={pool.powerKw} onChange={(value) => update((draft) => void (draft.pool.powerKw = value))} className="col-span-2" />
          </FieldGrid>
          {pool.volumes.map((volume, index) => (
            <FieldGrid key={index}>
              <TextInput label={`Volumen ${index}: mecanismos`} value={volume.mechanisms} onChange={(value) => update((draft) => void (draft.pool.volumes[index].mechanisms = value))} className="col-span-2" />
              <TextInput label={`Volumen ${index}: otros aparatos fijos`} value={volume.devices} onChange={(value) => update((draft) => void (draft.pool.volumes[index].devices = value))} className="col-span-2" />
            </FieldGrid>
          ))}
          <FieldGrid>
            <TextInput label="Conexión equipotencial suplementaria" value={pool.equipotential} onChange={(value) => update((draft) => void (draft.pool.equipotential = value))} className="col-span-2" />
            <TextInput label="Partes conductoras accesibles" value={pool.accessibleParts} onChange={(value) => update((draft) => void (draft.pool.accessibleParts = value))} className="col-span-2" />
          </FieldGrid>
        </div>
      ) : null}

      <GroupTitle detail="ITC-BT-52.">Recarga del vehículo eléctrico</GroupTitle>
      <CheckInput label="Hay infraestructura de recarga" checked={ev.present} onChange={(checked) => update((draft) => void (draft.ev.present = checked))} />
      {ev.present ? (
        <div className="mt-1">
          <FieldGrid>
            <NumberInput label="Previsión de cargas" unit="kW" value={ev.powerKw} onChange={(value) => update((draft) => void (draft.ev.powerKw = value))} className="col-span-2" />
          </FieldGrid>
          <p className="mt-3 text-[0.8125rem] font-medium text-muted-foreground">Esquemas utilizados</p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {EV_SCHEMES.map((scheme) => {
              const selected = ev.schemes.includes(scheme);
              return (
                <button
                  key={scheme}
                  type="button"
                  aria-pressed={selected}
                  onClick={() =>
                    update((draft) => {
                      draft.ev.schemes = selected ? draft.ev.schemes.filter((value) => value !== scheme) : [...draft.ev.schemes, scheme];
                    })
                  }
                  className={
                    selected
                      ? "min-h-11 min-w-12 rounded-control border-[1.5px] border-primary bg-primary-soft px-3 font-mono text-sm font-semibold text-primary-text"
                      : "min-h-11 min-w-12 rounded-control border-[1.5px] border-border bg-card px-3 font-mono text-sm font-semibold text-foreground hover:border-input"
                  }
                >
                  {scheme}
                </button>
              );
            })}
          </div>
          <CheckInput label="La recarga está en el exterior" checked={ev.outdoor} onChange={(checked) => update((draft) => void (draft.ev.outdoor = checked))} className="mt-2" />
          <CheckInput label="Hay estaciones de recarga en modo 4" detail="Precisa proyecto sea cual sea la potencia." checked={ev.mode4} onChange={(checked) => update((draft) => void (draft.ev.mode4 = checked))} />
          {dossier.kind === "garageForced" || dossier.kind === "garageNatural" ? (
            <CheckInput
              label="Solo se instala la recarga, en un garaje que ya existe de un edificio de viviendas"
              detail="Entonces el garaje no obliga a hacer proyecto (ITC-BT-04, apdo. 3.1)."
              checked={ev.existingResidentialGarage}
              onChange={(checked) => update((draft) => void (draft.ev.existingResidentialGarage = checked))}
            />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 9 · Verificaciones
// ---------------------------------------------------------------------------

export function VerificationSection({ dossier, update, onMakeReport }: SectionProps & { onMakeReport?: () => void }) {
  const { verification } = dossier;
  return (
    <div>
      <Notice className="mb-3">
        Estos datos son para el certificado de instalación: se miden con la instalación ya terminada. La memoria se puede hacer sin ellos.{" "}
        {onMakeReport ? (
          <>
            Apúntalos en la obra con el acta de pruebas, que sale con los circuitos y diferenciales de este expediente, y se rellenan solos.
            <Button variant="outline" size="compact" className="mt-2 flex" onClick={onMakeReport}>
              Hacer el acta de pruebas de este expediente
            </Button>
          </>
        ) : (
          <>
            <Link href="/acta-pruebas" className="font-semibold underline underline-offset-4">
              Apúntalos en la obra con el acta de pruebas
            </Link>{" "}
            y se rellenan solos.
          </>
        )}
      </Notice>
      <FieldGrid>
        <NumberInput label="Resistencia de aislamiento" unit="MΩ" value={verification.insulationMohm} onChange={(value) => update((draft) => setInsulation(draft.verification, value))} className="col-span-2" />
        <NumberInput label="Resistencia de tierra medida" unit="Ω" value={verification.earthResistanceOhm} onChange={(value) => update((draft) => setMeasuredEarth(draft.verification, value))} className="col-span-2" />
      </FieldGrid>
      <CheckInput label="Los diferenciales disparan correctamente" checked={verification.rcdTripOk} onChange={(checked) => update((draft) => void (draft.verification.rcdTripOk = checked))} className="mt-1" />
      <CheckInput label="Hay continuidad de los conductores de protección" checked={verification.continuityOk} onChange={(checked) => update((draft) => void (draft.verification.continuityOk = checked))} />
      <FieldGrid className="mt-1">
        <TextInput
          label="Certificado de inspección inicial (si procede)"
          value={verification.inspectionReference}
          onChange={(value) => update((draft) => void (draft.verification.inspectionReference = value))}
          className="col-span-2 sm:col-span-4"
        />
        <AreaInput label="Observaciones" value={verification.notes} onChange={(value) => update((draft) => void (draft.verification.notes = value))} className="col-span-2 sm:col-span-4" />
      </FieldGrid>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 10 · Croquis, fecha y firma
// ---------------------------------------------------------------------------

export function SignatureSection({ dossier, update, sketch }: SectionProps & { sketch: DocFile | null }) {
  return (
    <div>
      <SketchField dossier={dossier} update={update} sketch={sketch} />
      <FieldGrid>
        <AreaInput
          label="Croquis del trazado (descripción)"
          value={dossier.layoutNote}
          onChange={(value) => update((draft) => void (draft.layoutNote = value))}
          hint="Dónde está el cuadro y por dónde van las canalizaciones."
          rows={3}
          className="col-span-2 sm:col-span-4"
        />
        <AreaInput
          label="Emplazamiento y acceso (descripción)"
          value={dossier.locationNote}
          onChange={(value) => update((draft) => void (draft.locationNote = value))}
          rows={3}
          className="col-span-2 sm:col-span-4"
        />
        <TextInput label="Lugar de la firma" value={dossier.signature.place} onChange={(value) => update((draft) => void (draft.signature.place = value))} className="col-span-2" />
        <TextInput label="Fecha" type="date" value={dossier.signature.date} onChange={(value) => update((draft) => void (draft.signature.date = value))} className="col-span-2" />
      </FieldGrid>
    </div>
  );
}
