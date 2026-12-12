"use client";

import { Check, Download, Share } from "lucide-react";
import { useEffect, useState } from "react";
import { installPlatform, isStandalone, promptInstall, subscribe, type InstallPlatform } from "./installStore";

/** "Instalar app" card for Perfil: always reachable, even after dismissing the banner. */
export function InstallAppButton() {
  const [platform, setPlatform] = useState<InstallPlatform>("none");
  const [standalone, setStandalone] = useState(false);

  useEffect(() => {
    const update = () => {
      setPlatform(installPlatform());
      setStandalone(isStandalone());
    };
    update();
    return subscribe(update);
  }, []);

  if (standalone) {
    return (
      <p className="flex items-center gap-2 text-sm text-zinc-400">
        <Check className="size-4 text-lime-300" /> Ya estás usando la app instalada.
      </p>
    );
  }

  if (platform === "prompt") {
    return (
      <button type="button" onClick={() => void promptInstall()} className="btn-primary">
        <Download className="size-4" /> Instalar app
      </button>
    );
  }

  if (platform === "ios") {
    return (
      <p className="text-sm text-zinc-300">
        En Safari toca <Share className="inline size-4 align-text-bottom text-sky-300" aria-label="Compartir" /> y
        luego <span className="font-medium">«Agregar a pantalla de inicio»</span>.
      </p>
    );
  }

  return (
    <p className="text-sm text-zinc-400">
      Abre el menú del navegador (⋮) y elige <span className="font-medium text-zinc-200">«Instalar app»</span> o{" "}
      <span className="font-medium text-zinc-200">«Agregar a pantalla de inicio»</span>.
    </p>
  );
}
