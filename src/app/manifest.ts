import type { MetadataRoute } from "next";

/** Web app manifest, served at /manifest.webmanifest (public: excluded from auth). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    // Stable identity so browsers treat future manifest changes as the same installed app.
    id: "/",
    name: "Jamgym · Tu coach de gimnasio",
    short_name: "Jamgym",
    description: "Registra tus entrenamientos, sube de nivel y entrena con tu coach con IA.",
    lang: "es",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#09090b",
    theme_color: "#09090b",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
