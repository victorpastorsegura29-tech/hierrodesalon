import type { Metadata } from "next";
import { InstallCard } from "@/components/pwa/install-card";
import { siteConfig } from "@/config/sitio";

export const metadata: Metadata = {
  title: "Instalar la app",
  description: `Instala ${siteConfig.name} en el móvil o el ordenador y usa las calculadoras en sótanos, obras y zonas sin cobertura.`,
  alternates: { canonical: "/instalar" },
};

const points = [
  {
    title: "Funciona sin cobertura",
    text: "Las calculadoras se guardan en el dispositivo. En un sótano, un garaje o una obra sin señal siguen calculando igual.",
  },
  {
    title: "Se abre como una app",
    text: "Con su icono en la pantalla de inicio y a pantalla completa, sin barra del navegador.",
  },
  {
    title: "Sin tienda ni descargas pesadas",
    text: "No pasa por Google Play ni App Store y ocupa muy poco. Se actualiza sola la próxima vez que tengas conexión.",
  },
];

export default function InstalarPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 pt-10 pb-20 sm:px-6 lg:pt-14">
      <header>
        <p className="label-instrument text-primary-text">App</p>
        <h1 className="mt-2 text-[2rem] leading-tight font-extrabold tracking-tight text-balance text-foreground sm:text-5xl">
          Llévala en el móvil, también sin cobertura
        </h1>
        <p className="mt-3 text-lg leading-relaxed text-pretty text-muted-foreground">
          Instálala una vez con conexión y úsala donde no llega la señal.
        </p>
      </header>

      <div className="mt-8">
        <InstallCard />
      </div>

      <dl className="mt-10 grid gap-6 sm:grid-cols-3">
        {points.map((point) => (
          <div key={point.title}>
            <dt className="font-semibold text-foreground">{point.title}</dt>
            <dd className="mt-1 text-[0.9375rem] leading-relaxed text-muted-foreground">{point.text}</dd>
          </div>
        ))}
      </dl>

      <p className="mt-10 text-sm leading-relaxed text-muted-foreground">
        Sin conexión los cálculos funcionan igual y el informe PDF se descarga sin código de verificación; para entrar en tu cuenta hace falta conexión.
      </p>
    </div>
  );
}
