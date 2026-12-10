import { ThemeToggle } from "@/components/theme-toggle";
import { LoginForm } from "./login-form";

export default function LoginPage() {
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

        <LoginForm />
      </div>
    </div>
  );
}
