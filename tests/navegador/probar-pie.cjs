// En el móvil, las barras fijas de abajo (resultado de una calculadora, total
// del presupuesto y «Ver documentos» de Memorias) no tapan la última línea del
// pie al llegar al final de la página.
// Uso: node tests/navegador/probar-pie.cjs --url http://localhost:3000
const { chromium } = require('playwright');
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : fallback; };
const base = arg('--url', 'http://localhost:3000');

const paginas = [
  { ruta: '/electricidad/caida-de-tension', barra: '[data-result-bar]' },
  { ruta: '/documentos', barra: '[data-bottom-bar]' },
  // La barra del total solo sale con algo en el presupuesto
  { ruta: '/presupuesto', barra: '[data-barra-total]', antes: (p) => p.getByRole('button', { name: 'Añadir partida' }).first().click() },
];
let fallos = 0;
function comprueba(ok, que, detalle) {
  console.log(ok ? '  ✓' : '  ✕', que, `(${detalle})`);
  if (!ok) fallos += 1;
}

/** Píxeles libres entre la última línea de texto del pie y la barra; negativo si la tapa. */
const hueco = (p, barra) => p.evaluate((selector) => {
  const bar = document.querySelector(selector);
  if (!bar) return null;
  const walker = document.createTreeWalker(document.querySelector('body footer'), NodeFilter.SHOW_TEXT);
  let bottom = 0;
  while (walker.nextNode()) {
    if (!walker.currentNode.textContent.trim()) continue;
    const range = document.createRange();
    range.selectNodeContents(walker.currentNode);
    for (const rect of range.getClientRects()) bottom = Math.max(bottom, rect.bottom);
  }
  return Math.round(bar.getBoundingClientRect().top - bottom);
}, barra);

(async () => {
  const b = await chromium.launch();
  for (const width of [320, 360, 768]) {
    for (const { ruta, barra, antes } of paginas) {
      const p = await b.newPage({ viewport: { width, height: 740 } });
      await p.goto(base + ruta, { waitUntil: 'networkidle' });
      if (antes) await antes(p);
      await p.waitForSelector(barra, { timeout: 8000 }).catch(() => {});
      // Dos veces: al añadir la partida, la página aún crece mientras baja
      for (let i = 0; i < 2; i += 1) {
        await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await p.waitForTimeout(400);
      }
      const libre = await hueco(p, barra);
      comprueba(libre !== null && libre >= 8, `${ruta} a ${width} px`, libre === null ? 'no sale la barra' : `${libre} px libres`);
      await p.close();
    }
  }
  await b.close();
  if (fallos > 0) process.exit(1);
})();
