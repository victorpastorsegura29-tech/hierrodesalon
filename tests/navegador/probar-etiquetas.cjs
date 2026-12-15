/* eslint-disable @typescript-eslint/no-require-imports -- script de Node suelto, en CommonJS */
// Prueba en navegador de las etiquetas del cuadro (escritorio, impresión y móvil).
// Uso: node tests/navegador/probar-etiquetas.cjs --url http://localhost:3000 [--salida /carpeta]
// Deja capturas y el PDF impreso en la carpeta de salida (por defecto /tmp/etiquetas).
const { chromium } = require('playwright');
const fs = require('fs');
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : fallback; };
const out = arg('--salida', '/tmp/etiquetas');
fs.mkdirSync(out, { recursive: true });
(async () => {
  const b = await chromium.launch();
  const base = arg('--url', 'http://localhost:3000');
  const errors = [];
  // Escritorio, desde E5
  const p = await b.newPage({ viewport: { width: 1366, height: 900 } });
  p.on('pageerror', e => errors.push('pageerror ' + e.message));
  p.on('console', m => { if (m.type() === 'error') errors.push('console ' + m.text()); });
  await p.goto(base + '/electricidad/circuitos-vivienda');
  await p.getByRole('textbox', { name: 'Puntos de luz' }).fill('34');
  await p.getByRole('checkbox', { name: /Aire acondicionado/ }).check({force:true});
  await p.getByText('Hacer las etiquetas del cuadro').click();
  await p.waitForURL(/etiquetas-cuadro/);
  await p.waitForSelector('[data-testid=vista-previa]');
  console.log('URL', p.url());
  const heads = await p.$$eval('[data-testid=vista-previa] [data-label]', els => els.map(e => e.dataset.label + ':' + Math.round(e.getBoundingClientRect().width*100)/100));
  console.log('labels', heads.join(' '));
  await p.locator('input[placeholder="Texto de la etiqueta"]').first().fill('Salón y dormitorios');
  await p.getByRole('textbox', { name: 'Nombre o marca comercial' }).fill('Electricidad García');
  await p.screenshot({ path: out + '/escritorio.png', fullPage: true });
  await p.emulateMedia({ media: 'print' });
  await p.screenshot({ path: out + '/impresion.png', fullPage: true });
  await p.pdf({ path: out + '/etiquetas.pdf', preferCSSPageSize: true, printBackground: true });
  await p.emulateMedia({ media: 'screen' });
  // Móvil
  const m = await b.newPage({ viewport: { width: 375, height: 800 }, deviceScaleFactor: 1 });
  m.on('pageerror', e => errors.push('m pageerror ' + e.message));
  await m.goto(base + '/electricidad/etiquetas-cuadro');
  await m.waitForSelector('[data-testid=vista-previa]');
  const sw = await m.evaluate(() => document.documentElement.scrollWidth);
  console.log('scrollWidth movil', sw);
  await m.screenshot({ path: out + '/movil.png', fullPage: true });
  // Oscuro
  await p.evaluate(() => document.documentElement.dataset.theme = 'dark');
  await p.screenshot({ path: out + '/oscuro.png', fullPage: false });
  console.log('errores', errors);
  if (errors.length || sw > 375) process.exitCode = 1;
  await b.close();
})();
