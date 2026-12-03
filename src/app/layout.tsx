import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import type { ReactNode } from "react";
import { SiteFooter } from "@/components/nav/SiteFooter";
import { SITE_NAME, SiteHeader } from "@/components/nav/SiteHeader";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  title: { default: `${SITE_NAME} · WoW PvP leaderboards and statistics`, template: `%s · ${SITE_NAME}` },
  description:
    "World of Warcraft PvP leaderboards for 3v3, 2v2, RBG, Solo Shuffle and Blitz, with title cutoffs, class and spec statistics and player activity for US and EU.",
  icons: { icon: "/favicon.ico", apple: "/Icon.png" },
};

export const viewport: Viewport = {
  themeColor: "#0a0c10",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="flex min-h-dvh flex-col antialiased">
        <SiteHeader />
        <div className="flex-1">{children}</div>
        <SiteFooter />
      </body>
    </html>
  );
}
