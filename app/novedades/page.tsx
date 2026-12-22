import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/inicio/page-header";
import { releaseNotes } from "@/content/novedades";

export const metadata: Metadata = {
  title: "Novedades",
  description: "Lo nuevo de InstalaCalc, por fecha: herramientas, mejoras y arreglos para instaladores eléctricos y de telecomunicaciones.",
  alternates: { canonical: "/novedades" },
};

/** AAAA-MM-DD → "22 de diciembre de 2026" (sin depender de la zona horaria). */
function longDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Intl.DateTimeFormat("es-ES", { dateStyle: "long", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, day)));
}

export default function NovedadesPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 pt-10 pb-20 sm:px-6 lg:pt-14">
      <PageHeader eyebrow="Novedades" title="Lo nuevo de InstalaCalc" intro="Lo que vamos publicando, lo más reciente primero." />
      <ol className="mt-10 grid gap-8">
        {releaseNotes.map((note) => (
          <li key={`${note.date}-${note.title}`} className="border-t border-border pt-6">
            <p className="label-instrument text-muted-foreground">
              <time dateTime={note.date}>{longDate(note.date)}</time>
            </p>
            <h2 className="mt-1.5 text-xl font-bold text-foreground">
              {note.href ? (
                <Link href={note.href} className="underline-offset-4 hover:underline">
                  {note.title}
                </Link>
              ) : (
                note.title
              )}
            </h2>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[0.9375rem] leading-relaxed text-foreground">
              {note.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
      <p className="mt-10 text-sm leading-relaxed text-muted-foreground">
        ¿Echas algo en falta o ves algo raro?{" "}
        <Link href="/contacto" className="font-medium text-foreground underline underline-offset-4">
          Escríbenos
        </Link>
        .
      </p>
    </div>
  );
}
