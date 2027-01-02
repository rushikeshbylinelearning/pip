export function wouldRemoveLastActiveAdmin(input: {
  targetRole: "ADMIN" | "SALES";
  targetActive: boolean;
  otherActiveAdminCount: number;
}): boolean {
  return (
    input.targetRole === "ADMIN" &&
    input.targetActive &&
    input.otherActiveAdminCount === 0
  );
}
