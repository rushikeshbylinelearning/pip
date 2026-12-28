import { isRoleLocalPart } from "@/modules/intelligence/email-lists";

export function isGenericMailbox(localPart: string): boolean {
  return isRoleLocalPart(localPart);
}
