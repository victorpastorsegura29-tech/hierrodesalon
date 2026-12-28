import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { EmailLink } from "@/components/legal/email-link";
import { OptOutToggle } from "@/components/medida/no-contar";
import { owner, siteConfig } from "@/config/sitio";

export const metadata: Metadata = {
  title: "Privacidad",
  description: `Qué datos trata ${siteConfig.name}, para qué y cómo ejercer tus derechos. Las calculadoras funcionan sin registro y lo que calculas se queda en tu dispositivo.`,
  alternates: { canonical: "/privacidad" },
};

// Cotejado con el código y los proveedores el 25-dic-2026. Falta la revisión de
// un profesional. Describe solo lo que la web hace HOY; al añadir algo que guarde o mande datos hay que
// ampliarlo (lo que se guarda en la cuenta sale de supabase/migrations/).

/** Dato del titular o un aviso bien visible si aún falta. */
function OwnerField({ value, missing }: { value: string | null; missing: string }) {
  if (value) return <>{value}</>;
  return <span className="rounded-tag bg-warn-soft px-1.5 font-semibold text-warn-text">[{missing}]</span>;
}

function Section({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24">
      <h2 className="section-title">{title}</h2>
      <div className="mt-3 grid gap-3 text-base leading-relaxed text-pretty text-muted-foreground">{children}</div>
    </section>
  );
}

export default function PrivacidadPage() {
  const contact = owner.contactEmail ? (
    <EmailLink address={owner.contactEmail} className="text-foreground underline underline-offset-4" />
  ) : (
    <OwnerField value={null} missing="Pendiente: correo de contacto" />
  );

  return (
    <div className="mx-auto max-w-3xl px-4 pt-10 pb-20 sm:px-6 lg:pt-14">
      <header>
        <h1 className="page-title">Privacidad</h1>
        <p className="mt-2 text-xl font-semibold text-foreground">Tus datos, en pocas palabras</p>
        <p className="mt-4 text-lg leading-relaxed text-pretty text-muted-foreground">
          Las calculadoras funcionan sin registro. Sin cuenta, lo que calculas y guardas se queda en tu dispositivo: no nos
          llega. Solo guardamos datos tuyos si te creas una cuenta (y entonces, lo que tú guardes en ella), si descargas un
          informe PDF con código de verificación, si desistes de una compra, si nos escribes un correo o si te apuntaste a la
          lista de aviso, y solo los necesarios.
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
            Los cálculos, planos, documentos, presupuestos, agenda y partes se hacen en tu navegador. Si no has entrado en
            una cuenta, lo que guardas se queda en el almacenamiento de tu propio dispositivo y no se envía a ningún servidor;
            si borras los datos del navegador, se borra también. Con cuenta, además se guarda en ella lo que explicamos más
            abajo. Al descargar el informe PDF de una calculadora se guarda un resumen técnico del cálculo, sin datos de la
            obra (ver{" "}
            <a href="#informes" className="text-foreground underline underline-offset-4">
              más abajo
            </a>
            ).
          </p>
          <p>
            No usamos cookies de publicidad ni de seguimiento. La web solo recuerda en tu dispositivo cosas como el tema claro u
            oscuro, para que funcione como lo dejaste.
          </p>
        </Section>

        <Section id="cuentas" title="Si te creas una cuenta">
          <p>
            <strong className="font-semibold text-foreground">Qué guardamos:</strong> tu correo, tu contraseña (cifrada: ni
            nosotros podemos leerla), tu plan y la fecha en que creaste la cuenta. También cuántos boletines, memorias y planos
            haces, para aplicar los límites de tu plan, con un código de cada expediente que no permite leer sus datos (sirve
            para no cobrarte dos veces la misma obra).
          </p>
          <p>
            <strong className="font-semibold text-foreground">Lo que tú guardes en ella:</strong> tu logo y los datos de tu
            empresa, y tus proyectos (los datos del expediente con los que se hace la memoria o el boletín). Con Pro, o en los
            proyectos con el expediente pagado, también tus presupuestos, actas de pruebas y partes de trabajo, con la firma
            del cliente si el presupuesto o el parte la llevan. Las fotos que añadas a los partes y a las actas no: se quedan
            en el dispositivo con el que las haces. Y con Pro, tu agenda (clientes, instalaciones, inspecciones y citas) y tus
            precios, tus costes y tus condiciones. Con Pro con planos, las correcciones y los ajustes de los planos que guardes (el archivo del plano no:
            se queda en tu dispositivo). Con el plan Gratis, los presupuestos, las actas, los partes y la agenda no salen de tu dispositivo.
          </p>
          <p>
            <strong className="font-semibold text-foreground">Para qué:</strong> para que puedas entrar, guardar tu plan y tus
            datos y usarlos en varios dispositivos. Te escribiremos solo lo necesario para la cuenta (confirmar el correo o
            cambiar la contraseña) y, si los activas, los avisos de tu agenda.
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
            . Lo borrado puede seguir en las copias de seguridad hasta 30 días más; después desaparece también de ahí.
          </p>
          <p>
            <strong className="font-semibold text-foreground">Copias de seguridad:</strong> cada noche se guarda una copia de los
            datos de las cuentas, los informes con código y los desistimientos, sin las contraseñas, para poder recuperarlos si
            hay una avería. Está en Cloudflare, con los datos alojados en la Unión Europea, y se borra sola a los 30 días.
          </p>
          <p>
            <strong className="font-semibold text-foreground">Dónde:</strong> en Supabase, con los datos alojados en la Unión
            Europea (París). Supabase (Supabase Pte. Ltd., de Singapur, con el apoyo técnico de Supabase, Inc., de Estados
            Unidos) actúa como encargado del tratamiento; si para el soporte técnico algún dato sale de la Unión Europea, es
            con las cláusulas contractuales tipo de la Comisión Europea. Los correos los envía Resend (Resend, Inc., de
            Estados Unidos) desde su región de la Unión Europea (Irlanda), también como encargado y con esas mismas
            cláusulas.
          </p>
        </Section>

        <Section id="clientes" title="Los datos de tus clientes">
          <p>
            En tus documentos, proyectos, partes y agenda apuntas datos de tus clientes: nombre, dirección, teléfono y, a
            veces, su NIF o su firma. De esos datos el responsable eres tú, como profesional. Nosotros solo los guardamos por
            encargo tuyo, para que tengas tu trabajo en todos tus dispositivos (somos «encargado del tratamiento», artículo 28
            del Reglamento General de Protección de Datos).
          </p>
          <p>
            No los usamos para nada más, no se los damos a nadie y nunca escribimos a tus clientes. Se borran cuando tú los
            borras o cuando borras tu cuenta. Si necesitas un contrato de encargo de tratamiento firmado, pídelo a {contact}.
          </p>
        </Section>

        <Section id="informes" title="Si descargas el informe PDF de una calculadora">
          <p>
            <strong className="font-semibold text-foreground">Qué guardamos:</strong> un resumen técnico del cálculo (qué
            calculadora, los datos de entrada, el resultado, los avisos y la fecha), el nombre de la empresa que sale en el
            membrete si lo has puesto y, si has entrado en tu cuenta, a qué cuenta pertenece. No guardamos el cliente, la
            dirección de la obra, la referencia ni las observaciones: solo van en el PDF, que se hace en tu dispositivo.
          </p>
          <p>
            <strong className="font-semibold text-foreground">Para qué:</strong> el PDF lleva un código y un QR. Quien lo
            reciba puede ver ese resumen en{" "}
            <Link href="/verificar" className="text-foreground underline underline-offset-4">
              Comprobar un informe
            </Link>{" "}
            y saber si las cifras se han cambiado. Lo puede ver cualquiera que tenga el código. Para frenar abusos guardamos
            también una huella de tu dirección IP (no la dirección), que cambia cada día y se borra al día siguiente.
          </p>
          <p>
            <strong className="font-semibold text-foreground">Por qué podemos:</strong> el resumen, porque es parte del
            servicio que pides al descargar el informe (artículo 6.1.b del Reglamento General de Protección de Datos); la
            huella de la IP, por nuestro interés legítimo en evitar abusos (artículo 6.1.f).
          </p>
          <p>
            <strong className="font-semibold text-foreground">Cuánto tiempo:</strong> cinco años desde la descarga, para que
            el informe se pueda comprobar mientras se usa. Si lo descargaste con tu cuenta, se borra antes si borras la
            cuenta. Si lo descargaste sin cuenta y quieres que lo borremos, escríbenos a {contact} con su código. Se guarda
            en Supabase, como los datos de las cuentas.
          </p>
        </Section>

        <Section id="avisos" title="Si activas los avisos de la agenda por correo">
          <p>
            <strong className="font-semibold text-foreground">Qué guardamos:</strong> la lista de avisos pendientes: de qué
            instalación y cliente es cada uno y qué día toca mandarlo. Sale de tu agenda y se rehace cuando la cambias.
          </p>
          <p>
            <strong className="font-semibold text-foreground">Qué mandamos y a quién:</strong> un correo al de tu cuenta, y solo
            a ese, cuando se acerca una inspección o va a acabar un plazo para corregir defectos. Lleva el nombre del cliente,
            la dirección de la instalación y su teléfono, tal como los tienes en la agenda.
          </p>
          <p>
            <strong className="font-semibold text-foreground">Cómo dejar de recibirlos:</strong> desactívalos en la{" "}
            <Link href="/agenda" className="text-foreground underline underline-offset-4">
              agenda
            </Link>
            , en «Ajustes y copia de seguridad»: los avisos pendientes se borran al momento. Los ya enviados se borran solos
            a los 400 días.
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

        <Section id="desistimiento" title="Si desistes de una compra">
          <p>
            <strong className="font-semibold text-foreground">Qué guardamos:</strong> lo que escribes en{" "}
            <Link href="/desistir" className="text-foreground underline underline-offset-4">
              Desistir del contrato aquí
            </Link>{" "}
            (tu nombre, qué compraste y cuándo, el correo de tu cuenta y el correo para el justificante) y la fecha y la hora en
            que lo presentas. Para frenar abusos guardamos también una huella de tu dirección IP (no la dirección), que cambia
            cada día y se borra al día siguiente.
          </p>
          <p>
            <strong className="font-semibold text-foreground">Para qué:</strong> para mandarte el justificante, encontrar la
            compra y devolverte el dinero que te corresponda.
          </p>
          <p>
            <strong className="font-semibold text-foreground">Por qué podemos:</strong> porque la ley de consumidores nos obliga
            a atenderlo y a mandarte el justificante (artículo 6.1.c del Reglamento General de Protección de Datos); la huella de
            la IP, por nuestro interés legítimo en evitar abusos (artículo 6.1.f).
          </p>
          <p>
            <strong className="font-semibold text-foreground">Cuánto tiempo y dónde:</strong> 6 años, igual que los registros de
            cobro y aunque borres la cuenta. Se guarda en Supabase y los correos los envía Resend, como los de las cuentas.
          </p>
        </Section>

        <Section id="lista-de-aviso" title="La lista «Avísame cuando salga Pro»">
          <p>
            Esta lista estuvo abierta antes de que se pudieran contratar los planes de pago. Ya está cerrada: no se apunta
            nadie nuevo. Si te apuntaste, esto es lo que guardamos.
          </p>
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
            <strong className="font-semibold text-foreground">Cómo borrarte:</strong> escríbenos a {contact} desde ese
            correo y te borramos.
          </p>
        </Section>

        <Section title="Al visitar la web">
          <p>
            Como cualquier web, el servidor recibe datos técnicos de cada visita (dirección IP, navegador, página pedida) para
            entregarla y protegerla de ataques. Los trata Cloudflare como encargado y no los usamos para identificarte.
          </p>
          <p>
            Para saber cuántas visitas tiene cada página usamos Cloudflare Web Analytics: cuenta las visitas sin cookies, sin
            guardar nada en tu dispositivo y sin seguirte de una web a otra.
          </p>
          <p>
            Además llevamos nuestro propio recuento para saber qué funciona y qué no: cuántas veces al día se abre cada página, se
            usa una herramienta, se descarga algo, se llega al límite de un plan o se empieza un pago. Son solo sumas («hoy, 12
            veces»): no guardamos quién, ni la dirección IP, ni nada de lo que escribes, y no hay forma de saber qué ha hecho cada
            uno.
          </p>
          <p>
            Si la web falla, se apunta el mensaje del error, en qué página ha sido, y el navegador y el sistema (por ejemplo,
            «Safari en iPhone»), para poder arreglarlo. Antes de guardarlo se quitan los correos, los números largos y los textos
            entre comillas, por si llevaran algún dato tuyo. Los fallos se borran a los 90 días sin repetirse, y las sumas, a los
            400 días. Lo guardamos en Supabase, por nuestro interés legítimo en que la web funcione bien (artículo 6.1.f del
            Reglamento General de Protección de Datos). No se cuenta a quien lo tiene pedido en su navegador («No rastrear» o
            Global Privacy Control) y también puedes decirlo aquí:
          </p>
          <OptOutToggle />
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
