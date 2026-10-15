-- Align DB column nullability and defaults with simplified schema.prisma (all fields used by template)

DO $$
BEGIN
    -- officerName: ensure NOT NULL with default ''
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='CallLetter' AND column_name='officerName' AND is_nullable='YES') THEN
        UPDATE "CallLetter" SET "officerName" = '' WHERE "officerName" IS NULL;
        ALTER TABLE "CallLetter" ALTER COLUMN "officerName" SET NOT NULL;
        ALTER TABLE "CallLetter" ALTER COLUMN "officerName" SET DEFAULT '';
    END IF;

    -- officerDesignation: ensure NOT NULL with default
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='CallLetter' AND column_name='officerDesignation' AND is_nullable='YES') THEN
        UPDATE "CallLetter" SET "officerDesignation" = 'Senior Executive Officer (Admin & HR)' WHERE "officerDesignation" IS NULL;
        ALTER TABLE "CallLetter" ALTER COLUMN "officerDesignation" SET NOT NULL;
        ALTER TABLE "CallLetter" ALTER COLUMN "officerDesignation" SET DEFAULT 'Senior Executive Officer (Admin & HR)';
    END IF;

    -- attendanceDeadline: ensure NOT NULL with default ''
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='CallLetter' AND column_name='attendanceDeadline' AND is_nullable='YES') THEN
        UPDATE "CallLetter" SET "attendanceDeadline" = '' WHERE "attendanceDeadline" IS NULL;
        ALTER TABLE "CallLetter" ALTER COLUMN "attendanceDeadline" SET NOT NULL;
        ALTER TABLE "CallLetter" ALTER COLUMN "attendanceDeadline" SET DEFAULT '';
    END IF;

    -- selectionProcess: ensure NOT NULL with default empty array
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='CallLetter' AND column_name='selectionProcess' AND is_nullable='YES') THEN
        UPDATE "CallLetter" SET "selectionProcess" = ARRAY[]::TEXT[] WHERE "selectionProcess" IS NULL;
        ALTER TABLE "CallLetter" ALTER COLUMN "selectionProcess" SET NOT NULL;
        ALTER TABLE "CallLetter" ALTER COLUMN "selectionProcess" SET DEFAULT ARRAY[]::TEXT[];
    END IF;

    -- requiredDocuments: ensure NOT NULL with default empty array
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='CallLetter' AND column_name='requiredDocuments' AND is_nullable='YES') THEN
        UPDATE "CallLetter" SET "requiredDocuments" = ARRAY[]::TEXT[] WHERE "requiredDocuments" IS NULL;
        ALTER TABLE "CallLetter" ALTER COLUMN "requiredDocuments" SET NOT NULL;
        ALTER TABLE "CallLetter" ALTER COLUMN "requiredDocuments" SET DEFAULT ARRAY[]::TEXT[];
    END IF;

    -- customDocuments: ensure NOT NULL with default empty array
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='CallLetter' AND column_name='customDocuments' AND is_nullable='YES') THEN
        UPDATE "CallLetter" SET "customDocuments" = ARRAY[]::TEXT[] WHERE "customDocuments" IS NULL;
        ALTER TABLE "CallLetter" ALTER COLUMN "customDocuments" SET NOT NULL;
        ALTER TABLE "CallLetter" ALTER COLUMN "customDocuments" SET DEFAULT ARRAY[]::TEXT[];
    END IF;

    -- clauseToggles: ensure NOT NULL + JSONB default {}
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='CallLetter' AND column_name='clauseToggles' AND is_nullable='YES') THEN
        UPDATE "CallLetter" SET "clauseToggles" = '{}'::jsonb WHERE "clauseToggles" IS NULL;
        ALTER TABLE "CallLetter" ALTER COLUMN "clauseToggles" SET NOT NULL;
        ALTER TABLE "CallLetter" ALTER COLUMN "clauseToggles" SET DEFAULT '{}'::jsonb;
    END IF;

    -- paragraphOverrides: ensure NOT NULL + JSONB default {}
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='CallLetter' AND column_name='paragraphOverrides' AND is_nullable='YES') THEN
        UPDATE "CallLetter" SET "paragraphOverrides" = '{}'::jsonb WHERE "paragraphOverrides" IS NULL;
        ALTER TABLE "CallLetter" ALTER COLUMN "paragraphOverrides" SET NOT NULL;
        ALTER TABLE "CallLetter" ALTER COLUMN "paragraphOverrides" SET DEFAULT '{}'::jsonb;
    END IF;
END $$;
