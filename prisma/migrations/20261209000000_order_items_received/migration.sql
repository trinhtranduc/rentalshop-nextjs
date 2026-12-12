-- #1744 "Nhận đồ, trả sau": items received, money settled later. Additive, nullable, no backfill.
ALTER TABLE "Order" ADD COLUMN "itemsReceivedAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "itemsReceivedByName" TEXT;
ALTER TABLE "Order" ADD COLUMN "itemsComplete" BOOLEAN;
