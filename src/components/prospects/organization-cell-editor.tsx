"use client";

import type { ICellEditorParams } from "ag-grid-community";
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";

export type OrgEditorResult =
  | { kind: "id"; organizationId: string; label: string }
  | { kind: "create"; newOrganizationName: string; label: string }
  | { kind: "unchanged" };

export const OrganizationCellEditor = forwardRef<
  { getValue: () => OrgEditorResult },
  ICellEditorParams
>(function OrganizationCellEditor(props, ref) {
  const [query, setQuery] = useState(String(props.value ?? ""));
  const [options, setOptions] = useState<
    { id: string; name: string; domain: string | null }[]
  >([]);
  const [result, setResult] = useState<OrgEditorResult>({ kind: "unchanged" });
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      const qs = encodeURIComponent(query);
      void fetch(`/api/organizations?q=${qs}`)
        .then((r) => r.json())
        .then((d: { organizations: typeof options }) =>
          setOptions(d.organizations ?? []),
        )
        .catch(() => setOptions([]));
    }, 200);
    return () => clearTimeout(t);
  }, [query]);

  useImperativeHandle(ref, () => ({
    getValue: () => result,
  }));

  const trimmed = query.trim();
  const exact = options.find(
    (o) => o.name.toLowerCase() === trimmed.toLowerCase(),
  );

  return (
    <div className="min-w-[240px] rounded border border-zinc-300 bg-white p-1 shadow-md">
      <input
        ref={inputRef}
        className="w-full border-b border-zinc-200 px-2 py-1 text-sm outline-none"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <ul className="max-h-40 overflow-y-auto text-sm">
        {options.map((o) => (
          <li key={o.id}>
            <button
              type="button"
              className="w-full px-2 py-1 text-left hover:bg-zinc-100"
              onClick={() => {
                setQuery(o.name);
                setResult({
                  kind: "id",
                  organizationId: o.id,
                  label: o.name,
                });
              }}
            >
              {o.name}
              {o.domain ? (
                <span className="text-xs text-zinc-500"> · {o.domain}</span>
              ) : null}
            </button>
          </li>
        ))}
        {trimmed && !exact ? (
          <li>
            <button
              type="button"
              className="w-full px-2 py-1 text-left text-emerald-800 hover:bg-emerald-50"
              onClick={() =>
                setResult({
                  kind: "create",
                  newOrganizationName: trimmed,
                  label: trimmed,
                })
              }
            >
              Create “{trimmed}”
            </button>
          </li>
        ) : null}
      </ul>
    </div>
  );
});