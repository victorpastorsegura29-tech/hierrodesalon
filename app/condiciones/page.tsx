import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { WITHDRAW_LABEL, WITHDRAW_PATH } from "@/lib/desistir/datos";
import { ContactLink, LegalPage, LegalSection, OwnerField, Strong, TextLink } from "@/components/legal/legal";
import { DISCLAIMER, owner, siteConfig } from "@/config/sitio";
import { launchOffer, PRO_MONTHLY_DOCUMENT_LIMIT } from "@/config/planes";

export const metadata: Metadata = {
  title: "Condiciones de compra",
  description: `Cómo se contratan los planes y documentos de ${siteConfig.name}: precios, pago, renovación, cancelación, desistimiento y devoluciones.`,
  alternates: { canonical: "/condiciones" },
};

// Condiciones generales de contratación. Base legal: Real Decreto Legislativo
// 1/2007 (TRLGDCU), artículos 97 a 108 (contratos a distancia y desistimiento),
// y Ley 34/2002 (LSSI-CE), artículo 27 (información previa).

export default function CondicionesPage() {
  return (
    <LegalPage
      label="Condiciones de compra"
      title="Cómo funcionan los pagos"
      intro="Sin permanencia y sin letra pequeña: lo que pagas, qué recibes, cómo cancelar y cuándo te devolvemos el dinero."
      updated="28 de diciembre de 2026"
    >
      <LegalSection title="Quién te vende">
        <p>
          <OwnerField value={owner.name} missing="Pendiente: nombre del titular" />, con NIF{" "}
          <OwnerField value={owner.nif} missing="Pendiente: NIF" /> y domicilio en{" "}
          <OwnerField value={owner.address} missing="Pendiente: domicilio" />, titular de {siteConfig.name}. Para cualquier
          duda o reclamación: <ContactLink />. Más datos en el <TextLink href="/aviso-legal">aviso legal</TextLink>.
        </p>
      </LegalSection>

      <LegalSection title="Qué puedes comprar">
        <p>
          <Strong>Planes Pro y Pro con planos:</Strong> suscripción mensual o anual que da acceso a las funciones de pago
          mientras esté activa. Incluyen hasta {PRO_MONTHLY_DOCUMENT_LIMIT} obras nuevas al mes con boletín o memoria (uso
          razonable); volver a descargar una obra ya hecha no cuenta. Si necesitas más, escríbenos y lo ampliamos.
        </p>
        <p>
          <Strong>Documentos sueltos:</Strong> packs de 1, 3 o 5 boletines o memorias, de pago único. No caducan y quedan en
          tu cuenta hasta que los uses. Cada obra (titular y dirección) gasta un documento una sola vez: volver a descargarla
          no gasta otro.
        </p>
        <p>
          Lo que incluye cada plan y su precio está en <TextLink href="/precios">Precios</TextLink>. Para comprar necesitas una
          cuenta, que es gratis.
        </p>
      </LegalSection>

      <LegalSection title="Precios y pago">
        <p>
          Los precios están en euros e incluyen el IVA. Se paga con tarjeta u otros medios que muestre la página de pago, a
          través de Stripe, un proveedor de pagos autorizado en la Unión Europea. InstalaCalc no ve ni guarda los datos de tu
          tarjeta.
        </p>
        <p>
          El contrato queda hecho cuando se completa el pago: la página de pago te lo confirma y el plan o los documentos
          aparecen en <TextLink href="/cuenta">Tu cuenta</TextLink> en unos segundos. Recibes la factura por correo, con el
          IVA desglosado. Si la necesitas a nombre de tu empresa, escribe tu NIF en la página de pago; si se te olvidó o
          hay que cambiar algo, escríbenos a <ContactLink />.
        </p>
        {launchOffer.active ? (
          <p>
            <Strong>Precio de lanzamiento:</Strong> {launchOffer.description} Si cancelas y vuelves más tarde, se aplica el
            precio de ese momento.
          </p>
        ) : null}
      </LegalSection>

      <LegalSection id="renovacion" title="Renovación y cancelación">
        <p>
          Las suscripciones se renuevan solas al final de cada mes o año, y se cobra el mismo importe. No hay permanencia:
          puedes cancelar cuando quieras desde <TextLink href="/cuenta">Tu cuenta</TextLink>, en «Gestionar mi plan y
          recibos». Al cancelar, el plan sigue hasta el final del periodo que ya has pagado y no se vuelve a cobrar.
        </p>
        <p>
          Si algún día cambiamos el precio, te avisaremos por correo al menos 30 días antes de tu siguiente renovación, para que
          puedas cancelar si no te interesa.
        </p>
        <p>
          Si un cobro de renovación falla, Stripe lo reintenta unos días. Si no se consigue, la cuenta vuelve al plan Gratis;
          lo que hayas hecho no se borra.
        </p>
        <p>
          <Strong>Lo que guardaste al dejar Pro:</Strong> sigue en tu cuenta y lo puedes ver y descargar en tus dispositivos.
          Lo nuevo que hagas en presupuestos, actas, partes y agenda se queda solo en el dispositivo donde lo hagas (salvo lo
          de proyectos con el expediente pagado), dejan de mandarse los avisos por correo y, si tienes más proyectos de los
          que permite tu plan, conservas los que hay pero no puedes crear otros.
        </p>
      </LegalSection>

      <LegalSection id="cambio-de-plan" title="Pasar de Pro a Pro con planos">
        <p>
          Con una suscripción a Pro en marcha puedes pasar a Pro con planos desde <TextLink href="/cuenta">Tu cuenta</TextLink>, sin cancelar.
          Pagas solo la diferencia de los días que quedan del periodo que ya has pagado: el precio de Pro con planos por esos días,
          menos lo que no has usado de Pro. Ves el importe exacto antes de pagar y se cobra en la tarjeta de tu suscripción.
        </p>
        <p>
          La fecha de renovación y la forma de pago (al mes o al año) no cambian. Desde la siguiente renovación se cobra el precio de
          Pro con planos; si tenías el precio de lanzamiento, lo mantienes también en el plan nuevo. Si habías cancelado, el plan
          nuevo se acaba en la misma fecha y no se renueva.
        </p>
        <p>
          El cambio empieza cuando se completa el pago. Si el pago no se completa, sigues en Pro y no se cobra nada. Para desistir del
          cambio valen los plazos del apartado siguiente, contados desde el día en que lo haces.
        </p>
      </LegalSection>

      <LegalSection id="desistimiento" title="Desistimiento y devoluciones">
        <p>
          Si contratas como consumidor, tienes 14 días naturales desde la compra para desistir sin dar explicaciones.
          Hazlo con este botón, que también está al pie de todas las páginas: te mandamos al momento un justificante con la fecha
          y la hora.
        </p>
        <p>
          <Link href={WITHDRAW_PATH} className={buttonVariants({ variant: "outline" })}>
            {WITHDRAW_LABEL}
          </Link>
        </p>
        <p>
          Si lo prefieres, escríbenos a <ContactLink /> diciendo que quieres desistir (te vale el modelo de abajo). Te devolvemos el dinero en 14 días como mucho, por el mismo medio con el que pagaste y sin ningún coste.
        </p>
        <p>
          <Strong>Suscripciones:</Strong> al pagar pides que el servicio empiece ya, dentro del plazo de desistimiento. Si
          desistes dentro del plazo te devolvemos el importe menos la parte de los días que ya has usado (artículo 108.4 del
          texto refundido de la Ley General para la Defensa de los Consumidores y Usuarios).
        </p>
        <p>
          <Strong>Documentos sueltos:</Strong> te devolvemos los documentos que no hayas usado. Al pagar aceptas recibirlos al
          momento y sabes que, por eso, pierdes el derecho a desistir de cada documento en cuanto lo descargas: los ya
          descargados no se devuelven (artículo 103.m del mismo texto refundido).
        </p>
        <p>
          <Strong>Si compras como autónomo o empresa</Strong> para tu actividad, la ley no te da derecho de desistimiento,
          pero te damos 7 días naturales desde la compra siempre que no hayas usado lo que compraste: con la suscripción, no
          haber descargado ningún documento ni abierto ningún plano con el plan; con un pack, se devuelven solo los documentos
          sin usar.
        </p>
        <p>
          Fuera de esos plazos no se devuelve lo ya pagado, salvo que un fallo nuestro te haya impedido usar lo que
          contrataste. En ese caso escríbenos y te lo compensamos o te devolvemos la parte que corresponda.
        </p>
        <p>
          <Strong>Garantía legal:</Strong> si contratas como consumidor, esos plazos no te quitan la garantía legal de
          conformidad. Si lo que contrataste no funciona como debe, la ley te da derecho a que lo arreglemos y, según el caso,
          a una rebaja o a dejar el contrato (artículos 117 a 119 ter del mismo texto refundido).
        </p>
        <div className="rounded-card border border-border bg-card p-4 text-sm leading-relaxed">
          <p className="font-semibold text-foreground">Modelo de desistimiento (puedes copiarlo)</p>
          <p className="mt-2">
            A la atención de <OwnerField value={owner.name} missing="Pendiente: nombre del titular" />,{" "}
            <OwnerField value={owner.address} missing="Pendiente: domicilio" />, <ContactLink />:
          </p>
          <p className="mt-2">
            Por la presente le comunico que desisto de mi contrato de [plan o pack que compraste], comprado el [fecha], con la
            cuenta [tu correo]. Nombre: [tu nombre]. Fecha: [hoy].
          </p>
        </div>
      </LegalSection>

      <LegalSection title="Uso del servicio">
        <p>
          Los planes son personales: la cuenta es para quien la contrata. Hacemos lo posible para que la web esté siempre
          disponible, pero puede haber paradas cortas por mantenimiento o fallos de los proveedores. Si una parada larga te
          impide trabajar, escríbenos.
        </p>
        <p>{DISCLAIMER} Revisa siempre los resultados antes de firmar o presentar un documento.</p>
        <p>
          Podemos cerrar una cuenta que se use para dañar la web o revender el servicio. En ese caso te devolvemos la parte
          pagada que no hayas usado.
        </p>
      </LegalSection>

      <LegalSection title="Cambios en estas condiciones">
        <p>
          Si cambiamos estas condiciones, te avisaremos por correo antes de que te afecten. A cada compra se le aplican las
          condiciones que había el día en que la hiciste.
        </p>
      </LegalSection>

      <LegalSection title="Reclamaciones y ley aplicable">
        <p>
          Escríbenos primero a <ContactLink />: te contestamos en un plazo máximo de un mes. También puedes acudir a la
          oficina de consumo de tu ayuntamiento o comunidad autónoma.
        </p>
        <p>
          Estas condiciones se rigen por la ley española. Si eres consumidor, son competentes los juzgados de tu domicilio.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
