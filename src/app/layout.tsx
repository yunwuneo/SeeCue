import type { Metadata, Viewport } from "next";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import "./globals.css";

export const metadata: Metadata = {
  title: "SeeCue · 读懂 TA，顺口回",
  description: "本地私密的聊天读心与耳返提词工具——看懂潜台词，按你自己的口吻自然回应。",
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
