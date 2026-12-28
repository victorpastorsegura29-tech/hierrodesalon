import { describe, expect, it } from "vitest";
import { guideDateLines, guides, relatedGuides, type GuideEntry } from "@/content/guias/guias";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const base: GuideEntry = guides[0];

describe("fechas de las guías", () => {
  it("cada guía tiene fecha de edición válida y, si tiene revisión técnica, con fecha y quién", () => {
    for (const guide of guides) {
      expect(guide.updated, guide.slug).toMatch(ISO_DATE);
      if (guide.technicalReview) {
        expect(guide.technicalReview.date, guide.slug).toMatch(ISO_DATE);
        expect(guide.technicalReview.by.trim(), guide.slug).not.toBe("");
      }
    }
  });

  it("sin revisión técnica, la guía dice «Actualizada el» y nunca «Revisada»", () => {
    const lines = guideDateLines({ ...base, technicalReview: undefined });
    expect(lines).toEqual([{ label: "Actualizada el", date: base.updated }]);
    for (const guide of guides.filter((entry) => !entry.technicalReview)) {
      expect(guideDateLines(guide).map((line) => line.label).join(" ")).not.toMatch(/revisad/i);
    }
  });

  it("con revisión técnica, enseña la fecha y quién la hizo, aparte de la edición", () => {
    const lines = guideDateLines({ ...base, updated: "2026-12-16", technicalReview: { date: "2026-12-20", by: "Ana López, ingeniera técnica industrial" } });
    expect(lines).toEqual([
      { label: "Actualizada el", date: "2026-12-16" },
      { label: "Revisión técnica el", date: "2026-12-20", by: "Ana López, ingeniera técnica industrial" },
    ]);
  });

  it("si el texto se cambió después de revisarlo, se dice que la revisión es anterior", () => {
    const lines = guideDateLines({ ...base, updated: "2027-01-10", technicalReview: { date: "2026-12-20", by: "Ana López" } });
    expect(lines[1].label).toBe("Revisión técnica, anterior a los últimos cambios, el");
  });
});

describe("enlaces entre guías", () => {
  it("cada guía recibe enlaces de otras de su tema y ninguna se enlaza a sí misma", () => {
    const received = new Map(guides.map((guide) => [guide.slug, 0]));
    for (const guide of guides) {
      const related = relatedGuides(guide);
      expect(new Set(related.map((other) => other.slug)).size, guide.slug).toBe(related.length);
      for (const other of related) {
        expect(other.slug).not.toBe(guide.slug);
        expect(other.category, guide.slug).toBe(guide.category);
        received.set(other.slug, received.get(other.slug)! + 1);
      }
    }
    for (const [slug, links] of received) expect(links, slug).toBeGreaterThanOrEqual(3);
  });
});

describe("lo que promete el botón de la herramienta", () => {
  it("solo las calculadoras prometen el paso a paso con su norma; las demás dicen qué sale", () => {
    for (const guide of guides) {
      const calculator = /^\/(electricidad|ict)\//.test(guide.tool.href);
      expect(guide.tool.outcome === undefined, guide.slug).toBe(calculator);
    }
  });
});
