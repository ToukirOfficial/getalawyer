-- AlterEnum
ALTER TYPE "PlatformRole" ADD VALUE 'verifier';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "linkedFirmId" UUID;

-- CreateIndex
CREATE INDEX "User_linkedFirmId_idx" ON "User"("linkedFirmId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_linkedFirmId_fkey" FOREIGN KEY ("linkedFirmId") REFERENCES "Firm"("id") ON DELETE SET NULL ON UPDATE CASCADE;

