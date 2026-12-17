"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/dal";
import { userClient } from "@/lib/supabase/server";
import type { ActionState } from "./types";

export async function createWorkspace(_: ActionState, form: FormData): Promise<ActionState> {
  await requireUser();
  const name = z.string().trim().min(1).max(100).safeParse(form.get("name"));
  if (!name.success) return { error: "Give your workspace a name (up to 100 characters)." };
  const supabase = await userClient();
  const { error } = await supabase.rpc("create_workspace", { p_name: name.data });
  if (error) return { error: "Could not create the workspace." };
  // New workspaces start on the dashboard, where Getting started offers demo data.
  redirect("/dashboard");
}
