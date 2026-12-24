import { ChevronDown } from "lucide-react";
import { JsonLd } from "@/components/confianza/json-ld";
import { FaqOpenHash } from "./faq-open-hash";
import type { Faq } from "@/content/preguntas";
import { cn } from "@/lib/utils";

/**
 * Preguntas frecuentes con <details>: funcionan sin JavaScript y con teclado.
 * Incluye los datos estructurados FAQPage para Google.
 */
export function FaqList({ items, className }: { items: Faq[]; className?: string }) {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  };

  return (
    <>
      <JsonLd data={jsonLd} />
      {items.some((item) => item.id) && <FaqOpenHash />}
      <div className={cn("mt-6 max-w-3xl border-t border-border", className)}>
        {items.map((item) => (
          <details key={item.question} id={item.id} className="group scroll-mt-24 border-b border-border">
            <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 py-3 text-[1.0625rem] leading-snug font-bold text-foreground underline decoration-transparent underline-offset-4 transition-colors duration-150 hover:decoration-current [&::-webkit-details-marker]:hidden">
              {item.question}
              <ChevronDown
                aria-hidden
                className="size-5 shrink-0 text-muted-foreground transition-transform duration-[280ms] ease-io group-open:rotate-180"
              />
            </summary>
            <p className="max-w-prose pr-9 pb-5 text-base leading-relaxed text-muted-foreground">{item.answer}</p>
          </details>
        ))}
      </div>
    </>
  );
}
