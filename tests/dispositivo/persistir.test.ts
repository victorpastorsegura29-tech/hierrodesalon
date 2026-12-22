import { describe, expect, it } from "vitest";
import { askPersist, asksBeforePersisting, isAppleMobile, persistState } from "@/lib/dispositivo/persistir";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const IPAD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15";
const FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0";
const CHROME = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";

describe("pedir que no se borre lo guardado", () => {
  it("reconoce iPhone y iPad (el iPad dice ser un Mac táctil)", () => {
    expect(isAppleMobile(IPHONE)).toBe(true);
    expect(isAppleMobile(IPAD, 5)).toBe(true);
    expect(isAppleMobile(IPAD, 0)).toBe(false);
    expect(isAppleMobile(CHROME)).toBe(false);
  });

  it("solo Firefox pregunta al pedirlo", () => {
    expect(asksBeforePersisting(FIREFOX)).toBe(true);
    expect(asksBeforePersisting(CHROME)).toBe(false);
    expect(asksBeforePersisting(IPHONE)).toBe(false);
  });

  it("dice si está protegido, si no, o si el navegador no sabe", async () => {
    expect(await persistState(null)).toBe("unsupported");
    expect(await persistState({ persisted: async () => true })).toBe("persisted");
    expect(await persistState({ persisted: async () => false })).toBe("not-persisted");
    expect(await askPersist({ persist: async () => true })).toBe("persisted");
    expect(
      await askPersist({
        persist: async () => {
          throw new Error("no");
        },
      }),
    ).toBe("unsupported");
  });
});
