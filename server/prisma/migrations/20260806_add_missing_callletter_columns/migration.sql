-- AlterTable - Add missing columns to CallLetter that exist in schema.prisma but were missing from DB

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='CallLetter' AND column_name='officerName') THEN
        ALTER TABLE "CallLetter" ADD COLUMN "officerName" TEXT NOT NULL DEFAULT '';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='CallLetter' AND column_name='officerDesignation') THEN
        ALTER TABLE "CallLetter" ADD COLUMN "officerDesignation" TEXT NOT NULL DEFAULT 'Senior Executive Officer (Admin & HR)';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='CallLetter' AND column_name='attendanceDeadline') THEN
        ALTER TABLE "CallLetter" ADD COLUMN "attendanceDeadline" TEXT NOT NULL DEFAULT '';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='CallLetter' AND column_name='photoUrl') THEN
        ALTER TABLE "CallLetter" ADD COLUMN "photoUrl" TEXT;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='CallLetter' AND column_name='customDocuments') THEN
        ALTER TABLE "CallLetter" ADD COLUMN "customDocuments" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='CallLetter' AND column_name='paragraphOverrides') THEN
        ALTER TABLE "CallLetter" ADD COLUMN "paragraphOverrides" JSONB NOT NULL DEFAULT '{}'::jsonb;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='CallLetter' AND column_name='qrCode') THEN
        ALTER TABLE "CallLetter" ADD COLUMN "qrCode" TEXT;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='CallLetter' AND column_name='digitalSignature') THEN
        ALTER TABLE "CallLetter" ADD COLUMN "digitalSignature" TEXT;
    END IF;
END $$;
