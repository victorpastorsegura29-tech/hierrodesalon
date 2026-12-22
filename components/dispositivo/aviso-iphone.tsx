"use client";

// Aviso para iPhone y iPad: Safari borra lo guardado por las webs que no se
// abren en 7 días de uso del navegador, salvo si se usan desde la pantalla de
// inicio (MDN, «Storage quotas and eviction criteria»). Solo sale si hay algo
// guardado, fuera de la app de la pantalla de inicio, y se puede quitar un mes.

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { Notice } from "@/components/calculadora/notice";
import { hasWork } from "@/lib/dispositivo/copia";
import { isAppleMobile, isStandalone } from "@/lib/dispositivo/persistir";
import { cn } from "@/lib/utils";
import { useDeviceWork } from "./use-device-work";

const HIDDEN_UNTIL_KEY = "instalacalc:aviso-iphone:v1";
const HIDE_FOR_MS = 30 * 24 * 60 * 60 * 1000;

const noChanges = () => () => {};
const onServer = () => false;

function atRisk(): boolean {
  return isAppleMobile(navigator.userAgent, navigator.maxTouchPoints) && !isStandalone();
}

function hiddenNow(): boolean {
  try {
    return Number(window.localStorage.getItem(HIDDEN_UNTIL_KEY)) > Date.now();
  } catch {
    return false;
  }
}

interface IphoneStorageNoticeProps {
  /** Sale aunque se haya quitado (en la página de la copia). */
  always?: boolean;
  className?: string;
}

export function IphoneStorageNotice({ always = false, className }: IphoneStorageNoticeProps) {
  const work = useDeviceWork();
  const risky = useSyncExternalStore(noChanges, atRisk, onServer);
  const hiddenBefore = useSyncExternalStore(noChanges, hiddenNow, onServer);
  const [closed, setClosed] = useState(false);

  if (!risky || !work || !hasWork(work)) return null;
  if (!always && (hiddenBefore || closed)) return null;

  const close = () => {
    setClosed(true);
    try {
      window.localStorage.setItem(HIDDEN_UNTIL_KEY, String(Date.now() + HIDE_FOR_MS));
    } catch {
      // Sin almacenamiento: se quita solo ahora
    }
  };

  return (
    <div className={cn("relative", className)}>
      <Notice tone="warn" title="En el iPhone, lo guardado aquí se puede borrar solo" className={always ? undefined : "pr-12"}>
        <p>
          Si pasas 7 días usando Safari sin abrir InstalaCalc, Safari puede borrar lo que guardas en este dispositivo. Para que no pase,{" "}
          <Link href="/instalar" className="font-semibold underline underline-offset-4">
            añádela a la pantalla de inicio
          </Link>{" "}
          y{" "}
          <Link href="/copia" className="font-semibold underline underline-offset-4">
            descarga de vez en cuando una copia de todo
          </Link>
          .
        </p>
      </Notice>
      {always ? null : (
        <button
          type="button"
          onClick={close}
          aria-label="Quitar el aviso durante un mes"
          title="Quitar el aviso durante un mes"
          className="absolute top-1 right-1 inline-flex size-11 items-center justify-center rounded-control text-warn-text hover:bg-warn-soft"
        >
          <X aria-hidden className="size-5" />
        </button>
      )}
    </div>
  );
}
