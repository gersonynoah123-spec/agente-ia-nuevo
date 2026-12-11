import Link from "next/link";
import type { ReactNode } from "react";
import { ThemeToggle } from "@/components/theme-toggle";

export default function RecoveryLayout({ children }: { children: ReactNode }) {
  return (
    <div className="screen-center">
      <div className="card" style={{ width: "100%", maxWidth: 420, padding: 32 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <Link href="/login">Volver al inicio de sesión</Link>
          <ThemeToggle />
        </div>
        {children}
      </div>
    </div>
  );
}
