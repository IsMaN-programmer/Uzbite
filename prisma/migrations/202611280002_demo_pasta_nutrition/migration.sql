-- Fill the empty nutrition fields of the existing demo reel dish.
UPDATE "Dish"
SET "caloriesKcal" = 446,
    "proteinGrams" = 18,
    "fatGrams" = 14,
    "carbsGrams" = 62
WHERE "id" = 'dish-pasta'
  AND "restaurantId" = 'rest-basilico'
  AND "caloriesKcal" IS NULL
  AND "proteinGrams" IS NULL
  AND "fatGrams" IS NULL
  AND "carbsGrams" IS NULL;
