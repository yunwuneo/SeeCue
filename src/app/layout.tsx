import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "NewMeet · 聊天参谋与关系笔记",
  description: "本地私密的聊天参谋、对方印象笔记与沟通复盘工具。",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className="dark h-full">
      <body className="h-screen supports-[height:100dvh]:h-dvh w-screen overflow-hidden bg-canvas text-zinc-100 antialiased selection:bg-accent/25 selection:text-zinc-100">
        {children}
      </body>
    </html>
  );
}
