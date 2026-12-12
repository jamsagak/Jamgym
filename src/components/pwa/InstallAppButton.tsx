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
      <p className="flex items-center gap-2 text-sm text-muted">
        <Check className="size-4 text-success" /> Ya estás usando la app instalada.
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
      <p className="text-sm text-ink-2">
        En Safari toca <Share className="inline size-4 align-text-bottom text-info" aria-label="Compartir" /> y
        luego <span className="font-medium">«Agregar a pantalla de inicio»</span>.
      </p>
    );
  }

  return (
    <p className="text-sm text-muted">
      Abre el menú del navegador (⋮) y elige <span className="font-medium text-ink">«Instalar app»</span> o{" "}
      <span className="font-medium text-ink">«Agregar a pantalla de inicio»</span>.
    </p>
  );
}
