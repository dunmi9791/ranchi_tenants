-- CreateEnum
CREATE TYPE "MeterVendType" AS ENUM ('STRONPOWER', 'TUYA');

-- CreateEnum
CREATE TYPE "TuyaCreditStatus" AS ENUM ('PENDING', 'CREDITED', 'FAILED');

-- AlterTable
ALTER TABLE "Meter" ADD COLUMN     "lastBalanceKwh" DOUBLE PRECISION,
ADD COLUMN     "lastCurrentA" DOUBLE PRECISION,
ADD COLUMN     "lastFault" INTEGER,
ADD COLUMN     "lastLeakageMa" INTEGER,
ADD COLUMN     "lastOnline" BOOLEAN,
ADD COLUMN     "lastPowerW" DOUBLE PRECISION,
ADD COLUMN     "lastPrepaidOn" BOOLEAN,
ADD COLUMN     "lastRelayOn" BOOLEAN,
ADD COLUMN     "lastStatusAt" TIMESTAMP(3),
ADD COLUMN     "lastTempC" INTEGER,
ADD COLUMN     "lastTotalKwh" DOUBLE PRECISION,
ADD COLUMN     "lastVoltageV" DOUBLE PRECISION,
ADD COLUMN     "tuyaDeviceId" TEXT,
ADD COLUMN     "vendType" "MeterVendType" NOT NULL DEFAULT 'STRONPOWER';

-- AlterTable
ALTER TABLE "Purchase" ADD COLUMN     "vendType" "MeterVendType" NOT NULL DEFAULT 'STRONPOWER';

-- CreateTable
CREATE TABLE "TuyaCredit" (
    "id" TEXT NOT NULL,
    "meterId" TEXT NOT NULL,
    "purchaseId" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "kwhAmount" DOUBLE PRECISION NOT NULL,
    "chargeValue" INTEGER NOT NULL,
    "status" "TuyaCreditStatus" NOT NULL DEFAULT 'PENDING',
    "commandResponse" TEXT,
    "balanceBefore" DOUBLE PRECISION,
    "balanceAfter" DOUBLE PRECISION,
    "errorMessage" TEXT,
    "attemptedAt" TIMESTAMP(3),
    "creditedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TuyaCredit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TuyaCredit_purchaseId_key" ON "TuyaCredit"("purchaseId");

-- CreateIndex
CREATE UNIQUE INDEX "TuyaCredit_idempotencyKey_key" ON "TuyaCredit"("idempotencyKey");

-- CreateIndex
CREATE INDEX "TuyaCredit_meterId_idx" ON "TuyaCredit"("meterId");

-- CreateIndex
CREATE INDEX "TuyaCredit_status_idx" ON "TuyaCredit"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Meter_tuyaDeviceId_key" ON "Meter"("tuyaDeviceId");

-- AddForeignKey
ALTER TABLE "TuyaCredit" ADD CONSTRAINT "TuyaCredit_meterId_fkey" FOREIGN KEY ("meterId") REFERENCES "Meter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TuyaCredit" ADD CONSTRAINT "TuyaCredit_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE SET NULL ON UPDATE CASCADE;
