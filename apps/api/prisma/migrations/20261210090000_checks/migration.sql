-- CreateEnum
CREATE TYPE "CheckKind" AS ENUM ('register', 'contact', 'identity', 'video');

-- CreateEnum
CREATE TYPE "VideoCheckStatus" AS ENUM ('booked', 'done', 'cancelled');

-- AlterTable
ALTER TABLE "Firm" ADD COLUMN     "payoutName" TEXT,
ADD COLUMN     "recheckDueOn" DATE;

-- AlterTable
ALTER TABLE "LawyerProfile" ADD COLUMN     "recheckDueOn" DATE;

-- CreateTable
CREATE TABLE "VerificationCheck" (
    "id" UUID NOT NULL,
    "firmId" UUID NOT NULL,
    "lawyerId" UUID,
    "kind" "CheckKind" NOT NULL,
    "items" TEXT[],
    "checkedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VerificationCheck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Recheck" (
    "id" UUID NOT NULL,
    "firmId" UUID NOT NULL,
    "lawyerId" UUID,
    "dueOn" DATE NOT NULL,
    "result" TEXT,
    "reason" TEXT,
    "doneAt" TIMESTAMP(3),
    "doneById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Recheck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VerifierHours" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "weekday" INTEGER NOT NULL,
    "startMinute" INTEGER NOT NULL,
    "endMinute" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VerifierHours_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VideoCheck" (
    "id" UUID NOT NULL,
    "firmId" UUID NOT NULL,
    "verifierId" UUID NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "status" "VideoCheckStatus" NOT NULL DEFAULT 'booked',
    "rescheduled" BOOLEAN NOT NULL DEFAULT false,
    "roomName" TEXT,
    "roomUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VideoCheck_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VerificationCheck_firmId_idx" ON "VerificationCheck"("firmId");

-- CreateIndex
CREATE INDEX "VerificationCheck_lawyerId_idx" ON "VerificationCheck"("lawyerId");

-- CreateIndex
CREATE INDEX "Recheck_firmId_idx" ON "Recheck"("firmId");

-- CreateIndex
CREATE INDEX "Recheck_lawyerId_idx" ON "Recheck"("lawyerId");

-- CreateIndex
CREATE INDEX "Recheck_doneAt_dueOn_idx" ON "Recheck"("doneAt", "dueOn");

-- CreateIndex
CREATE INDEX "VerifierHours_userId_idx" ON "VerifierHours"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "VideoCheck_roomName_key" ON "VideoCheck"("roomName");

-- CreateIndex
CREATE INDEX "VideoCheck_firmId_idx" ON "VideoCheck"("firmId");

-- CreateIndex
CREATE INDEX "VideoCheck_verifierId_startsAt_idx" ON "VideoCheck"("verifierId", "startsAt");

-- AddForeignKey
ALTER TABLE "VerificationCheck" ADD CONSTRAINT "VerificationCheck_firmId_fkey" FOREIGN KEY ("firmId") REFERENCES "Firm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerificationCheck" ADD CONSTRAINT "VerificationCheck_lawyerId_fkey" FOREIGN KEY ("lawyerId") REFERENCES "LawyerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Recheck" ADD CONSTRAINT "Recheck_firmId_fkey" FOREIGN KEY ("firmId") REFERENCES "Firm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Recheck" ADD CONSTRAINT "Recheck_lawyerId_fkey" FOREIGN KEY ("lawyerId") REFERENCES "LawyerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VerifierHours" ADD CONSTRAINT "VerifierHours_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VideoCheck" ADD CONSTRAINT "VideoCheck_firmId_fkey" FOREIGN KEY ("firmId") REFERENCES "Firm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VideoCheck" ADD CONSTRAINT "VideoCheck_verifierId_fkey" FOREIGN KEY ("verifierId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Data: an existing register confirmation becomes a contact check on the firm.
INSERT INTO "VerificationCheck" ("id", "firmId", "kind", "items", "checkedById", "createdAt", "updatedAt")
SELECT gen_random_uuid(), "id", 'contact', '{}', "registerConfirmedById", "registerConfirmedAt", CURRENT_TIMESTAMP
FROM "Firm" WHERE "registerConfirmedAt" IS NOT NULL;

-- Data: approved BSB, CILEx and IAA accounts and lawyers get a re-check 90 days from now.
UPDATE "Firm" SET "recheckDueOn" = CURRENT_DATE + 90
WHERE "status" = 'approved' AND "regulator" IN ('bsb', 'cilex', 'iaa');
UPDATE "LawyerProfile" l SET "recheckDueOn" = CURRENT_DATE + 90
FROM "Firm" f
WHERE l."firmId" = f."id" AND f."accountType" = 'firm'
  AND l."status" = 'approved' AND l."regulator" IN ('bsb', 'cilex', 'iaa');

-- The confirmation now lives in the check records.
ALTER TABLE "Firm" DROP COLUMN "registerConfirmedAt",
DROP COLUMN "registerConfirmedById";
