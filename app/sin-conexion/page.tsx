import type { Metadata } from "next";
import Link from "next/link";
import { WifiOff } from "lucide-react";
import { calculatorPath, calculators } from "@/lib/calculadoras";

export const metadata: Metadata = {
  title: "Sin conexión",
  robots: { index: false, follow: false },
};

// Se enseña cuando, sin cobertura, se abre una página que no estaba guardada.
export default function SinConexionPage() {
  const available = calculators.filter((entry) => entry.available);
  return (
    <div className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
      <WifiOff aria-hidden className="size-8 text-muted-foreground" />
      <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-foreground">Sin conexión</h1>
      <p className="mt-3 text-lg leading-relaxed text-muted-foreground">
        Esta página no estaba guardada en el dispositivo. Estas calculadoras sí funcionan sin cobertura:
      </p>
      <ul className="mt-6 grid gap-1">
        {available.map((entry) => (
          <li key={entry.slug}>
            <Link
              href={calculatorPath(entry)}
              className="flex min-h-12 items-center justify-between gap-4 rounded-control px-3 text-foreground hover:bg-muted"
            >
              <span className="font-medium">{entry.name}</span>
              <span className="font-mono text-xs text-muted-foreground">{entry.norm}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
