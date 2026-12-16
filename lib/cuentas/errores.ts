// Traduce los errores de Supabase a mensajes claros en español.

const MESSAGES: Array<[RegExp, string]> = [
  [/invalid login credentials/i, "El correo o la contraseña no son correctos."],
  [/email not confirmed/i, "Aún no has confirmado tu correo. Busca el mensaje que te enviamos (mira también en spam)."],
  [/user already registered|already been registered/i, "Ya hay una cuenta con ese correo. Prueba a entrar o a recuperar la contraseña."],
  [/password should be at least|weak password|password is too weak/i, "La contraseña es demasiado débil. Usa al menos 8 caracteres, mezclando letras y números."],
  [/same.*password|different from the old password/i, "La contraseña nueva tiene que ser distinta de la anterior."],
  [/rate limit|too many requests|security purposes/i, "Demasiados intentos seguidos. Espera unos minutos y vuelve a probar."],
  [/unable to validate email|invalid.*email|email address .* is invalid/i, "Ese correo no parece válido. Revísalo."],
  [/failed to fetch|network|load failed/i, "Sin conexión. Prueba otra vez cuando tengas cobertura."],
  [/session.*(missing|expired)|jwt expired|refresh token/i, "Tu sesión ha caducado. Vuelve a entrar."],
];

export function authErrorMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  for (const [pattern, message] of MESSAGES) {
    if (pattern.test(text)) return message;
  }
  return "Algo ha fallado. Prueba otra vez en un rato.";
}
