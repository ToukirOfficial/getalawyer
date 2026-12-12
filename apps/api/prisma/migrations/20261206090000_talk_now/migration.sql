-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "acceptBy" TIMESTAMP(3),
ADD COLUMN     "blockMinutes" INTEGER,
ADD COLUMN     "joinBy" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Checkout" ADD COLUMN     "blockMinutes" INTEGER,
ADD COLUMN     "type" "BookingType" NOT NULL DEFAULT 'scheduled',
ALTER COLUMN "serviceId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "PushSubscription" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PushSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PushSubscription_endpoint_key" ON "PushSubscription"("endpoint");

-- CreateIndex
CREATE INDEX "PushSubscription_userId_idx" ON "PushSubscription"("userId");

-- AddForeignKey
ALTER TABLE "PushSubscription" ADD CONSTRAINT "PushSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

