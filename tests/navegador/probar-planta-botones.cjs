// En la planta 2D de una vivienda, en el móvil, los botones de encima no tapan
// mecanismos, y el plano se puede apartar para sacar uno de debajo.
//
// node tests/navegador/probar-planta-botones.cjs --url http://127.0.0.1:3000
const { chromium } = require("playwright");

const arg = process.argv.indexOf("--url");
const BASE = arg > 0 ? process.argv[arg + 1] : (process.env.NAV_URL ?? "http://127.0.0.1:3000");
let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "✓" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);
};

(async () => {
  const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  for (const [width, height] of [[393, 852], [360, 740], [320, 658]]) {
    const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    await page.goto(`${BASE}/planos`, { waitUntil: "networkidle" });
    await page.locator("li", { hasText: "Piso de 3 dormitorios" }).getByRole("button", { name: "Ver este ejemplo" }).click();
    const card = page.locator("[data-expanded]").first();
    await card.getByRole("button", { name: "Planta", exact: true }).click({ timeout: 90000 });
    const plan = card.locator('svg[aria-label^="Plano en planta"]');
    await plan.waitFor();
    await page.waitForTimeout(1000);
    await plan.evaluate((svg) => svg.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(400);

    const underArrows = await plan.evaluate((svg) =>
      [...svg.querySelectorAll("[data-point]")].filter((point) => {
        const box = point.getBoundingClientRect();
        const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return top?.closest("button")?.getAttribute("aria-label")?.endsWith("por la página");
      }).length,
    );
    check(`${width}: las flechas de la página no tapan mecanismos`, underArrows === 0, `${underArrows} tapados`);

    const before = await plan.getAttribute("viewBox");
    const box = await plan.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const cdp = await context.newCDPSession(page);
    const touch = (type, touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
    await touch("touchStart", [{ x, y }]);
    for (let step = 1; step <= 10; step++) {
      await touch("touchMove", [{ x: x - step * 12, y }]);
      await page.waitForTimeout(30);
    }
    await page.waitForTimeout(150);
    await touch("touchEnd", []);
    await page.waitForTimeout(700);
    const moved = await plan.getAttribute("viewBox");
    const shift = Number(moved.split(" ")[0]) - Number(before.split(" ")[0]);
    check(`${width}: con todo a la vista, el plano se deja apartar`, shift > 0, `${shift.toFixed(2)} m`);

    await card.getByRole("button", { name: "Recolocar" }).click();
    await page.waitForTimeout(900);
    check(`${width}: «Recolocar» lo devuelve a su sitio`, (await plan.getAttribute("viewBox")) === before);
    await context.close();
  }
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
