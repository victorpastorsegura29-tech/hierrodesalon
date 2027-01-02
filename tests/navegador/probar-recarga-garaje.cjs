// Prueba en navegador de la recarga en el garaje de un edificio: en uno ya
// construido no se aplica el 10 % de las plazas (ITC-BT-10, apdo. 5), sin
// estaciones dice cuántas caben, y la previsión de cargas suma las estaciones.
// Uso: node tests/navegador/probar-recarga-garaje.cjs --url http://localhost:3000 [--fotos carpeta]
const { chromium } = require('playwright');
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : fallback; };
const base = arg('--url', 'http://localhost:3000');
const fotos = arg('--fotos', null);

const fallos = [];
let total = 0;
function comprueba(ok, que) {
  total += 1;
  console.log(ok ? '  ✓' : '  ✕', que);
  if (!ok) fallos.push(que);
}

(async () => {
  const b = await chromium.launch();
  for (const width of [320, 360]) {
    console.log(`Ancho ${width}`);
    const p = await b.newPage({ viewport: { width, height: 740 } });
    p.on('pageerror', (e) => fallos.push(`error en la página: ${e.message}`));
    const dice = async (texto) => {
      await p.waitForTimeout(300);
      return p.evaluate((t) => document.body.textContent.includes(t), texto);
    };
    const elige = (name) => p.locator('label:has(input[type=radio])').filter({ hasText: name }).first().click();
    const campo = (name) => p.getByRole('textbox', { name });
    const sello = () => p.locator('[data-result-bar]').first().innerText();
    const cabe = () => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    const foto = async (nombre) => { if (fotos) await p.screenshot({ path: `${fotos}/${nombre}-${width}.png` }); };

    await p.goto(base + '/electricidad/recarga-vehiculo-electrico', { waitUntil: 'networkidle' });
    await elige(/Garaje de edificio/);
    comprueba(await dice('Previsión de la recarga en la LGA: 4,42 kW'), 'edificio nuevo de 40 plazas: 14.720 · 0,3 = 4,42 kW');
    await campo(/Potencia que admite la LGA/).fill('60000');
    comprueba(!/cumple/i.test(await sello()), 'LGA sin el resto del edificio: el sello no dice «Cumple»');
    await campo(/Resto del edificio/).fill('57000');
    await campo(/Estaciones a instalar/).fill('2');
    comprueba(/no cumple/i.test(await sello()), 'edificio nuevo: no cabe por el mínimo');
    comprueba(await dice('elige «Existente»'), 'y dice que en uno ya construido no se aplica');
    await elige(/Existente/);
    comprueba(await dice('Potencia total del edificio con la recarga: 59,21 kW'), 'existente: 57.000 + 2 · 3.680 · 0,3 = 59,21 kW');
    comprueba(/cumple/i.test(await sello()) && !/no cumple/i.test(await sello()), 'existente: cumple');
    await foto('existente');
    await campo(/Estaciones a instalar/).fill('0');
    comprueba(await dice('Estaciones que caben en la LGA: 2 estaciones'), 'sin estaciones: caben 2');
    await foto('caben');
    await campo(/Potencia que admite la LGA/).fill('');
    comprueba(await dice('Escribe las estaciones que se instalan'), 'sin estaciones ni LGA: dice qué falta');
    comprueba(await p.getByText('Escribe cuántas. Para saber cuántas caben').isVisible(), 'y se ve sin abrir el resultado');
    await campo(/Estaciones a instalar/).scrollIntoViewIfNeeded();
    await foto('falta');
    comprueba(await cabe(), 'la página no se desborda');

    await p.goto(base + '/electricidad/prevision-de-cargas', { waitUntil: 'networkidle' });
    await elige(/Edificio/);
    await campo(/Plazas del garaje/).fill('40');
    comprueba(await dice('Recarga de vehículos (la mínima)'), 'previsión: con las plazas dice que es la mínima');
    const estaciones = campo(/Potencia de las estaciones/);
    await estaciones.fill('36800');
    comprueba(await dice('36.800') && !(await dice('(la mínima)')), 'previsión: con 36.800 W de estaciones cuentan las estaciones');
    await estaciones.scrollIntoViewIfNeeded();
    await foto('prevision');
    comprueba(await cabe(), 'la página no se desborda');
    await p.close();
  }
  await b.close();
  console.log(`${total - fallos.length} de ${total} comprobaciones bien`);
  if (fallos.length) { console.log('Fallos:', fallos.join(' · ')); process.exit(1); }
})();
