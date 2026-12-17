import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { owner, siteConfig } from "@/config/sitio";

export const metadata: Metadata = {
  title: "Privacidad",
  description: `Qué datos trata ${siteConfig.name}, para qué y cómo ejercer tus derechos. Las calculadoras funcionan sin registro y lo que calculas se queda en tu dispositivo.`,
  alternates: { canonical: "/privacidad" },
};

// BORRADOR: lo tiene que revisar un profesional antes de cobrar. Describe solo
// lo que la web hace HOY; al añadir cuentas o pagos hay que ampliarlo.

/** Dato del titular o un aviso bien visible si aún falta. */
function OwnerField({ value, missing }: { value: string | null; missing: string }) {
  if (value) return <>{value}</>;
  return <span className="rounded-tag bg-warn-soft px-1.5 font-semibold text-warn-text">[{missing}]</span>;
}

function Section({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24">
      <h2 className="text-xl font-extrabold tracking-[-0.02em] text-foreground">{title}</h2>
      <div className="mt-3 grid gap-3 text-base leading-relaxed text-pretty text-muted-foreground">{children}</div>
    </section>
  );
}

export default function PrivacidadPage() {
  const contact = owner.contactEmail ? (
    <a href={`mailto:${owner.contactEmail}`} className="text-foreground underline underline-offset-4">
      {owner.contactEmail}
    </a>
  ) : (
    <OwnerField value={null} missing="Pendiente: correo de contacto" />
  );

  return (
    <div className="mx-auto max-w-3xl px-4 pt-10 pb-20 sm:px-6 lg:pt-14">
      <header>
        <p className="label-instrument text-primary-text">Privacidad</p>
        <h1 className="mt-2 text-[2rem] leading-tight font-extrabold tracking-tight text-balance text-foreground sm:text-5xl">
          Tus datos, en pocas palabras
        </h1>
        <p className="mt-4 text-lg leading-relaxed text-pretty text-muted-foreground">
          Las calculadoras funcionan sin registro. Lo que calculas y guardas se queda en tu móvil u ordenador: no nos llega.
          Solo guardamos datos tuyos si te creas una cuenta o te apuntas a la lista de aviso, y solo los necesarios.
        </p>
      </header>

      <div className="mt-10 grid gap-10">
        <Section title="Quién es el responsable">
          <p>
            Responsable: <OwnerField value={owner.name} missing="Pendiente: nombre del titular" />, titular de{" "}
            {siteConfig.name} ({siteConfig.url.replace("https://", "")}), con NIF{" "}
            <OwnerField value={owner.nif} missing="Pendiente: NIF" /> y domicilio en{" "}
            <OwnerField value={owner.address} missing="Pendiente: domicilio" />.
          </p>
          <p>Contacto para cualquier tema de datos: {contact}.</p>
        </Section>

        <Section title="Lo que haces en la web">
          <p>
            Los cálculos, planos, documentos, presupuestos, agenda y partes se procesan en tu navegador. Lo que guardas se
            queda en el almacenamiento de tu propio dispositivo y no se envía a ningún servidor. Si borras los datos del navegador,
            se borra también.
          </p>
          <p>
            No usamos cookies de publicidad ni de seguimiento. La web solo recuerda en tu dispositivo cosas como el tema claro u
            oscuro, para que funcione como lo dejaste.
          </p>
        </Section>

        <Section id="cuentas" title="Si te creas una cuenta">
          <p>
            <strong className="font-semibold text-foreground">Qué guardamos:</strong> tu correo, tu contraseña (cifrada: ni
            nosotros podemos leerla), tu plan y la fecha en que creaste la cuenta.
          </p>
          <p>
            <strong className="font-semibold text-foreground">Para qué:</strong> para que puedas entrar, guardar tu plan y tus
            datos y usarlos en varios dispositivos. Te escribiremos solo lo necesario para la cuenta (confirmar el correo o
            cambiar la contraseña).
          </p>
          <p>
            <strong className="font-semibold text-foreground">Por qué podemos:</strong> porque hace falta para darte el servicio
            que pides al crear la cuenta (artículo 6.1.b del Reglamento General de Protección de Datos).
          </p>
          <p>
            <strong className="font-semibold text-foreground">Cuánto tiempo:</strong> mientras tengas la cuenta. La puedes
            borrar tú mismo, con todos sus datos, desde{" "}
            <Link href="/cuenta" className="text-foreground underline underline-offset-4">
              tu cuenta
            </Link>
            .
          </p>
          <p>
            <strong className="font-semibold text-foreground">Dónde:</strong> en Supabase, con los datos alojados en la Unión
            Europea (París). Supabase actúa como encargado del tratamiento.
          </p>
        </Section>

        <Section id="pagos" title="Si compras un plan o documentos">
          <p>
            <strong className="font-semibold text-foreground">Quién cobra:</strong> el pago lo hace Stripe (Stripe Payments
            Europe, en Irlanda). Los datos de tu tarjeta los trata Stripe directamente: nosotros no los vemos ni los guardamos.
          </p>
          <p>
            <strong className="font-semibold text-foreground">Qué guardamos:</strong> qué has comprado, cuándo, el estado de tu
            plan y el código de cliente que nos da Stripe, junto a tu cuenta.
          </p>
          <p>
            <strong className="font-semibold text-foreground">Por qué podemos:</strong> porque hace falta para el contrato
            (artículo 6.1.b del Reglamento General de Protección de Datos) y para cumplir las obligaciones fiscales (artículo
            6.1.c).
          </p>
          <p>
            <strong className="font-semibold text-foreground">Cuánto tiempo:</strong> mientras tengas la cuenta y, después, los
            registros de cobro el tiempo que exigen las leyes fiscales y mercantiles (hasta 6 años). Más en las{" "}
            <Link href="/condiciones" className="text-foreground underline underline-offset-4">
              condiciones de compra
            </Link>
            .
          </p>
        </Section>

        <Section id="lista-de-aviso" title="La lista «Avísame cuando salga Pro»">
          <p>
            <strong className="font-semibold text-foreground">Qué guardamos:</strong> tu correo, el plan que te interesa, la
            fecha en que te apuntaste y el texto que aceptaste.
          </p>
          <p>
            <strong className="font-semibold text-foreground">Para qué:</strong> para escribirte una sola vez cuando se puedan
            contratar los planes de pago. No enviamos publicidad ni boletines, y no se lo damos a nadie.
          </p>
          <p>
            <strong className="font-semibold text-foreground">Por qué podemos:</strong> porque tú lo aceptas marcando la casilla
            (consentimiento, artículo 6.1.a del Reglamento General de Protección de Datos). Puedes retirarlo cuando quieras.
          </p>
          <p>
            <strong className="font-semibold text-foreground">Cuánto tiempo:</strong> hasta que te avisemos o hasta que te
            borres, lo que pase antes. Después de enviar el aviso, la lista se borra.
          </p>
          <p>
            <strong className="font-semibold text-foreground">Dónde:</strong> en los servidores de Cloudflare, el servicio que
            aloja la web. Cloudflare es una empresa de Estados Unidos adherida al Marco de Privacidad de Datos UE-EE. UU., que
            la Comisión Europea reconoce como protección adecuada.
          </p>
          <p>
            <strong className="font-semibold text-foreground">Cómo borrarte:</strong> en la{" "}
            <Link href="/precios#avisame" className="text-foreground underline underline-offset-4">
              página de precios
            </Link>
            , con «¿Ya estás apuntado y quieres borrarte?», o escribiendo a {contact}.
          </p>
        </Section>

        <Section title="Al visitar la web">
          <p>
            Como cualquier web, el servidor recibe datos técnicos de cada visita (dirección IP, navegador, página pedida) para
            entregarla y protegerla de ataques. Los trata Cloudflare como encargado y no los usamos para identificarte.
          </p>
        </Section>

        <Section title="Tus derechos">
          <p>
            Puedes pedir ver tus datos, corregirlos, borrarlos, limitar su uso, oponerte o llevártelos, escribiendo a {contact}.
            Te contestamos en un mes como mucho.
          </p>
          <p>
            Si crees que no lo hemos hecho bien, puedes reclamar ante la Agencia Española de Protección de Datos (aepd.es).
          </p>
        </Section>
      </div>
    </div>
  );
}
