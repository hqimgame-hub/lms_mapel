import { prisma } from './prisma';

let isMigrated = false;
let isNotificationMigrated = false;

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
