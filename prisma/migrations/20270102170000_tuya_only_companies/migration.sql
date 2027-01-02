-- AlterTable
ALTER TABLE "Company" ADD COLUMN "vendType" "MeterVendType" NOT NULL DEFAULT 'STRONPOWER';

-- AlterTable
ALTER TABLE "Company" ALTER COLUMN "stronBaseUrl" DROP NOT NULL,
ALTER COLUMN "stronCompanyName" DROP NOT NULL,
ALTER COLUMN "stronUsername" DROP NOT NULL,
ALTER COLUMN "stronPassword" DROP NOT NULL;
