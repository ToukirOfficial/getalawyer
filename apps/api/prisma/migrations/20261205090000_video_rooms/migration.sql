-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "clientJoinedAt" TIMESTAMP(3),
ADD COLUMN     "lawyerJoinedAt" TIMESTAMP(3),
ADD COLUMN     "roomName" TEXT,
ADD COLUMN     "roomUrl" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Booking_roomName_key" ON "Booking"("roomName");

