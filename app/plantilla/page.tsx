import type { Metadata } from "next";
import { Info } from "lucide-react";
import { CalculatorPage } from "@/components/calculadora/calculator-page";
import { calculators } from "@/lib/calculadoras";
import { DemoCalculator } from "./demo-calculator";

// Página de MUESTRA de la plantilla de calculadora (fase 1). No se enlaza
// desde el menú ni se indexa; se borrará cuando exista la primera
// calculadora real.
export const metadata: Metadata = {
  title: "Plantilla de calculadora (muestra)",
  robots: { index: false, follow: false },
};

export default function PlantillaPage() {
  const related = calculators.filter((entry) => ["E1", "E2", "E3"].includes(entry.code));

  return (
    <CalculatorPage
      title="Calculadora de potencia (muestra de la plantilla)"
      description="Página de muestra para revisar el formato común de todas las calculadoras: datos, resultado con semáforo y paso a paso."
      norm="Muestra · sin norma"
      breadcrumbs={[{ href: "/", label: "Inicio" }, { href: "/electricidad", label: "Electricidad" }, { label: "Plantilla" }]}
      related={related}
      content={
        <>
          <h2>Para qué sirve esta página</h2>
          <p>
            Es una <strong>muestra de la plantilla</strong>, no una calculadora del producto. Sirve para revisar cómo se
            verán todas las calculadoras antes de construir la primera de verdad (caída de tensión).
          </p>
          <h2>Qué llevará este texto en cada calculadora</h2>
          <p>Debajo de cada calculadora irá una explicación de entre 600 y 1.000 palabras con este esquema:</p>
          <ul>
            <li>
              <strong>Qué es</strong> y cuándo hace falta el cálculo.
            </li>
            <li>
              <strong>La fórmula</strong>, con el significado de cada símbolo.
            </li>
            <li>
              <strong>Un ejemplo resuelto</strong> con números.
            </li>
            <li>
              <strong>Errores frecuentes</strong> al hacerlo a mano.
            </li>
            <li>
              <strong>Preguntas frecuentes</strong> (de 4 a 6).
            </li>
          </ul>
          <h3>Así se ven las fórmulas</h3>
          <pre>{`P = U · I · cos φ          (monofásica)
P = √3 · U · I · cos φ     (trifásica)`}</pre>
          <p>
            Prueba a escribir <strong>2,5</strong> y <strong>2.5</strong>: los campos aceptan coma y punto. Sube la
            intensidad a 30 A para ver el semáforo en rojo, o escribe 5000 A para ver un aviso que no bloquea el
            cálculo.
          </p>
        </>
      }
    >
      <p className="mb-6 flex max-w-3xl items-start gap-2.5 rounded-control border border-border bg-primary-soft px-4 py-3 text-sm leading-snug text-foreground">
        <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-primary-text" />
        Esta página es una muestra interna de la plantilla. No aparece en el menú ni en Google.
      </p>
      <DemoCalculator />
    </CalculatorPage>
  );
}
