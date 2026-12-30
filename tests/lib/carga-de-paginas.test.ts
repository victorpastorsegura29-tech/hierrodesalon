import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// Las librerías grandes se descargan al usarlas, no al entrar en la página.
// Basta una importación normal de más, a varios archivos de distancia, para que
// vuelvan a la entrada (pasó con pdf-lib en Presupuestos, dic-2026).

const ROOT = process.cwd();
const HEAVY = ["pdf-lib", "pdfjs-dist", "three"];

function resolveImport(from: string, specifier: string): string | null {
  const base = specifier.startsWith("@/") ? join(ROOT, specifier.slice(2)) : specifier.startsWith(".") ? resolve(dirname(from), specifier) : null;
  if (base === null) return null;
  return ["", ".ts", ".tsx", "/index.ts", "/index.tsx"].map((end) => base + end).find((path) => existsSync(path) && statSync(path).isFile()) ?? null;
}

const cache = new Map<string, string[]>();

/** Importaciones que llegan al navegador al entrar: ni las de tipos ni las `import()`. */
function staticImports(file: string): string[] {
  const known = cache.get(file);
  if (known) return known;
  const found: string[] = [];
  if (/\.tsx?$/.test(file)) {
    const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, false, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    for (const node of source.statements) {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        const clause = node.importClause;
        const named = clause?.namedBindings && ts.isNamedImports(clause.namedBindings) ? clause.namedBindings.elements : null;
        const onlyTypes = clause?.phaseModifier === ts.SyntaxKind.TypeKeyword || (clause && !clause.name && named && named.length > 0 && named.every((item) => item.isTypeOnly));
        if (!onlyTypes) found.push(node.moduleSpecifier.text);
      } else if (ts.isExportDeclaration(node) && !node.isTypeOnly && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        found.push(node.moduleSpecifier.text);
      }
    }
  }
  cache.set(file, found);
  return found;
}

/** Camino de importaciones desde la página hasta una librería grande, o null si no llega. */
function pathToHeavy(start: string): string | null {
  const queue: string[][] = [[start]];
  const seen = new Set([start]);
  for (let path = queue.shift(); path; path = queue.shift()) {
    const file = path[path.length - 1];
    for (const specifier of staticImports(file)) {
      if (HEAVY.some((name) => specifier === name || specifier.startsWith(`${name}/`))) return [...path.map((item) => relative(ROOT, item)), specifier].join(" > ");
      const target = resolveImport(file, specifier);
      if (target && !seen.has(target)) {
        seen.add(target);
        queue.push([...path, target]);
      }
    }
  }
  return null;
}

const pages = readdirSync(join(ROOT, "app"), { recursive: true, encoding: "utf8" })
  .filter((name) => /(^|\/)(page|layout|template|error|global-error)\.tsx$/.test(name))
  .map((name) => join(ROOT, "app", name));

describe("al entrar en una página no se descargan las librerías grandes", () => {
  it("encuentra las páginas", () => expect(pages.length).toBeGreaterThan(40));
  it.each(pages.map((page) => [relative(ROOT, page), page]))("%s", (_name, page) => {
    expect(pathToHeavy(page)).toBeNull();
  });
});
