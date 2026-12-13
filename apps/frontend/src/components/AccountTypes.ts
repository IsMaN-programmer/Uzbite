import type { OrderStatus } from '@uzbite/shared';
import type { PaginatedCollection } from '../lib/pagination';

export interface SavedAddress {
  id: string;
  label: string;
  addressText: string;
  latitude: number;
  longitude: number;
  entrance?: string | null;
  floor?: string | null;
  apartment?: string | null;
  comment?: string | null;
  isDefault: boolean;
}

export interface OrderItem {
  id: string;
  dishId?: string;
  name?: string;
  dishName?: string;
  nameSnapshot?: string;
  quantity: number;
  unitPrice: number;
  total?: number;
  imageUrl?: string | null;
}

export interface UserOrder {
  id: string;
  number?: string;
  restaurantId: string;
  restaurantName?: string;
  restaurant?: { id: string; name: string; logoUrl?: string; imageUrl?: string; coverUrl?: string; phone?: string | null; telegram?: string | null };
  status: OrderStatus;
  demoProgress?: boolean;
  payment: { method: 'CASH' | 'CARD'; status: string; rejectionReason?: string | null } | null;
  items: OrderItem[];
  subtotal: number;
  deliveryFee: number;
  total: number;
  addressSnapshot: SavedAddress & { deliveryIncluded?: boolean };
  recipientName: string;
  recipientPhone: string;
  createdAt: string;
  updatedAt: string;
  review?: { id: string } | null;
}

export type ActiveOrders = PaginatedCollection<UserOrder> & { requiredReview: UserOrder | null };

export interface Quote {
  restaurant: { id: string; name: string; logoUrl?: string; isOpen: boolean; minOrder: number; cashPaymentAvailable?: boolean; cardPaymentAvailable: boolean; paymentRecipient?: string | null; paymentDetails?: string | null; paymentQrUrl?: string | null; paymentInstructions?: string | null };
  items: OrderItem[];
  subtotal: number;
  deliveryFee: number;
  deliveryIncluded?: boolean;
  total: number;
}
