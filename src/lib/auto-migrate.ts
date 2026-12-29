import { prisma } from './prisma';

let isMigrated = false;
let isNotificationMigrated = false;
let isAiGradingMigrated = false;

export async function ensureDbColumns() {
    if (isMigrated) return;
    try {
        // Run self-healing ALTER TABLE to ensure required columns exist in the database
        await prisma.$executeRawUnsafe(`ALTER TABLE "Submission" ADD COLUMN IF NOT EXISTS "teacherTag" TEXT;`);
        await prisma.$executeRawUnsafe(`ALTER TABLE "Submission" ADD COLUMN IF NOT EXISTS "teacherNote" TEXT;`);
        await prisma.$executeRawUnsafe(`ALTER TABLE "Assignment" ADD COLUMN IF NOT EXISTS "enableDriveUpload" BOOLEAN NOT NULL DEFAULT false;`);
        await prisma.$executeRawUnsafe(`ALTER TABLE "Assignment" ADD COLUMN IF NOT EXISTS "driveFolderUrl" TEXT;`);
        await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "Submission_teacherTag_idx" ON "Submission"("teacherTag");`);
        isMigrated = true;
        console.log("Database self-healing columns migration verified successfully.");
    } catch (err) {
        console.error("ensureDbColumns auto-migration error:", err);
    }
}

export async function ensureNotificationTables() {
    if (isNotificationMigrated) return;
    try {
        await prisma.$executeRawUnsafe(`
            CREATE TABLE IF NOT EXISTS "Notification" (
                "id" TEXT NOT NULL,
                "userId" TEXT NOT NULL,
                "senderId" TEXT,
                "batchKey" TEXT,
                "title" TEXT NOT NULL,
                "message" TEXT NOT NULL,
                "type" TEXT NOT NULL,
                "link" TEXT,
                "isRead" BOOLEAN NOT NULL DEFAULT false,
                "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
                CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
            );
        `);
        await prisma.$executeRawUnsafe(`ALTER TABLE "Notification" ADD COLUMN IF NOT EXISTS "senderId" TEXT;`);
        await prisma.$executeRawUnsafe(`ALTER TABLE "Notification" ADD COLUMN IF NOT EXISTS "batchKey" TEXT;`);
        await prisma.$executeRawUnsafe(`
            CREATE TABLE IF NOT EXISTS "PushSubscription" (
                "id" TEXT NOT NULL,
                "userId" TEXT NOT NULL,
                "endpoint" TEXT NOT NULL,
                "p256dh" TEXT NOT NULL,
                "auth" TEXT NOT NULL,
                "userAgent" TEXT,
                "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
                CONSTRAINT "PushSubscription_pkey" PRIMARY KEY ("id")
            );
        `);
        await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "Notification_userId_isRead_createdAt_idx" ON "Notification"("userId", "isRead", "createdAt");`);
        await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "Notification_userId_type_link_idx" ON "Notification"("userId", "type", "link");`);
        await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "Notification_senderId_createdAt_idx" ON "Notification"("senderId", "createdAt");`);
        await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "Notification_batchKey_idx" ON "Notification"("batchKey");`);
        await prisma.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "PushSubscription_endpoint_key" ON "PushSubscription"("endpoint");`);
        await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "PushSubscription_userId_idx" ON "PushSubscription"("userId");`);
        await prisma.$executeRawUnsafe(`
            DO $$
            BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Notification_userId_fkey') THEN
                    ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey"
                        FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
                END IF;
                IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PushSubscription_userId_fkey') THEN
                    ALTER TABLE "PushSubscription" ADD CONSTRAINT "PushSubscription_userId_fkey"
                        FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
                END IF;
            END $$;
        `);
        isNotificationMigrated = true;
    } catch (err) {
        console.error("ensureNotificationTables auto-migration error:", err);
    }
}

export async function ensureAiGradingTables() {
    if (isAiGradingMigrated) return;
    try {
        await prisma.$executeRawUnsafe(`ALTER TABLE "Assignment" ADD COLUMN IF NOT EXISTS "aiReviewEnabled" BOOLEAN NOT NULL DEFAULT false;`);
        await prisma.$executeRawUnsafe(`ALTER TABLE "Assignment" ADD COLUMN IF NOT EXISTS "aiRubricJson" JSONB;`);
        await prisma.$executeRawUnsafe(`ALTER TABLE "Assignment" ADD COLUMN IF NOT EXISTS "aiRubricSourceName" TEXT;`);
        await prisma.$executeRawUnsafe(`ALTER TABLE "Assignment" ADD COLUMN IF NOT EXISTS "aiGradingNotes" TEXT;`);
        await prisma.$executeRawUnsafe(`ALTER TABLE "Assignment" ADD COLUMN IF NOT EXISTS "aiRubricUpdatedAt" TIMESTAMP(3);`);
        await prisma.$executeRawUnsafe(`ALTER TABLE "Assignment" ADD COLUMN IF NOT EXISTS "assignmentGroupId" TEXT;`);
        await prisma.$executeRawUnsafe(`ALTER TABLE "Assignment" ADD COLUMN IF NOT EXISTS "similarityThreshold" INTEGER NOT NULL DEFAULT 80;`);
        await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "Assignment_assignmentGroupId_idx" ON "Assignment"("assignmentGroupId");`);

        await prisma.$executeRawUnsafe(`ALTER TABLE "Submission" ADD COLUMN IF NOT EXISTS "driveFileId" TEXT;`);
        await prisma.$executeRawUnsafe(`ALTER TABLE "Submission" ADD COLUMN IF NOT EXISTS "sourceType" TEXT;`);
        await prisma.$executeRawUnsafe(`ALTER TABLE "Submission" ADD COLUMN IF NOT EXISTS "fileMimeType" TEXT;`);
        await prisma.$executeRawUnsafe(`ALTER TABLE "Submission" ADD COLUMN IF NOT EXISTS "extractedText" TEXT;`);
        await prisma.$executeRawUnsafe(`ALTER TABLE "Submission" ADD COLUMN IF NOT EXISTS "extractedTextHash" TEXT;`);
        await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "Submission_extractedTextHash_idx" ON "Submission"("extractedTextHash");`);

        await prisma.$executeRawUnsafe(`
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
        `);
        await prisma.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "TeacherAiSetting_teacherId_key" ON "TeacherAiSetting"("teacherId");`);

        await prisma.$executeRawUnsafe(`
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
        `);
        await prisma.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "SubmissionAiReview_submissionId_key" ON "SubmissionAiReview"("submissionId");`);
        await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "SubmissionAiReview_status_idx" ON "SubmissionAiReview"("status");`);

        await prisma.$executeRawUnsafe(`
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
        `);
        await prisma.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "SubmissionSimilarity_submissionId_key" ON "SubmissionSimilarity"("submissionId");`);
        await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "SubmissionSimilarity_isFlagged_idx" ON "SubmissionSimilarity"("isFlagged");`);
        await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "SubmissionSimilarity_topSimilarityPct_idx" ON "SubmissionSimilarity"("topSimilarityPct");`);

        await prisma.$executeRawUnsafe(`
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
        `);

        isAiGradingMigrated = true;
    } catch (err) {
        console.error("ensureAiGradingTables auto-migration error:", err);
    }
}
