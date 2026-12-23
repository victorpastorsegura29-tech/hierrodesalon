// Guardar y volver a abrir un cálculo con sus mismos datos (las calculadoras que
// no trabajan con una línea, como la puesta a tierra o las de ICT). Los campos
// van en la dirección con una marca propia, para no confundirlos con los datos
// que manda otra calculadora.
//
// Ejemplo: /electricidad/puesta-a-tierra?guardado=1&terreno=siliceousSand&picas=4

const MARK = "guardado";
const MAX_LENGTH = 40;
/** Números, decimales con coma, identificadores y espacios. Nada más se acepta al leer. */
const SAFE_VALUE = /^[\p{L}\d.,_ -]*$/u;

/** Parte de la dirección (sin "?") con los campos tal como están escritos. Los vacíos no se guardan. */
export function savedFieldsQuery(fields: Record<string, string>): string {
  const params = new URLSearchParams({ [MARK]: "1" });
  for (const [key, value] of Object.entries(fields)) {
    if (value !== "" && value.length <= MAX_LENGTH && SAFE_VALUE.test(value)) params.set(key, value);
  }
  return params.toString();
}

/** Lee esos campos. `undefined` si la dirección no viene de un cálculo guardado. */
export function readSavedFields(params: URLSearchParams): Record<string, string | undefined> | undefined {
  if (params.get(MARK) !== "1") return undefined;
  const fields: Record<string, string | undefined> = {};
  for (const [key, value] of params) {
    if (key !== MARK && value.length <= MAX_LENGTH && SAFE_VALUE.test(value)) fields[key] = value;
  }
  return fields;
}

/** El valor guardado si es una de las opciones; si no, el de partida. */
export function savedOption<T extends string>(value: string | undefined, options: ReadonlyArray<T>, fallback: T): T {
  return options.find((option) => option === value) ?? fallback;
}
