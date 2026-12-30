export function stripDiacritics(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "");
}

export function compactLocalFragment(value: string): string {
  return stripDiacritics(value)
    .toLowerCase()
    .replace(/[\s'’.`]/g, "")
    .replace(/-/g, "");
}

export function hyphenPreservingLast(value: string): string {
  return stripDiacritics(value)
    .toLowerCase()
    .replace(/[\s'’.`]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}