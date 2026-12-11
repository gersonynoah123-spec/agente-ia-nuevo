import { ThemeToggle } from "@/components/theme-toggle";
import Link from "next/link";
import { Suspense } from "react";
import { LoginForm } from "./login-form";

async function PasswordChanged({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const { passwordChanged } = await searchParams;
  return passwordChanged === "1" && <p role="status">Contraseña actualizada. Ya puedes iniciar sesión.</p>;
}

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <div className="screen-center">
      <div className="card" style={{ width: "100%", maxWidth: 380, padding: 32 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 24,
          }}
        >
          <span
            className="badge badge-role"
            style={{ background: "var(--accent-weak)", borderColor: "transparent" }}
          >
            <span className="dot" />
            Inbox WhatsApp
          </span>
          <ThemeToggle />
        </div>

        <h1 className="display" style={{ margin: "0 0 4px" }}>
          Inicia sesión
        </h1>
        <p className="muted" style={{ margin: "0 0 24px", fontSize: 15 }}>
          Entra a tu espacio de trabajo.
        </p>

        <Suspense><PasswordChanged searchParams={searchParams} /></Suspense>
        <LoginForm />
        <p style={{ margin: "16px 0 0" }}>
          <Link href="/login/recuperar">¿Olvidaste tu contraseña?</Link>
        </p>
      </div>
    </div>
  );
}
