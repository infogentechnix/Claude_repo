"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { markRead } from "@/app/actions/inbox";
import { browserClient } from "@/lib/supabase/browser";

/** Refreshes the page when this workspace's messages or conversations change. */
export function LiveRefresh({ workspaceId }: { workspaceId: string }) {
  const router = useRouter();
  useEffect(() => {
    const supabase = browserClient();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => router.refresh(), 300);
    };
    const filter = `workspace_id=eq.${workspaceId}`;
    const channel = supabase
      .channel(`ws-${workspaceId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "messages", filter }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "conversations", filter }, refresh)
      .subscribe();
    return () => {
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [router, workspaceId]);
  return null;
}

export function MarkRead({ conversationId, unread }: { conversationId: string; unread: number }) {
  useEffect(() => {
    if (unread > 0) markRead(conversationId);
  }, [conversationId, unread]);
  return null;
}

/** Formats a timestamp in the viewer's own time zone. */
export function Time({ iso, mode = "short" }: { iso: string; mode?: "short" | "time" }) {
  const d = new Date(iso);
  const sameDay = new Date().toDateString() === d.toDateString();
  const text =
    mode === "time" || sameDay
      ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      : d.toLocaleDateString([], { day: "numeric", month: "short" });
  return (
    <time dateTime={iso} suppressHydrationWarning>
      {text}
    </time>
  );
}
