import { Suspense } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getAuthedUser, getMemberships, type Membership } from "@/lib/auth/workspaces";
import { getThread, listConversations, type ConversationItem, type ThreadMessage } from "@/lib/inbox/queries";
import { signOut } from "@/app/auth/actions";
import { ACTIVE_WORKSPACE_COOKIE } from "@/lib/auth/constants";
import { FullScreenLoader } from "@/components/full-screen-loader";
import { ThemeToggle } from "@/components/theme-toggle";
import { RealtimeRefresher } from "./_components/realtime-refresher";
import { Composer } from "./_components/composer";
import { AiToggle } from "./_components/ai-toggle";
import { LocalTime, MarkRead, RetryButton, ScrollToEnd } from "./_components/thread-client";
import { FunnelPanel } from "./_components/funnel-panel";

const OPERATOR_ROLES = ["admin", "manager", "agent"];

function NoAccess({ email }: { email: string | null }) {
  return (
    <div className="screen-center">
      <div className="card" style={{ width: "100%", maxWidth: 420, padding: 32, textAlign: "center" }}>
        <h1 className="h1" style={{ margin: "0 0 8px" }}>
          Sin acceso
        </h1>
        <p className="muted" style={{ margin: "0 0 20px", fontSize: 15 }}>
          Tu cuenta{email ? ` (${email})` : ""} no tiene acceso a ningún espacio de
          trabajo. Contacta a tu administrador.
        </p>
        <form action={signOut}>
          <button type="submit" className="btn-secondary" style={{ width: "100%" }}>
            Cerrar sesión
          </button>
        </form>
      </div>
    </div>
  );
}

function stateLabel(c: Pick<ConversationItem, "state" | "aiEnabled">) {
  if (c.state === "handoff_pending") return { label: "Handoff", cls: "st-handoff" };
  if (!c.aiEnabled || c.state === "human_active") return { label: "Humano", cls: "st-human" };
  return { label: "IA", cls: "st-ai" };
}

function ConversationList({ items, selectedId }: { items: ConversationItem[]; selectedId: string | null }) {
  if (items.length === 0) {
    return (
      <p className="muted list-empty">Aún no hay conversaciones. Aparecerán aquí cuando un contacto escriba.</p>
    );
  }
  return (
    <ul className="conv-list">
      {items.map((c) => {
        const st = stateLabel(c);
        return (
          <li key={c.id}>
            <Link
              href={`/inbox?c=${c.id}`}
              className={`conv-item${c.id === selectedId ? " selected" : ""}`}
              aria-current={c.id === selectedId ? "true" : undefined}
            >
              <div className="conv-top">
                <span className="conv-name">{c.contactName || c.contactPhone}</span>
                {c.lastMessageAt ? (
                  <span className="caption">
                    <LocalTime iso={c.lastMessageAt} />
                  </span>
                ) : null}
              </div>
              <div className="conv-bottom">
                <span className="conv-preview">{c.preview ?? "Sin mensajes todavía"}</span>
                <span className={`state-pill ${st.cls}`}>{st.label}</span>
                {c.unreadCount > 0 ? (
                  <span className="unread" aria-label={`${c.unreadCount} sin leer`}>
                    {c.unreadCount}
                  </span>
                ) : null}
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

const STATUS_ICON: Record<string, { icon: string; label: string }> = {
  queued: { icon: "🕓", label: "En cola" },
  sent: { icon: "✓", label: "Enviado" },
  delivered: { icon: "✓✓", label: "Entregado" },
  read: { icon: "✓✓", label: "Leído" },
  failed: { icon: "⚠", label: "Falló" },
};

function MessageBubble({ m, canRetry }: { m: ThreadMessage; canRetry: boolean }) {
  const who = m.sender === "contact" ? null : m.sender === "ai" ? "IA" : "Equipo";
  const st = m.status ? STATUS_ICON[m.status] : null;
  return (
    <div className={`msg msg-${m.direction} msg-${m.sender}${m.status === "failed" ? " msg-failed" : ""}`}>
      {who ? <span className="msg-who">{who}</span> : null}
      <p className="msg-body">{m.body ?? `[${m.type}]`}</p>
      <div className="msg-meta">
        <LocalTime iso={m.createdAt} />
        {st ? (
          <span className={`msg-status st-${m.status}`} title={st.label} aria-label={st.label}>
            {st.icon}
          </span>
        ) : null}
      </div>
      {m.status === "failed" ? (
        <div className="msg-error">
          <span>{m.errorMessage ?? "No se pudo enviar."}</span>
          {canRetry ? <RetryButton messageId={m.id} /> : null}
        </div>
      ) : null}
    </div>
  );
}

async function ThreadPane({
  workspaceId,
  conversationId,
  canOperate,
}: {
  workspaceId: string;
  conversationId: string;
  canOperate: boolean;
}) {
  const thread = await getThread(workspaceId, conversationId);
  if (!thread) {
    return <div className="thread-empty muted">No encontramos esta conversación.</div>;
  }
  const c = thread.conversation;
  const st = stateLabel(c);
  return (
    <>
      <header className="thread-head">
        <div>
          <div className="conv-name">{c.contactName || c.contactPhone}</div>
          <div className="caption">
            {c.contactName ? `${c.contactPhone} · ` : ""}
            <span className={`state-pill ${st.cls}`}>{st.label}</span>
          </div>
        </div>
        {canOperate ? <AiToggle key={`${c.id}:${c.aiEnabled}`} conversationId={c.id} enabled={c.aiEnabled} /> : null}
      </header>
      {thread.funnel ? (
        <FunnelPanel
          key={`${c.id}:${thread.funnel.stage}:${thread.funnel.conversions.length}`}
          conversationId={c.id}
          stage={thread.funnel.stage}
          fromAd={thread.funnel.fromAd}
          dealValue={thread.funnel.dealValue}
          conversions={thread.funnel.conversions}
          canOperate={canOperate}
        />
      ) : null}
      <div className="thread-body">
        {thread.messages.length === 0 ? (
          <p className="muted thread-empty">Sin mensajes todavía</p>
        ) : (
          thread.messages.map((m) => <MessageBubble key={m.id} m={m} canRetry={canOperate} />)
        )}
        <ScrollToEnd count={thread.messages.length} />
      </div>
      <MarkRead conversationId={c.id} unread={c.unreadCount} />
      {canOperate ? <Composer key={c.id} conversationId={c.id} /> : null}
    </>
  );
}

function ListSkeleton() {
  return (
    <ul className="conv-list" aria-busy="true" aria-label="Cargando conversaciones">
      {[0, 1, 2, 3].map((i) => (
        <li key={i} className="conv-item skeleton">
          <span className="sk sk-line" />
          <span className="sk sk-line short" />
        </li>
      ))}
    </ul>
  );
}

function ThreadSkeleton() {
  return (
    <div className="thread-body" aria-busy="true" aria-label="Cargando conversación">
      {[0, 1, 2].map((i) => (
        <span key={i} className={`sk sk-bubble ${i % 2 ? "right" : ""}`} />
      ))}
    </div>
  );
}

async function ListPane({ workspaceId, selectedId }: { workspaceId: string; selectedId: string | null }) {
  const res = await listConversations(workspaceId);
  if (!res.ok) {
    return (
      <div className="list-empty">
        <p className="muted">No pudimos cargar tus conversaciones.</p>
        <Link href="/inbox" className="btn-secondary">
          Reintentar
        </Link>
      </div>
    );
  }
  return <ConversationList items={res.items} selectedId={selectedId} />;
}

async function Inbox({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getAuthedUser();
  if (!user) redirect("/login");

  const memberships = await getMemberships();
  if (memberships.length === 0) return <NoAccess email={user.email} />;

  const store = await cookies();
  const activeId = store.get(ACTIVE_WORKSPACE_COOKIE)?.value;
  const active: Membership = memberships.find((m) => m.workspaceId === activeId) ?? memberships[0];
  const canOperate = OPERATOR_ROLES.includes(active.role);

  const sp = await searchParams;
  const selectedId = typeof sp.c === "string" ? sp.c : null;

  return (
    <div className="inbox-shell">
      <header className="topbar">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span className="badge badge-role">
            <span className="dot" />
            {active.name}
          </span>
          <span className="caption">Rol: {active.role}</span>
          <RealtimeRefresher workspaceId={active.workspaceId} />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span className="caption hide-sm">{user.email}</span>
          {memberships.length > 1 ? (
            <a className="btn-icon" href="/select-workspace" aria-label="Cambiar de workspace" title="Cambiar de workspace">
              ⇄
            </a>
          ) : null}
          <Link className="btn-icon" href="/pipeline" aria-label="Embudo de ventas" title="Embudo de ventas">
            ▤
          </Link>
          <ThemeToggle />
          <form action={signOut}>
            <button type="submit" className="btn-icon" aria-label="Cerrar sesión" title="Cerrar sesión">
              ⎋
            </button>
          </form>
        </div>
      </header>

      <div className={`inbox-grid${selectedId ? " has-thread" : ""}`}>
        <aside className="inbox-list" aria-label="Conversaciones">
          <Suspense fallback={<ListSkeleton />}>
            <ListPane workspaceId={active.workspaceId} selectedId={selectedId} />
          </Suspense>
        </aside>
        <section className="inbox-thread" aria-label="Conversación">
          {selectedId ? (
            <>
              <Link href="/inbox" className="back-link">
                ← Conversaciones
              </Link>
              <Suspense key={selectedId} fallback={<ThreadSkeleton />}>
                <ThreadPane workspaceId={active.workspaceId} conversationId={selectedId} canOperate={canOperate} />
              </Suspense>
            </>
          ) : (
            <div className="thread-empty muted">Elige una conversación para ver el hilo.</div>
          )}
        </section>
      </div>
    </div>
  );
}

export default function InboxPage(props: PageProps<"/inbox">) {
  return (
    <Suspense fallback={<FullScreenLoader />}>
      <Inbox searchParams={props.searchParams} />
    </Suspense>
  );
}
