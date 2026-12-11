import { Suspense } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getAuthedUser, getMemberships, type Membership } from "@/lib/auth/workspaces";
import { listPipeline, type PipelineCard } from "@/lib/inbox/queries";
import { STAGES, STAGE_LABEL } from "@/lib/inbox/funnel";
import { ACTIVE_WORKSPACE_COOKIE } from "@/lib/auth/constants";
import { FullScreenLoader } from "@/components/full-screen-loader";
import { ThemeToggle } from "@/components/theme-toggle";

function money(n: number) {
  return `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

function Column({ title, cards }: { title: string; cards: PipelineCard[] }) {
  const total = cards.reduce((sum, c) => sum + (c.dealValue ?? 0), 0);
  return (
    <section className="pipe-col" aria-label={title}>
      <header className="pipe-col-head">
        <span>{title}</span>
        <span className="caption">
          {cards.length}
          {total > 0 ? ` · ${money(total)}` : ""}
        </span>
      </header>
      {cards.length === 0 ? (
        <p className="caption pipe-empty">Sin contactos</p>
      ) : (
        <ul className="pipe-list">
          {cards.map((c) => (
            <li key={c.contactId}>
              <Link className="pipe-card" href={c.conversationId ? `/inbox?c=${c.conversationId}` : "/inbox"}>
                <span className="conv-name">{c.name || c.phone}</span>
                <span className="caption">
                  {c.name ? c.phone : ""}
                  {c.fromAd ? " · anuncio" : ""}
                  {c.dealValue ? ` · ${money(c.dealValue)}` : ""}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

async function Board({ workspaceId }: { workspaceId: string }) {
  const res = await listPipeline(workspaceId);
  if (!res.ok) return <p className="muted list-empty">No pudimos cargar el embudo.</p>;
  return (
    <div className="pipe-board">
      {STAGES.map((s) => (
        <Column key={s} title={STAGE_LABEL[s]} cards={res.cards.filter((c) => c.stage === s)} />
      ))}
    </div>
  );
}

async function Pipeline() {
  const user = await getAuthedUser();
  if (!user) redirect("/login");
  const memberships = await getMemberships();
  if (memberships.length === 0) redirect("/inbox");
  const store = await cookies();
  const activeId = store.get(ACTIVE_WORKSPACE_COOKIE)?.value;
  const active: Membership = memberships.find((m) => m.workspaceId === activeId) ?? memberships[0];

  return (
    <div className="inbox-shell">
      <header className="topbar">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <Link href="/inbox" className="btn-secondary">
            ← Inbox
          </Link>
          <span className="badge badge-role">
            <span className="dot" />
            {active.name} · Embudo
          </span>
        </div>
        <ThemeToggle />
      </header>
      <Suspense fallback={<p className="muted list-empty">Cargando embudo…</p>}>
        <Board workspaceId={active.workspaceId} />
      </Suspense>
    </div>
  );
}

export default function PipelinePage() {
  return (
    <Suspense fallback={<FullScreenLoader />}>
      <Pipeline />
    </Suspense>
  );
}
