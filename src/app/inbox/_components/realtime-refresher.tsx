"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

/**
 * US-E1-6: escucha cambios de conversations/messages del workspace por
 * Supabase Realtime (RLS aplica) y refresca los datos del servidor.
 * Muestra un indicador discreto mientras reconecta.
 */
export function RealtimeRefresher({ workspaceId }: { workspaceId: string }) {
  const router = useRouter();
  const [connected, setConnected] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const supabase = createClient();
    const refresh = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => router.refresh(), 150);
    };
    const filter = `workspace_id=eq.${workspaceId}`;
    const channel = supabase
      .channel(`inbox:${workspaceId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "messages", filter }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "conversations", filter }, refresh)
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          setConnected((was) => {
            if (!was) refresh(); // al reconectar, traer lo que se perdió
            return true;
          });
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          setConnected(false);
        }
      });

    return () => {
      if (timer.current) clearTimeout(timer.current);
      supabase.removeChannel(channel);
    };
  }, [workspaceId, router]);

  if (connected) return null;
  return (
    <span className="caption realtime-off" role="status">
      Reconectando…
    </span>
  );
}
