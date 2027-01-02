"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { toast } from "@/lib/toast";
import { useState } from "react";

type DuplicateHit = { id: string; fullName: string; reason: string };

export function AddProspectDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}) {
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [title, setTitle] = useState("");
  const [organization, setOrganization] = useState("");
  const [email, setEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const [duplicates, setDuplicates] = useState<DuplicateHit[]>([]);

  async function submit(confirmDuplicate: boolean) {
    setSaving(true);
    try {
      const res = await fetch("/api/prospects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName,
          lastName,
          title: title || null,
          newOrganizationName: organization || null,
          email: email || null,
          confirmDuplicate,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409) {
        setDuplicates(data.duplicates ?? []);
        return;
      }
      if (!res.ok) {
        toast.error(data.error ?? "Could not create prospect");
        return;
      }
      toast.success("Prospect created");
      setFirstName("");
      setLastName("");
      setTitle("");
      setOrganization("");
      setEmail("");
      setDuplicates([]);
      onCreated();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add prospect</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          <Input
            placeholder="First name"
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
          />
          <Input
            placeholder="Last name"
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
          />
          <Input
            placeholder="Title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <Input
            placeholder="Organization"
            value={organization}
            onChange={(e) => setOrganization(e.target.value)}
          />
          <Input
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          {duplicates.length ? (
            <div className="rounded-md border border-border p-3 text-sm">
              <p className="font-medium">Possible duplicates</p>
              <ul className="mt-2 list-disc pl-5">
                {duplicates.map((row, i) => (
                  <li key={`${row.id}-${i}`}>
                    {row.fullName} — {row.reason}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          {duplicates.length ? (
            <Button disabled={saving} onClick={() => void submit(true)}>
              Create anyway
            </Button>
          ) : (
            <Button
              disabled={saving || !firstName.trim() || !lastName.trim()}
              onClick={() => void submit(false)}
            >
              Create
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
