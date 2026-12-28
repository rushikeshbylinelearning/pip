-- ProspectIdentifier owns LinkedIn uniqueness; column must not be globally unique.
DROP INDEX IF EXISTS "Prospect_normalizedLinkedin_key";
ALTER TABLE "Prospect" DROP CONSTRAINT IF EXISTS "Prospect_normalizedLinkedin_key";