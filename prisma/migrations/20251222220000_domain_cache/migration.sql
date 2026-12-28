-- CreateTable
CREATE TABLE "DomainCache" (
    "domain" TEXT NOT NULL,
    "hasMx" BOOLEAN NOT NULL DEFAULT false,
    "mxHosts" JSONB NOT NULL DEFAULT '[]',
    "isCatchAll" BOOLEAN,
    "resolves" BOOLEAN NOT NULL DEFAULT false,
    "checkedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DomainCache_pkey" PRIMARY KEY ("domain")
);