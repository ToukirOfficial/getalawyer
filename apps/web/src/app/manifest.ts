import type { MetadataRoute } from "next";

/** The firm portal installs as an app (the lawyer app is this PWA, not a store app). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Get A Lawyer for firms",
    short_name: "Get A Lawyer",
    description: "Take talk-now calls and manage your bookings.",
    id: "/portal",
    start_url: "/portal",
    scope: "/",
    display: "standalone",
    background_color: "#f6fafa",
    theme_color: "#0d5c5c",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
