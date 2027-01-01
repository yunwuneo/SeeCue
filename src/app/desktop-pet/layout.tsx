import { DesktopPetThemeSync } from "@/components/desktop-pet/DesktopPetThemeSync";

export default function DesktopPetLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <DesktopPetThemeSync>{children}</DesktopPetThemeSync>;
}
