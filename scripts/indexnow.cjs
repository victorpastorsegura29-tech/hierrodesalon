/* eslint-disable @typescript-eslint/no-require-imports */
// Avisa a Bing y a los demás buscadores de IndexNow (no a Google) de las páginas
// publicadas, para que pasen antes a leerlas. Se lanza a mano después de publicar
// en instalacalc.es algo que cambie los textos:
//
//   node scripts/indexnow.cjs                    todas las del sitemap
//   node scripts/indexnow.cjs /guias /planos     solo esas
//
// La clave es pública a propósito: IndexNow comprueba que public/<clave>.txt está
// en la web, y así sabe que el aviso viene de quien la publica.

const fs = require("node:fs");
const path = require("node:path");

const SITE = "https://instalacalc.es";
const keyFile = fs.readdirSync(path.resolve(__dirname, "../public")).find((name) => /^[0-9a-f]{32}\.txt$/.test(name));

(async () => {
  if (!keyFile) throw new Error("Falta public/<clave>.txt");
  const key = keyFile.replace(/\.txt$/, "");
  const published = await fetch(`${SITE}/${keyFile}`);
  if (!published.ok || (await published.text()).trim() !== key) throw new Error("La clave todavía no está publicada en la web.");

  const sitemap = await (await fetch(`${SITE}/sitemap.xml`)).text();
  const all = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  const wanted = process.argv.slice(2).map((route) => (route === "/" ? SITE : `${SITE}${route}`));
  const unknown = wanted.filter((url) => !all.includes(url));
  if (unknown.length > 0) throw new Error(`No están en el sitemap: ${unknown.join(", ")}`);
  const urlList = wanted.length > 0 ? wanted : all;
  if (urlList.length === 0) throw new Error("El sitemap no tiene páginas.");

  const response = await fetch("https://api.indexnow.org/indexnow", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ host: new URL(SITE).host, key, keyLocation: `${SITE}/${keyFile}`, urlList }),
  });
  if (!response.ok) throw new Error(`IndexNow responde ${response.status}: ${await response.text()}`);
  console.log(`Avisadas ${urlList.length} páginas (respuesta ${response.status}).`);
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
