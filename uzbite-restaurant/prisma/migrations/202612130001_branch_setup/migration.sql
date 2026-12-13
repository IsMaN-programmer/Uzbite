ALTER TABLE "Restaurant" ADD COLUMN "locationConfirmed" BOOLEAN NOT NULL DEFAULT false;

-- Preserve saved pins. A legacy branch can stay public if its shift was opened deliberately.
UPDATE "Restaurant"
SET "locationConfirmed" = true
WHERE "workspaceEnabled" AND trim("addressText") <> ''
  AND ("onboardingCompleted" OR "latitude" <> 41.3111 OR "longitude" <> 69.2797);

UPDATE "Restaurant" AS branch
SET "onboardingCompleted" = true
WHERE branch."workspaceEnabled" AND NOT branch."onboardingCompleted" AND branch."locationConfirmed"
  AND length(trim(branch."addressText")) >= 5 AND trim(branch."addressText") !~* '^(Ташкент|Toshkent|Tashkent)[[:space:].,]*$'
  AND (nullif(trim(branch."phone"), '') IS NOT NULL OR nullif(trim(branch."telegram"), '') IS NOT NULL)
  AND cardinality(branch."workingDays") > 0
  AND (branch."acceptCash" OR (branch."acceptCard" AND branch."paymentDetails" <> '' AND branch."paymentQrUrl" <> ''))
  AND EXISTS (SELECT 1 FROM "Dish" WHERE "restaurantId" = branch."id" AND NOT "isArchived" AND ("isAvailable" OR "stopUntil" <= CURRENT_TIMESTAMP))
  AND EXISTS (SELECT 1 FROM "RestaurantActivity" WHERE "restaurantId" = branch."id" AND "action" = 'ORDERS_RESUMED');

UPDATE "Restaurant"
SET "acceptingOrders" = false, "isOpen" = false, "pauseUntil" = NULL
WHERE "workspaceEnabled" AND NOT "onboardingCompleted";
