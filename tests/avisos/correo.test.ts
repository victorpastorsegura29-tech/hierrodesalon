import { describe, expect, it } from "vitest";
import { buildNoticeEmail, buildNoticeEmails, escapeHtml, MAX_LISTED, type DueReminder } from "@/lib/avisos/correo";

const row = (userId: string, key: string, extra: Partial<DueReminder> = {}): DueReminder => ({
  user_id: userId,
  email: `${userId}@ejemplo.es`,
  key,
  send_on: "2026-12-17",
  kind: "inspeccion",
  title: "Inspección periódica: Bar La Esquina",
  detail: "Calle Mayor, 4. La inspección periódica vence el 5 de julio de 2027.",
  ...extra,
});

describe("el correo de los avisos de la agenda", () => {
  it("con un aviso, el asunto es el propio aviso", () => {
    const email = buildNoticeEmail("u1", "ana@ejemplo.es", [row("u1", "insp:i1:2027-07-05:1")]);
    expect(email).toMatchObject({ userId: "u1", to: "ana@ejemplo.es", subject: "Inspección periódica: Bar La Esquina", keys: ["insp:i1:2027-07-05:1"] });
    expect(email.html).toContain("Inspección periódica: Bar La Esquina");
    expect(email.html).toContain("Calle Mayor, 4. La inspección periódica vence el 5 de julio de 2027.");
    expect(email.html).toContain('href="https://instalacalc.es/agenda"');
    expect(email.html).toContain("https://instalacalc.es/correo/logo-instalacalc.png");
    expect(email.text).toContain("- Inspección periódica: Bar La Esquina\n  Calle Mayor, 4.");
    expect(email.text).toContain("Abrir la agenda: https://instalacalc.es/agenda");
  });

  it("dice por qué llega y cómo dejar de recibirlo", () => {
    const email = buildNoticeEmail("u1", "ana@ejemplo.es", [row("u1", "a")]);
    for (const body of [email.html, email.text]) {
      expect(body).toContain("Para dejar de recibirlos, desactívalos en la agenda");
      expect(body).toContain("dudas@instalacalc.es");
    }
  });

  it("con varios, los cuenta en el asunto y los lleva todos", () => {
    const email = buildNoticeEmail("u1", "ana@ejemplo.es", [row("u1", "a"), row("u1", "b", { title: "Corregir defectos: Marta Ruiz", detail: "" })]);
    expect(email.subject).toBe("Tienes 2 avisos de tu agenda");
    expect(email.html).toContain("Corregir defectos: Marta Ruiz");
    expect(email.keys).toEqual(["a", "b"]);
  });

  it("lo que escribió el instalador no puede meter HTML ni cabeceras", () => {
    const email = buildNoticeEmail("u1", "ana@ejemplo.es", [
      row("u1", "a", { title: 'Inspección: <script>alert("x")</script>\r\nBcc: otro@ejemplo.es', detail: "<img src=x onerror=alert(1)> & 'más'" }),
    ]);
    expect(email.html).not.toContain("<script>");
    expect(email.html).not.toContain("<img src=x");
    expect(email.html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(email.html).toContain("&lt;img src=x onerror=alert(1)&gt; &amp; &#39;más&#39;");
    expect(email.subject).not.toMatch(/[\r\n]/);
    expect(escapeHtml(`<a href="x">&'`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&#39;");
  });

  it("si son muchísimos, detalla los primeros y cuenta el resto, pero los marca todos", () => {
    const rows = Array.from({ length: MAX_LISTED + 7 }, (_, index) => row("u1", `k${index}`, { title: `Aviso ${index}` }));
    const email = buildNoticeEmail("u1", "ana@ejemplo.es", rows);
    expect(email.html).toContain(`Aviso ${MAX_LISTED - 1}`);
    expect(email.html).not.toContain(`Aviso ${MAX_LISTED}<`);
    expect(email.html).toContain("Y 7 más: están todos en tu agenda.");
    expect(email.keys).toHaveLength(MAX_LISTED + 7);
  });

  it("un correo por persona, con sus avisos juntos", () => {
    const emails = buildNoticeEmails([row("ana", "a1"), row("luis", "l1"), row("ana", "a2")]);
    expect(emails.map((email) => [email.to, email.keys])).toEqual([
      ["ana@ejemplo.es", ["a1", "a2"]],
      ["luis@ejemplo.es", ["l1"]],
    ]);
  });

  it("descarta filas sin dirección válida", () => {
    const emails = buildNoticeEmails([row("ana", "a1", { email: "sin arroba" }), row("eva", "e1", { email: "eva@ejemplo.es, otro@ejemplo.es" }), row("luis", "l1")]);
    expect(emails.map((email) => email.to)).toEqual(["luis@ejemplo.es"]);
  });
});
