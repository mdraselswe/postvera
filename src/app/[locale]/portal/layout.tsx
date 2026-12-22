import type { ReactNode } from "react";
import { AppShell } from "@/features/postvera";

export default function PortalLayout({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
