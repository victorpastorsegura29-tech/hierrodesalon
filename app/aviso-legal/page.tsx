import type { Metadata } from "next";
import { ContactLink, LegalPage, LegalSection, OwnerField, Strong, TextLink } from "@/components/legal/legal";
import { owner, siteConfig } from "@/config/sitio";

export const metadata: Metadata = {
  title: "Aviso legal",
  description: `Quién está detrás de ${siteConfig.name}, cómo contactar y las condiciones de uso de la web.`,
  alternates: { canonical: "/aviso-legal" },
};

// Datos que pide el artículo 10 de la Ley 34/2002 (LSSI-CE). Los datos del
// titular salen de config/sitio.ts (owner); si falta alguno se marca en amarillo.

export default function AvisoLegalPage() {
  const domain = siteConfig.url.replace("https://", "");
  return (
    <LegalPage
      label="Aviso legal"
      title="Quién está detrás de InstalaCalc"
      intro="Los datos del titular de la web y las condiciones para usarla. Si algo no queda claro, escríbenos."
      updated="16 de diciembre de 2026"
    >
      <LegalSection title="Titular de la web">
        <ul className="grid gap-1.5">
          <li>
            <Strong>Titular:</Strong> <OwnerField value={owner.name} missing="Pendiente: nombre del titular" />
          </li>
          <li>
            <Strong>NIF:</Strong> <OwnerField value={owner.nif} missing="Pendiente: NIF" />
          </li>
          <li>
            <Strong>Domicilio:</Strong> <OwnerField value={owner.address} missing="Pendiente: domicilio" />
          </li>
          <li>
            <Strong>Correo:</Strong> <ContactLink />
          </li>
          <li>
            <Strong>Web:</Strong> {domain}
          </li>
        </ul>
        <p>
          Estos datos se publican para cumplir el artículo 10 de la Ley 34/2002, de servicios de la sociedad de la información
          y de comercio electrónico (LSSI-CE).
        </p>
      </LegalSection>

      <LegalSection title="Qué es InstalaCalc">
        <p>
          Una web de herramientas para instaladores eléctricos y de telecomunicaciones: calculadoras de la normativa, memorias
          técnicas y boletines, lectura de planos, presupuestos y otras herramientas de obra. Las calculadoras son gratis y no
          piden registro. Algunas funciones son de pago: lo que incluye cada plan está en{" "}
          <TextLink href="/precios">Precios</TextLink> y cómo se contrata, en las{" "}
          <TextLink href="/condiciones">condiciones de compra</TextLink>.
        </p>
      </LegalSection>

      <LegalSection title="Uso de la web">
        <p>
          Puedes usar la web para tu trabajo y el de tus clientes. No está permitido usarla para dañarla o sobrecargarla, ni
          copiar su contenido o su código de forma automática para ofrecer un servicio parecido.
        </p>
        <p>
          <Strong>Los resultados son una ayuda, no sustituyen tu criterio:</Strong> la responsabilidad del diseño es del
          instalador autorizado o del técnico competente. Las calculadoras citan el
          artículo de la norma en el que se basan para que lo puedas comprobar. Si encuentras un error, escríbenos a{" "}
          <ContactLink /> y lo corregimos.
        </p>
      </LegalSection>

      <LegalSection title="Propiedad intelectual">
        <p>
          El diseño, los textos, el código y las marcas de InstalaCalc son de su titular. Los documentos que generas con la
          web (memorias, presupuestos, actas…) son tuyos y los puedes usar como quieras. Los impresos oficiales y los textos
          de las normas son de sus autores (administraciones públicas) y se reproducen tal como se publican.
        </p>
      </LegalSection>

      <LegalSection title="Enlaces a otras webs">
        <p>
          Algunas páginas enlazan al BOE, a la sede de tu comunidad autónoma o a otras webs. No somos responsables de lo que
          publiquen ni de cómo traten tus datos.
        </p>
      </LegalSection>

      <LegalSection title="Datos personales y cookies">
        <p>
          Qué datos tratamos y cómo ejercer tus derechos está en la <TextLink href="/privacidad">política de privacidad</TextLink>
          . No usamos cookies de publicidad ni de seguimiento: la web solo guarda en tu dispositivo lo necesario para funcionar
          (el tema claro u oscuro, tus cálculos y, si entras, tu sesión).
        </p>
      </LegalSection>

      <LegalSection title="Ley aplicable">
        <p>
          Este aviso se rige por la ley española. Si eres consumidor, para cualquier conflicto son competentes los juzgados de
          tu domicilio.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
