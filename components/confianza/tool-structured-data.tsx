import { JsonLd } from "@/components/confianza/json-ld";
import { siteConfig } from "@/config/sitio";

export interface Breadcrumb {
  href?: string;
  label: string;
}

/**
 * Datos estructurados de una herramienta: aplicación web gratuita y ruta de
 * navegación. La última miga sin enlace apunta a la propia página.
 */
export function ToolStructuredData({ name, description, path, breadcrumbs }: { name: string; description: string; path: string; breadcrumbs: Breadcrumb[] }) {
  const absolute = (href: string) => `${siteConfig.url}${href}`;
  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "SoftwareApplication",
          name,
          description,
          url: absolute(path),
          applicationCategory: "UtilitiesApplication",
          operatingSystem: "Web",
          inLanguage: "es",
          offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
        }}
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: breadcrumbs.map((crumb, index) => ({
            "@type": "ListItem",
            position: index + 1,
            name: crumb.label,
            item: absolute(crumb.href ?? path),
          })),
        }}
      />
    </>
  );
}
