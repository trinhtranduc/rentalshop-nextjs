-- #1305 Child products (loại). Additive only: one new table, four columns with a default or null on "Product", no backfill.
-- Old code never reads them, so a rollback runs on this schema.
-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "groupId" INTEGER,
ADD COLUMN     "ownPrice" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "variantName" TEXT,
ADD COLUMN     "variantSort" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "ProductGroup" (
    "id" SERIAL NOT NULL,
    "merchantId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "ProductGroup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProductGroup_merchantId_idx" ON "ProductGroup"("merchantId");

-- CreateIndex
CREATE INDEX "Product_groupId_idx" ON "Product"("groupId");

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "ProductGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductGroup" ADD CONSTRAINT "ProductGroup_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

