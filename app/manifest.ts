import type { MetadataRoute } from "next";
import { withBase } from "@/lib/base-path";

export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Lumen — Projection mapping",
    short_name: "Lumen",
    description: "Map light onto a house from a projector in the car.",
    start_url: withBase("/"),
    scope: withBase("/"),
    display: "standalone",
    background_color: "#07080c",
    theme_color: "#07080c",
    orientation: "any",
    icons: [
      { src: withBase("/icons/icon-192.png"), sizes: "192x192", type: "image/png", purpose: "any" },
      { src: withBase("/icons/icon-512.png"), sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
