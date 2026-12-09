-- CreateEnum
CREATE TYPE "AccountType" AS ENUM ('firm', 'individual');

-- CreateEnum
CREATE TYPE "IaaCategory" AS ENUM ('immigration', 'asylum_protection');

-- AlterEnum
ALTER TYPE "Regulator" ADD VALUE 'iaa';

-- DropIndex
DROP INDEX "Firm_sraNumber_key";

-- AlterTable
ALTER TABLE "AreaOfLaw" ADD COLUMN     "immigration" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
-- Keep every firm's number: rename, don't drop (plan.md, Phase 10 data changes).
ALTER TABLE "Firm" RENAME COLUMN "sraNumber" TO "regulatorNumber";
ALTER TABLE "Firm" ADD COLUMN     "accountType" "AccountType" NOT NULL DEFAULT 'firm',
ADD COLUMN     "iaaCategories" "IaaCategory"[] DEFAULT ARRAY[]::"IaaCategory"[],
ADD COLUMN     "iaaLevel" INTEGER,
ADD COLUMN     "regulator" "Regulator" NOT NULL DEFAULT 'sra',
ALTER COLUMN "sraName" DROP NOT NULL,
ALTER COLUMN "sraAuthorised" DROP NOT NULL,
ALTER COLUMN "sraData" DROP NOT NULL,
ALTER COLUMN "sraCheckedAt" DROP NOT NULL;

-- AlterTable
ALTER TABLE "LawyerProfile" ADD COLUMN     "iaaCategories" "IaaCategory"[] DEFAULT ARRAY[]::"IaaCategory"[],
ADD COLUMN     "iaaLevel" INTEGER,
ADD COLUMN     "immigrationAuthorised" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "publicAccess" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "registerCheckedAt" TIMESTAMP(3),
ADD COLUMN     "registerData" JSONB,
ADD COLUMN     "registerName" TEXT,
ADD COLUMN     "worksForUsAt" TIMESTAMP(3),
ADD COLUMN     "worksForUsById" UUID;

-- AlterTable
ALTER TABLE "Service" ADD COLUMN     "iaaCategory" "IaaCategory",
ADD COLUMN     "requiredIaaLevel" INTEGER;

-- CreateIndex
CREATE UNIQUE INDEX "Firm_regulator_regulatorNumber_key" ON "Firm"("regulator", "regulatorNumber");


-- Existing data (plan.md): lawyers already in a firm count as confirmed by it, from their
-- creation; the Immigration area needs an IAA level and category, and its services get level 1,
-- category immigration.
UPDATE "LawyerProfile" SET "worksForUsAt" = "createdAt" WHERE "worksForUsAt" IS NULL;
UPDATE "AreaOfLaw" SET "immigration" = true WHERE "slug" = 'immigration';
UPDATE "Service" SET "requiredIaaLevel" = 1, "iaaCategory" = 'immigration'
  WHERE "areaId" IN (SELECT "id" FROM "AreaOfLaw" WHERE "slug" = 'immigration');
