ALTER TABLE "Candidate"
ADD COLUMN "callLetterGenerated" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "callLetterTemplateId" TEXT;

UPDATE "Candidate" AS candidate
SET
  "callLetterGenerated" = true,
  "callLetterTemplateId" = (
    SELECT letter."templateId"
    FROM "CallLetter" AS letter
    WHERE letter."applicationNumber" = candidate."applicationNumber"
      AND letter."templateId" IS NOT NULL
    ORDER BY letter."updatedAt" DESC
    LIMIT 1
  )
WHERE EXISTS (
  SELECT 1
  FROM "CallLetter" AS letter
  WHERE letter."applicationNumber" = candidate."applicationNumber"
    AND letter."templateId" IS NOT NULL
);
