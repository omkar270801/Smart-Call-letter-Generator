-- AlterTable
ALTER TABLE "CallLetter" ADD COLUMN "generatedPdfPath" TEXT;
ALTER TABLE "CallLetter" ADD COLUMN "templateId" TEXT;
ALTER TABLE "CallLetter" ADD COLUMN "candidateId" TEXT;

-- CreateIndex
CREATE INDEX "CallLetter_templateId_idx" ON "CallLetter"("templateId");
CREATE INDEX "CallLetter_candidateId_idx" ON "CallLetter"("candidateId");
