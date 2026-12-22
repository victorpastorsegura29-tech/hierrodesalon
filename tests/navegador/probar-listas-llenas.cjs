// Las listas de este dispositivo no pierden lo más antiguo: con muchos partes,
// actas y presupuestos guardados se hace uno nuevo y siguen estando todos. Y si
// el dispositivo se llena de verdad, se avisa y no se toca lo que había.
//
//   npx next build && servir out/ en un puerto
//   NAV_URL=http://127.0.0.1:3200 node tests/navegador/probar-listas-llenas.cjs

const assert = require("node:assert/strict");
const { chromium } = require("playwright");

const base = process.env.NAV_URL ?? "http://127.0.0.1:3200";
const CASES = [
  { path: "/partes", key: "instalacalc:partes:v1", field: "Cliente", total: 520 },
  { path: "/acta-pruebas", key: "instalacalc:actas:v1", field: "Obra o titular", total: 220 },
  { path: "/presupuesto", key: "instalacalc:presupuestos:v1", field: "Cliente", total: 120 },
];
const NEW = { "/partes": "Nuevo parte", "/acta-pruebas": "Nueva acta", "/presupuesto": "Nuevo presupuesto" };

const ids = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "[]").map((item) => item.id), key);
const write = async (page, field, text) => {
  await page.getByLabel(field, { exact: true }).first().fill(text);
  await page.waitForTimeout(900);
};

(async () => {
  const browser = await chromium.launch();
  try {
    for (const { path, key, field, total } of CASES) {
      const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      await page.goto(base + path);
      await write(page, field, "Primero");
      const [first] = await ids(page, key);
      assert.ok(first, `${path}: no se ha guardado el primero`);

      // Se llena la lista con copias más antiguas que el primero
      await page.evaluate(
        ({ k, count }) => {
          const [item] = JSON.parse(localStorage.getItem(k));
          const list = [item];
          for (let index = 1; index < count; index += 1) list.push({ ...item, id: `viejo-${index}`, updatedAt: new Date(Date.UTC(2026, 0, 1) - index * 60_000).toISOString() });
          localStorage.setItem(k, JSON.stringify(list));
        },
        { k: key, count: total },
      );
      await page.reload();
      await page.getByRole("button", { name: NEW[path], exact: true }).first().click();
      await write(page, field, "El que hace uno más");
      const after = await ids(page, key);
      assert.equal(after.length, total + 1, `${path}: había ${total}, se ha hecho uno y quedan ${after.length}`);
      assert.equal(after.at(-1), `viejo-${total - 1}`, `${path}: falta el más antiguo`);

      // Sin sitio de verdad: se avisa y lo guardado no cambia
      await page.evaluate(() => {
        let size = 1_000_000;
        for (let index = 0; size > 0; ) {
          try {
            localStorage.setItem(`relleno-${index}`, "x".repeat(size));
            index += 1;
          } catch {
            size = Math.floor(size / 2);
          }
        }
      });
      await write(page, field, "Esto ya no cabe en el dispositivo");
      await page.getByText("No queda sitio en este dispositivo").first().waitFor({ timeout: 5000 });
      assert.deepEqual(await ids(page, key), after, `${path}: con el dispositivo lleno se ha perdido algo`);
      console.log(`${path} OK: ${after.length} guardados, y avisa cuando no queda sitio`);
      await context.close();
    }
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
