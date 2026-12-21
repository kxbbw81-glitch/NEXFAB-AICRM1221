import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "nexfab CRM · 外贸客户与报价协同系统",
  description: "nexfab 内部外贸增长与核价协同中台 —— 91-SKU 3D 耗材快速报价、15 邮箱 AI 协同、WhatsApp 沟通与全球订单履约",
  keywords: ["nexfab", "NexFab", "3D Filament", "AI CRM", "外贸", "客户管理", "Foreign Trade", "CRM"],
  authors: [{ name: "nexfab" }],
  icons: {
    icon: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        {children}
        <Toaster />
      </body>
    </html>
  );
}
