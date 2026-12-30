"use client";

import { useState } from "react";
import { LocateFixed } from "lucide-react";
import { CalculatorWorkspace } from "@/components/calculadora/calculator-workspace";
import { NumberField } from "@/components/calculadora/number-field";
import { ResultPanel, type SecondaryValue } from "@/components/calculadora/result-panel";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import { SelectField } from "@/components/calculadora/select-field";
import { Button } from "@/components/ui/button";
import {
  calculateDishPointing,
  compassPoint,
  dishPointingInputSchema,
  parseCoordinatePair,
  SATELLITES,
  type DishPointingResult,
} from "@/lib/calc/orientacion-parabolica";
import { formatNumber, parseDecimal } from "@/lib/formato";

type Hemisphere = "O" | "E";
const hemisphereOptions = [
  { value: "O" as const, label: "Oeste" },
  { value: "E" as const, label: "Este" },
];

const OTHER = "otro";
const satelliteOptions = [
  ...SATELLITES.map((satellite) => ({ value: satellite.id, label: `${satellite.name} · ${satellite.note}` })),
  { value: OTHER, label: "Otro satélite (escribir la posición)" },
];

const deg = (value: number, decimals = 1) => `${formatNumber(value, decimals)}°`;

type GeoState = "idle" | "loading" | "error";

/** Calculadora T6 · Orientación de antena parabólica. El resultado se recalcula al escribir. */
export function DishPointingCalculator() {
  // Madrid por defecto, para que se vea un resultado desde el principio
  const [latitude, setLatitude] = useState("40,4168");
  const [longitude, setLongitude] = useState("3,7038");
  const [longitudeSide, setLongitudeSide] = useState<Hemisphere>("O");
  const [satelliteId, setSatelliteId] = useState<string>(SATELLITES[0].id);
  const [customPosition, setCustomPosition] = useState("");
  const [customSide, setCustomSide] = useState<Hemisphere>("E");
  const [declination, setDeclination] = useState("0");
  const [geo, setGeo] = useState<GeoState>("idle");

  /** Pone unas coordenadas con signo en los campos (la longitud va sin signo, con su lado). */
  function applyCoordinates(lat: number, lon: number) {
    setLatitude(formatNumber(lat, 4).replace(/\./g, ""));
    setLongitude(formatNumber(Math.abs(lon), 4).replace(/\./g, ""));
    setLongitudeSide(lon < 0 ? "O" : "E");
  }

  /** Si se pegan las dos coordenadas de Google Maps en un campo, se reparten solas. */
  function handleCoordinateText(text: string, set: (value: string) => void) {
    const pair = parseCoordinatePair(text);
    if (pair) applyCoordinates(pair.latitude, pair.longitude);
    else set(text);
  }

  /** Escrita con signo menos, es Oeste: se marca el lado y se quita el signo. */
  function takeSign(text: string, set: (value: string) => void, setSide: (side: Hemisphere) => void) {
    if (!text.trim().startsWith("-")) return set(text);
    setSide("O");
    set(text.trim().slice(1));
  }

  function useMyLocation() {
    if (!("geolocation" in navigator)) {
      setGeo("error");
      return;
    }
    setGeo("loading");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        applyCoordinates(position.coords.latitude, position.coords.longitude);
        setGeo("idle");
      },
      () => setGeo("error"),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  const lat = parseDecimal(latitude);
  const lonAbs = parseDecimal(longitude);
  const lon = lonAbs === null ? null : longitudeSide === "O" ? -Math.abs(lonAbs) : Math.abs(lonAbs);
  const satellite = SATELLITES.find((item) => item.id === satelliteId);
  const customAbs = parseDecimal(customPosition);
  const satLon = satellite
    ? satellite.longitude
    : customAbs === null
      ? null
      : customSide === "O"
        ? -Math.abs(customAbs)
        : Math.abs(customAbs);
  const declinationValue = declination.trim() === "" ? 0 : parseDecimal(declination);

  const parsed = dishPointingInputSchema.safeParse({
    latitude: lat,
    longitude: lon,
    satelliteLongitude: satLon,
    magneticDeclination: declinationValue,
  });
  const result = parsed.success ? calculateDishPointing(parsed.data) : null;

  const secondary: SecondaryValue[] = [];
  if (result) {
    secondary.push(
      { label: "Rumbo", value: `${compassPoint(result.azimuth)} (${deg(result.azimuth)})` },
      { label: "Elevación", value: deg(result.elevation) },
      {
        label: "Giro del LNB",
        value: result.lnbRotation === "ninguno" ? "0° (recto)" : `${deg(Math.abs(result.skew))} ${result.lnbRotation}`,
      },
    );
    if (result.magneticAzimuth !== result.azimuth) {
      secondary.push({ label: "Azimut en la brújula", value: deg(result.magneticAzimuth) });
    }
    secondary.push(
      { label: "Distancia al satélite", value: `${formatNumber(result.distanceKm, 0)} km` },
      { label: "Retardo de la señal (ida)", value: `${formatNumber(result.delayMs, 0)} ms` },
    );
  }

  const latWarning = lat !== null && Math.abs(lat) > 90 ? "La latitud va de −90 a 90°." : undefined;
  const lonWarning = lonAbs !== null && Math.abs(lonAbs) > 180 ? "La longitud va de 0 a 180° a cada lado." : undefined;
  const declinationWarning =
    declinationValue !== null && Math.abs(declinationValue) > 30 ? "La declinación tiene que estar entre −30 y 30°." : undefined;

  return (
    <CalculatorWorkspace
      inputs={parsed.data}
      form={
        <>
          <div className="grid gap-2">
            <Button type="button" variant="outline" onClick={useMyLocation} loading={geo === "loading"}>
              <LocateFixed aria-hidden />
              Usar mi ubicación
            </Button>
            <p className="text-sm leading-snug text-muted-foreground" aria-live="polite">
              {geo === "error"
                ? "No se ha podido leer la ubicación. Revisa el permiso del navegador o escribe las coordenadas."
                : "También puedes pegar en la latitud las coordenadas que copia Google Maps (por ejemplo 40.4168, -3.7038)."}
            </p>
          </div>

          <NumberField
            label="Latitud"
            unit="° N"
            value={latitude}
            onChange={(text) => handleCoordinateText(text, setLatitude)}
            signed
            help="Grados al norte del ecuador. Toda España está entre 27° y 44° N. En el hemisferio sur, escríbela en negativo."
            warning={latWarning}
          />

          <div className="grid gap-3">
            <NumberField
              label="Longitud"
              unit="°"
              value={longitude}
              onChange={(text) => handleCoordinateText(text, (value) => takeSign(value, setLongitude, setLongitudeSide))}
              help="Grados respecto al meridiano de Greenwich. Casi toda la península y Canarias quedan al oeste; Cataluña, Baleares y parte de Aragón y Valencia, al este."
              warning={lonWarning}
            />
            <SegmentedField label="Lado de Greenwich" options={hemisphereOptions} value={longitudeSide} onChange={setLongitudeSide} />
          </div>

          <SelectField label="Satélite" options={satelliteOptions} value={satelliteId} onChange={setSatelliteId} />

          {satelliteId === OTHER ? (
            <div className="grid gap-3">
              <NumberField
                label="Posición orbital del satélite"
                unit="°"
                value={customPosition}
                onChange={(text) => takeSign(text, setCustomPosition, setCustomSide)}
                help="La que da el operador o la lista de satélites: por ejemplo 9 para Eutelsat 9° E, o 61 Oeste para Amazonas."
              />
              <SegmentedField label="Lado de la posición orbital" options={hemisphereOptions} value={customSide} onChange={setCustomSide} />
            </div>
          ) : null}

          <NumberField
            label="Declinación magnética"
            unit="°"
            value={declination}
            onChange={setDeclination}
            signed
            help="Diferencia entre el norte de la brújula y el norte geográfico en tu zona. Positiva si es hacia el este, negativa hacia el oeste. Consúltala en el Instituto Geográfico Nacional; si no la sabes, deja 0."
            warning={declinationWarning}
          />
        </>
      }
      detailTitle="Cómo apuntar la antena"
      detail={
        result ? (
          <PointingDiagrams result={result} />
        ) : (
          <p className="text-[0.9375rem] leading-relaxed text-muted-foreground">Completa los datos para ver los dibujos.</p>
        )
      }
      result={
        <ResultPanel
          result={result}
          secondary={secondary}
          emptyMessage="Revisa los datos: falta la ubicación o la posición del satélite, o algún valor no es válido."
        />
      }
    />
  );
}

/** Tres dibujos: rumbo en planta, inclinación de perfil y giro del LNB visto por detrás. */
function PointingDiagrams({ result }: { result: DishPointingResult }) {
  return (
    <div className="grid gap-6 sm:grid-cols-3">
      <Figure caption={`Rumbo: ${deg(result.azimuth)} desde el norte (${compassPoint(result.azimuth)})`}>
        <CompassDiagram azimuth={result.azimuth} />
      </Figure>
      <Figure caption={result.visible ? `Inclinación: ${deg(result.elevation)} sobre el horizonte` : "Por debajo del horizonte"}>
        <ElevationDiagram elevation={result.elevation} />
      </Figure>
      <Figure
        caption={
          result.lnbRotation === "ninguno"
            ? "LNB recto, sin girar"
            : `LNB: ${deg(Math.abs(result.skew))} en sentido ${result.lnbRotation}, mirando por detrás`
        }
      >
        <LnbDiagram skew={result.skew} />
      </Figure>
    </div>
  );
}

function Figure({ caption, children }: { caption: string; children: React.ReactNode }) {
  return (
    <figure className="grid justify-items-center gap-2 text-center">
      <div className="w-full max-w-[12rem]">{children}</div>
      <figcaption className="text-sm leading-snug text-muted-foreground">{caption}</figcaption>
    </figure>
  );
}

const C = 60; // centro de los dibujos (viewBox 120 × 120)

/**
 * Redondea las coordenadas del dibujo a centésimas: el servidor y el navegador
 * pueden diferir en el último decimal de un seno, y React avisaría de que el
 * HTML no coincide.
 */
const round2 = (value: number) => Math.round(value * 100) / 100;

function polar(angleDeg: number, radius: number): [number, number] {
  // 0° arriba y en el sentido de las agujas del reloj, como una brújula
  const rad = (angleDeg * Math.PI) / 180;
  return [round2(C + radius * Math.sin(rad)), round2(C - radius * Math.cos(rad))];
}

function CompassDiagram({ azimuth }: { azimuth: number }) {
  const [x, y] = polar(azimuth, 42);
  const ticks = Array.from({ length: 36 }, (_, i) => i * 10);
  return (
    <svg viewBox="0 0 120 120" role="img" aria-label={`Brújula con la flecha a ${Math.round(azimuth)} grados`} className="h-auto w-full">
      <circle cx={C} cy={C} r={50} className="fill-muted stroke-border" strokeWidth={1.5} />
      {ticks.map((t) => {
        const [x1, y1] = polar(t, t % 90 === 0 ? 43 : 46);
        const [x2, y2] = polar(t, 50);
        return <line key={t} x1={x1} y1={y1} x2={x2} y2={y2} className="stroke-muted-foreground" strokeWidth={t % 90 === 0 ? 1.5 : 0.75} />;
      })}
      {(["N", "E", "S", "O"] as const).map((label, i) => {
        const [lx, ly] = polar(i * 90, 35);
        return (
          <text key={label} x={lx} y={ly} textAnchor="middle" dominantBaseline="central" className="fill-muted-foreground font-mono text-[9px] font-semibold">
            {label}
          </text>
        );
      })}
      <line x1={C} y1={C} x2={x} y2={y} className="stroke-primary" strokeWidth={3} strokeLinecap="round" />
      <circle cx={x} cy={y} r={4} className="fill-primary" />
      <circle cx={C} cy={C} r={3} className="fill-foreground" />
    </svg>
  );
}

function ElevationDiagram({ elevation }: { elevation: number }) {
  const angle = Math.max(-20, Math.min(90, elevation));
  const rad = (angle * Math.PI) / 180;
  const ox = 22;
  const oy = 92;
  const len = 82;
  const tx = round2(ox + len * Math.cos(rad));
  const ty = round2(oy - len * Math.sin(rad));
  const arcR = 30;
  const ax = round2(ox + arcR * Math.cos(rad));
  const ay = round2(oy - arcR * Math.sin(rad));
  return (
    <svg viewBox="0 0 120 120" role="img" aria-label={`Inclinación de ${Math.round(elevation)} grados sobre el horizonte`} className="h-auto w-full">
      <line x1={8} y1={oy} x2={114} y2={oy} className="stroke-muted-foreground" strokeWidth={1.5} />
      <text x={112} y={oy + 12} textAnchor="end" className="fill-muted-foreground text-[8px]">
        horizonte
      </text>
      <path
        d={`M ${ox + arcR} ${oy} A ${arcR} ${arcR} 0 0 ${angle >= 0 ? 0 : 1} ${ax} ${ay}`}
        className={angle >= 0 ? "fill-none stroke-foreground" : "fill-none stroke-bad"}
        strokeWidth={2}
      />
      <line x1={ox} y1={oy} x2={tx} y2={ty} className={angle >= 0 ? "stroke-primary" : "stroke-bad"} strokeWidth={3} strokeLinecap="round" strokeDasharray={angle >= 0 ? undefined : "4 3"} />
      <circle cx={tx} cy={ty} r={4} className={angle >= 0 ? "fill-primary" : "fill-bad"} />
      <circle cx={ox} cy={oy} r={3} className="fill-foreground" />
    </svg>
  );
}

function LnbDiagram({ skew }: { skew: number }) {
  // Positivo = horario mirando por detrás; en el dibujo se ve desde detrás de la antena
  const [x1, y1] = polar(skew, 34);
  const [x2, y2] = polar(skew + 180, 34);
  const sweep = skew >= 0 ? 1 : 0;
  const [ax, ay] = polar(skew, 44);
  const [sx, sy] = polar(0, 44);
  return (
    <svg viewBox="0 0 120 120" role="img" aria-label={`LNB girado ${Math.round(Math.abs(skew))} grados`} className="h-auto w-full">
      <circle cx={C} cy={C} r={50} className="fill-muted stroke-border" strokeWidth={1.5} />
      {/* Vertical de referencia */}
      <line x1={C} y1={C - 46} x2={C} y2={C + 46} className="stroke-muted-foreground" strokeWidth={1} strokeDasharray="3 3" />
      {Math.abs(skew) >= 0.5 ? (
        <path d={`M ${sx} ${sy} A 44 44 0 0 ${sweep} ${ax} ${ay}`} className="fill-none stroke-foreground" strokeWidth={2.5} strokeLinecap="round" />
      ) : null}
      {/* Cuerpo del LNB visto por detrás, con la marca de la polarización */}
      <line x1={x1} y1={y1} x2={x2} y2={y2} className="stroke-primary" strokeWidth={9} strokeLinecap="round" />
      <circle cx={x1} cy={y1} r={3} className="fill-primary-foreground" />
      <circle cx={C} cy={C} r={11} className="fill-card stroke-primary" strokeWidth={2} />
    </svg>
  );
}
