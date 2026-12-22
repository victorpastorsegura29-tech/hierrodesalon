import type { Metadata } from "next";
import { ContactLink, LegalSection, Strong, TextLink } from "@/components/legal/legal";
import { siteConfig } from "@/config/sitio";
import { WITHDRAW_LABEL, WITHDRAW_PATH } from "@/lib/desistir/datos";
import { WithdrawalForm } from "./withdrawal-form";

export const metadata: Metadata = {
  title: WITHDRAW_LABEL,
  description: `Desiste de la compra de un plan o de documentos de ${siteConfig.name} en un minuto, sin entrar en tu cuenta y sin dar explicaciones.`,
  alternates: { canonical: WITHDRAW_PATH },
};

export default function DesistirPage() {
  return (
    <div className="mx-auto max-w-xl px-4 pt-10 pb-20 sm:px-6 lg:pt-14">
      <header>
        <p className="label-instrument text-primary-text">Compras</p>
        <h1 className="mt-2 text-[2rem] leading-tight font-extrabold tracking-tight text-balance text-foreground sm:text-4xl">{WITHDRAW_LABEL}</h1>
        <p className="mt-4 text-lg leading-relaxed text-pretty text-muted-foreground">
          Si has comprado un plan o documentos y te echas atrás, dínoslo aquí. No hace falta entrar en tu cuenta ni explicar el motivo.
        </p>
      </header>

      <div className="mt-8">
        <WithdrawalForm />
      </div>

      <div className="mt-12 grid gap-8">
        <LegalSection title="Plazo y devolución">
          <p>
            <Strong>Si compraste como particular,</Strong> tienes 14 días naturales desde la compra. <Strong>Si compraste como autónomo o
            empresa,</Strong> 7 días y sin haberlo usado.
          </p>
          <p>
            Te devolvemos el dinero en 14 días como mucho, por el mismo medio con el que pagaste. De un plan se descuentan los días que
            ha estado en marcha; de un pack, los documentos que ya hayas descargado. Está todo en las{" "}
            <TextLink href="/condiciones#desistimiento">condiciones de compra</TextLink>.
          </p>
          <p>
            También puedes desistir escribiendo a <ContactLink />.
          </p>
        </LegalSection>
        <LegalSection title="Si solo quieres que no se renueve">
          <p>
            Eso es cancelar, y lo haces cuando quieras en <TextLink href="/cuenta">Tu cuenta</TextLink>, en «Gestionar mi plan y recibos».
            Sigues con el plan hasta el final de lo que ya has pagado.
          </p>
        </LegalSection>
      </div>
    </div>
  );
}
