import "server-only";
import { cache } from "react";
import { getUser } from "@/lib/dal";
import { userClient } from "@/lib/supabase/server";

/**
 * The signed-in user if they run ReplyBay (private.platform_admins), else null.
 * The database decides: public.is_platform_admin() only answers for auth.uid().
 */
export const getPlatformAdmin = cache(async (): Promise<{ id: string; email: string } | null> => {
  const user = await getUser();
  if (!user) return null;
  const supabase = await userClient();
  const { data, error } = await supabase.rpc("is_platform_admin");
  if (error || data !== true) return null;
  return user;
});
