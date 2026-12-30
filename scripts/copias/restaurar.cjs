/* eslint-disable @typescript-eslint/no-require-imports */
// Convierte una copia de la base (copia/AAAA-MM-DD.json) en el SQL que la
// vuelve a cargar. No se conecta a ningún sitio: solo escribe el SQL.
//
//   node scripts/copias/restaurar.cjs copia.json > restaurar.sql
//
// Pasos completos en scripts/copias/LEEME.md.

/** En este orden, aunque las claves foráneas están en pausa mientras se carga. */
const TABLES = ["profiles", "admins", "app_config", "pack_purchases", "document_uses", "plan_uses", "user_docs", "reminders", "report_checks", "withdrawals"];

/** Texto entre $...$ con una marca que no aparezca dentro. */
function quoted(value) {
  const json = JSON.stringify(value);
  let tag = "copia";
  while (json.includes(`$${tag}$`)) tag += "x";
  return `$${tag}$${json}$${tag}$`;
}

function restoreSql(backup) {
  if (!backup || backup.formato !== 1 || backup.completa !== true) throw new Error("No es una copia completa de InstalaCalc (formato 1).");
  const unknown = Object.keys(backup.tablas).filter((table) => !TABLES.includes(table));
  if (unknown.length > 0) throw new Error(`La copia trae tablas que este programa no conoce: ${unknown.join(", ")}.`);

  const out = [
    `-- Copia del ${backup.hecha}. Se carga entera o no se carga nada.`,
    "begin;",
    "-- Sin disparadores ni claves foráneas mientras se carga (el alta de un usuario crea su perfil, y ya viene en la copia).",
    "set local session_replication_role = replica;",
    `insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data, confirmation_token, recovery_token, email_change, email_change_token_new)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email, '', u.email_confirmed_at, u.created_at, now(), u.raw_app_meta_data, u.raw_user_meta_data, '', '', '', ''
from json_to_recordset(${quoted(backup.usuarios)}::json) as u(id uuid, email text, email_confirmed_at timestamptz, created_at timestamptz, raw_app_meta_data jsonb, raw_user_meta_data jsonb)
on conflict (id) do nothing;`,
    `insert into auth.identities (id, user_id, provider, provider_id, identity_data, created_at, updated_at)
select i.id, i.user_id, i.provider, i.provider_id, i.identity_data, i.created_at, now()
from json_to_recordset(${quoted(backup.identidades)}::json) as i(id uuid, user_id uuid, provider text, provider_id text, identity_data jsonb, created_at timestamptz)
on conflict do nothing;`,
  ];
  for (const table of TABLES) {
    const rows = backup.tablas[table];
    if (!Array.isArray(rows)) throw new Error(`Falta la tabla ${table} en la copia.`);
    if (rows.length === 0) continue;
    // Solo las columnas que trae la copia: las que se dejaron fuera a propósito toman su valor por defecto
    const columns = Object.keys(rows[0]);
    if (columns.some((column) => !/^[a-z_][a-z0-9_]*$/.test(column))) throw new Error(`Columnas raras en ${table}.`);
    const list = columns.join(", ");
    out.push(`insert into public.${table} (${list})\nselect ${list} from json_populate_recordset(null::public.${table}, ${quoted(rows)}::json)\non conflict do nothing;`);
  }
  out.push("commit;", "");
  return out.join("\n\n");
}

module.exports = { restoreSql, TABLES };

if (require.main === module) {
  const file = process.argv[2];
  if (!file) {
    console.error("Uso: node scripts/copias/restaurar.cjs copia.json > restaurar.sql");
    process.exit(1);
  }
  process.stdout.write(restoreSql(JSON.parse(require("node:fs").readFileSync(file, "utf8"))));
}
