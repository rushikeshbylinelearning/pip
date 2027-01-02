"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/lib/toast";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function SetupForm({
  token,
  kind,
}: {
  token: string;
  kind: "setup" | "reset";
}) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);

  async function onSubmit() {
    setSaving(true);
    try {
      const res = await fetch(`/api/auth/${kind}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "Could not save password");
        return;
      }
      toast.success("Password saved. Sign in to continue.");
      router.push("/login");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-md space-y-4 rounded-lg border border-border bg-card p-8">
        <h1 className="text-lg font-semibold">
          {kind === "setup" ? "Set up your account" : "Reset your password"}
        </h1>
        <Input
          type="password"
          placeholder="New password (min 8)"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Button disabled={saving || password.length < 8} onClick={() => void onSubmit()}>
          Save password
        </Button>
      </div>
    </div>
  );
}
