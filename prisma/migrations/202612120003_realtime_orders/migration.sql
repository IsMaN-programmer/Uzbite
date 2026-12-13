CREATE FUNCTION notify_uzbite_order_change() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  order_row "Order"%ROWTYPE;
  change_kind text;
  notice_id text;
BEGIN
  IF TG_TABLE_NAME = 'Order' THEN
    order_row := NEW;
    IF TG_OP = 'INSERT' THEN
      change_kind := 'created';
    ELSIF OLD."status" IS DISTINCT FROM NEW."status" THEN
      change_kind := 'status';
    ELSE
      RETURN NEW;
    END IF;
  ELSE
    SELECT * INTO order_row FROM "Order" WHERE "id" = NEW."orderId";
    IF TG_TABLE_NAME = 'Payment' THEN
      IF OLD."status" IS NOT DISTINCT FROM NEW."status" AND OLD."rejectionReason" IS NOT DISTINCT FROM NEW."rejectionReason" THEN
        RETURN NEW;
      END IF;
      change_kind := 'payment';
    ELSIF TG_TABLE_NAME = 'Review' THEN
      change_kind := 'review';
    ELSE
      change_kind := 'delivery';
    END IF;
  END IF;

  IF order_row."id" IS NULL OR NOT EXISTS (
    SELECT 1 FROM "Restaurant" WHERE "id" = order_row."restaurantId" AND "workspaceEnabled"
  ) THEN
    RETURN NEW;
  END IF;

  IF NOT order_row."restaurantDemo"
    AND change_kind IN ('status', 'payment')
    AND current_setting('uzbite.skip_order_notice', true) IS DISTINCT FROM 'on'
    AND to_regclass('"Notification"') IS NOT NULL
  THEN
    notice_id := gen_random_uuid()::text;
    IF change_kind = 'status' THEN
      INSERT INTO "Notification" ("id", "userId", "type", "title", "body", "link", "metadata")
      VALUES (notice_id, order_row."userId", 'ORDER_STATUS', 'Статус заказа обновлён', order_row."restaurantName", '/orders',
        jsonb_build_object('orderId', order_row."id", 'restaurantName', order_row."restaurantName", 'status', order_row."status"));
    ELSE
      INSERT INTO "Notification" ("id", "userId", "type", "title", "body", "link", "metadata")
      VALUES (notice_id, order_row."userId", 'PAYMENT_STATUS', 'Статус оплаты обновлён', order_row."restaurantName", '/orders',
        jsonb_build_object('orderId', order_row."id", 'restaurantName', order_row."restaurantName", 'paymentStatus', NEW."status"));
    END IF;
  END IF;

  PERFORM pg_notify('uzbite_order_changes', jsonb_build_object(
    'orderId', order_row."id", 'restaurantId', order_row."restaurantId", 'userId', order_row."userId",
    'kind', change_kind, 'demo', order_row."restaurantDemo", 'notificationId', notice_id
  )::text);
  RETURN NEW;
END
$$;

CREATE TRIGGER uzbite_order_changed
AFTER INSERT OR UPDATE OF "status" ON "Order"
FOR EACH ROW EXECUTE FUNCTION notify_uzbite_order_change();

CREATE TRIGGER uzbite_payment_changed
AFTER UPDATE OF "status", "rejectionReason" ON "Payment"
FOR EACH ROW EXECUTE FUNCTION notify_uzbite_order_change();

CREATE TRIGGER uzbite_review_changed
AFTER INSERT OR UPDATE OF "reply" ON "Review"
FOR EACH ROW EXECUTE FUNCTION notify_uzbite_order_change();

CREATE TRIGGER uzbite_order_assignment_changed
AFTER INSERT OR UPDATE OF "status", "courierId" ON "RestaurantCourierAssignment"
FOR EACH ROW EXECUTE FUNCTION notify_uzbite_order_change();
