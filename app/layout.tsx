import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { withBase } from "@/lib/base-path";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Lumen — Map light onto the house",
  description:
    "Phone-first projection mapping. Photograph the facade from the projector, mask the surfaces, and throw light from the car.",
  applicationName: "Lumen",
  appleWebApp: { capable: true, title: "Lumen", statusBarStyle: "black-translucent" },
  icons: { icon: withBase("/icons/icon-192.png"), apple: withBase("/icons/icon-192.png") },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: "#07080c",
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-dvh bg-background text-foreground">{children}</body>
    </html>
  );
}
