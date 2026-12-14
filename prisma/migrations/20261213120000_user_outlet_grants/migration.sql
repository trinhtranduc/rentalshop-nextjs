-- #1763 Outlets an OUTLET_ADMIN manages users in, beyond the home "User"."outletId". Additive: one new table, no backfill
-- (an admin with no row keeps today's single outlet). Old code never reads it, so a rollback runs on this schema.
CREATE TABLE "UserOutletGrant" (
    "userId" INTEGER NOT NULL,
    "outletId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserOutletGrant_pkey" PRIMARY KEY ("userId","outletId")
);

CREATE INDEX "UserOutletGrant_outletId_idx" ON "UserOutletGrant"("outletId");

ALTER TABLE "UserOutletGrant" ADD CONSTRAINT "UserOutletGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "UserOutletGrant" ADD CONSTRAINT "UserOutletGrant_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE CASCADE ON UPDATE CASCADE;
