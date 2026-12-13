ALTER TABLE "Post" ADD COLUMN "restaurantPublicationId" TEXT, ADD COLUMN "published" BOOLEAN NOT NULL DEFAULT true;
CREATE UNIQUE INDEX "Post_restaurantPublicationId_key" ON "Post"("restaurantPublicationId");
ALTER TABLE "Post" ADD CONSTRAINT "Post_restaurantPublicationId_fkey"
  FOREIGN KEY ("restaurantPublicationId") REFERENCES "RestaurantPublication"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "PostView" (
  "postId" TEXT NOT NULL REFERENCES "Post"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "day" DATE NOT NULL,
  PRIMARY KEY ("postId", "userId", "day")
);
CREATE INDEX "PostView_userId_idx" ON "PostView"("userId");

CREATE FUNCTION sync_restaurant_publication() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  public_id text;
  selected_media text;
BEGIN
  IF NEW."publishedAt" IS NULL THEN
    UPDATE "Post" SET "published" = false, "updatedAt" = CURRENT_TIMESTAMP WHERE "restaurantPublicationId" = NEW."id";
    RETURN NEW;
  END IF;

  INSERT INTO "Post" ("id", "restaurantId", "dishId", "caption", "updatedAt", "createdAt", "restaurantPublicationId", "published")
  VALUES ('restaurant-' || NEW."id", NEW."restaurantId", NEW."dishId", NEW."caption", CURRENT_TIMESTAMP, NEW."publishedAt", NEW."id", true)
  ON CONFLICT ("restaurantPublicationId") DO UPDATE SET
    "dishId" = EXCLUDED."dishId", "caption" = EXCLUDED."caption", "updatedAt" = EXCLUDED."updatedAt", "published" = true
  RETURNING "id" INTO public_id;

  DELETE FROM "PostMedia" WHERE "postId" = public_id;
  selected_media := CASE WHEN NEW."mediaRef" LIKE 'media:%' THEN '/api/restaurant-media/' || substring(NEW."mediaRef", 7) ELSE NEW."mediaRef" END;
  IF selected_media <> '' THEN
    INSERT INTO "PostMedia" ("id", "postId", "url", "type")
    VALUES (public_id || '-media', public_id, selected_media, NEW."mediaType"::text::"MediaType");
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER sync_restaurant_publication_on_write
AFTER INSERT OR UPDATE OF "publishedAt", "dishId", "caption", "mediaRef", "mediaType" ON "RestaurantPublication"
FOR EACH ROW EXECUTE FUNCTION sync_restaurant_publication();

UPDATE "RestaurantPublication" SET "publishedAt" = "publishedAt" WHERE "publishedAt" IS NOT NULL;
