import { Inter } from "next/font/google";

// Self-hosted via next/font (no runtime Google Fonts request, no layout shift) - MUI's
// default theme font-family names "Roboto" but this app never actually loaded that font
// file, so every page was silently falling back to the browser's generic sans-serif, which
// has different metrics than what the spacing/sizing in each page was designed against.
export const appFont = Inter({ subsets: ["latin"], display: "swap", weight: ["400", "500", "600", "700"] });
