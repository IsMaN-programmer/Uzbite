ALTER TABLE "Order" ADD COLUMN "restaurantDemo" BOOLEAN NOT NULL DEFAULT false;

DROP INDEX "Order_one_active_per_user";
CREATE UNIQUE INDEX "Order_one_active_per_user" ON "Order" ("userId")
WHERE NOT "restaurantDemo" AND "status" IN ('PENDING_ACCEPTANCE', 'ACCEPTED', 'PREPARING', 'READY', 'DELIVERING');
