CREATE TABLE "DishFavorite" (
    "userId" TEXT NOT NULL,
    "dishId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DishFavorite_pkey" PRIMARY KEY ("userId", "dishId")
);

CREATE INDEX "DishFavorite_dishId_idx" ON "DishFavorite"("dishId");

ALTER TABLE "DishFavorite" ADD CONSTRAINT "DishFavorite_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DishFavorite" ADD CONSTRAINT "DishFavorite_dishId_fkey" FOREIGN KEY ("dishId") REFERENCES "Dish"("id") ON DELETE CASCADE ON UPDATE CASCADE;
