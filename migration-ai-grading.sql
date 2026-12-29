-- Migration: AI Auto-Grading (BYOK Multi-Provider) & Cross-Class Similarity Detection

-- 1. Assignment columns
ALTER TABLE "Assignment" ADD COLUMN IF NOT EXISTS "aiReviewEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Assignment" ADD COLUMN IF NOT EXISTS "aiRubricJson" JSONB;
ALTER TABLE "Assignment" ADD COLUMN IF NOT EXISTS "aiRubricSourceName" TEXT;
ALTER TABLE "Assignment" ADD COLUMN IF NOT EXISTS "aiGradingNotes" TEXT;
ALTER TABLE "Assignment" ADD COLUMN IF NOT EXISTS "aiRubricUpdatedAt" TIMESTAMP(3);
ALTER TABLE "Assignment" ADD COLUMN IF NOT EXISTS "assignmentGroupId" TEXT;
ALTER TABLE "Assignment" ADD COLUMN IF NOT EXISTS "similarityThreshold" INTEGER NOT NULL DEFAULT 80;
CREATE INDEX IF NOT EXISTS "Assignment_assignmentGroupId_idx" ON "Assignment"("assignmentGroupId");

-- 2. Submission columns
ALTER TABLE "Submission" ADD COLUMN IF NOT EXISTS "driveFileId" TEXT;
ALTER TABLE "Submission" ADD COLUMN IF NOT EXISTS "sourceType" TEXT;
ALTER TABLE "Submission" ADD COLUMN IF NOT EXISTS "fileMimeType" TEXT;
ALTER TABLE "Submission" ADD COLUMN IF NOT EXISTS "extractedText" TEXT;
ALTER TABLE "Submission" ADD COLUMN IF NOT EXISTS "extractedTextHash" TEXT;
CREATE INDEX IF NOT EXISTS "Submission_extractedTextHash_idx" ON "Submission"("extractedTextHash");

-- 3. TeacherAiSetting table (BYOK per teacher)
CREATE TABLE IF NOT EXISTS "TeacherAiSetting" (
    "id" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'GEMINI',
    "model" TEXT NOT NULL DEFAULT 'gemini-2.5-flash',
    "customBaseUrl" TEXT,
    "apiKeyEncrypted" TEXT NOT NULL,
    "apiKeyHint" TEXT NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "lastTestedAt" TIMESTAMP(3),
    "lastTestStatus" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TeacherAiSetting_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "TeacherAiSetting_teacherId_key" ON "TeacherAiSetting"("teacherId");

-- 4. SubmissionAiReview table
CREATE TABLE IF NOT EXISTS "SubmissionAiReview" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "suggestedGrade" INTEGER,
    "suggestedFeedback" TEXT,
    "breakdownJson" JSONB,
    "confidence" TEXT,
    "flagsJson" JSONB,
    "sourceSummary" TEXT,
    "errorMessage" TEXT,
    "modelUsed" TEXT,
    "inputHash" TEXT,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "reviewedAt" TIMESTAMP(3),
    "teacherAction" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SubmissionAiReview_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "SubmissionAiReview_submissionId_key" ON "SubmissionAiReview"("submissionId");
CREATE INDEX IF NOT EXISTS "SubmissionAiReview_status_idx" ON "SubmissionAiReview"("status");

-- 5. SubmissionSimilarity table
CREATE TABLE IF NOT EXISTS "SubmissionSimilarity" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "topSimilarityPct" INTEGER NOT NULL DEFAULT 0,
    "isFlagged" BOOLEAN NOT NULL DEFAULT false,
    "matchesJson" JSONB,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SubmissionSimilarity_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "SubmissionSimilarity_submissionId_key" ON "SubmissionSimilarity"("submissionId");
CREATE INDEX IF NOT EXISTS "SubmissionSimilarity_isFlagged_idx" ON "SubmissionSimilarity"("isFlagged");
CREATE INDEX IF NOT EXISTS "SubmissionSimilarity_topSimilarityPct_idx" ON "SubmissionSimilarity"("topSimilarityPct");

-- 6. Foreign keys
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TeacherAiSetting_teacherId_fkey') THEN
        ALTER TABLE "TeacherAiSetting" ADD CONSTRAINT "TeacherAiSetting_teacherId_fkey"
            FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SubmissionAiReview_submissionId_fkey') THEN
        ALTER TABLE "SubmissionAiReview" ADD CONSTRAINT "SubmissionAiReview_submissionId_fkey"
            FOREIGN KEY ("submissionId") REFERENCES "Submission"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'SubmissionSimilarity_submissionId_fkey') THEN
        ALTER TABLE "SubmissionSimilarity" ADD CONSTRAINT "SubmissionSimilarity_submissionId_fkey"
            FOREIGN KEY ("submissionId") REFERENCES "Submission"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
