import { ChevronDown } from "lucide-react";
import { JsonLd } from "@/components/confianza/json-ld";
import { Reveal } from "@/components/ui/reveal";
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
      <Reveal className={cn("mt-8 max-w-3xl overflow-hidden rounded-card border border-border bg-card", className)}>
        {items.map((item) => (
          <details key={item.question} id={item.id} className="group scroll-mt-24 border-b border-border last:border-b-0">
            <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 px-5 py-3 text-[1.0625rem] font-semibold text-foreground transition-colors duration-[120ms] hover:bg-muted [&::-webkit-details-marker]:hidden">
              {item.question}
              <ChevronDown
                aria-hidden
                className="size-5 shrink-0 text-muted-foreground transition-transform duration-[280ms] ease-io group-open:rotate-180"
              />
            </summary>
            <p className="px-5 pt-1 pb-5 text-base leading-relaxed text-muted-foreground">{item.answer}</p>
          </details>
        ))}
      </Reveal>
    </>
  );
}
