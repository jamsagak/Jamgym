"use client";

import { Check, Download, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import { DetailsRow } from "@/components/profile/DetailsRow";
import { ListRow } from "@/components/ui/ListRow";
import { IosInstallGuide } from "./IosInstallGuide";
import { installPlatform, isStandalone, promptInstall, subscribe, type InstallPlatform } from "./installStore";

/**
 * Perfil → "App en tu teléfono" row (inside a `.list-group`): always reachable, even after
 * dismissing the banner. Installs directly when the browser allows it, otherwise unfolds
 * into the manual steps.
 */
export function InstallAppButton() {
  const [platform, setPlatform] = useState<InstallPlatform>("none");
  const [standalone, setStandalone] = useState(false);
  const [guide, setGuide] = useState(false);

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
      <ListRow
        icon={Smartphone}
        title="App en tu teléfono"
        subtitle="Ya estás usando la app instalada."
        trailing={<Check className="size-5 shrink-0 text-success" aria-hidden="true" />}
      />
    );
  }

  if (platform === "prompt") {
    return (
      <ListRow
        onClick={() => void promptInstall()}
        icon={Smartphone}
        title="App en tu teléfono"
        subtitle="Instálala en tu pantalla de inicio"
        trailing={<Download className="size-5 shrink-0 text-ink-2" strokeWidth={1.75} aria-hidden="true" />}
      />
    );
  }

  if (platform === "ios-safari" || platform === "ios-chrome") {
    return (
      <>
        <ListRow
          onClick={() => setGuide(true)}
          icon={Smartphone}
          title="App en tu teléfono"
          subtitle="Instálala en tu pantalla de inicio"
          trailing={<Download className="size-5 shrink-0 text-ink-2" strokeWidth={1.75} aria-hidden="true" />}
        />
        {guide && <IosInstallGuide browser={platform === "ios-chrome" ? "chrome" : "safari"} onClose={() => setGuide(false)} />}
      </>
    );
  }

  return (
    <DetailsRow icon={Smartphone} title="App en tu teléfono" subtitle="Cómo instalarla">
      <p className="t-meta text-ink-2">
        Abre el menú del navegador (⋮) y elige <span className="font-medium text-ink">«Instalar app»</span> o{" "}
        <span className="font-medium text-ink">«Agregar a pantalla de inicio»</span>.
      </p>
    </DetailsRow>
  );
}
