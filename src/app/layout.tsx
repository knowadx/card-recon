import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { Sidebar } from "@/components/sidebar";

const inter = Inter({ variable: "--font-sans", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "PixelFinance",
  description: "Back-office do grupo: bancos, conciliação, documentos e prazos",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={`${inter.variable} h-full antialiased`}>
      {/* celular (< 768 px): barra no topo com ☰ e o conteúdo embaixo, na altura que sobra; computador: menu na lateral, como sempre */}
      <body className="h-[100dvh] md:h-auto md:min-h-full flex flex-col md:flex-row bg-background text-foreground font-sans">
        <Sidebar />
        <main className="flex-1 min-h-0 min-w-0 overflow-auto">{children}</main>
      </body>
    </html>
  );
}
