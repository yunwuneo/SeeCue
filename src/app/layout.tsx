import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "NewMeet · 个性化社交沙盘与沟通参谋",
  description:
    "本地私有化社交 CRM 与多模式沟通推演工具：自我风格锚定、冷启动置信度画像与长期正负反馈闭环。",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className="dark">
      <body className="min-h-screen bg-[#0b0d12] text-zinc-100 antialiased selection:bg-indigo-500/30 selection:text-indigo-200">
        {children}
      </body>
    </html>
  );
}
