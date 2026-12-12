import type { MetadataRoute } from "next";
import { brand } from "@/brand";

/** Web app manifest, served at /manifest.webmanifest (public: excluded from auth). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    // Stable identity: installed apps update in place when the name or icons change.
    id: "/",
    name: brand.name,
    short_name: brand.shortName,
    description: brand.description,
    lang: "es",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: brand.themeColor,
    theme_color: brand.themeColor,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
