import type { ReactNode } from "react";
import { AppShell } from "@/features/postvera";

export default function AppLayout({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
