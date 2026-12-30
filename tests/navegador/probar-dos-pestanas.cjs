// La web abierta en dos pestañas: lo que se guarda en una no lo borra la otra.
// En partes, actas y presupuestos se comprueba con el mismo documento abierto
// en las dos; en /cuadro, además, con un cuadro nuevo hecho en una de ellas.
//
//   npx next build && servir out/ en un puerto
//   NAV_URL=http://127.0.0.1:3200 node tests/navegador/probar-dos-pestanas.cjs

const assert = require("node:assert/strict");
const { chromium } = require("playwright");

const base = process.env.NAV_URL ?? "http://127.0.0.1:3200";
const SAVED = 900;
const DOCUMENTS = [
  { path: "/partes", key: "instalacalc:partes:v1", first: "Cliente", second: "Dirección de la obra", third: "Teléfono", read: (item) => [item.client, item.address, item.phone] },
  { path: "/acta-pruebas", key: "instalacalc:actas:v1", first: "Obra o titular", second: "Dirección", third: "Técnico que mide", read: (item) => [item.title, item.address, item.tester] },
  { path: "/presupuesto", key: "instalacalc:presupuestos:v1", first: "Cliente", second: "Obra", third: "Referencia", read: (item) => [item.settings.client, item.settings.site, item.settings.reference] },
];
const CUADROS = "instalacalc.cuadros.v2";

const stored = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "null"), key);
const write = async (page, label, text) => {
  await page.getByLabel(label, { exact: true }).first().fill(text);
  await page.waitForTimeout(SAVED);
};

async function documents(browser) {
  for (const { path, key, first, second, third, read } of DOCUMENTS) {
    const context = await browser.newContext({ serviceWorkers: "block" });
    const a = await context.newPage();
    await a.goto(base + path);
    await write(a, first, "Ana");
    const b = await context.newPage();
    await b.goto(base + path);
    // Las dos con el mismo documento: en B se escribe una cosa y en A, después, otra
    await write(b, second, "Calle Mayor 1");
    assert.equal(await a.getByLabel(second, { exact: true }).first().inputValue(), "Calle Mayor 1", `${path}: la otra pestaña no se ha puesto al día`);
    await write(a, third, "600 000 000");
    const list = await stored(a, key);
    assert.equal(list.length, 1, `${path}: hay ${list.length} documentos`);
    assert.deepEqual(read(list[0]), ["Ana", "Calle Mayor 1", "600 000 000"], `${path}: una pestaña ha borrado lo de la otra`);
    // Y no se quedan escribiendo la una detrás de la otra
    const before = JSON.stringify(list);
    await a.waitForTimeout(2000);
    assert.equal(JSON.stringify(await stored(b, key)), before, `${path}: las pestañas siguen guardando solas`);
    await context.close();
    console.log(`✓ ${path}`);
  }
}

async function panels(browser) {
  const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1400, height: 1000 } });
  const wireAll = (page) => page.getByRole("button", { name: "Cablear todo" }).first().click();
  const names = async (page) => (await stored(page, CUADROS)).items.map((item) => `${item.id} ${item.name || item.design.source} ${item.design.wires.length}`);
  const a = await context.newPage();
  await a.goto(`${base}/cuadro`);
  await a.waitForTimeout(SAVED);
  const b = await context.newPage();
  await b.goto(`${base}/cuadro`);
  await b.getByRole("button", { name: "Nuevo", exact: true }).click();
  await b.getByRole("button", { name: /recarga/i }).first().click();
  await wireAll(b);
  await b.waitForTimeout(SAVED);
  const made = await names(b);
  assert.equal(made.length, 2, `/cuadro: ${made}`);
  // En A, que seguía con el primero, se cablea: el nuevo de B tiene que seguir ahí
  await wireAll(a);
  await a.waitForTimeout(SAVED);
  const both = await names(a);
  assert.equal(both.length, 2, `/cuadro: la pestaña vieja ha borrado el cuadro nuevo (${both})`);
  assert.equal(both[1], made[1]);
  assert.match(both[0], / 30$/);
  // Lo que se borra en una se va de la otra y no vuelve
  await b.getByRole("button", { name: "Borrar", exact: true }).click();
  await b.getByRole("button", { name: "Sí, borrarlo" }).click();
  await b.waitForTimeout(SAVED);
  assert.deepEqual(await names(b), [both[0]]);
  await a.getByRole("button", { name: "Quitar todos" }).first().click();
  await a.waitForTimeout(SAVED);
  assert.equal((await names(a)).length, 1, "/cuadro: el cuadro borrado ha vuelto");
  // El mismo cuadro abierto en las dos: B ve al momento lo que se hace en A
  assert.equal(await b.getByText("Este cuadro se ha cambiado en otra pestaña").count(), 1, "/cuadro: B no dice que se ha puesto al día");
  const before = JSON.stringify(await stored(a, CUADROS));
  await a.waitForTimeout(2000);
  assert.equal(JSON.stringify(await stored(b, CUADROS)), before, "/cuadro: las pestañas siguen guardando solas");
  await context.close();
  console.log("✓ /cuadro");
}

(async () => {
  const browser = await chromium.launch();
  try {
    await documents(browser);
    await panels(browser);
    console.log("Todo bien.");
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
