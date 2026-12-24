import Link from "next/link";
import { LogoMark } from "@/components/layout/logo";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-2xl flex-col items-start px-4 py-24 sm:px-6">
      {/* El contacto abierto: aquí el circuito no llega a ninguna parte. */}
      <LogoMark className="mb-6 size-16" />
      <h1 className="page-title">Esta página no existe</h1>
      <p className="mt-3 text-lg leading-relaxed text-muted-foreground">
        Puede que el enlace esté mal escrito o que la página se haya movido.
      </p>
      <Link href="/" className={buttonVariants({ variant: "primary", className: "mt-8" })}>
        Ir al inicio
      </Link>
    </div>
  );
}
