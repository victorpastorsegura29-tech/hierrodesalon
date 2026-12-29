/* eslint-disable @typescript-eslint/no-require-imports */
// Prueba de la agenda en un navegador de verdad (Playwright).
// Uso: node tests/navegador/probar-agenda.cjs --url http://localhost:3000 [--movil] [--capturas /carpeta]
const { chromium, devices } = require("playwright");

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const index = args.indexOf(name);
  return index === -1 ? fallback : args[index + 1];
};
const base = arg("--url", "http://localhost:3000");
const mobile = args.includes("--movil");
const shots = arg("--capturas", null);
const dark = args.includes("--oscuro");

let failures = 0;
const check = (ok, text) => {
  console.log(`${ok ? "✓" : "✗"} ${text}`);
  if (!ok) failures++;
};

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    ...(mobile ? devices["iPhone 13"] : { viewport: { width: 1280, height: 900 }, deviceScaleFactor: shots ? 2 : 1 }),
    colorScheme: dark ? "dark" : "light",
    acceptDownloads: true,
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  const shot = async (name) => shots && page.screenshot({ path: `${shots}/${mobile ? "movil" : "escritorio"}-${name}.png`, fullPage: !mobile });
  const noOverflow = async (where) => {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(overflow <= 0, `sin desbordes horizontales (${where})`);
  };

  await page.goto(`${base}/agenda`, { waitUntil: "networkidle" });
  await page.evaluate(() => localStorage.removeItem("instalacalc:agenda:v1"));
  await page.reload({ waitUntil: "networkidle" });
  check(await page.getByText("Tu agenda está vacía").isVisible(), "agenda vacía con invitación a empezar");
  await shot("0-vacia");

  // Ejemplo
  await page.getByRole("button", { name: "Ver un ejemplo" }).click();
  check(await page.getByRole("heading", { name: /Vencido/ }).isVisible(), "el ejemplo tiene algo vencido");
  check(await page.getByText("Inspección periódica vencida").first().isVisible(), "zonas comunes de más de 100 kW: inspección de 10 años vencida");
  check(await page.getByText("Vence la inspección periódica").first().isVisible(), "bar de pública concurrencia: inspección de 5 años en 2 meses");
  check(await page.getByText("Fin del plazo para corregir defectos").isVisible(), "garaje condicionado: plazo de 6 meses");
  check(await page.getByText("Falta la potencia para saber si necesita inspección.").isVisible(), "piscina sin potencia: ficha incompleta");
  const wa = await page.getByRole("link", { name: "Ofrecer por WhatsApp" }).first().getAttribute("href");
  check(wa?.startsWith("https://wa.me/34600000") && wa.includes("ITC-BT-05"), "enlace de WhatsApp con el texto de la oferta");
  await noOverflow("próximo");
  await shot("1-proximo");

  // Marcar una cita como hecha
  const before = await page.getByRole("button", { name: "Hecha" }).count();
  await page.getByRole("button", { name: "Hecha" }).first().click();
  check((await page.getByRole("button", { name: "Hecha" }).count()) === before - 1, "marcar una cita como hecha la quita de la lista");

  // Calendario
  await page.getByRole("tab", { name: /Calendario/ }).click();
  check(await page.getByRole("region", { name: "Calendario" }).isVisible(), "calendario del mes");
  await noOverflow("calendario");
  await shot("2-calendario");

  // Clientes y ficha
  await page.getByRole("tab", { name: /Clientes/ }).click();
  await page.getByPlaceholder("Nombre, teléfono o dirección").fill("sol");
  check((await page.locator("#panel-clientes li").count()) === 1, "el buscador encuentra por dirección");
  await page.getByRole("button", { name: /Comunidad Calle del Sol/ }).click();
  const dialog = page.getByRole("dialog");
  check(await dialog.getByText(/Cada 10 años: zonas comunes/).isVisible(), "la ficha explica el motivo de cada plazo");
  check(await dialog.getByText(/Corregir defectos antes del/).isVisible(), "la ficha muestra el plazo para corregir");
  await noOverflow("ficha");
  await shot("3-ficha");

  // Anotar una inspección favorable en el garaje: desaparece el plazo de corrección
  await dialog.getByRole("button", { name: "Anotar inspección" }).first().click();
  await page.getByRole("dialog", { name: "Anotar inspección" }).getByRole("button", { name: "Guardar" }).click();
  await page.waitForTimeout(200);
  check(!(await page.getByRole("dialog").getByText(/Corregir defectos antes del/).isVisible()), "una inspección favorable nueva quita el plazo de corrección");
  await page.keyboard.press("Escape");

  // Cliente nuevo de principio a fin
  await page.getByPlaceholder("Nombre, teléfono o dirección").fill("");
  await page.getByRole("button", { name: "Nuevo cliente" }).click();
  await page.getByLabel("Nombre o empresa").fill("Piscinas Pérez");
  await page.getByLabel("Teléfono").fill("611222333");
  await page.getByRole("button", { name: "Guardar" }).click();
  const detail = page.getByRole("dialog", { name: "Piscinas Pérez" });
  check(await detail.isVisible(), "al crear el cliente se abre su ficha");
  await detail.getByRole("button", { name: "Añadir" }).click();
  const form = page.getByRole("dialog", { name: "Nueva instalación" });
  await form.getByLabel("Dirección o nombre").fill("Urbanización El Pinar, piscina");
  await form.getByLabel("Tipo de instalación").selectOption("piscina");
  await form.getByLabel("Potencia instalada (kW)").fill("12,5");
  check(await form.getByText(/Piscinas de más de 10 kW/).isVisible(), "el formulario dice al momento si necesita inspección");
  await form.getByLabel("Fecha del certificado").fill("2021-05-20");
  await shot("4-instalacion");
  await form.getByRole("button", { name: "Guardar" }).click();
  check(await detail.getByText("Próxima inspección: 20 de mayo de 2026").isVisible(), "piscina de 12,5 kW certificada en 2021: inspección en mayo de 2026");
  await detail.getByRole("button", { name: "Nueva" }).click();
  const appt = page.getByRole("dialog", { name: "Nueva cita" });
  await appt.getByLabel("Qué hay que hacer").fill("Revisar cuadro de la depuradora");
  await appt.getByLabel("Hora").fill("10:00");
  await appt.getByRole("button", { name: "Guardar" }).click();
  check(await detail.getByText("Revisar cuadro de la depuradora").isVisible(), "la cita aparece en la ficha del cliente");
  await page.keyboard.press("Escape");

  // Guardado: recargar y seguir teniendo los datos
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("tab", { name: /Clientes/ }).click();
  check(await page.getByRole("button", { name: /Piscinas Pérez/ }).isVisible(), "los datos siguen ahí al recargar");

  // Descargas
  const [ics] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Pasar al calendario del móvil" }).click()]);
  const icsText = require("fs").readFileSync(await ics.path(), "utf8");
  check(icsText.includes("BEGIN:VCALENDAR") && icsText.includes("Revisar cuadro de la depuradora"), "el .ics lleva las citas");
  const [backup] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Descargar copia" }).click()]);
  const backupPath = await backup.path();
  await page.evaluate(() => localStorage.removeItem("instalacalc:agenda:v1"));
  await page.reload({ waitUntil: "networkidle" });
  await page.locator('input[type="file"]').setInputFiles({ name: "copia.json", mimeType: "application/json", buffer: require("fs").readFileSync(backupPath) });
  await page.getByRole("tab", { name: /Clientes/ }).click();
  check(await page.getByRole("button", { name: /Piscinas Pérez/ }).isVisible(), "la copia de seguridad se vuelve a cargar");

  check(errors.length === 0, `sin errores en la consola${errors.length ? `: ${errors.join(" | ")}` : ""}`);
  await browser.close();
  console.log(failures ? `\n${failures} fallos` : "\nTodo bien");
  process.exit(failures ? 1 : 0);
})();
