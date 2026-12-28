"use client";

// «Tu catálogo»: el margen, las tarifas de los almacenes (Excel, CSV o BC3,
// leídas en el propio dispositivo, sin mandarlas a ningún sitio), los
// artículos con sus precios y el material elegido para las partidas del
// plano. Todo lo que se pone aquí lo usa el presupuesto.

import { useDeferredValue, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Check, Cloud, CloudOff, FileUp, HardDrive, Pencil, Plus, RotateCcw, Search, Trash2, X } from "lucide-react";
import { Notice } from "@/components/calculadora/notice";
import { useAccount } from "@/components/cuentas/use-account";
import { useImportedTariffs } from "@/components/presupuesto/use-imported-tariffs";
import { useTariff, type TariffHandle } from "@/components/presupuesto/use-tariff";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { NumberInput, SelectInput, TextInput } from "@/app/documentos/campos";
import { canStoreInAccount } from "@/lib/cuentas/cuenta";
import { formatNumber } from "@/lib/formato";
import { stamp } from "@/lib/nube/api";
import {
  CATALOG_FAMILIES,
  CATALOG_FAMILY_ORDER,
  findArticle,
  guessFamily,
  MAX_OWN_ARTICLES,
  newOwnArticleId,
  planLineName,
  saleFromCost,
  searchArticles,
  type CatalogData,
  type CatalogFamily,
  type OwnArticle,
  type PriceOrigin,
  type Prices,
} from "@/lib/presupuesto/catalogo";
import { importedEntries, ownEntries, type CatalogEntry } from "@/lib/presupuesto/entradas";
import { TariffFileError, readTariffFile, type TariffFile } from "@/lib/presupuesto/importar/leer";
import {
  COLUMN_ROLES,
  guessMapping,
  MAX_TARIFF_ITEMS,
  netCost,
  newTariffId,
  rowsToItems,
  tariffNameFromFile,
  type ColumnMapping,
  type ColumnRole,
  type ConvertResult,
  type ImportedTariff,
} from "@/lib/presupuesto/importar/tarifa-importada";
import type { Cell } from "@/lib/presupuesto/importar/xlsx";
import { BUDGET_UNITS, defaultPrice, unitLabel, type BudgetUnit } from "@/lib/presupuesto/presupuesto";
import { adoptImported, deleteImportedTariff, refreshFromTariff, saveImportedTariff, TariffStoreError, updateImportedTariff } from "@/lib/presupuesto/tarifas-importadas";
import { cn } from "@/lib/utils";

const noSubscription = () => () => {};

const euros = (value: number) => `${formatNumber(value, 2)} €`;
/** Precio de tarifa o de compra con los decimales que tenga (hasta 4): el cable por metro suele llevar más de 2. */
const preciseEuros = (value: number) => {
  const decimals = [2, 3, 4].find((places) => Math.abs(value - Number(value.toFixed(places))) < 1e-9) ?? 4;
  return `${formatNumber(value, decimals)} €`;
};
const count = (value: number) => formatNumber(value, 0);
const percent = (value: number) => `${formatNumber(value, Number.isInteger(value) ? 0 : 1)} %`;

const UNIT_OPTIONS: Array<{ value: BudgetUnit; label: string }> = BUDGET_UNITS.map((unit) => ({
  value: unit,
  label: { ud: "Unidad (ud)", m: "Metro (m)", h: "Hora (h)", m2: "Metro cuadrado (m²)", kg: "Kilo (kg)" }[unit],
}));
const FAMILY_OPTIONS: Array<{ value: CatalogFamily; label: string }> = CATALOG_FAMILY_ORDER.map((family) => ({ value: family, label: CATALOG_FAMILIES[family].name }));

const SECTION_TITLE = "panel-title";
const SECTION_TEXT = "mt-1 text-[0.9375rem] leading-relaxed text-pretty text-muted-foreground";

export function CatalogApp() {
  const inBrowser = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  if (!inBrowser) return <Skeleton className="mt-8 h-[32rem] rounded-card" />;
  return <Catalog />;
}

/** Lo que comparten las secciones: el catálogo y cómo guardarlo. */
interface Shared {
  tariff: TariffHandle;
  /** Guarda el catálogo (y los precios, si se dan); false si no queda sitio en el dispositivo. */
  save(catalog: CatalogData, prices?: Prices): boolean;
}

function Catalog() {
  const tariff = useTariff();
  const { user, account } = useAccount();
  const imported = useImportedTariffs();
  const [deviceFull, setDeviceFull] = useState(false);

  const save = (catalog: CatalogData, prices?: Prices) => {
    const ok = tariff.saveCatalog(catalog, prices);
    setDeviceFull(!ok);
    return ok;
  };
  const shared: Shared = { tariff, save };

  return (
    <div className="mt-8 space-y-6">
      <SyncLine tariff={tariff} signedIn={user !== null} canStore={canStoreInAccount("tarifa", account)} />
      {deviceFull ? <Notice tone="warn">No queda sitio en este dispositivo para guardar el catálogo. Borra artículos que ya no uses y vuelve a probar.</Notice> : null}
      <MarginCard {...shared} />
      <TariffsSection {...shared} tariffs={imported.tariffs} loadError={imported.error} />
      <LinksSection {...shared} />
      <ArticlesSection {...shared} tariffs={imported.tariffs ?? []} />
      <ResetSection {...shared} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Dónde se guarda
// ---------------------------------------------------------------------------

function SyncLine({ tariff, signedIn, canStore }: { tariff: TariffHandle; signedIn: boolean; canStore: boolean }) {
  const line = (icon: React.ReactNode, text: React.ReactNode) => (
    <p className="flex items-start gap-2 text-sm leading-snug text-muted-foreground" role="status">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span className="min-w-0">{text}</span>
    </p>
  );
  const device = <HardDrive aria-hidden className="size-4" />;
  const status = tariff.status;

  if (status === "other-account") {
    return (
      <Notice tone="warn" title="Este catálogo se guardó con otra cuenta">
        Lo que hay en este dispositivo es de otra cuenta y no se mezcla solo con la tuya.{" "}
        <button type="button" onClick={tariff.adopt} className="font-semibold underline underline-offset-2">
          Pasarlo a mi cuenta
        </button>
      </Notice>
    );
  }
  if (status === "too-big") {
    return (
      <Notice tone="warn">
        Tu catálogo ya no cabe en la cuenta: se queda guardado en este dispositivo. Borra artículos que no uses para que vuelva a guardarse en todos tus dispositivos.
      </Notice>
    );
  }
  if (!signedIn || !canStore || status === "local" || status === "guest") {
    return line(
      device,
      <>
        Tu catálogo se guarda en este dispositivo. Con Pro se guarda también en tu cuenta y lo tienes en todos tus dispositivos.{" "}
        <Link href="/precios" className="font-semibold text-primary-text underline underline-offset-2">
          Ver Pro
        </Link>
      </>,
    );
  }
  if (status === "offline") return line(<CloudOff aria-hidden className="size-4" />, "Sin conexión: los cambios se guardan aquí y se suben a tu cuenta al volver la conexión.");
  if (status === "error") return line(<CloudOff aria-hidden className="size-4" />, "No se ha podido guardar en tu cuenta. Está guardado en este dispositivo y se vuelve a probar solo.");
  return line(<Cloud aria-hidden className="size-4" />, "Tu catálogo se guarda en tu cuenta: lo tienes en todos tus dispositivos.");
}

// ---------------------------------------------------------------------------
// Margen
// ---------------------------------------------------------------------------

function MarginCard({ tariff, save }: Shared) {
  const margin = tariff.catalog.marginPercent;
  return (
    <Card className="p-4 sm:p-6">
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_13rem] sm:items-start">
        <div>
          <h2 className={SECTION_TITLE}>Tu margen</h2>
          <p className={SECTION_TEXT}>
            Se suma a lo que te cuesta cada cosa (el precio de tarifa menos tu descuento) para sacar el precio de venta. Los precios de venta que pongas a mano no cambian.
          </p>
        </div>
        <NumberInput
          label="Margen sobre lo que te cuesta"
          unit="%"
          value={margin}
          onChange={(value) => {
            if (value !== null && value >= 0 && value <= 1000) save({ ...tariff.catalog, marginPercent: value });
          }}
          hint={`Lo que te cuesta 10 € sale a ${euros(saleFromCost(10, margin))}.`}
        />
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Tarifas importadas
// ---------------------------------------------------------------------------

interface Review {
  fileName: string;
  file: TariffFile;
  sheetIndex: number;
  mapping: ColumnMapping;
  /** Cantidad a la que se refiere el precio si no hay columna para eso. */
  per: number;
  name: string;
  discount: number | null;
}

function TariffsSection({ tariff, save, tariffs, loadError }: Shared & { tariffs: ImportedTariff[] | null; loadError: string | null }) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [drafts, setDrafts] = useState<Record<string, number | null>>({});
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const openFile = async (file: File) => {
    setError(null);
    setDone(null);
    setReview(null);
    setReading(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const read = await readTariffFile(file.name, bytes);
      setReview({
        fileName: file.name,
        file: read,
        sheetIndex: read.kind === "sheet" ? read.sheetIndex : 0,
        mapping: read.kind === "sheet" ? read.mapping : { headerRow: null, columns: {} },
        per: 1,
        name: (read.kind === "bc3" && read.title.length <= 40 ? read.title : "") || tariffNameFromFile(file.name),
        discount: 0,
      });
    } catch (cause) {
      setError(cause instanceof TariffFileError ? cause.message : "No se ha podido leer el archivo. Ábrelo en Excel y guárdalo otra vez como .xlsx o como CSV.");
    } finally {
      setReading(false);
      if (input.current) input.current.value = "";
    }
  };

  const imported = (tariffData: ImportedTariff) => {
    const refreshed = refreshFromTariff(tariff.catalog, tariffData, stamp());
    if (refreshed.updated > 0) save(refreshed.catalog);
    setReview(null);
    // La revisión desaparece con el foco dentro: vuelve a donde empezó
    input.current?.focus();
    setDone(
      `«${tariffData.name}» importada: ${count(tariffData.items.length)} artículos. Búscalos al hacer un presupuesto con «Añadir del catálogo» o aquí abajo, en «Tus artículos».${
        refreshed.updated > 0 ? ` ${count(refreshed.updated)} artículos de tu catálogo que salieron de ella tienen ya el precio nuevo.` : ""
      }`,
    );
  };

  const applyDiscount = async (item: ImportedTariff, value: number) => {
    setError(null);
    try {
      await updateImportedTariff(item.id, { discountPercent: value });
    } catch (cause) {
      setError(cause instanceof TariffStoreError ? cause.message : "No se ha podido cambiar el descuento.");
      return;
    }
    const refreshed = refreshFromTariff(tariff.catalog, { ...item, discountPercent: value }, stamp());
    if (refreshed.updated > 0) save(refreshed.catalog);
    setDrafts((current) => {
      const next = { ...current };
      delete next[item.id];
      return next;
    });
    setDone(
      `Descuento de «${item.name}»: ${percent(value)}.${refreshed.updated > 0 ? ` ${count(refreshed.updated)} artículos de tu catálogo que salieron de ella tienen el precio nuevo.` : ""}`,
    );
  };

  const remove = async (item: ImportedTariff) => {
    setError(null);
    setConfirmDelete(null);
    try {
      await deleteImportedTariff(item.id);
      setDone(`«${item.name}» borrada de este dispositivo.`);
    } catch (cause) {
      setError(cause instanceof TariffStoreError ? cause.message : "No se ha podido borrar la tarifa.");
    }
  };

  return (
    <Card className="p-4 sm:p-6" role="region" aria-labelledby="tarifas">
      <h2 id="tarifas" className={SECTION_TITLE}>
        Tarifas de tus almacenes
      </h2>
      <p className={cn(SECTION_TEXT, "max-w-3xl")}>
        Importa la tarifa de tu almacén o de un fabricante en Excel (.xlsx), CSV o BC3, pon tu descuento y búscalo todo desde el presupuesto. El archivo se lee en tu
        dispositivo y se queda en él: no se manda a ningún sitio. Lo que uses de una tarifa pasa a tu catálogo.
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <input
          ref={input}
          id={inputId}
          type="file"
          accept=".xlsx,.csv,.txt,.bc3,.xls,.ods"
          className="peer sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void openFile(file);
          }}
        />
        <label
          htmlFor={inputId}
          className={cn(
            "inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-control border-[1.5px] border-foreground bg-card px-5 text-[0.9375rem] font-semibold text-foreground transition-colors hover:bg-muted peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring",
            reading && "pointer-events-none opacity-55",
          )}
        >
          <FileUp aria-hidden className="size-[1.125rem]" />
          {reading ? "Leyendo la tarifa…" : "Importar una tarifa"}
        </label>
        <p className="text-xs text-muted-foreground">Excel (.xlsx), CSV o BC3. Hasta {count(MAX_TARIFF_ITEMS)} artículos por tarifa.</p>
      </div>

      {error ? (
        <Notice tone="warn" className="mt-4">
          {error}
        </Notice>
      ) : null}
      {loadError ? (
        <Notice tone="warn" className="mt-4">
          {loadError}
        </Notice>
      ) : null}
      {done ? (
        <p className="mt-4 flex items-start gap-2 rounded-control bg-ok-soft px-4 py-3 text-[0.9375rem] leading-relaxed text-ok-text" role="status">
          <Check aria-hidden className="mt-0.5 size-5 shrink-0" />
          {done}
        </p>
      ) : null}

      {review ? (
        <ImportReview
          key={`${review.fileName}-${review.file.kind}`}
          review={review}
          margin={tariff.catalog.marginPercent}
          tariffs={tariffs ?? []}
          onChange={setReview}
          onCancel={() => {
            setReview(null);
            input.current?.focus();
          }}
          onImported={imported}
        />
      ) : null}

      {tariffs && tariffs.length > 0 ? (
        <ul className="mt-5 divide-y divide-border border-y border-border" aria-label="Tarifas importadas">
          {tariffs.map((item) => {
            const draft = Object.hasOwn(drafts, item.id) ? drafts[item.id] : item.discountPercent;
            const changed = draft !== null && draft >= 0 && draft <= 100 && draft !== item.discountPercent;
            return (
              <li key={item.id} className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end" data-tariff={item.name}>
                <div className="min-w-0">
                  <p className="font-semibold text-foreground">{item.name}</p>
                  <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
                    {count(item.count)} artículos · {item.format.toUpperCase()} · {item.fileName} · importada el{" "}
                    {new Date(item.importedAt).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" })}
                  </p>
                </div>
                {confirmDelete === item.id ? (
                  <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                    <p className="w-full text-sm text-foreground sm:w-auto">¿Borrarla? Lo que ya pasaste a tu catálogo se queda.</p>
                    <Button variant="primary" size="compact" onClick={() => void remove(item)}>
                      Sí, borrar
                    </Button>
                    <Button variant="ghost" size="compact" onClick={() => setConfirmDelete(null)}>
                      No
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-end gap-2 sm:justify-end">
                    <NumberInput
                      className="w-36"
                      label="Tu descuento"
                      unit="%"
                      value={draft}
                      onChange={(value) => setDrafts((current) => ({ ...current, [item.id]: value }))}
                    />
                    {changed ? (
                      <Button variant="primary" size="compact" className="min-h-11" onClick={() => void applyDiscount(item, draft)}>
                        Aplicar
                      </Button>
                    ) : null}
                    <Button variant="ghost" size="compact" className="min-h-11" aria-label={`Borrar la tarifa ${item.name}`} onClick={() => setConfirmDelete(item.id)}>
                      <Trash2 aria-hidden />
                      <span className="hidden sm:inline">Borrar</span>
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
    </Card>
  );
}

/** Letra de una columna de hoja de cálculo: 0 → A, 26 → AA. */
function columnLetter(index: number): string {
  let value = index + 1;
  let letters = "";
  while (value > 0) {
    const rest = (value - 1) % 26;
    letters = String.fromCharCode(65 + rest) + letters;
    value = Math.floor((value - 1) / 26);
  }
  return letters;
}

const cellText = (cell: Cell | undefined) => (cell === undefined ? "" : typeof cell === "number" ? formatNumber(cell, Number.isInteger(cell) ? 0 : 2) : cell.trim());
const short = (value: string, max: number) => (value.length > max ? `${value.slice(0, max - 1)}…` : value);

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function ImportReview({
  review,
  margin,
  tariffs,
  onChange,
  onCancel,
  onImported,
}: {
  review: Review;
  margin: number;
  tariffs: ImportedTariff[];
  onChange(review: Review): void;
  onCancel(): void;
  onImported(tariff: ImportedTariff): void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Aparece al elegir el archivo: el foco pasa a su título para seguir desde aquí
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
  const { file, mapping } = review;
  const sheet = file.kind === "sheet" ? file.sheets[review.sheetIndex] : null;

  const result: ConvertResult & { composite?: number } = useMemo(() => {
    if (file.kind === "bc3") return { items: file.items, skipped: file.skipped, truncated: file.truncated, unreadDiscounts: 0, composite: file.composite };
    return rowsToItems(sheet?.rows ?? [], mapping, review.per);
  }, [file, sheet, mapping, review.per]);

  const columnCount = useMemo(() => (sheet ? Math.min(60, Math.max(0, ...sheet.rows.slice(0, 200).map((row) => row.length))) : 0), [sheet]);
  const columnOptions = useMemo(() => {
    if (!sheet) return [];
    const header = mapping.headerRow !== null ? sheet.rows[mapping.headerRow] : undefined;
    const data = sheet.rows.slice(mapping.headerRow === null ? 0 : mapping.headerRow + 1, (mapping.headerRow ?? 0) + 40);
    return Array.from({ length: columnCount }, (_, index) => {
      const title = cellText(header?.[index]);
      const sample = data.map((row) => cellText(row[index])).find((value) => value !== "") ?? "";
      const label = title !== "" ? title : sample !== "" ? `«${sample}»` : "vacía";
      return { value: String(index), label: `Columna ${columnLetter(index)}: ${short(label, 38)}` };
    });
  }, [sheet, mapping.headerRow, columnCount]);
  const headerOptions = useMemo(() => {
    if (!sheet) return [];
    return [
      { value: "none", label: "No tiene fila de títulos" },
      ...sheet.rows.slice(0, 30).map((row, index) => ({
        value: String(index),
        label: `Fila ${index + 1}: ${short(row.map(cellText).filter(Boolean).slice(0, 4).join(" · "), 60)}`,
      })),
    ];
  }, [sheet]);

  const setColumn = (role: ColumnRole, value: string) => {
    const columns = { ...mapping.columns };
    if (value === "") delete columns[role];
    else {
      const index = Number(value);
      // Una columna es una sola cosa: si ya era otra, deja de serlo
      for (const other of Object.keys(columns) as ColumnRole[]) if (columns[other] === index) delete columns[other];
      columns[role] = index;
    }
    onChange({ ...review, mapping: { ...mapping, columns } });
  };

  const name = review.name.trim() || tariffNameFromFile(review.fileName);
  const replaces = tariffs.find((item) => item.name.toLowerCase() === name.toLowerCase());
  const discount = Math.min(100, Math.max(0, review.discount ?? 0));
  const missing = file.kind === "sheet" && (mapping.columns.description === undefined || mapping.columns.price === undefined);
  const cables = result.items.filter((item) => item.family === "cable" && item.unit === "m").map((item) => item.listPrice);
  const cablesPerHundred = file.kind === "sheet" && mapping.columns.per === undefined && review.per === 1 && cables.length >= 3 && median(cables) > 20;
  const preview = result.items.slice(0, 8);

  const confirm = async () => {
    setSaving(true);
    setError(null);
    const tariffData: ImportedTariff = {
      id: newTariffId(),
      name: name.slice(0, 60),
      fileName: review.fileName.slice(0, 120),
      format: file.kind === "bc3" ? "bc3" : file.format,
      importedAt: new Date().toISOString(),
      discountPercent: discount,
      count: result.items.length,
      items: result.items,
    };
    try {
      await saveImportedTariff(tariffData);
      onImported(tariffData);
    } catch (cause) {
      setError(cause instanceof TariffStoreError ? cause.message : "No se ha podido guardar la tarifa en este dispositivo.");
      setSaving(false);
    }
  };

  return (
    <section aria-label="Revisar la tarifa antes de importarla" className="mt-5 rounded-card border-[1.5px] border-foreground bg-card p-4 sm:p-5" data-import-review>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 ref={heading} tabIndex={-1} className="text-lg leading-tight font-bold text-foreground outline-none">Revisa la tarifa antes de importarla</h3>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{review.fileName}</p>
        </div>
        <button type="button" onClick={onCancel} aria-label="Cancelar la importación" className="-m-1.5 rounded-control p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
          <X className="size-5" aria-hidden />
        </button>
      </div>

      {file.kind === "sheet" ? (
        <>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            Comprueba qué columna es cada cosa: se ha adivinado por los títulos y lo que hay debajo. Mira la muestra de abajo antes de importar.
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {file.sheets.length > 1 ? (
              <SelectInput
                label="Hoja"
                value={String(review.sheetIndex)}
                options={file.sheets.map((item, index) => ({ value: String(index), label: item.name || `Hoja ${index + 1}` }))}
                onChange={(value) => {
                  const sheetIndex = Number(value);
                  onChange({ ...review, sheetIndex, mapping: guessMapping(file.sheets[sheetIndex]?.rows ?? []) });
                }}
              />
            ) : null}
            <SelectInput
              label="Fila de los títulos"
              value={mapping.headerRow === null ? "none" : String(mapping.headerRow)}
              options={headerOptions}
              onChange={(value) => onChange({ ...review, mapping: { ...mapping, headerRow: value === "none" ? null : Number(value) } })}
            />
            {COLUMN_ROLES.map(({ role, label, required }) => (
              <SelectInput
                key={role}
                label={required ? label : `${label} (si la hay)`}
                value={mapping.columns[role] === undefined ? "" : String(mapping.columns[role])}
                options={[{ value: "", label: required ? "Elige la columna" : "No hay" }, ...columnOptions]}
                onChange={(value) => setColumn(role, value)}
              />
            ))}
            {mapping.columns.per === undefined ? (
              <SelectInput
                label="El precio es por"
                value={String(review.per)}
                options={[
                  { value: "1", label: "Cada unidad o metro" },
                  { value: "100", label: "Cada 100 (100 m, 100 ud)" },
                  { value: "1000", label: "Cada 1.000 (1.000 m, 1.000 ud)" },
                ]}
                onChange={(value) => onChange({ ...review, per: Number(value) })}
                hint="Muchas tarifas dan el cable por 100 m o por 1.000 m."
              />
            ) : null}
          </div>
        </>
      ) : (
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          BC3 {file.title ? `«${file.title}»` : ""}: cada concepto con precio entra como un artículo, con su código, su unidad y su capítulo.
          {result.composite ? ` ${count(result.composite)} son partidas de obra con su descomposición: entran con su precio total.` : ""}
        </p>
      )}

      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <TextInput label="Nombre de la tarifa" value={review.name} onChange={(value) => onChange({ ...review, name: value })} placeholder={tariffNameFromFile(review.fileName)} hint="Para saber de dónde sale cada precio." />
        <NumberInput
          label="Tu descuento sobre la tarifa"
          unit="%"
          value={review.discount}
          onChange={(value) => onChange({ ...review, discount: value })}
          hint={file.kind === "sheet" && mapping.columns.discount !== undefined ? "Las líneas que traen su descuento usan el suyo." : "Lo puedes cambiar después."}
        />
      </div>

      {replaces ? (
        <Notice className="mt-4">
          Ya tienes una tarifa «{replaces.name}»: esta la sustituye, y los artículos de tu catálogo que salieron de ella toman los precios nuevos.
        </Notice>
      ) : null}
      {missing ? (
        <Notice tone="warn" className="mt-4">
          Elige qué columna es la descripción y cuál el precio de tarifa.
        </Notice>
      ) : null}
      {cablesPerHundred ? (
        <Notice tone="warn" className="mt-4">
          El cable sale a más de 20 € el metro: puede que la tarifa lo dé por 100 m o por 1.000 m. Mira «El precio es por».
        </Notice>
      ) : null}

      {preview.length > 0 ? (
        <>
          <h4 className="mt-5 label-instrument text-muted-foreground">Así quedan los primeros</h4>
          <ul className="mt-2 divide-y divide-border border-y border-border" aria-label="Muestra de la tarifa">
            {preview.map((item, index) => {
              const cost = netCost(item, discount);
              return (
                <li key={`${item.code}-${index}`} className="py-2.5" data-preview-item>
                  <p className="text-sm font-medium text-foreground">{item.description}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {[item.code && `Ref. ${item.code}`, `por ${unitLabel(item.unit)}`, item.group, CATALOG_FAMILIES[item.family].name].filter(Boolean).join(" · ")}
                  </p>
                  <p className="mt-0.5 font-mono text-xs text-foreground">
                    Tarifa {preciseEuros(item.listPrice)} · te cuesta {preciseEuros(cost)} · venta {euros(saleFromCost(cost, margin))}
                  </p>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}

      <p className="mt-4 text-sm text-foreground" role="status">
        {result.items.length > 0 ? `Se importan ${count(result.items.length)} artículos.` : "No sale ningún artículo con estas columnas."}
        {result.skipped > 0 ? ` ${count(result.skipped)} filas sin descripción o sin precio se saltan (títulos, familias o líneas en blanco).` : ""}
        {result.unreadDiscounts > 0
          ? ` En ${count(result.unreadDiscounts)} ${result.unreadDiscounts === 1 ? "artículo" : "artículos"} no se entiende el descuento de la línea: se usa tu descuento sobre la tarifa.`
          : ""}
        {result.truncated ? ` La tarifa tiene más de ${count(MAX_TARIFF_ITEMS)} artículos: entran los ${count(MAX_TARIFF_ITEMS)} primeros.` : ""}
      </p>
      {error ? (
        <Notice tone="warn" className="mt-3">
          {error}
        </Notice>
      ) : null}
      <div className="mt-4 flex flex-wrap gap-3">
        <Button variant="primary" loading={saving} disabled={result.items.length === 0} onClick={() => void confirm()}>
          <Check aria-hidden />
          Importar {result.items.length > 0 ? `${count(result.items.length)} artículos` : ""}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Artículos
// ---------------------------------------------------------------------------

const SHOWN = 40;

function originText(origin: PriceOrigin, margin: number): string {
  if (origin === "own") return "tu precio";
  if (origin === "cost") return margin > 0 ? `lo que te cuesta + ${percent(margin)}` : "lo que te cuesta, sin margen";
  if (origin === "default") return "precio orientativo";
  return "sin precio";
}

function ArticlesSection({ tariff, save, tariffs }: Shared & { tariffs: ImportedTariff[] }) {
  const searchId = useId();
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query);
  const [family, setFamily] = useState<CatalogFamily | "all">("all");
  const [scope, setScope] = useState<string>("mine");
  const [editing, setEditing] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const { prices, catalog } = tariff;

  const scopeTariff = tariffs.find((item) => item.id === scope);
  const activeScope = scopeTariff ? scope : "mine";
  const own = useMemo(() => ownEntries(prices, catalog), [prices, catalog]);
  const imported = useMemo(() => (scopeTariff ? importedEntries([scopeTariff], catalog.marginPercent) : []), [scopeTariff, catalog.marginPercent]);
  const pool = useMemo(() => {
    const all = activeScope === "mine" ? own : imported;
    return family === "all" ? all : all.filter((entry) => entry.family === family);
  }, [activeScope, own, imported, family]);
  const found = useMemo(() => searchArticles(pool, deferred, SHOWN + 1), [pool, deferred]);
  const shown = found.slice(0, SHOWN);

  const ownCount = catalog.items.length;
  const pricedCount = new Set([...Object.keys(prices), ...Object.keys(catalog.costs)]).size;

  const inCatalog = (entry: CatalogEntry) =>
    entry.imported !== undefined &&
    catalog.items.some((item) => item.source === entry.imported!.tariff.name && (entry.code !== "" ? item.code === entry.code : item.description === entry.description));

  const adopt = (entry: CatalogEntry) => {
    if (!entry.imported) return;
    const adopted = adoptImported(catalog, entry.imported.item, entry.imported.tariff, stamp());
    if (!adopted) {
      setNote(`Tu catálogo ya tiene ${MAX_OWN_ARTICLES} artículos: borra los que ya no uses para pasar otros.`);
      return;
    }
    setNote(null);
    if (adopted.catalog !== catalog) save(adopted.catalog);
  };

  const scopes = [{ id: "mine", label: "Tu catálogo" }, ...tariffs.map((item) => ({ id: item.id, label: item.name }))];

  return (
    <Card className="p-4 sm:p-6" role="region" aria-labelledby="articulos">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h2 id="articulos" className={SECTION_TITLE}>
            Tus artículos
          </h2>
          <p className={SECTION_TEXT}>
            La lista básica de la herramienta (cable, tubo, mecanismos, cuadro y mano de obra) y los artículos que añadas tú o pases de una tarifa. Pon lo que te cuesta
            y sale con tu margen, o pon directamente el precio de venta.
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {count(ownCount)} artículos tuyos (de {count(MAX_OWN_ARTICLES)}) · {count(pricedCount)} de la lista básica con tu precio
          </p>
        </div>
        <Button
          variant="outline"
          size="compact"
          onClick={() => {
            setScope("mine");
            setEditing("new");
          }}
        >
          <Plus aria-hidden />
          Nuevo artículo
        </Button>
      </div>

      {editing === "new" ? (
        <ArticleForm
          entry={null}
          shared={{ tariff, save }}
          onDone={(message) => {
            setEditing(null);
            setNote(message);
          }}
        />
      ) : null}

      <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_14rem]">
        <div className="relative">
          <label htmlFor={searchId} className="sr-only">
            Buscar en tus artículos
          </label>
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-[1.125rem] -translate-y-1/2 text-muted-foreground" />
          <input
            id={searchId}
            type="search"
            autoComplete="off"
            enterKeyHint="search"
            value={query}
            placeholder="Busca: diferencial, 2,5, una referencia…"
            onChange={(event) => setQuery(event.target.value)}
            className="h-11 w-full rounded-control border-[1.5px] border-input bg-card pr-3 pl-10 text-[0.9375rem] text-foreground placeholder:text-muted-foreground/70 focus:border-primary focus:ring-3 focus:ring-accent focus:outline-none"
          />
        </div>
        <SelectInput label="Familia" value={family} options={[{ value: "all", label: "Todas las familias" }, ...FAMILY_OPTIONS]} onChange={setFamily} className="[&>label]:sr-only" />
      </div>

      {scopes.length > 1 ? (
        <div className="-mx-1 mt-3 flex gap-1.5 overflow-x-auto px-1 pb-1" role="group" aria-label="Dónde buscar">
          {scopes.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={activeScope === item.id}
              onClick={() => {
                setScope(item.id);
                setEditing(null);
              }}
              className={cn(
                "shrink-0 rounded-tag border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap",
                activeScope === item.id ? "border-foreground bg-foreground text-background" : "border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

      {note ? (
        <p className="mt-3 text-sm text-foreground" role="status">
          {note}
        </p>
      ) : null}

      <ul className="mt-3 divide-y divide-border border-y border-border" aria-label="Artículos">
        {shown.map((entry) => {
          const isEditing = editing === entry.key;
          const priced = entry.origin !== "none";
          return (
            <li key={entry.key} className="py-3" data-article={entry.key}>
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-foreground">{entry.description}</p>
                  <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
                    {entry.imported
                      ? [entry.code && `Ref. ${entry.code}`, entry.imported.item.group, `tarifa ${preciseEuros(entry.imported.item.listPrice)}`, `te cuesta ${preciseEuros(entry.cost ?? 0)}`]
                          .filter(Boolean)
                          .join(" · ")
                      : [entry.code && `Ref. ${entry.code}`, CATALOG_FAMILIES[entry.family].name, entry.source && `de ${entry.source}`, originText(entry.origin, catalog.marginPercent)]
                          .filter(Boolean)
                          .join(" · ")}
                  </p>
                </div>
                <span className={cn("shrink-0 text-right font-mono text-sm whitespace-nowrap", !priced && "text-muted-foreground")}>
                  {priced ? `${euros(entry.price)}/${unitLabel(entry.unit)}` : "—"}
                </span>
                {entry.imported ? (
                  inCatalog(entry) ? (
                    <span className="inline-flex min-h-10 shrink-0 items-center gap-1 px-2 text-xs font-medium text-ok-text">
                      <Check aria-hidden className="size-4" />
                      <span className="hidden sm:inline">En tu catálogo</span>
                    </span>
                  ) : (
                    <Button variant="outline" size="compact" className="min-h-10 shrink-0 px-3" aria-label={`Pasar a tu catálogo ${entry.description}`} onClick={() => adopt(entry)}>
                      <Plus aria-hidden />
                      <span className="hidden sm:inline">A tu catálogo</span>
                    </Button>
                  )
                ) : (
                  <Button
                    variant={isEditing ? "primary" : "outline"}
                    size="compact"
                    className="min-h-10 shrink-0 px-3"
                    aria-expanded={isEditing}
                    aria-label={`${priced ? "Cambiar el precio de" : "Poner precio a"} ${entry.description}`}
                    onClick={() => setEditing(isEditing ? null : entry.key)}
                  >
                    <Pencil aria-hidden />
                    <span className="hidden sm:inline">{priced ? "Cambiar" : "Poner precio"}</span>
                  </Button>
                )}
              </div>
              {isEditing ? (
                <ArticleForm
                  entry={entry}
                  shared={{ tariff, save }}
                  onDone={(message) => {
                    setEditing(null);
                    setNote(message);
                  }}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
      {shown.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">No hay nada con esas palabras. Prueba con menos o con la referencia.</p>
      ) : found.length > SHOWN ? (
        <p className="mt-3 text-xs text-muted-foreground">Hay más: escribe otra palabra para afinar.</p>
      ) : null}
    </Card>
  );
}

/** Formulario de un artículo: uno nuevo, uno propio o uno de la lista básica (de este solo se cambian los precios). */
function ArticleForm({ entry, shared, onDone }: { entry: CatalogEntry | null; shared: Shared; onDone(message: string | null): void }) {
  const { tariff, save } = shared;
  const { prices, catalog } = tariff;
  const base = entry?.kind === "base";
  const existing = entry?.kind === "own" ? catalog.items.find((item) => item.id === entry.id) : undefined;
  const [description, setDescription] = useState(existing?.description ?? "");
  const [code, setCode] = useState(existing?.code ?? "");
  const [family, setFamily] = useState<CatalogFamily>(existing?.family ?? "other");
  const [familyTouched, setFamilyTouched] = useState(existing !== undefined);
  const [unit, setUnit] = useState<BudgetUnit>(existing?.unit ?? "ud");
  const [cost, setCost] = useState<number | null>(base && entry ? (catalog.costs[entry.id] ?? null) : (existing?.cost ?? null));
  const [price, setPrice] = useState<number | null>(base && entry ? (prices[entry.id] ?? null) : (existing?.price ?? null));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fallback = base && entry ? defaultPrice(entry.id) : 0;
  const computed = cost !== null ? saleFromCost(cost, catalog.marginPercent) : null;
  const pricePlaceholder = computed !== null ? formatNumber(computed, 2) : fallback > 0 ? formatNumber(fallback, 2) : "";
  const priceHint =
    computed !== null
      ? `Vacío: lo que te cuesta más tu margen (${euros(computed)}).`
      : fallback > 0
        ? `Vacío: el orientativo de la herramienta (${euros(fallback)}).`
        : "Pon el precio de venta, o lo que te cuesta y sale con tu margen.";
  const validMoney = (value: number | null) => value === null || (value >= 0 && value < 1e7);

  const submit = () => {
    if (!validMoney(cost) || !validMoney(price)) {
      setError("Revisa los precios: tienen que ser números de 0 en adelante.");
      return;
    }
    if (base && entry) {
      const nextPrices = { ...prices };
      if (price === null) delete nextPrices[entry.id];
      else nextPrices[entry.id] = price;
      const costs = { ...catalog.costs };
      if (cost === null) delete costs[entry.id];
      else costs[entry.id] = cost;
      if (save({ ...catalog, costs }, nextPrices)) onDone(`Guardado el precio de «${entry.description}».`);
      return;
    }
    const text = description.trim();
    if (text === "") {
      setError("Escribe qué es (la descripción que sale en el presupuesto).");
      return;
    }
    if (!existing && catalog.items.length >= MAX_OWN_ARTICLES) {
      setError(`Tu catálogo ya tiene ${MAX_OWN_ARTICLES} artículos: borra los que ya no uses.`);
      return;
    }
    const article: OwnArticle = {
      id: existing?.id ?? newOwnArticleId(),
      family,
      description: text.slice(0, 160),
      unit,
      code: code.trim().slice(0, 40),
      cost,
      price,
      source: existing?.source ?? "",
      updatedAt: stamp(existing?.updatedAt),
    };
    const items = existing ? catalog.items.map((item) => (item.id === article.id ? article : item)) : [article, ...catalog.items];
    if (save({ ...catalog, items })) onDone(existing ? `Guardado «${article.description}».` : `Añadido «${article.description}» a tu catálogo.`);
  };

  const remove = () => {
    if (!existing) return;
    const links = Object.fromEntries(Object.entries(catalog.links).filter(([, articleId]) => articleId !== existing.id));
    if (save({ ...catalog, items: catalog.items.filter((item) => item.id !== existing.id), removed: { ...catalog.removed, [existing.id]: stamp(existing.updatedAt) }, links }))
      onDone(`Borrado «${existing.description}».`);
  };

  const hasBasePrices = base && entry && (prices[entry.id] !== undefined || catalog.costs[entry.id] !== undefined);
  const resetBase = () => {
    if (!entry) return;
    const nextPrices = { ...prices };
    delete nextPrices[entry.id];
    const costs = { ...catalog.costs };
    delete costs[entry.id];
    if (save({ ...catalog, costs }, nextPrices)) onDone(`«${entry.description}» vuelve al precio de partida.`);
  };

  return (
    <form
      className="mt-3 rounded-control border border-border bg-muted/50 p-3 sm:p-4"
      aria-label={entry ? `Precio de ${entry.description}` : "Nuevo artículo"}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      data-article-form
    >
      {!base ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <TextInput
            className="sm:col-span-2"
            label="Descripción"
            value={description}
            placeholder="Interruptor diferencial 2P 40 A 30 mA clase A"
            onChange={(value) => {
              setDescription(value);
              if (!familyTouched) setFamily(guessFamily(value));
            }}
          />
          <TextInput label="Referencia (si la hay)" value={code} onChange={setCode} placeholder="Del fabricante o del almacén" />
          <SelectInput
            label="Familia"
            value={family}
            options={FAMILY_OPTIONS}
            onChange={(value) => {
              setFamily(value);
              setFamilyTouched(true);
            }}
          />
          <SelectInput label="Unidad" value={unit} options={UNIT_OPTIONS} onChange={setUnit} />
        </div>
      ) : null}
      <div className={cn("grid gap-3 sm:grid-cols-2 lg:grid-cols-4", !base && "mt-3")}>
        <NumberInput label="Te cuesta (sin IVA)" unit="€" value={cost} onChange={setCost} hint="Con tu descuento ya quitado." />
        <NumberInput label="Precio de venta (sin IVA)" unit="€" value={price} onChange={setPrice} placeholder={pricePlaceholder} hint={priceHint} />
      </div>
      {existing?.source ? (
        <p className="mt-2 text-xs leading-snug text-muted-foreground">
          Sale de la tarifa «{existing.source}»: si la vuelves a importar o le cambias el descuento, lo que te cuesta se pone al día.
        </p>
      ) : null}
      {error ? (
        <p className="mt-2 text-sm text-warn-text" role="alert">
          {error}
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button type="submit" variant="primary" size="compact">
          <Check aria-hidden />
          {entry ? "Guardar" : "Añadir a tu catálogo"}
        </Button>
        <Button variant="ghost" size="compact" onClick={() => onDone(null)}>
          Cancelar
        </Button>
        {existing ? (
          confirmDelete ? (
            <>
              <span className="text-sm text-foreground">¿Borrarlo de tu catálogo?</span>
              <Button variant="outline" size="compact" onClick={remove}>
                Sí, borrar
              </Button>
              <Button variant="ghost" size="compact" onClick={() => setConfirmDelete(false)}>
                No
              </Button>
            </>
          ) : (
            <Button variant="ghost" size="compact" className="sm:ml-auto" onClick={() => setConfirmDelete(true)}>
              <Trash2 aria-hidden />
              Borrar
            </Button>
          )
        ) : null}
        {hasBasePrices ? (
          <Button variant="ghost" size="compact" className="sm:ml-auto" onClick={resetBase}>
            <RotateCcw aria-hidden />
            Quitar tus precios
          </Button>
        ) : null}
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Material de las partidas del plano
// ---------------------------------------------------------------------------

function LinksSection({ tariff, save }: Shared) {
  const { prices, catalog } = tariff;
  const links = Object.entries(catalog.links)
    .map(([lineId, articleId]) => ({ lineId, name: planLineName(lineId), article: findArticle(articleId, prices, catalog) }))
    .filter((link) => link.article !== undefined)
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
  if (links.length === 0) return null;

  const unlink = (lineId: string) => {
    const next = { ...catalog.links };
    delete next[lineId];
    save({ ...catalog, links: next });
  };

  return (
    <Card className="p-4 sm:p-6" role="region" aria-labelledby="material-plano">
      <h2 id="material-plano" className={SECTION_TITLE}>
        Material de las partidas del plano
      </h2>
      <p className={cn(SECTION_TEXT, "max-w-3xl")}>
        Lo que elegiste con «Elegir material» en un presupuesto que sale de un plano. Los presupuestos siguientes salen ya con este material y su precio.
      </p>
      <ul className="mt-4 divide-y divide-border border-y border-border" aria-label="Material elegido">
        {links.map(({ lineId, name, article }) => (
          <li key={lineId} className="flex items-center gap-3 py-3" data-link={lineId}>
            <div className="min-w-0 flex-1">
              <p className="text-xs text-muted-foreground">{name}</p>
              <p className="mt-0.5 text-sm font-medium text-foreground">
                {article!.description}
                {article!.code ? <span className="font-normal text-muted-foreground"> · Ref. {article!.code}</span> : null}
              </p>
            </div>
            <span className="shrink-0 font-mono text-sm whitespace-nowrap">{article!.origin === "none" ? "—" : `${euros(article!.price)}/${unitLabel(article!.unit)}`}</span>
            <Button variant="ghost" size="compact" className="min-h-10 shrink-0 px-3" aria-label={`Quitar el material elegido para ${name}`} onClick={() => unlink(lineId)}>
              <X aria-hidden />
              <span className="hidden sm:inline">Quitar</span>
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Volver a los precios de partida
// ---------------------------------------------------------------------------

function ResetSection({ tariff, save }: Shared) {
  const [confirm, setConfirm] = useState(false);
  const { prices, catalog } = tariff;
  if (Object.keys(prices).length === 0 && Object.keys(catalog.costs).length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-border pt-5">
      <p className="min-w-0 flex-1 basis-72 text-sm leading-relaxed text-muted-foreground">
        Volver a los precios de partida borra los precios que has puesto a la lista básica. Tus artículos, tu margen y tus tarifas se quedan.
      </p>
      {confirm ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-foreground">¿Seguro?</span>
          <Button
            variant="outline"
            size="compact"
            onClick={() => {
              save({ ...catalog, costs: {} }, {});
              setConfirm(false);
            }}
          >
            Sí, volver a los de partida
          </Button>
          <Button variant="ghost" size="compact" onClick={() => setConfirm(false)}>
            No
          </Button>
        </div>
      ) : (
        <Button variant="ghost" size="compact" onClick={() => setConfirm(true)}>
          <RotateCcw aria-hidden />
          Volver a los precios de partida
        </Button>
      )}
    </div>
  );
}
