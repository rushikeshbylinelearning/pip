import { SetupForm } from "@/components/setup-form";

export default async function ResetPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  return <SetupForm token={token ?? ""} kind="reset" />;
}
