-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Candidate" (
    "id" TEXT NOT NULL,
    "applicationNumber" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "mobile" TEXT,
    "position" TEXT,
    "isGovernmentEmployee" BOOLEAN NOT NULL DEFAULT false,
    "hasDistanceEducation" BOOLEAN NOT NULL DEFAULT false,
    "hasCGPA" BOOLEAN NOT NULL DEFAULT false,
    "candidateType" TEXT NOT NULL DEFAULT 'experienced',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Candidate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallLetter" (
    "id" TEXT NOT NULL,
    "applicationNumber" TEXT NOT NULL,
    "candidateName" TEXT NOT NULL,
    "position" TEXT NOT NULL,
    "advertisementNumber" TEXT NOT NULL,
    "advertisementDate" TEXT NOT NULL,
    "invitationDate" TEXT NOT NULL,
    "invitationDay" TEXT NOT NULL,
    "reportingTime" TEXT NOT NULL,
    "venue" TEXT NOT NULL,
    "reportingLocation" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "mobileNumber" TEXT NOT NULL,
    "selectionProcess" TEXT[],
    "requiredDocuments" TEXT[],
    "clauseToggles" JSONB NOT NULL,
    "isGovernmentEmployee" BOOLEAN NOT NULL DEFAULT false,
    "hasDistanceEducation" BOOLEAN NOT NULL DEFAULT false,
    "hasCGPA" BOOLEAN NOT NULL DEFAULT false,
    "candidateType" TEXT NOT NULL DEFAULT 'experienced',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CallLetter_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Candidate_applicationNumber_key" ON "Candidate"("applicationNumber");

-- CreateIndex
CREATE INDEX "CallLetter_createdBy_idx" ON "CallLetter"("createdBy");

-- AddForeignKey
ALTER TABLE "CallLetter" ADD CONSTRAINT "CallLetter_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
