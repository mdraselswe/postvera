import { Geist_Mono, Inter, Noto_Sans_Bengali } from "next/font/google";

/**
 * Calm Violet typography: Inter for Latin UI text, Noto Sans Bengali for
 * Bangla glyphs, and a mono face for technical/status details.
 */
const sans = Inter({ subsets: ["latin"], variable: "--font-latin", display: "swap" });
const heading = Inter({ subsets: ["latin"], variable: "--font-latin-heading", display: "swap" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-latin-mono", display: "swap" });
const bengali = Noto_Sans_Bengali({
  subsets: ["bengali"],
  variable: "--font-bengali",
  display: "swap",
  preload: true,
});

export const fontVariables = `${sans.variable} ${heading.variable} ${mono.variable} ${bengali.variable}`;
