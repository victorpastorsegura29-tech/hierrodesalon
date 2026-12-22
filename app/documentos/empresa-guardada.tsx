"use client";

// Debajo de la empresa instaladora: que no haya que teclearla en cada memoria.
// Con cuenta, «Usar siempre estos datos» los guarda en la cuenta (la marca) y
// las memorias nuevas salen ya rellenas. Sin cuenta, se dice cómo conseguirlo.

import { useState } from "react";
import Link from "next/link";
import { Check, Save } from "lucide-react";
import { useAccount } from "@/components/cuentas/use-account";
import { useBrand } from "@/components/marca/use-brand";
import { Button } from "@/components/ui/button";
import { saveBrand } from "@/lib/marca/almacen";
import { brandFromInstaller } from "@/lib/marca/marca";
import type { Installer } from "@/lib/documentos/tipos";

const FIELDS = ["company", "companyId", "registration", "installerName", "installerId", "address", "town", "phone", "email"] as const;

/** ¿Hay algo escrito en la empresa del expediente? */
function hasInstallerData(installer: Installer): boolean {
  return FIELDS.some((field) => installer[field].trim() !== "");
}

/** ¿Los datos del expediente son ya los de la cuenta? */
function sameAsBrand(installer: Installer, brand: ReturnType<typeof brandFromInstaller> | null): boolean {
  if (!brand) return false;
  const mine = brandFromInstaller(installer, brand);
  return FIELDS.every((field) => mine[field] === brand[field].trim()) && mine.category === brand.category && mine.specialities.join() === brand.specialities.join();
}

export function SavedCompanyNote({ installer }: { installer: Installer }) {
  const { user } = useAccount();
  const { brand } = useBrand();
  const [problem, setProblem] = useState<string | null>(null);

  if (!user) {
    return (
      <p className="mt-3 rounded-control bg-muted px-3.5 py-2.5 text-sm leading-relaxed text-foreground">
        ¿Lo tecleas en cada memoria? Con una{" "}
        <Link href="/cuenta?vista=registro&siguiente=documentos" className="font-semibold underline underline-offset-4">
          cuenta gratis
        </Link>{" "}
        se guardan los datos de tu empresa y las memorias nuevas salen ya rellenas.
      </p>
    );
  }

  if (!hasInstallerData(installer)) return null;

  if (sameAsBrand(installer, brand)) {
    return (
      <p className="mt-3 flex items-start gap-2 text-sm leading-relaxed text-muted-foreground">
        <Check aria-hidden className="mt-0.5 size-4 shrink-0" />
        <span>
          Son los datos de empresa de tu cuenta: las memorias nuevas salen ya con ellos. Se cambian aquí o en{" "}
          <Link href="/cuenta" className="font-medium text-foreground underline underline-offset-4">
            tu cuenta
          </Link>
          .
        </span>
      </p>
    );
  }

  const save = () => {
    setProblem(saveBrand(brandFromInstaller(installer, brand)) ? null : "No se han podido guardar: este dispositivo no tiene sitio.");
  };

  return (
    <div className="mt-3 rounded-control border border-border bg-muted px-3.5 py-3">
      <p className="text-sm leading-relaxed text-foreground">
        {brand && FIELDS.some((field) => brand[field].trim() !== "")
          ? "Estos datos no son los que tienes guardados en tu cuenta."
          : "Guárdalos en tu cuenta y no tendrás que volver a teclearlos."}{" "}
        Las memorias nuevas saldrán ya con ellos.
      </p>
      <Button variant="outline" size="compact" className="mt-2" onClick={save}>
        <Save aria-hidden />
        Usar siempre estos datos
      </Button>
      {problem ? (
        <p role="alert" className="mt-2 text-sm font-medium text-bad-text">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
