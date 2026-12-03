-- CreateEnum
CREATE TYPE "ServiceMode" AS ENUM ('video', 'phone', 'in_person');

-- CreateEnum
CREATE TYPE "PriceType" AS ENUM ('paid', 'free', 'deposit');

-- AlterTable
ALTER TABLE "Firm" ADD COLUMN     "bufferMinutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "cutoffHours" INTEGER NOT NULL DEFAULT 24,
ADD COLUMN     "minNoticeMinutes" INTEGER NOT NULL DEFAULT 120,
ADD COLUMN     "windowDays" INTEGER NOT NULL DEFAULT 60;

-- CreateTable
CREATE TABLE "Service" (
    "id" UUID NOT NULL,
    "firmId" UUID NOT NULL,
    "areaId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "modes" "ServiceMode"[],
    "priceType" "PriceType" NOT NULL,
    "pricePence" INTEGER NOT NULL,
    "depositPence" INTEGER,
    "included" TEXT NOT NULL,
    "notIncluded" TEXT,
    "keyStages" TEXT,
    "timescale" TEXT,
    "vatNote" TEXT,
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Service_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceLawyer" (
    "serviceId" UUID NOT NULL,
    "lawyerId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServiceLawyer_pkey" PRIMARY KEY ("serviceId","lawyerId")
);

-- CreateTable
CREATE TABLE "TalkNowPrice" (
    "id" UUID NOT NULL,
    "firmId" UUID NOT NULL,
    "minutes" INTEGER NOT NULL,
    "pricePence" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TalkNowPrice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkingHours" (
    "id" UUID NOT NULL,
    "firmId" UUID NOT NULL,
    "lawyerId" UUID NOT NULL,
    "weekday" INTEGER NOT NULL,
    "startMinute" INTEGER NOT NULL,
    "endMinute" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkingHours_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimeOff" (
    "id" UUID NOT NULL,
    "firmId" UUID NOT NULL,
    "lawyerId" UUID NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TimeOff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Setting" (
    "key" TEXT NOT NULL,
    "value" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Setting_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "Service_firmId_idx" ON "Service"("firmId");

-- CreateIndex
CREATE INDEX "Service_areaId_idx" ON "Service"("areaId");

-- CreateIndex
CREATE INDEX "ServiceLawyer_lawyerId_idx" ON "ServiceLawyer"("lawyerId");

-- CreateIndex
CREATE UNIQUE INDEX "TalkNowPrice_firmId_minutes_key" ON "TalkNowPrice"("firmId", "minutes");

-- CreateIndex
CREATE INDEX "WorkingHours_lawyerId_idx" ON "WorkingHours"("lawyerId");

-- CreateIndex
CREATE INDEX "WorkingHours_firmId_idx" ON "WorkingHours"("firmId");

-- CreateIndex
CREATE INDEX "TimeOff_lawyerId_endsAt_idx" ON "TimeOff"("lawyerId", "endsAt");

-- CreateIndex
CREATE INDEX "TimeOff_firmId_idx" ON "TimeOff"("firmId");

-- AddForeignKey
ALTER TABLE "Service" ADD CONSTRAINT "Service_firmId_fkey" FOREIGN KEY ("firmId") REFERENCES "Firm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Service" ADD CONSTRAINT "Service_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "AreaOfLaw"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceLawyer" ADD CONSTRAINT "ServiceLawyer_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceLawyer" ADD CONSTRAINT "ServiceLawyer_lawyerId_fkey" FOREIGN KEY ("lawyerId") REFERENCES "LawyerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TalkNowPrice" ADD CONSTRAINT "TalkNowPrice_firmId_fkey" FOREIGN KEY ("firmId") REFERENCES "Firm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkingHours" ADD CONSTRAINT "WorkingHours_lawyerId_fkey" FOREIGN KEY ("lawyerId") REFERENCES "LawyerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimeOff" ADD CONSTRAINT "TimeOff_lawyerId_fkey" FOREIGN KEY ("lawyerId") REFERENCES "LawyerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

