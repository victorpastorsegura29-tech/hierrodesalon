"use client";

import { useSyncExternalStore } from "react";
import { accountSnapshot, serverAccountSnapshot, subscribeAccount, type AccountSnapshot } from "@/lib/cuentas/cuenta";

/** Quién ha entrado y qué permite su plan. En el primer pintado es «invitado»; se actualiza al momento. */
export function useAccount(): AccountSnapshot {
  return useSyncExternalStore(subscribeAccount, accountSnapshot, serverAccountSnapshot);
}
