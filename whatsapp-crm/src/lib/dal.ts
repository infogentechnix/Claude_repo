import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { userClient } from "@/lib/supabase/server";

// Data Access Layer: the one place that decides who the user is and which
// workspace they act in. Pages and actions call these, never trust the client.

export type Role = "owner" | "admin" | "agent";
export type Session = {
  userId: string;
  email: string;
  workspaceId: string;
  workspaceName: string;
  role: Role;
};

export const getUser = cache(async () => {
  const supabase = await userClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return { id: data.user.id, email: data.user.email ?? "" };
});

export async function requireUser() {
  const user = await getUser();
  if (!user) redirect("/login");
  return user;
}

export const getSession = cache(async (): Promise<Session | null> => {
  const user = await getUser();
  if (!user) return null;
  const supabase = await userClient();
  const { data } = await supabase
    .from("workspace_members")
    .select("workspace_id, role, workspaces(name)")
    .eq("user_id", user.id)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  const ws = data.workspaces as unknown as { name: string } | null;
  return {
    userId: user.id,
    email: user.email,
    workspaceId: data.workspace_id,
    workspaceName: ws?.name ?? "Workspace",
    role: data.role as Role,
  };
});

/** Signed in AND in a workspace, or redirected. */
export async function requireSession(): Promise<Session> {
  await requireUser();
  const session = await getSession();
  if (!session) redirect("/onboarding");
  return session;
}

export function canManage(role: Role) {
  return role === "owner" || role === "admin";
}

export async function requireManager(): Promise<Session> {
  const session = await requireSession();
  if (!canManage(session.role)) throw new Error("Only owners and admins can do this.");
  return session;
}
