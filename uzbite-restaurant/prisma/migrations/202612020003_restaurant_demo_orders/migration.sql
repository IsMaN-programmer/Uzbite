BEGIN;

ALTER TABLE "Order" ADD COLUMN "restaurantDemo" BOOLEAN NOT NULL DEFAULT false;

UPDATE "Order" AS orders
SET "restaurantDemo" = true
FROM "Restaurant" AS branch
WHERE orders."restaurantId" = branch."id" AND branch."workspaceEnabled" = true;

-- Simulated guests may place several open orders so the restaurant can test a busy shift.
DROP INDEX "Order_one_active_per_user";
CREATE UNIQUE INDEX "Order_one_active_per_user"
ON "Order" ("userId")
WHERE NOT "restaurantDemo" AND "status" IN ('PENDING_ACCEPTANCE', 'ACCEPTED', 'PREPARING', 'READY', 'DELIVERING');

COMMIT;
