import type { ReactNode } from "react";
import { AppShell } from "@/features/agency-home";

export default function AppLayout({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
