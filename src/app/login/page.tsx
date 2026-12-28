import { LoginForm } from "@/components/login-form";
import { getSession } from "@/lib/auth";
import { pageTitle } from "@/lib/page-titles";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

export const metadata: Metadata = { title: pageTitle("Sign in") };

export default async function LoginPage() {
  const session = await getSession();
  if (session) {
    redirect("/");
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-grid-subtle px-4">
      <div className="w-full max-w-md rounded-lg border border-border bg-card p-8 shadow-none">
        <div className="mb-8 text-center">
          <LoginBrand />
          <h1 className="mt-4 text-page-title text-foreground">Sign in to Prospect Intelligence</h1>
          <p className="mt-1 text-table text-muted-foreground">Use your workspace credentials</p>
        </div>
        <Suspense fallback={<p className="text-table text-muted-foreground">Loading…</p>}>
          <LoginForm />
        </Suspense>
      </div>
    </div>
  );
}

function LoginBrand() {
  return (
    <div className="inline-flex items-center gap-2">
      <span className="flex size-10 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
        P
      </span>
      <span className="text-lg font-semibold tracking-tight">PIP</span>
    </div>
  );
}