-- Add the restaurant workspace to the shared schema while preserving existing customer features.

-- CreateEnum
CREATE TYPE "ExpenseCategory" AS ENUM ('INGREDIENTS', 'PACKAGING', 'SALARY', 'RENT', 'UTILITIES', 'COMMUNICATION', 'MARKETING', 'DELIVERY', 'EQUIPMENT', 'TAXES', 'OTHER');

-- AlterTable
ALTER TABLE "Restaurant" ADD COLUMN "ownerId" TEXT;

-- AlterTable
ALTER TABLE "Dish" ADD COLUMN "costPrice" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "Supplier" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "taxId" TEXT,
    "phone" TEXT,
    "category" "ExpenseCategory" NOT NULL DEFAULT 'INGREDIENTS',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Expense" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "supplierId" TEXT,
    "category" "ExpenseCategory" NOT NULL,
    "itemName" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "quantity" DECIMAL(14,3),
    "unit" TEXT,
    "unitPrice" DECIMAL(14,2),
    "invoiceNumber" TEXT,
    "spentAt" TIMESTAMP(3) NOT NULL,
    "receiptId" TEXT,
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "isVerified" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseBudget" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "category" "ExpenseCategory" NOT NULL,
    "month" TIMESTAMP(3) NOT NULL,
    "limit" DECIMAL(14,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExpenseBudget_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Restaurant_ownerId_key" ON "Restaurant"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "Supplier_restaurantId_name_key" ON "Supplier"("restaurantId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_receiptId_key" ON "Expense"("receiptId");

-- CreateIndex
CREATE INDEX "Expense_restaurantId_spentAt_idx" ON "Expense"("restaurantId", "spentAt");

-- CreateIndex
CREATE INDEX "Expense_restaurantId_category_spentAt_idx" ON "Expense"("restaurantId", "category", "spentAt");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseBudget_restaurantId_category_month_key" ON "ExpenseBudget"("restaurantId", "category", "month");

-- AddForeignKey
ALTER TABLE "Restaurant" ADD CONSTRAINT "Restaurant_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Supplier" ADD CONSTRAINT "Supplier_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "Upload"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseBudget" ADD CONSTRAINT "ExpenseBudget_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Order_restaurantId_createdAt_idx" ON "Order"("restaurantId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Order_restaurantId_status_createdAt_idx" ON "Order"("restaurantId", "status", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Expense_restaurantId_invoiceNumber_idx" ON "Expense"("restaurantId", "invoiceNumber");

ALTER TABLE "Restaurant" ADD COLUMN "landmark" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Restaurant" ADD COLUMN "acceptingOrders" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Restaurant" ADD COLUMN "timezone" TEXT NOT NULL DEFAULT 'Asia/Tashkent';
ALTER TABLE "Restaurant" ADD COLUMN "onboardingCompleted" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Restaurant" ADD COLUMN "acceptCash" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Restaurant" ADD COLUMN "acceptCard" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Restaurant" ADD COLUMN "paymentRecipient" TEXT;
ALTER TABLE "Dish" ADD COLUMN "sku" TEXT;
ALTER TABLE "Dish" ADD COLUMN "isArchived" BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX "Dish_restaurantId_sku_key" ON "Dish"("restaurantId", "sku");

-- CreateEnum
CREATE TYPE "RestaurantStaffRole" AS ENUM ('MANAGER', 'OPERATOR', 'COURIER');

-- CreateEnum
CREATE TYPE "CourierAssignmentStatus" AS ENUM ('OFFERED', 'ACCEPTED', 'PICKED_UP', 'DECLINED', 'DELIVERED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "RestaurantMediaType" AS ENUM ('IMAGE', 'VIDEO');

-- AlterEnum
ALTER TYPE "OrderStatus" ADD VALUE 'READY';

-- AlterEnum
ALTER TYPE "PaymentStatus" ADD VALUE 'REFUNDED';

-- DropIndex
DROP INDEX "Restaurant_ownerId_key";

-- AlterTable
ALTER TABLE "Restaurant" ADD COLUMN     "closesAt" TEXT NOT NULL DEFAULT '23:00',
ADD COLUMN     "deliveryRadiusKm" DOUBLE PRECISION NOT NULL DEFAULT 5,
ADD COLUMN     "demoOrderVersion" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "demoOrdersEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "nextDemoOrderAt" TIMESTAMP(3),
ADD COLUMN     "opensAt" TEXT NOT NULL DEFAULT '09:00',
ADD COLUMN     "pauseUntil" TIMESTAMP(3),
ADD COLUMN     "workingDays" INTEGER[] DEFAULT ARRAY[1, 2, 3, 4, 5, 6, 7]::INTEGER[],
ADD COLUMN     "workspaceEnabled" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Dish" ADD COLUMN     "stopReason" TEXT,
ADD COLUMN     "stopUntil" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Review" ADD COLUMN     "repliedAt" TIMESTAMP(3),
ADD COLUMN     "reply" TEXT;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "acceptedAt" TIMESTAMP(3),
ADD COLUMN     "cancellationReason" TEXT,
ADD COLUMN     "deliveredAt" TIMESTAMP(3),
ADD COLUMN     "demoReference" TEXT,
ADD COLUMN     "preparationMinutes" INTEGER,
ADD COLUMN     "publicationId" TEXT,
ADD COLUMN     "readyAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "RestaurantTeamMember" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "userId" TEXT,
    "name" TEXT NOT NULL,
    "role" "RestaurantStaffRole" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "isAvailable" BOOLEAN NOT NULL DEFAULT true,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "invitationHash" TEXT,
    "invitationExpiry" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RestaurantTeamMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RestaurantCourierAssignment" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "courierId" TEXT NOT NULL,
    "status" "CourierAssignmentStatus" NOT NULL DEFAULT 'OFFERED',
    "pickupCode" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RestaurantCourierAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RestaurantMedia" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "content" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RestaurantMedia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RestaurantPublication" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "dishId" TEXT,
    "title" TEXT NOT NULL,
    "caption" TEXT NOT NULL,
    "mediaRef" TEXT NOT NULL,
    "mediaType" "RestaurantMediaType" NOT NULL DEFAULT 'IMAGE',
    "publishedAt" TIMESTAMP(3),
    "demoViews" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RestaurantPublication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RestaurantSupportTicket" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "RestaurantSupportTicket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RestaurantActivity" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "orderId" TEXT,
    "actor" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RestaurantActivity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RestaurantTeamMember_invitationHash_key" ON "RestaurantTeamMember"("invitationHash");

-- CreateIndex
CREATE INDEX "RestaurantTeamMember_userId_active_idx" ON "RestaurantTeamMember"("userId", "active");

-- CreateIndex
CREATE INDEX "RestaurantTeamMember_restaurantId_role_active_idx" ON "RestaurantTeamMember"("restaurantId", "role", "active");

-- CreateIndex
CREATE UNIQUE INDEX "RestaurantTeamMember_restaurantId_userId_key" ON "RestaurantTeamMember"("restaurantId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "RestaurantCourierAssignment_orderId_key" ON "RestaurantCourierAssignment"("orderId");

-- CreateIndex
CREATE INDEX "RestaurantCourierAssignment_courierId_status_idx" ON "RestaurantCourierAssignment"("courierId", "status");

-- CreateIndex
CREATE INDEX "RestaurantMedia_restaurantId_idx" ON "RestaurantMedia"("restaurantId");

-- CreateIndex
CREATE INDEX "RestaurantPublication_restaurantId_createdAt_idx" ON "RestaurantPublication"("restaurantId", "createdAt");

-- CreateIndex
CREATE INDEX "RestaurantSupportTicket_orderId_createdAt_idx" ON "RestaurantSupportTicket"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX "RestaurantActivity_restaurantId_createdAt_idx" ON "RestaurantActivity"("restaurantId", "createdAt");

-- CreateIndex
CREATE INDEX "RestaurantActivity_orderId_createdAt_idx" ON "RestaurantActivity"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX "Restaurant_ownerId_idx" ON "Restaurant"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "Order_demoReference_key" ON "Order"("demoReference");

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_publicationId_fkey" FOREIGN KEY ("publicationId") REFERENCES "RestaurantPublication"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RestaurantTeamMember" ADD CONSTRAINT "RestaurantTeamMember_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RestaurantTeamMember" ADD CONSTRAINT "RestaurantTeamMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RestaurantCourierAssignment" ADD CONSTRAINT "RestaurantCourierAssignment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RestaurantCourierAssignment" ADD CONSTRAINT "RestaurantCourierAssignment_courierId_fkey" FOREIGN KEY ("courierId") REFERENCES "RestaurantTeamMember"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RestaurantMedia" ADD CONSTRAINT "RestaurantMedia_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RestaurantPublication" ADD CONSTRAINT "RestaurantPublication_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RestaurantPublication" ADD CONSTRAINT "RestaurantPublication_dishId_fkey" FOREIGN KEY ("dishId") REFERENCES "Dish"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RestaurantSupportTicket" ADD CONSTRAINT "RestaurantSupportTicket_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RestaurantActivity" ADD CONSTRAINT "RestaurantActivity_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RestaurantActivity" ADD CONSTRAINT "RestaurantActivity_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;
