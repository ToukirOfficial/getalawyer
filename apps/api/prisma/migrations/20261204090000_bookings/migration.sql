-- CreateEnum
CREATE TYPE "BookingType" AS ENUM ('instant', 'scheduled');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('requested', 'confirmed', 'in_progress', 'completed', 'declined', 'expired', 'cancelled', 'no_show_client', 'no_show_firm', 'refunded');

-- CreateEnum
CREATE TYPE "BookingSource" AS ENUM ('marketplace', 'firm_link');

-- CreateEnum
CREATE TYPE "FeeType" AS ENUM ('none', 'new_client', 'processing');

-- CreateEnum
CREATE TYPE "FeeStatus" AS ENUM ('pending', 'earned', 'void');

-- CreateEnum
CREATE TYPE "CheckoutStatus" AS ENUM ('open', 'completed', 'abandoned');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('succeeded', 'refunded', 'partly_refunded');

-- CreateTable
CREATE TABLE "Checkout" (
    "id" UUID NOT NULL,
    "firmId" UUID NOT NULL,
    "serviceId" UUID NOT NULL,
    "lawyerId" UUID NOT NULL,
    "mode" "ServiceMode" NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "source" "BookingSource" NOT NULL,
    "status" "CheckoutStatus" NOT NULL DEFAULT 'open',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "clientName" TEXT NOT NULL,
    "clientEmail" TEXT NOT NULL,
    "clientPhone" TEXT NOT NULL,
    "summary" TEXT,
    "isNewClient" BOOLEAN NOT NULL,
    "priceType" "PriceType" NOT NULL,
    "pricePence" INTEGER NOT NULL,
    "chargedPence" INTEGER NOT NULL,
    "feeType" "FeeType" NOT NULL,
    "feePence" INTEGER NOT NULL,
    "applicationFeePence" INTEGER NOT NULL,
    "invoiceFeePence" INTEGER NOT NULL,
    "stripePaymentIntentId" TEXT,
    "termsVersion" TEXT NOT NULL,
    "privacyVersion" TEXT NOT NULL,
    "crisisAccepted" BOOLEAN NOT NULL DEFAULT false,
    "ip" TEXT NOT NULL,
    "bookingId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Checkout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Booking" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "firmId" UUID NOT NULL,
    "lawyerId" UUID NOT NULL,
    "serviceId" UUID,
    "type" "BookingType" NOT NULL,
    "mode" "ServiceMode" NOT NULL,
    "status" "BookingStatus" NOT NULL,
    "source" "BookingSource" NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "serviceName" TEXT NOT NULL,
    "officeAddress" TEXT,
    "clientName" TEXT NOT NULL,
    "clientEmail" TEXT NOT NULL,
    "clientPhone" TEXT NOT NULL,
    "summary" TEXT,
    "tokenHash" TEXT NOT NULL,
    "isNewClient" BOOLEAN NOT NULL,
    "priceType" "PriceType" NOT NULL,
    "pricePence" INTEGER NOT NULL,
    "chargedPence" INTEGER NOT NULL,
    "feeType" "FeeType" NOT NULL,
    "feePence" INTEGER NOT NULL,
    "applicationFeePence" INTEGER NOT NULL,
    "invoiceFeePence" INTEGER NOT NULL,
    "feeStatus" "FeeStatus" NOT NULL DEFAULT 'pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Booking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookingEvent" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "firmId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookingEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "firmId" UUID NOT NULL,
    "stripePaymentIntentId" TEXT NOT NULL,
    "amountPence" INTEGER NOT NULL,
    "applicationFeePence" INTEGER NOT NULL,
    "refundedPence" INTEGER NOT NULL DEFAULT 0,
    "status" "PaymentStatus" NOT NULL DEFAULT 'succeeded',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Checkout_stripePaymentIntentId_key" ON "Checkout"("stripePaymentIntentId");

-- CreateIndex
CREATE UNIQUE INDEX "Checkout_bookingId_key" ON "Checkout"("bookingId");

-- CreateIndex
CREATE INDEX "Checkout_lawyerId_status_expiresAt_idx" ON "Checkout"("lawyerId", "status", "expiresAt");

-- CreateIndex
CREATE INDEX "Checkout_firmId_idx" ON "Checkout"("firmId");

-- CreateIndex
CREATE UNIQUE INDEX "Booking_reference_key" ON "Booking"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "Booking_tokenHash_key" ON "Booking"("tokenHash");

-- CreateIndex
CREATE INDEX "Booking_firmId_startsAt_idx" ON "Booking"("firmId", "startsAt");

-- CreateIndex
CREATE INDEX "Booking_lawyerId_startsAt_idx" ON "Booking"("lawyerId", "startsAt");

-- CreateIndex
CREATE INDEX "Booking_firmId_clientEmail_idx" ON "Booking"("firmId", "clientEmail");

-- CreateIndex
CREATE INDEX "Booking_firmId_clientPhone_idx" ON "Booking"("firmId", "clientPhone");

-- CreateIndex
CREATE INDEX "BookingEvent_bookingId_createdAt_idx" ON "BookingEvent"("bookingId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_bookingId_key" ON "Payment"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_stripePaymentIntentId_key" ON "Payment"("stripePaymentIntentId");

-- CreateIndex
CREATE INDEX "Payment_firmId_idx" ON "Payment"("firmId");

-- AddForeignKey
ALTER TABLE "Checkout" ADD CONSTRAINT "Checkout_firmId_fkey" FOREIGN KEY ("firmId") REFERENCES "Firm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Checkout" ADD CONSTRAINT "Checkout_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Checkout" ADD CONSTRAINT "Checkout_lawyerId_fkey" FOREIGN KEY ("lawyerId") REFERENCES "LawyerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_firmId_fkey" FOREIGN KEY ("firmId") REFERENCES "Firm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_lawyerId_fkey" FOREIGN KEY ("lawyerId") REFERENCES "LawyerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingEvent" ADD CONSTRAINT "BookingEvent_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- No double booking (S-05): two live bookings for the same lawyer can never overlap, whatever
-- the application does. Prisma cannot express this, so it is written here.
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE "Booking"
  ADD CONSTRAINT "Booking_no_overlap"
  EXCLUDE USING gist ("lawyerId" WITH =, tsrange("startsAt", "endsAt") WITH &&)
  WHERE (status IN ('requested', 'confirmed', 'in_progress'));
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_ends_after_start" CHECK ("endsAt" > "startsAt");
