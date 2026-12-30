-- CreateEnum
CREATE TYPE "MeterDriverKind" AS ENUM ('CLOUD', 'LOCAL');

-- CreateTable
CREATE TABLE "Site" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "lanSubnet" TEXT NOT NULL,
    "netbirdPeer" TEXT,
    "notes" TEXT,
    "driver" "MeterDriverKind" NOT NULL DEFAULT 'CLOUD',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Site_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Site_name_key" ON "Site"("name");

-- AlterTable
ALTER TABLE "Meter" ADD COLUMN     "siteId" TEXT,
ADD COLUMN     "localIp" TEXT,
ADD COLUMN     "localProtocolVersion" TEXT,
ADD COLUMN     "localKeyEncrypted" TEXT,
ADD COLUMN     "driver" "MeterDriverKind";

-- CreateIndex
CREATE INDEX "Meter_siteId_idx" ON "Meter"("siteId");

-- AddForeignKey
ALTER TABLE "Meter" ADD CONSTRAINT "Meter_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE SET NULL ON UPDATE CASCADE;
