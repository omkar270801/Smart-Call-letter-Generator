ALTER TABLE "RecruitmentTemplate"
  ADD COLUMN "description" TEXT,
  ADD COLUMN "type" TEXT NOT NULL DEFAULT 'APPLICATION',
  ADD COLUMN "position" TEXT,
  ADD COLUMN "documentPath" TEXT,
  ADD COLUMN "fieldMapping" JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN "templateData" JSONB NOT NULL DEFAULT '{}';

ALTER TABLE "CallLetter"
  ADD COLUMN "templateSnapshot" JSONB,
  ADD COLUMN "generatedDocxPath" TEXT;
