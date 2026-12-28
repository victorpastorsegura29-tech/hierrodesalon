import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { TouchContacts } from "@/components/esquemas/touch-contacts";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { Medida } from "@/components/medida/medida";
import { StartupNotice } from "@/components/pwa/aviso-arranque";
import { PwaProvider } from "@/components/pwa/pwa-provider";
import { ThemeScript } from "@/components/layout/theme-script";
import { siteConfig } from "@/config/sitio";
import "./globals.css";

// Tipografías servidas desde la propia web (sin peticiones a Google).
// Sofia Sans Condensed para titulares y cifras grandes, Atkinson Hyperlegible
// para textos y datos, y JetBrains Mono para las fórmulas de las
// explicaciones. Cómo se han preparado los archivos: app/fonts/LEEME.md.
const sofia = localFont({
  src: "./fonts/sofia-condensed-latin.woff2",
  variable: "--font-sofia",
  weight: "600 900",
  display: "swap",
  // La fuente de reserva es propia («Sofia reserva», en app/globals.css),
  // ajustada al ancho de los titulares para que nada salte al cargar.
  adjustFontFallback: false,
});

// Archivo solo compone los titulares de la portada en el móvil
// (.titulares-archivo, en app/globals.css); en el PC no se descarga.
const archivo = localFont({
  src: "./fonts/archivo-latin.woff2",
  variable: "--font-archivo",
  weight: "500 900",
  display: "swap",
  preload: false,
  adjustFontFallback: false, // «Archivo reserva», en app/globals.css
  // El archivo lleva también el eje de ancho: los titulares van al 88 %.
  declarations: [{ prop: "font-stretch", value: "85% 100%" }],
});

const atkinson = localFont({
  src: "./fonts/atkinson-next-latin.woff2",
  variable: "--font-atkinson",
  weight: "200 800",
  display: "swap",
});

const jetbrainsMono = localFont({
  src: "./fonts/jetbrains-mono-latin.woff2",
  variable: "--font-jetbrains",
  weight: "100 800",
  display: "swap",
  preload: false, // no bloquea la carga: solo se usa en fórmulas
});

// Letras griegas y símbolos de fórmula (γ, Ω, φ, Δ, ≤, ≥, √, →...), que no
// vienen en los archivos latinos. Son archivos pequeños que el navegador solo
// descarga si la página usa alguno de esos signos. Van los primeros en la
// lista de fuentes (app/globals.css) y sin fuente de reserva propia, para que
// solo se usen con los signos de su unicode-range.
const interTechnical = localFont({
  src: "./fonts/inter-tecnico.woff2",
  variable: "--font-inter-tec",
  weight: "100 900",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0391-03A1, U+03A3-03A9, U+03B1-03C9, U+2070, U+2074-207B, U+2126, U+2190, U+2192, U+2206, U+221A, U+221E, U+2248, U+2260, U+2264-2265",
    },
  ],
});

const jetbrainsMonoTechnical = localFont({
  src: "./fonts/jetbrains-mono-tecnico.woff2",
  variable: "--font-jetbrains-tec",
  weight: "100 800",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value: "U+0391-03A1, U+03A3-03A9, U+03B1-03C9, U+2070, U+2074-207A, U+2190, U+2192, U+221A, U+221E, U+2248, U+2260, U+2264-2265",
    },
  ],
});

const fontVariables = [sofia, archivo, atkinson, jetbrainsMono, interTechnical, jetbrainsMonoTechnical]
  .map((font) => font.variable)
  .join(" ");

export const metadata: Metadata = {
  metadataBase: new URL(siteConfig.url),
  title: {
    default: `${siteConfig.name} · ${siteConfig.tagline}`,
    template: `%s | ${siteConfig.name}`,
  },
  description: siteConfig.description,
  applicationName: siteConfig.name,
  // iPhone: al añadirla a la pantalla de inicio se abre como app.
  appleWebApp: { capable: true, title: siteConfig.name, statusBarStyle: "default" },
  // Se indexa desde el 16-dic-2026. Las páginas que guardan datos en el
  // propio navegador (agenda, guardados) y la de sin conexión llevan su propio
  // noindex. El sitemap y el robots.txt salen de app/sitemap.ts y app/robots.ts.
  robots: { index: true, follow: true },
  // Vista previa al compartir un enlace (WhatsApp, Telegram, redes...).
  // La imagen es app/opengraph-image.png y vale para todas las páginas.
  openGraph: {
    type: "website",
    siteName: siteConfig.name,
    url: "./",
    locale: "es_ES",
    // Sin título ni descripción aquí: si no, todas las páginas compartirían
    // los de la portada. Sin ellos, las redes usan el <title> y la
    // descripción de cada página.
  },
  twitter: { card: "summary_large_image" },
  // Para el alta en Google Search Console se usa el registro DNS del dominio,
  // así que aquí no hace falta ninguna etiqueta de verificación.
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f5f0" },
    { media: "(prefers-color-scheme: dark)", color: "#0b0d0c" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es"
      data-theme="light"
      className={`${fontVariables} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <ThemeScript />
      </head>
      <body className="flex min-h-full flex-col font-sans">
        <a
          href="#contenido"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-control focus:bg-primary focus:px-4 focus:py-3 focus:text-primary-foreground"
        >
          Saltar al contenido
        </a>
        <StartupNotice />
        <PwaProvider />
        <TouchContacts />
        <Medida />
        <SiteHeader />
        <main id="contenido" className="flex-1">
          {children}
        </main>
        <SiteFooter />
      </body>
    </html>
  );
}
