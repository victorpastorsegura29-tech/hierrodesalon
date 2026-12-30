// Prueba en navegador del desplegable «Tipo de carga» junto al cos φ, en caída
// de tensión (E1) y en potencia e intensidad (E3): rellena el cos φ, deja
// escribirlo a mano, avisa del 1,8 de la ITC-BT-44 y del 125 % de la ITC-BT-47.
// Uso: node tests/navegador/probar-tipo-de-carga.cjs --url http://localhost:3000 [--salida /carpeta]
// Deja capturas en la carpeta de salida (por defecto /tmp/tipo-de-carga).
const { chromium } = require('playwright');
const fs = require('fs');
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : fallback; };
const out = arg('--salida', '/tmp/tipo-de-carga');
const base = arg('--url', 'http://localhost:3000');
fs.mkdirSync(out, { recursive: true });

const fallos = [];
let comprobaciones = 0;
let bien = 0;
function comprueba(ok, que) {
  comprobaciones += 1;
  if (ok) { bien += 1; console.log('  ✓', que); }
  else { console.log('  ✕', que); fallos.push(que); }
}

const tipo = (p) => p.getByRole('combobox', { name: 'Tipo de carga' });
const cos = (p) => p.getByRole('textbox', { name: 'Factor de potencia (cos φ)' });
// Texto bajo el desplegable (lo enlaza aria-describedby)
const pista = (p) => tipo(p).evaluate((el) => document.getElementById(el.getAttribute('aria-describedby')).textContent);
const aviso = (p, texto) => p.getByRole('note').filter({ hasText: texto });
// Otras cifras del resultado: [[etiqueta, valor], ...]
const cifras = (p) => p.$$eval('dl > div', (filas) => filas.map((f) => [f.querySelector('dt').textContent.trim(), f.querySelector('dd').textContent.trim()]));
const cifra = async (p, etiqueta) => (await cifras(p)).find(([l]) => l.startsWith(etiqueta))?.[1] ?? null;
const pasos = (p) => p.evaluate(() => document.body.textContent);
const espera = (p) => p.waitForTimeout(250);
// Tema oscuro, esperando a que acaben las transiciones de color
const oscuro = async (p) => { await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await p.waitForTimeout(700); };
// Opción de un selector de pastillas: se toca su etiqueta, como haría una persona
const opcion = (p, nombre) => p.locator('label', { has: p.getByRole('radio', { name: nombre }) }).click();

function vigila(p, nombre) {
  p.on('pageerror', (e) => fallos.push(`${nombre}: error en la página: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error') fallos.push(`${nombre}: consola: ${m.text()}`); });
}

async function caidaDeTension(b) {
  console.log('E1 · Caída de tensión (escritorio)');
  const p = await b.newPage({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: 2 });
  vigila(p, 'E1');
  await p.goto(base + '/electricidad/caida-de-tension');
  await p.waitForSelector('text=Dato de la carga');
  // Fuera de una vivienda: dentro, la caída se calcula con el automático y el cos φ no cuenta (ITC-BT-25)
  await p.getByRole('combobox', { name: 'Tramo de la instalación' }).selectOption('otherPower');
  comprueba((await tipo(p).count()) === 0, 'por potencia no sale el desplegable (la caída no usa el cos φ)');

  await opcion(p, 'Por intensidad');
  await espera(p);
  comprueba(await tipo(p).isVisible(), 'por intensidad sale «Tipo de carga»');
  comprueba((await tipo(p).inputValue()) === '' && (await cos(p).inputValue()) === '0,9', 'al abrir: sin tipo y cos φ 0,9');
  comprueba((await pista(p)).includes('elige qué aparato es'), 'sin tipo, la pista explica para qué sirve');

  await tipo(p).selectOption('motorThreePhase');
  await espera(p);
  comprueba((await cos(p).inputValue()) === '0,85', 'motor trifásico rellena 0,85');
  comprueba((await pista(p)).includes('Valor orientativo') && (await pista(p)).includes('placa'), 'motor: «valor orientativo», mira la placa');
  comprueba((await pasos(p)).includes('16 · 0,85 /'), 'el cálculo usa 0,85');
  comprueba((await p.getByRole('note').count()) === 0, 'motor en E1: sin aviso (el 125 % es para la sección, no para la caída)');

  await cos(p).fill('0,82');
  await espera(p);
  comprueba((await tipo(p).inputValue()) === 'motorThreePhase', 'escribir el cos φ a mano no borra el tipo');
  comprueba((await pista(p)).includes('Usas tu propio cos φ') && (await pista(p)).includes('0,85'), 'la pista dice que es un valor propio y recuerda el típico');
  comprueba((await pasos(p)).includes('16 · 0,82 /'), 'el cálculo usa el valor escrito a mano');

  await tipo(p).selectOption('discharge');
  await espera(p);
  comprueba((await cos(p).inputValue()) === '0,9', 'descarga rellena 0,9');
  const nota = aviso(p, 'Lámparas de descarga');
  comprueba(await nota.isVisible(), 'descarga: sale el aviso del 1,8');
  const textoNota = await nota.textContent();
  comprueba(textoNota.includes('ITC-BT-44') && textoNota.includes('1.000 W de fluorescentes son 1.800 VA'), 'el aviso cita la ITC-BT-44 con el ejemplo de 1.000 W');
  comprueba(textoNota.includes('1.800 VA son 7,83 A a 230 V'), 'monofásica: 1.800 VA son 7,83 A a 230 V');
  await p.screenshot({ path: out + '/e1-escritorio-descarga.png', fullPage: true });

  await opcion(p, /^Trifásica/);
  await espera(p);
  comprueba((await aviso(p, 'Lámparas de descarga').textContent()).includes('1.800 VA son 2,6 A por fase a 400 V'), 'trifásica: 2,6 A por fase a 400 V');

  await opcion(p, 'Potencia máx.');
  await espera(p);
  comprueba((await tipo(p).inputValue()) === 'discharge', 'en «Potencia máx.» se mantiene el tipo elegido');
  const kw = await cifra(p, 'En kilovatios');
  const textoMax = await aviso(p, 'Lámparas de descarga').textContent();
  const lamparas = textoMax.match(/sumar como mucho ([\d.]+) W/);
  const esperado = kw ? Math.round((parseFloat(kw.replace(/\./g, '').replace(',', '.')) * 1000) / 1.8) : NaN;
  const sale = lamparas ? Number(lamparas[1].replace(/\./g, '')) : NaN;
  // «En kilovatios» va con 2 decimales: la cifra de las lámparas puede diferir unos vatios
  comprueba(Math.abs(sale - esperado) <= 6, `potencia máx.: las lámparas suman como mucho la potencia entre 1,8 (${sale} W, ${kw})`);

  await opcion(p, 'Caída');
  await opcion(p, 'Por potencia');
  await espera(p);
  comprueba((await tipo(p).count()) === 0, 'de vuelta a «por potencia» el desplegable desaparece');
  await p.close();
}

async function potencia(b) {
  console.log('E3 · Potencia, intensidad y tensión (escritorio)');
  const p = await b.newPage({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: 2 });
  vigila(p, 'E3');
  await p.goto(base + '/electricidad/potencia-intensidad-tension');
  await p.waitForSelector('text=Qué quieres calcular');
  comprueba(await tipo(p).isVisible(), 'sale «Tipo de carga»');
  comprueba((await pasos(p)).includes('I = 3.000 / (230 · 0,9)'), 'al abrir calcula con 0,9');

  await tipo(p).selectOption('discharge');
  await espera(p);
  comprueba(await aviso(p, 'Lámparas de descarga').isVisible(), 'descarga: aviso del 1,8');
  // 1,8 · 3.000 / 230 = 23,478 A
  comprueba((await cifra(p, 'Mínimo a prever, 1,8 × P (ITC-BT-44)')) === '23,48 A', 'descarga: mínimo a prever 23,48 A (1,8 · 3.000 / 230)');
  await p.screenshot({ path: out + '/e3-escritorio-descarga.png', fullPage: true });

  await tipo(p).selectOption('motorSinglePhase');
  await espera(p);
  comprueba((await cos(p).inputValue()) === '0,8', 'motor monofásico rellena 0,8');
  comprueba(await aviso(p, 'Motores').isVisible(), 'motor: aviso del 125 %');
  // I = 3.000 / (230 · 0,8) = 16,304 A; 125 % = 20,38 A
  comprueba((await pasos(p)).includes('I = 3.000 / (230 · 0,8)'), 'motor: el cálculo usa 0,8');
  comprueba((await cifra(p, 'Para la sección, 125 % (ITC-BT-47)')) === '20,38 A', 'motor: para la sección 20,38 A (125 % de 16,30 A)');
  comprueba((await cifra(p, 'Mínimo a prever')) === null, 'motor: ya no sale el mínimo de descarga');

  await oscuro(p);
  await p.screenshot({ path: out + '/e3-escritorio-motor-oscuro.png', fullPage: true });
  await p.evaluate(() => { document.documentElement.dataset.theme = 'light'; });

  // Con «Potencia» por calcular, el 1,8 no tiene potencia de lámparas de la que partir
  await opcion(p, /^Potencia/);
  await tipo(p).selectOption('discharge');
  await espera(p);
  comprueba((await cifra(p, 'Mínimo a prever')) === null, 'calculando la potencia no sale el mínimo de descarga');
  comprueba(await aviso(p, 'Lámparas de descarga').isVisible(), 'pero el aviso sigue');
  await opcion(p, /^Intensidad/);

  await tipo(p).selectOption('resistive');
  await espera(p);
  comprueba((await cos(p).inputValue()) === '1', 'termo, horno, radiador rellena 1');
  comprueba((await p.getByRole('note').count()) === 0, 'resistencias: sin avisos');
  comprueba((await cifra(p, 'Para la sección')) === null && (await cifra(p, 'Mínimo a prever')) === null, 'resistencias: sin cifras de la norma');

  await tipo(p).selectOption('');
  await espera(p);
  comprueba((await cos(p).inputValue()) === '1', 'quitar el tipo deja el número como estaba');
  comprueba((await pista(p)).includes('elige qué aparato es'), 'sin tipo vuelve la pista inicial');

  await cos(p).fill('1,2');
  await espera(p);
  comprueba((await p.getByText('El cos φ tiene que estar entre 0 y 1.').count()) === 1, 'un cos φ mayor que 1 sigue avisando');
  await p.close();
}

async function movil(b) {
  console.log('Móvil (360 y 390 px)');
  for (const width of [360, 390]) {
    const p = await b.newPage({ viewport: { width, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    vigila(p, `móvil ${width}`);
    await p.goto(base + '/electricidad/potencia-intensidad-tension');
    await p.waitForSelector('text=Qué quieres calcular');
    await tipo(p).selectOption('discharge');
    await espera(p);
    const ancho = await p.evaluate(() => document.documentElement.scrollWidth);
    comprueba(ancho <= width, `${width} px: nada se sale por la derecha (${ancho})`);
    // Cada texto del desplegable cabe cerrado, sin cortarse
    const cortados = await tipo(p).evaluate((select) => {
      const cs = getComputedStyle(select);
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const sitio = select.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      return [...select.options].filter((o) => ctx.measureText(o.text).width > sitio).map((o) => o.text);
    });
    comprueba(cortados.length === 0, `${width} px: todos los tipos caben en el desplegable cerrado ${cortados.length ? '(' + cortados.join(', ') + ')' : ''}`);
    if (width === 390) {
      // El desplegable arriba, bajo la cabecera, para que se vea también el aviso
      await tipo(p).evaluate((el) => { el.scrollIntoView({ block: 'start', behavior: 'instant' }); window.scrollBy({ top: -100, behavior: 'instant' }); });
      await espera(p);
      await p.screenshot({ path: out + '/e3-movil-descarga.png' });
      await oscuro(p);
      await p.screenshot({ path: out + '/e3-movil-descarga-oscuro.png' });
      await p.goto(base + '/electricidad/caida-de-tension');
      await p.waitForSelector('text=Dato de la carga');
      await opcion(p, 'Por intensidad');
      await tipo(p).selectOption('ledSmall');
      await espera(p);
      comprueba((await cos(p).inputValue()) === '0,5', 'bombillas LED pequeñas rellena 0,5');
      await tipo(p).evaluate((el) => { el.scrollIntoView({ block: 'start', behavior: 'instant' }); window.scrollBy({ top: -260, behavior: 'instant' }); });
      await espera(p);
      await p.screenshot({ path: out + '/e1-movil-led.png' });
    }
    await p.close();
  }
}

(async () => {
  const b = await chromium.launch();
  try {
    await caidaDeTension(b);
    await potencia(b);
    await movil(b);
  } catch (e) {
    fallos.push('se paró: ' + e.message);
  }
  await b.close();
  console.log(`\n${bien}/${comprobaciones} comprobaciones bien`);
  if (fallos.length) { console.log('FALLOS:\n - ' + fallos.join('\n - ')); process.exitCode = 1; }
})();
