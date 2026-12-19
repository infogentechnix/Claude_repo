import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Landing } from "@/components/landing/landing";
import { getUser } from "@/lib/dal";

export const metadata: Metadata = {
  title: "ReplyBay: one shared WhatsApp inbox for your team",
  description: "Shared WhatsApp inbox, contacts, pipeline and auto-replies for teams that sell on WhatsApp.",
};

// Signed-in users go straight to their inbox; everyone else sees the landing page.
export default async function Home() {
  // The landing page is public, so if the session check itself fails we still show it.
  const user = await getUser().catch(() => null);
  if (user) redirect("/inbox");
  return <Landing />;
}
