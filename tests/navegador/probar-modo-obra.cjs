// Prueba de interfaz en el servidor local de InstalaCalc.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const baseURL = process.env.NAV_URL || "http://127.0.0.1:3147";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname));

(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [320, 390, 768]) {
      const page = await browser.newPage({ baseURL, viewport: { width, height: 844 }, hasTouch: true, isMobile: true });
      page.setDefaultTimeout(45000);
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.goto("/calculadoras");
      const menu = page.getByRole("button", { name: "Abrir menú" });
      await menu.click();
      const toggle = page.getByRole("button", { name: /Poner el modo obra/ });
      await toggle.click();
      await page.locator("html[data-obra]").waitFor();
      const quick = page.getByRole("navigation", { name: "Accesos rápidos de obra" });
      await quick.waitFor();
      assert.equal(await quick.getByRole("link").count(), 10);
      assert.equal(await quick.getByRole("link", { name: "Calculadoras" }).getAttribute("aria-current"), "page");
      assert.ok(await quick.getByRole("link", { name: "Actas" }).evaluate(el => el.getBoundingClientRect().height >= 48));
      await quick.getByRole("link", { name: "Partes" }).click();
      await page.waitForURL("**/partes");
      assert.equal(await page.locator("#menu-movil").evaluate(el => el.matches(":popover-open")), false);
      const field = page.getByLabel("Cliente", { exact: true }).first();
      await field.waitFor();
      assert.ok(await field.evaluate(el => el.getBoundingClientRect().height >= 48));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.reload();
      await page.locator("html[data-obra]").waitFor();
      await page.goto("/electricidad/caida-de-tension");
      const length = page.getByLabel("Longitud", { exact: true }).first();
      await length.tap();
      const keypad = page.getByRole("group", { name: /Teclado numérico/ });
      await keypad.waitFor();
      await keypad.getByRole("button", { name: "4", exact: true }).tap();
      await keypad.getByRole("button", { name: "0", exact: true }).tap();
      await keypad.getByRole("button", { name: "Listo" }).tap();
      assert.equal(await length.inputValue(), "40");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      // El tema conserva su acceso directo y se puede combinar con el modo obra.
      await page.getByRole("button", { name: "Cambiar entre modo claro y modo oscuro" }).click();
      await page.locator("html[data-theme='dark']").waitFor();
      await menu.click();
      await page.getByRole("button", { name: "Quitar el modo obra" }).click();
      await quick.waitFor({ state: "hidden" });
      assert.equal(await page.locator("html[data-obra]").count(), 0);
      await page.getByRole("button", { name: "Cerrar menú" }).click();
      await page.reload();
      assert.equal(await page.locator("html[data-obra]").count(), 0);
      assert.deepEqual(errors, []);
      console.log(width, "px: activación, accesos, controles, teclado, tema y persistencia OK");
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
