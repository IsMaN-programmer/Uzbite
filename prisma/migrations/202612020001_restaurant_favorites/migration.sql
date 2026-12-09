CREATE TABLE "RestaurantFavorite" (
    "userId" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RestaurantFavorite_pkey" PRIMARY KEY ("userId", "restaurantId")
);

CREATE INDEX "RestaurantFavorite_restaurantId_idx" ON "RestaurantFavorite"("restaurantId");

ALTER TABLE "RestaurantFavorite" ADD CONSTRAINT "RestaurantFavorite_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RestaurantFavorite" ADD CONSTRAINT "RestaurantFavorite_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
