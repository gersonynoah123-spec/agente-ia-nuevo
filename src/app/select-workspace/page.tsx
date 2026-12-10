import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getAuthedUser, getMemberships } from "@/lib/auth/workspaces";
import { selectWorkspace, signOut } from "@/app/auth/actions";
import { FullScreenLoader } from "@/components/full-screen-loader";
import { ThemeToggle } from "@/components/theme-toggle";

async function Selector() {
  const user = await getAuthedUser();
  if (!user) redirect("/login");

  const memberships = await getMemberships();
  if (memberships.length <= 1) redirect("/inbox");

  return (
    <div className="screen-center">
      <div className="card" style={{ width: "100%", maxWidth: 440, padding: 32 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 20,
          }}
        >
          <h1 className="h1" style={{ margin: 0 }}>
            Elige un espacio de trabajo
          </h1>
          <ThemeToggle />
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {memberships.map((m) => (
            <form key={m.workspaceId} action={selectWorkspace}>
              <input type="hidden" name="workspace_id" value={m.workspaceId} />
              <button
                type="submit"
                className="btn-secondary"
                style={{ width: "100%", justifyContent: "space-between" }}
              >
                <span>{m.name}</span>
                <span className="caption">{m.role}</span>
              </button>
            </form>
          ))}
        </div>

        <form action={signOut} style={{ marginTop: 20 }}>
          <button type="submit" className="btn-icon" aria-label="Cerrar sesión" title="Cerrar sesión">
            ⎋
          </button>
        </form>
      </div>
    </div>
  );
}

export default function SelectWorkspacePage() {
  return (
    <Suspense fallback={<FullScreenLoader />}>
      <Selector />
    </Suspense>
  );
}
