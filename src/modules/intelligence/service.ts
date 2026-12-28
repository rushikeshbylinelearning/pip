import { generateCandidates, generateEmailCandidates } from "./candidates";
import { computeOrganizationPatterns } from "./patterns";
import { verifyEmail } from "./verify";

export const intelligenceService = {
  computeOrganizationPatterns,
  generateCandidates,
  generateEmailCandidates,
  verifyEmail,
};