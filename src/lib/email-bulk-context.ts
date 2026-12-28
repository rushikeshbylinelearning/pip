const STORAGE_KEY = "pip-email-bulk-context";

export type EmailBulkContext = {
  filter?: Record<string, unknown>;
  prospectIds?: string[];
  /** UI-only hint for the bulk email intelligence tab */
  mode?: "generate" | "verify" | "enrich";
  savedAt: number;
};

export function saveEmailBulkContext(
  input: Omit<EmailBulkContext, "savedAt">,
): void {
  try {
    const payload: EmailBulkContext = { ...input, savedAt: Date.now() };
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore quota / private mode
  }
}

export function loadEmailBulkContext(): EmailBulkContext | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as EmailBulkContext;
  } catch {
    return null;
  }
}

export function clearEmailBulkContext(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}