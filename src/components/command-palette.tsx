"use client";

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  Building2,
  LayoutDashboard,
  Mail,
  Megaphone,
  Search,
  Settings,
  Upload,
  UserCircle2,
  Users,
} from "lucide-react";
import type { SessionUser } from "@/lib/auth";

type ProspectHit = {
  id: string;
  firstName: string;
  lastName: string;
  organizationName: string | null;
  email: string | null;
};

type OrgHit = { id: string; name: string; domain: string | null };

const NAV_WORKSPACE = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/prospects", label: "Prospects", icon: Users },
  { href: "/organizations", label: "Organizations", icon: Building2 },
  { href: "/email-intelligence", label: "Email Intelligence", icon: Mail },
  { href: "/campaigns", label: "Campaigns", icon: Megaphone },
] as const;

export function CommandPalette({
  user,
  open,
  onOpenChange,
}: {
  user: SessionUser;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [prospects, setProspects] = useState<ProspectHit[]>([]);
  const [orgs, setOrgs] = useState<OrgHit[]>([]);
  const permissions = user.permissions ?? [];
  const isAdmin = Boolean(user.isAdmin);
  const canImports = isAdmin || permissions.includes("imports.view");
  const canUsers = isAdmin || permissions.includes("users.manage");
  const canSettings = isAdmin || permissions.includes("settings.manage");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setProspects([]);
      setOrgs([]);
    }
  }, [open]);

  useEffect(() => {
    if (!open || query.trim().length < 2) {
      setProspects([]);
      setOrgs([]);
      return;
    }
    const q = query.trim();
    const t = setTimeout(() => {
      void fetch(`/api/prospects?startRow=0&endRow=8&q=${encodeURIComponent(q)}`)
        .then((r) => r.json())
        .then((data: { rows?: ProspectHit[] }) => setProspects(data.rows ?? []))
        .catch(() => setProspects([]));
      void fetch(`/api/organizations?q=${encodeURIComponent(q)}`)
        .then((r) => r.json())
        .then((data: { organizations?: OrgHit[] }) => setOrgs(data.organizations ?? []))
        .catch(() => setOrgs([]));
    }, 250);
    return () => clearTimeout(t);
  }, [query, open]);

  const go = useCallback(
    (href: string) => {
      onOpenChange(false);
      router.push(href);
    },
    [onOpenChange, router],
  );

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput
        placeholder="Search prospects, organizations, or jump to…"
        value={query}
        onValueChange={setQuery}
      />
      <CommandList>
        <CommandEmpty>No results found.</CommandEmpty>
        {prospects.length ? (
          <CommandGroup heading="Prospects">
            {prospects.map((p) => (
              <CommandItem
                key={p.id}
                value={`${p.firstName} ${p.lastName} ${p.email ?? ""}`}
                onSelect={() => go(`/prospects?p=${p.id}`)}
              >
                <Search className="size-4 text-muted-foreground" />
                <span className="truncate">
                  {p.firstName} {p.lastName}
                  {p.organizationName ? (
                    <span className="text-muted-foreground"> · {p.organizationName}</span>
                  ) : null}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}
        {orgs.length ? (
          <CommandGroup heading="Organizations">
            {orgs.map((o) => (
              <CommandItem
                key={o.id}
                value={o.name}
                onSelect={() => go(`/organizations/${o.id}`)}
              >
                <Building2 className="size-4 text-muted-foreground" />
                <span className="truncate">
                  {o.name}
                  {o.domain ? (
                    <span className="text-muted-foreground"> · {o.domain}</span>
                  ) : null}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}
        <CommandSeparator />
        <CommandGroup heading="Workspace">
          {NAV_WORKSPACE.map((item) => (
            <CommandItem key={item.href} onSelect={() => go(item.href)}>
              <item.icon className="size-4 text-muted-foreground" />
              {item.label}
            </CommandItem>
          ))}
        </CommandGroup>
        {canImports || canUsers || canSettings ? (
          <CommandGroup heading="Data & Admin">
            {canImports ? (
              <CommandItem onSelect={() => go("/imports")}>
                <Upload className="size-4 text-muted-foreground" />
                Imports
              </CommandItem>
            ) : null}
            {canUsers ? (
              <CommandItem onSelect={() => go("/admin/users")}>
                <UserCircle2 className="size-4 text-muted-foreground" />
                Users & access
              </CommandItem>
            ) : null}
            {canSettings ? (
              <CommandItem onSelect={() => go("/admin/settings")}>
                <Settings className="size-4 text-muted-foreground" />
                Settings
              </CommandItem>
            ) : null}
          </CommandGroup>
        ) : null}
      </CommandList>
    </CommandDialog>
  );
}