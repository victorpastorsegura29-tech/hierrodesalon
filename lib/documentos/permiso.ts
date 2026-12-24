// Descargar la memoria de una obra cuando los planes tienen límites: cuánto le
// cuesta a quien está dentro (`downloadCost`, que solo mira) y pedir el permiso
// que gasta el documento (`claimDocument`). Lo usan Memorias y el ZIP de la obra.

import { FREE_MONTHLY_DOCUMENTS } from "@/config/planes";
import { refreshAccount } from "@/lib/cuentas/cuenta";
import type { AccountInfo } from "@/lib/nube/api";
import { limitsActive, loadFreeDocumentsUsed, requestDocument, sha256Hex, type LimitResult } from "@/lib/cuentas/limites";
import { storedUser } from "@/lib/cuentas/sesion-local";
import { refreshProjects } from "@/lib/proyectos/almacen";
import { needsConfirmation, rememberDownload, wasDownloaded, type DocumentBalance } from "./descargas";
import { dossierIdentity, isExampleDossier } from "./huella";
import type { Dossier } from "./tipos";

export type DownloadCost =
  /** No gasta nada: Pro, un ejemplo o una obra ya descargada. `credits`: se hizo gratis y se puede pasar a su logo con uno de esos documentos sueltos. */
  | { kind: "libre"; credits?: number }
  | { kind: "invitado" }
  /** No le quedan documentos de ninguna clase. */
  | { kind: "agotado" }
  | ({ kind: "gasta" } & DocumentBalance);

export async function downloadCost(dossier: Dossier, account: AccountInfo | null): Promise<DownloadCost> {
  if (!limitsActive() || isExampleDossier(dossier)) return { kind: "libre" };
  const user = storedUser();
  if (user === null) return { kind: "invitado" };
  try {
    const key = await sha256Hex(dossierIdentity(dossier));
    const paid = account?.paidKeys.includes(key) ?? false;
    const known = paid || wasDownloaded(window.localStorage, user.id, key);
    if (!needsConfirmation({ limitsOn: true, example: false, signedIn: true, pro: account?.pro ?? false, known })) {
      return account && !account.pro && !paid && account.credits > 0 ? { kind: "libre", credits: account.credits } : { kind: "libre" };
    }
    const used = await loadFreeDocumentsUsed();
    const freeLeft = used === null ? null : Math.max(0, FREE_MONTHLY_DOCUMENTS - used);
    const credits = account ? account.credits : null;
    return freeLeft === 0 && credits === 0 ? { kind: "agotado" } : { kind: "gasta", freeLeft, credits };
  } catch {
    // Si no se puede comprobar, se dice que gasta: mejor un aviso de más que un documento gastado sin querer
    return { kind: "gasta", freeLeft: null, credits: null };
  }
}

export type DocumentClaim =
  | {
      ok: true;
      /** Sale con el logo del instalador y sin «Hecho con InstalaCalc». */
      own: boolean;
      allowance: Extract<LimitResult, { ok: true }>;
    }
  | { ok: false; reason: Extract<LimitResult, { ok: false }>["reason"] };

/**
 * Pide permiso para descargar el expediente: uno nuevo gasta un documento del
 * plan; volver a descargarlo, no. `ownBranding`: el plan ya incluye el logo.
 * `credit`: gastar un documento suelto, para que salga con el logo.
 */
export async function claimDocument(dossier: Dossier, ownBranding: boolean, credit = false): Promise<DocumentClaim> {
  const key = await sha256Hex(dossierIdentity(dossier));
  const allowance = await requestDocument(key, { credit });
  if (!allowance.ok) return allowance;
  const user = storedUser();
  // Lo dado sin conexión no está apuntado en la cuenta: si algún día deja Pro, se le preguntará antes de gastar
  if (user && !allowance.unrecorded) rememberDownload(window.localStorage, user.id, key);
  // Lo pagado cambia lo que enseña la cuenta (documentos que quedan,
  // expedientes con logo) y si su proyecto queda «pagado» (sus actas,
  // partes y presupuestos ya se pueden guardar en la cuenta)
  void refreshAccount();
  void refreshProjects();
  // Un expediente nuevo sale con tu marca si se paga con el plan o con un
  // documento suelto. Uno que ya se descargó en Gratis y se vuelve a
  // descargar siendo Pro también: Pro incluye siempre tu logo.
  return { ok: true, own: allowance.source === "plan" || allowance.source === "pack" || (allowance.again === true && ownBranding), allowance };
}
