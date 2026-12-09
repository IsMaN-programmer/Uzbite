-- Add dishes to an existing demo menu. Fresh demo catalogs get them from the seed.
INSERT INTO "RestaurantCategory" ("id", "restaurantId", "name", "sortOrder")
SELECT restaurant."id" || '-category-' || category."name",
       restaurant."id", category."name", category."sortOrder"
FROM "Restaurant" AS restaurant
CROSS JOIN (VALUES ('Закуски', 3), ('Десерты', 4), ('Напитки', 5)) AS category("name", "sortOrder")
WHERE restaurant."id" = 'rest-basilico'
  AND restaurant."slug" = 'basilico'
  AND restaurant."description" LIKE '%Демонстрационный ресторан UzBite%'
ON CONFLICT DO NOTHING;

INSERT INTO "Dish" (
  "id", "restaurantId", "categoryId", "catalogCategory", "name", "description",
  "price", "weightGrams", "volumeMl", "piecesPerPortion", "imageUrl", "updatedAt"
)
SELECT dish."id", restaurant."id", category."id", dish."catalogCategory"::"CatalogCategory",
       dish."name", dish."description", dish."price", dish."weightGrams", dish."volumeMl",
       dish."piecesPerPortion", dish."imageUrl", CURRENT_TIMESTAMP
FROM "Restaurant" AS restaurant
CROSS JOIN (
  VALUES
    ('dish-basilico-bruschetta', 'Закуски', 'SNACKS', 'Брускетта с томатами',
     'Поджаренный хлеб со сливочным сыром и томатами черри, 3 штуки.',
     29000, NULL, NULL, 3, '/images/uzbite/basilico-bruschetta.jpg'),
    ('dish-basilico-tiramisu', 'Десерты', 'OTHER', 'Тирамису',
     'Савоярди с эспрессо, кремом из маскарпоне и какао.',
     36000, 140, NULL, NULL, '/images/uzbite/basilico-tiramisu.jpg'),
    ('dish-basilico-cappuccino', 'Напитки', 'DRINKS', 'Капучино',
     'Эспрессо с молоком и нежной пеной, 250 мл.',
     26000, NULL, 250, NULL,
     'https://images.pexels.com/photos/302899/pexels-photo-302899.jpeg?auto=compress&cs=tinysrgb&w=1200')
) AS dish("id", "category", "catalogCategory", "name", "description", "price", "weightGrams", "volumeMl", "piecesPerPortion", "imageUrl")
JOIN "RestaurantCategory" AS category
  ON category."restaurantId" = restaurant."id" AND category."name" = dish."category"
WHERE restaurant."id" = 'rest-basilico'
  AND restaurant."slug" = 'basilico'
  AND restaurant."description" LIKE '%Демонстрационный ресторан UzBite%'
ON CONFLICT ("id") DO NOTHING;
