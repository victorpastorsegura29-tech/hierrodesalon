// Prueba en navegador del circuito de la vivienda en sección de cable (E2) y
// caída de tensión (E1): llega desde «Circuitos de vivienda», al elegirlo a
// mano pone su automático (la ITC-BT-25 calcula la caída con él) y se conserva
// al volver a abrir el cálculo desde el historial.
// Uso: node tests/navegador/probar-circuito.cjs --url http://localhost:3000
const { chromium } = require('playwright');
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : fallback; };
const base = arg('--url', 'http://localhost:3000');

const fallos = [];
let total = 0;
function comprueba(real, esperado, que) {
  total += 1;
  const ok = real === esperado;
  console.log(ok ? '  ✓' : '  ✕', que, ok ? '' : `(sale ${real}, se esperaba ${esperado})`);
  if (!ok) fallos.push(que);
}
const circuito = (p) => p.getByRole('combobox', { name: 'Circuito de la vivienda' });
const automatico = (p) => p.getByRole('combobox', { name: 'Automático del circuito' });
const longitud = (p) => p.getByRole('textbox', { name: 'Longitud' });
const seccion = async (p) => {
  await p.waitForTimeout(300);
  return p.evaluate(() => /Sección del cable: ([\d,]+) mm²/.exec(document.body.textContent)?.[1]);
};

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 360, height: 740 } });
  p.on('pageerror', (e) => fallos.push(`error en la página: ${e.message}`));

  console.log('Desde «Circuitos de vivienda»');
  await p.goto(base + '/electricidad/circuitos-vivienda');
  const enlace = await p.locator('a[href*="seccion-de-cable?"][href*="C4"]').first().getAttribute('href');
  await p.goto(base + enlace, { waitUntil: 'networkidle' });
  await p.waitForTimeout(1500); // con `next dev` la página tarda en responder a las teclas
  // Tecla a tecla: el primer resultado que sale al abrir no se apunta en el historial
  await longitud(p).pressSequentially('10', { delay: 80 });
  comprueba(await seccion(p), '4', 'C4 a 10 m: 4 mm²');

  console.log('Desde el historial');
  await p.waitForFunction(() => /circ=C4/.test(localStorage.getItem('instalacalc:historial:v1') || ''), null, { timeout: 8000 }).catch(() => {});
  const guardado = await p.evaluate(() => /[^"]*circ=C4[^"]*/.exec(localStorage.getItem('instalacalc:historial:v1') || '')?.[0] ?? null);
  comprueba(guardado !== null, true, 'el historial guarda el circuito');
  if (guardado) {
    await p.goto(base + (guardado.startsWith('/') ? guardado : `/electricidad/seccion-de-cable?${guardado.replace(/^\?/, '')}`));
    await p.waitForFunction(() => /Ya vienen puestos|Datos traídos/.test(document.body.textContent), null, { timeout: 8000 }).catch(() => {});
    comprueba(await circuito(p).inputValue(), 'C4', 'al volver a abrirlo sigue siendo el C4');
    comprueba(await seccion(p), '4', 'y sale la misma sección');
  }

  console.log('Elegido a mano');
  await p.goto(base + '/electricidad/seccion-de-cable');
  await p.getByRole('textbox', { name: 'Potencia', exact: true }).fill('3000');
  // C4 con 20 A a 35 m: 4 mm² → 2 · 35 · 20 / (48 · 4) = 7,29 V = 3,17 % ; 6 mm² → 4,86 V = 2,11 %
  await longitud(p).fill('35');
  await circuito(p).selectOption('C4');
  comprueba(await automatico(p).inputValue(), '20', 'C4 pone 20 A');
  comprueba(await seccion(p), '6', 'C4, 3.000 W, 35 m: 6 mm²');
  await circuito(p).selectOption('C3');
  comprueba(await automatico(p).inputValue(), '25', 'al pasar a C3 pone 25 A');
  await automatico(p).selectOption('16');
  comprueba(await automatico(p).inputValue(), '16', 'el automático se puede cambiar después');

  await p.goto(base + '/electricidad/caida-de-tension');
  await circuito(p).selectOption('C3');
  comprueba(await automatico(p).inputValue(), '25', 'en caída de tensión, C3 pone 25 A');

  console.log('El ejemplo es un C2; con los datos de uno, no se supone');
  const dicho = async () => { await p.waitForTimeout(300); return p.evaluate(() => /(?:Sección del cable|Caída de tensión): [\d,]+ (?:mm²|%)\. (.{0,40})/.exec(document.body.textContent)?.[1] ?? ''); };
  for (const [ruta, sinTocar] of [['/electricidad/seccion-de-cable', 'Cumple'], ['/electricidad/caida-de-tension', 'Al límite']]) {
    await p.goto(base + ruta, { waitUntil: 'networkidle' });
    comprueba(await circuito(p).inputValue(), 'C2', `${ruta}: el ejemplo es un C2`);
    comprueba((await dicho()).startsWith(sinTocar) && !(await dicho()).includes('falta'), true, `${ruta}: el ejemplo dice «${sinTocar}»`);
    await longitud(p).fill('10');
    comprueba(await circuito(p).inputValue(), '', `${ruta}: al cambiar la longitud, «Sin indicar»`);
    comprueba(await automatico(p).inputValue(), 'auto', `${ruta}: y el automático, el que toca`);
    comprueba((await dicho()).startsWith('Cumple, falta un dato'), true, `${ruta}: y dice que falta un dato`);
    await longitud(p).fill('25');
    comprueba(await circuito(p).inputValue(), '', `${ruta}: al volver a 25 m no vuelve solo al C2`);
    await circuito(p).selectOption('C5');
    await longitud(p).fill('12');
    comprueba(await circuito(p).inputValue(), 'C5', `${ruta}: el que se elige a mano se queda`);
    await p.goto(base + ruta, { waitUntil: 'networkidle' });
    await p.getByRole('button', { name: 'Usar mis datos' }).click();
    comprueba(await circuito(p).inputValue(), '', `${ruta}: «Usar mis datos» lo deja sin indicar`);
    // Cambiar la unidad ya se guarda en el historial: el C2 supuesto no puede ir ahí
    await p.goto(base + ruta, { waitUntil: 'networkidle' });
    await p.getByRole('radio', { name: 'kW' }).click();
    comprueba(await circuito(p).inputValue(), '', `${ruta}: al pasar a kW, «Sin indicar»`);
  }
  await p.goto(base + '/electricidad/caida-de-tension', { waitUntil: 'networkidle' });
  await p.getByText('Metros máx.', { exact: true }).click();
  comprueba(await circuito(p).inputValue(), '', 'al pasar a «Metros máx.», «Sin indicar»');

  console.log('Automático mayor que el del circuito');
  for (const [ruta, mal] of [['/electricidad/seccion-de-cable', /No cumple/], ['/electricidad/caida-de-tension', /límite 3 %[^·]* · No cumple/i]]) {
    await p.goto(base + ruta, { waitUntil: 'networkidle' });
    await p.evaluate(() => { navigator.clipboard.writeText = async (text) => { window.copiado = text; }; });
    await longitud(p).fill('10');
    await circuito(p).selectOption('C2');
    await automatico(p).selectOption('25');
    comprueba((await dicho()).startsWith('No cumple'), true, `${ruta}: C2 con 25 A, «No cumple»`);
    await p.locator('[data-result-bar] button').first().click();
    await p.getByRole('button', { name: 'Copiar' }).click();
    const copiado = await p.evaluate(() => window.copiado);
    comprueba(mal.test(copiado) && copiado.includes('Automático máximo (ITC-BT-25): 16 A'), true, `${ruta}: al copiar va el motivo`);
    if (ruta.includes('caida')) comprueba(/No cumple \(límite/.test(copiado), false, `${ruta}: y no culpa a la caída`);
    await p.getByRole('button', { name: 'Usar 16 A' }).click();
    comprueba((await dicho()).startsWith('Cumple'), true, `${ruta}: «Usar 16 A» lo arregla`);
  }

  await b.close();
  console.log(`\n${total - fallos.length}/${total} comprobaciones bien`);
  if (fallos.length > 0) { console.error(fallos.join('\n')); process.exit(1); }
})();
