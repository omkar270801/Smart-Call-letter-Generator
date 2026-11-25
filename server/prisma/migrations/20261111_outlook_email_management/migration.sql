CREATE TABLE "ConnectedMailbox" (
    "id" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "displayName" TEXT,
    "tenantId" TEXT NOT NULL,
    "connectedBy" TEXT NOT NULL,
    "encryptedAccessToken" TEXT NOT NULL,
    "encryptedRefreshToken" TEXT NOT NULL,
    "accessTokenExpiresAt" TIMESTAMP(3) NOT NULL,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ConnectedMailbox_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EmailConversation" (
    "id" TEXT NOT NULL,
    "mailboxId" TEXT,
    "graphConversationId" TEXT,
    "subject" TEXT NOT NULL,
    "candidateId" TEXT,
    "callLetterId" TEXT,
    "lastMessageAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "EmailConversation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EmailMessage" (
    "id" TEXT NOT NULL,
    "mailboxId" TEXT,
    "conversationRecordId" TEXT,
    "graphMessageId" TEXT,
    "graphConversationId" TEXT,
    "internetMessageId" TEXT,
    "inReplyTo" TEXT,
    "references" TEXT,
    "folder" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'GRAPH',
    "senderName" TEXT,
    "senderEmail" TEXT,
    "toRecipients" JSONB NOT NULL DEFAULT '[]',
    "ccRecipients" JSONB NOT NULL DEFAULT '[]',
    "subject" TEXT NOT NULL,
    "bodyPreview" TEXT NOT NULL DEFAULT '',
    "receivedDateTime" TIMESTAMP(3),
    "sentDateTime" TIMESTAMP(3),
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "isStarred" BOOLEAN NOT NULL DEFAULT false,
    "hasAttachments" BOOLEAN NOT NULL DEFAULT false,
    "candidateId" TEXT,
    "callLetterId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "EmailMessage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EmailAttachment" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "graphAttachmentId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contentType" TEXT NOT NULL DEFAULT 'application/octet-stream',
    "size" INTEGER NOT NULL DEFAULT 0,
    "isInline" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EmailAttachment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EmailSyncState" (
    "id" TEXT NOT NULL,
    "mailboxId" TEXT NOT NULL,
    "folder" TEXT NOT NULL,
    "deltaLink" TEXT,
    "lastSyncedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "EmailSyncState_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EmailAuditLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "messageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EmailAuditLog_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ConnectedMailbox_address_key" ON "ConnectedMailbox"("address");
CREATE INDEX "ConnectedMailbox_connectedBy_idx" ON "ConnectedMailbox"("connectedBy");
CREATE UNIQUE INDEX "EmailConversation_mailboxId_graphConversationId_key" ON "EmailConversation"("mailboxId", "graphConversationId");
CREATE INDEX "EmailConversation_candidateId_idx" ON "EmailConversation"("candidateId");
CREATE INDEX "EmailConversation_callLetterId_idx" ON "EmailConversation"("callLetterId");
CREATE INDEX "EmailConversation_lastMessageAt_idx" ON "EmailConversation"("lastMessageAt");
CREATE UNIQUE INDEX "EmailMessage_graphMessageId_key" ON "EmailMessage"("graphMessageId");
CREATE INDEX "EmailMessage_mailboxId_folder_receivedDateTime_idx" ON "EmailMessage"("mailboxId", "folder", "receivedDateTime");
CREATE INDEX "EmailMessage_graphConversationId_idx" ON "EmailMessage"("graphConversationId");
CREATE INDEX "EmailMessage_internetMessageId_idx" ON "EmailMessage"("internetMessageId");
CREATE INDEX "EmailMessage_candidateId_idx" ON "EmailMessage"("candidateId");
CREATE INDEX "EmailMessage_callLetterId_idx" ON "EmailMessage"("callLetterId");
CREATE UNIQUE INDEX "EmailAttachment_messageId_graphAttachmentId_key" ON "EmailAttachment"("messageId", "graphAttachmentId");
CREATE UNIQUE INDEX "EmailSyncState_mailboxId_folder_key" ON "EmailSyncState"("mailboxId", "folder");
CREATE INDEX "EmailAuditLog_userId_createdAt_idx" ON "EmailAuditLog"("userId", "createdAt");

ALTER TABLE "EmailConversation" ADD CONSTRAINT "EmailConversation_mailboxId_fkey"
    FOREIGN KEY ("mailboxId") REFERENCES "ConnectedMailbox"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmailConversation" ADD CONSTRAINT "EmailConversation_candidateId_fkey"
    FOREIGN KEY ("candidateId") REFERENCES "Candidate"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EmailConversation" ADD CONSTRAINT "EmailConversation_callLetterId_fkey"
    FOREIGN KEY ("callLetterId") REFERENCES "CallLetter"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EmailMessage" ADD CONSTRAINT "EmailMessage_mailboxId_fkey"
    FOREIGN KEY ("mailboxId") REFERENCES "ConnectedMailbox"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmailMessage" ADD CONSTRAINT "EmailMessage_conversationRecordId_fkey"
    FOREIGN KEY ("conversationRecordId") REFERENCES "EmailConversation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EmailAttachment" ADD CONSTRAINT "EmailAttachment_messageId_fkey"
    FOREIGN KEY ("messageId") REFERENCES "EmailMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmailSyncState" ADD CONSTRAINT "EmailSyncState_mailboxId_fkey"
    FOREIGN KEY ("mailboxId") REFERENCES "ConnectedMailbox"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmailAuditLog" ADD CONSTRAINT "EmailAuditLog_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ConnectedMailbox" ADD CONSTRAINT "ConnectedMailbox_connectedBy_fkey"
    FOREIGN KEY ("connectedBy") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmailMessage" ADD CONSTRAINT "EmailMessage_candidateId_fkey"
    FOREIGN KEY ("candidateId") REFERENCES "Candidate"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "EmailMessage" ADD CONSTRAINT "EmailMessage_callLetterId_fkey"
    FOREIGN KEY ("callLetterId") REFERENCES "CallLetter"("id") ON DELETE SET NULL ON UPDATE CASCADE;
