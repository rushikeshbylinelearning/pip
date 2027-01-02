import { EmailIntelligencePanel } from "@/components/email-intelligence/email-intelligence-panel";
import { requirePermission } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/permissions";
import { pageTitle } from "@/lib/page-titles";
import type { Metadata } from "next";

export const metadata: Metadata = { title: pageTitle("Email intelligence") };

type PageProps = {
  searchParams: Promise<{ tab?: string }>;
};

export default async function EmailIntelligencePage({
  searchParams,
}: PageProps) {
  await requirePermission(PERMISSIONS.EMAILS_FIND);
  const sp = await searchParams;
  const initialTab =
    sp.tab === "bulk" || sp.tab === "verification" || sp.tab === "accuracy"
      ? sp.tab
      : "single";
  return <EmailIntelligencePanel initialTab={initialTab} />;
}