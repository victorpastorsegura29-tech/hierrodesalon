// Conexión con Supabase (cuentas de usuario). Estos dos datos son PÚBLICOS por
// diseño: van dentro de la web y cualquiera los puede ver. Lo que protege los
// datos son las reglas de seguridad de la base (supabase/migrations/).
// La clave secreta de Supabase NUNCA va aquí ni en ningún archivo del repositorio.

export const supabaseConfig = {
  /** Dirección del proyecto «instalacalc» (región UE, París). */
  url: "https://hoshufrykvgoiocdymty.supabase.co",
  /** Clave publicable (sb_publishable_...). */
  publishableKey: "sb_publishable_sCeZhtZ150zRm7lkhRtJvQ_jcE3QJtQ",
} as const;

/** Longitud mínima de la contraseña al registrarse. */
export const MIN_PASSWORD_LENGTH = 8;
