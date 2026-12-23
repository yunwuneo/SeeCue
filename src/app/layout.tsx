import type { Metadata, Viewport } from "next";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import "./globals.css";

export const metadata: Metadata = {
  title: "NewMeet · 聊天参谋与关系笔记",
  description: "本地私密的聊天参谋、对方印象笔记与沟通复盘工具。",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className="h-full" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="h-screen supports-[height:100dvh]:h-dvh w-screen overflow-hidden bg-canvas text-fg antialiased selection:bg-accent/25 selection:text-fg">
        {children}
      </body>
    </html>
  );
}
