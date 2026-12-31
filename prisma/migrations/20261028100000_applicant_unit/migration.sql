-- AlterTable
ALTER TABLE "Applicant" ADD COLUMN "unitId" TEXT;

-- AddForeignKey
ALTER TABLE "Applicant" ADD CONSTRAINT "Applicant_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE SET NULL ON UPDATE CASCADE;
