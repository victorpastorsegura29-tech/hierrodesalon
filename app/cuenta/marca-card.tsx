"use client";

// «Tu logo y tu empresa»: se rellena una vez en la cuenta y sale solo en la
// memoria, los presupuestos, las actas y los partes, en todos los aparatos.
// Se guarda solo al cambiar algo (primero en este aparato, luego en la cuenta).

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Check, CloudOff, ImageUp, Trash2 } from "lucide-react";
import { CheckInput, ChoiceInput, FieldGrid, TextInput } from "@/app/documentos/campos";
import { useBrand } from "@/components/marca/use-brand";
import { Button } from "@/components/ui/button";
import type { AccountInfo } from "@/lib/nube/api";
import { saveBrand } from "@/lib/marca/almacen";
import { fileToLogo, LOGO_ACCEPT, LogoError } from "@/lib/marca/imagen";
import { emptyBrand, fitLogo, issuerLines, issuerName, type Brand } from "@/lib/marca/marca";
import { INSTALLER_SPECIALITIES } from "@/lib/normativa/itc-bt-04";
import { cn } from "@/lib/utils";

/** Cuánto se espera sin teclear antes de guardar. */
const SAVE_DELAY_MS = 700;

/** Cómo quedará el membrete en los documentos, sobre papel blanco. */
function Letterhead({ brand, showLogo }: { brand: Brand; showLogo: boolean }) {
  const name = issuerName(brand);
  const lines = issuerLines(brand);
  const logo = showLogo && brand.logo ? { ...fitLogo(brand.logo, 150, 56), src: brand.logo.src } : null;
  return (
    <div className="rounded-control border border-border bg-white p-4 text-[#0e1110]" aria-label="Así saldrá en tus documentos">
      <div className="flex min-h-14 items-center justify-between gap-4">
        {logo ? (
          // eslint-disable-next-line @next/next/no-img-element -- imagen del usuario en «data:», no pasa por el optimizador
          <img src={logo.src} alt="Tu logo" width={Math.round(logo.width)} height={Math.round(logo.height)} className="shrink-0" />
        ) : (
          <span className="text-xs text-[#66706b]">{brand.logo ? "Logo guardado" : "Sin logo"}</span>
        )}
        <div className="min-w-0 text-right">
          <p className="truncate text-sm font-bold">{name || "Tu empresa"}</p>
          {lines.map((line) => (
            <p key={line} className="truncate text-[0.6875rem] leading-snug text-[#66706b]">
              {line}
            </p>
          ))}
        </div>
      </div>
      <div className="mt-3 border-t border-[#d4d6d1] pt-2 text-[0.6875rem] font-bold tracking-wide">PRESUPUESTO · ACTA · PARTE · MEMORIA</div>
    </div>
  );
}

export function BrandCard({ account }: { account: AccountInfo | null }) {
  const { brand, status, checked } = useBrand();
  // Mientras se teclea manda lo escrito aquí; al guardarse vuelve a mandar lo guardado
  const [draft, setDraft] = useState<Brand | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const [storageFull, setStorageFull] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const latest = useRef<Brand | null>(null);

  const shown = draft ?? brand ?? emptyBrand();
  // Hasta saber qué hay en la cuenta no se deja escribir, para no pisar lo guardado desde otro aparato
  const ready = checked || brand !== null || status === "offline" || status === "error";

  const save = (next: Brand) => {
    latest.current = null;
    setStorageFull(!saveBrand(next));
    setDraft(null);
  };

  useEffect(() => {
    if (!draft) return;
    latest.current = draft;
    const timer = window.setTimeout(() => save(draft), SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [draft]);

  // Al salir de la página con algo a medio guardar, se guarda
  useEffect(
    () => () => {
      if (latest.current) saveBrand(latest.current);
    },
    [],
  );

  const change = (recipe: (next: Brand) => void) => {
    const next: Brand = { ...shown, specialities: [...shown.specialities] };
    recipe(next);
    setDraft(next);
  };

  const pickLogo = async (file: File | undefined) => {
    if (!file) return;
    setLogoError(null);
    setLogoBusy(true);
    try {
      const logo = await fileToLogo(file);
      // El logo se guarda al momento, con lo que haya escrito
      save({ ...(latest.current ?? shown), logo });
    } catch (error) {
      setLogoError(error instanceof LogoError ? error.message : "No se ha podido preparar la imagen. Prueba con un PNG o un JPG.");
    } finally {
      setLogoBusy(false);
    }
  };

  const includesLogo = account?.pro === true;

  return (
    <section className="rounded-card border border-border bg-card p-5 sm:p-7" aria-labelledby="marca-titulo">
      <h2 id="marca-titulo" className="text-xl font-extrabold tracking-[-0.02em] text-foreground">
        Tu logo y tu empresa
      </h2>
      <p className="mt-2 text-[0.9375rem] leading-relaxed text-muted-foreground">
        Rellénalo una vez. Los datos de tu empresa salen solos en la memoria, los presupuestos, las actas y los partes, en todos tus dispositivos.
      </p>

      {!ready ? (
        <div aria-busy className="mt-5 h-40 animate-pulse rounded-control bg-muted" />
      ) : (
        <>
          <div className="mt-5 grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
            <Letterhead brand={shown} showLogo />
            <div className="flex flex-wrap gap-2 sm:w-44 sm:flex-col">
              <Button variant="outline" size="compact" loading={logoBusy} onClick={() => fileInput.current?.click()} className="flex-1 sm:flex-none">
                <ImageUp aria-hidden />
                {shown.logo ? "Cambiar logo" : "Subir logo"}
              </Button>
              {shown.logo ? (
                <Button variant="ghost" size="compact" onClick={() => save({ ...(latest.current ?? shown), logo: null })} className="flex-1 sm:flex-none">
                  <Trash2 aria-hidden />
                  Quitar logo
                </Button>
              ) : null}
              <input
                ref={fileInput}
                type="file"
                accept={LOGO_ACCEPT}
                className="sr-only"
                tabIndex={-1}
                aria-hidden
                onChange={(event) => {
                  void pickLogo(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
            </div>
          </div>
          {logoError ? (
            <p role="alert" className="mt-2 text-sm font-medium text-bad-text">
              {logoError}
            </p>
          ) : null}
          <p className="mt-2 text-xs leading-snug text-muted-foreground">
            PNG, JPG, WebP o SVG. Queda mejor con fondo blanco o transparente.{" "}
            {includesLogo ? (
              "Tu plan incluye el logo: sale en todos tus PDF, sin la marca de InstalaCalc."
            ) : (
              <>
                El logo sale en los PDF con Pro y en los expedientes pagados con un documento suelto; en los demás salen los datos de tu empresa y la marca «Hecho con
                InstalaCalc».{" "}
                <Link href="/precios" className="font-medium text-foreground underline underline-offset-4">
                  Ver planes
                </Link>
              </>
            )}
          </p>

          <FieldGrid className="mt-5">
            {/* Los nombres largos ocupan la fila entera; los cortos van de dos en dos para que ningún rótulo se parta */}
            <TextInput label="Empresa instaladora" value={shown.company} onChange={(value) => change((next) => void (next.company = value))} className="col-span-2 sm:col-span-4" autoComplete="organization" />
            <TextInput label="NIF de la empresa" value={shown.companyId} onChange={(value) => change((next) => void (next.companyId = value))} className="col-span-2" />
            <TextInput label="N.º de empresa instaladora" value={shown.registration} onChange={(value) => change((next) => void (next.registration = value))} className="col-span-2" hint="El de tu habilitación en la comunidad." />
            <TextInput label="Instalador que firma" value={shown.installerName} onChange={(value) => change((next) => void (next.installerName = value))} className="col-span-2 sm:col-span-4" autoComplete="name" />
            <TextInput label="NIF del instalador" value={shown.installerId} onChange={(value) => change((next) => void (next.installerId = value))} className="col-span-2" />
            <TextInput label="Teléfono" type="tel" inputMode="tel" autoComplete="tel" value={shown.phone} onChange={(value) => change((next) => void (next.phone = value))} className="col-span-2" />
            <TextInput label="Domicilio de la empresa" value={shown.address} onChange={(value) => change((next) => void (next.address = value))} className="col-span-2 sm:col-span-4" autoComplete="street-address" />
            <TextInput label="Localidad" value={shown.town} onChange={(value) => change((next) => void (next.town = value))} className="col-span-2" />
            <TextInput label="Correo electrónico" type="email" inputMode="email" autoComplete="email" value={shown.email} onChange={(value) => change((next) => void (next.email = value))} className="col-span-2" />
            <ChoiceInput
              label="Categoría (ITC-BT-03)"
              value={shown.category}
              onChange={(value) => change((next) => void (next.category = value))}
              options={[
                { value: "IBTB", label: "Básica (IBTB)" },
                { value: "IBTE", label: "Especialista (IBTE)" },
              ]}
              className="col-span-2 sm:col-span-4"
            />
          </FieldGrid>
          {shown.category === "IBTE" ? (
            <div className="mt-2">
              <p className="text-[0.8125rem] font-medium text-muted-foreground">Modalidades de especialista</p>
              {INSTALLER_SPECIALITIES.map((name, index) => {
                const number = index + 1;
                return (
                  <CheckInput
                    key={name}
                    label={`${number}. ${name}`}
                    checked={shown.specialities.includes(number)}
                    onChange={(isChecked) =>
                      change((next) => {
                        const current = next.specialities.filter((value) => value !== number);
                        next.specialities = isChecked ? [...current, number].sort((a, b) => a - b) : current;
                      })
                    }
                  />
                );
              })}
            </div>
          ) : null}

          <SaveStatus status={draft ? "saving" : status} hasData={brand !== null || draft !== null} storageFull={storageFull} />
        </>
      )}
    </section>
  );
}

function SaveStatus({ status, hasData, storageFull }: { status: string; hasData: boolean; storageFull: boolean }) {
  if (!hasData) return null;
  const offline = status === "offline";
  const failed = status === "error";
  return (
    <p role="status" className={cn("mt-4 flex items-start gap-2 text-sm leading-snug", failed || storageFull ? "font-medium text-bad-text" : "text-muted-foreground")}>
      {status === "saved" && !storageFull ? <Check aria-hidden className="mt-0.5 size-4 shrink-0" /> : null}
      {offline ? <CloudOff aria-hidden className="mt-0.5 size-4 shrink-0" /> : null}
      <span>
        {storageFull
          ? "No queda sitio en este dispositivo para guardar el logo. Prueba con una imagen más pequeña."
          : status === "saving"
            ? "Guardando…"
            : status === "saved"
              ? "Guardado en tu cuenta."
              : offline
                ? "Sin conexión: está guardado en este dispositivo y se subirá a tu cuenta cuando vuelva la cobertura."
                : failed
                  ? "No se ha podido guardar en tu cuenta. Está guardado en este dispositivo; se volverá a intentar al recargar la página."
                  : null}
      </span>
    </p>
  );
}
