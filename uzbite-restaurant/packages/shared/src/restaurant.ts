export type RestaurantRole = 'OWNER' | 'MANAGER' | 'OPERATOR' | 'COURIER';
export type RestaurantOrderStage = 'PENDING_ACCEPTANCE' | 'ACCEPTED' | 'PREPARING' | 'READY' | 'DELIVERING' | 'DELIVERED' | 'CANCELLED';
export type RestaurantCourierStage = 'OFFERED' | 'ACCEPTED' | 'PICKED_UP' | 'DECLINED' | 'DELIVERED' | 'CANCELLED';
export type RestaurantPaymentStage = 'AWAITING_PAYMENT' | 'AWAITING_CONFIRMATION' | 'PAID' | 'REJECTED' | 'REFUNDED';
export type RestaurantMediaKind = 'IMAGE' | 'VIDEO';
export type RestaurantOrderAction = 'collect' | 'accept' | 'prepare' | 'ready' | 'cancel' | 'confirm-payment' | 'reject-payment' | 'refund';
export type RestaurantCourierAction = 'accept' | 'decline' | 'pickup' | 'deliver';
export type RestaurantSetupStep = 'location' | 'contact' | 'payment' | 'menu';

export interface RestaurantBranchOption {
  id: string;
  name: string;
  addressText: string;
  role: RestaurantRole;
  published: boolean;
  acceptingOrders: boolean;
}

export interface RestaurantWorkspace {
  user: { id: string; name: string; email: string };
  branches: RestaurantBranchOption[];
}

export interface RestaurantBranch extends RestaurantBranchOption {
  description: string;
  coverUrl: string;
  latitude: number;
  longitude: number;
  locationConfirmed: boolean;
  setupSteps: RestaurantSetupStep[];
  phone: string | null;
  telegram: string | null;
  telegramChannel: string | null;
  opensAt: string;
  closesAt: string;
  workingDays: number[];
  scheduledOpen: boolean;
  manuallyPaused: boolean;
  pauseUntil: string | null;
  preparationMinutes: number;
  minOrder: number;
  deliveryFee: number;
  deliveryRadiusKm: number;
  acceptCash: boolean;
  acceptCard: boolean;
  paymentRecipient: string | null;
  paymentCardLast4: string | null;
  paymentQrRef: string | null;
  demoOrdersEnabled: boolean;
  nextDemoOrderAt: string | null;
}

export interface RestaurantMenuCategory { id: string; name: string }
export interface RestaurantMenuDish {
  id: string;
  categoryId: string;
  name: string;
  description: string;
  price: number;
  imageUrl: string;
  weightGrams: number | null;
  caloriesKcal: number | null;
  proteinGrams: number | null;
  fatGrams: number | null;
  carbsGrams: number | null;
  isAvailable: boolean;
  stopUntil: string | null;
  stopReason: string | null;
}

export interface RestaurantTeamPerson {
  id: string;
  name: string;
  role: Exclude<RestaurantRole, 'OWNER'>;
  active: boolean;
  available: boolean;
  isDemo: boolean;
  accountLinked: boolean;
  invitePending: boolean;
}

export interface RestaurantWorkOrder {
  id: string;
  number: string;
  status: RestaurantOrderStage;
  recipient: string;
  guestId: string;
  recipientPhone?: string;
  addressText: string;
  addressDetails: string;
  latitude: number | null;
  longitude: number | null;
  district: string;
  distanceKm: number | null;
  note: string;
  subtotal: number;
  deliveryFee: number;
  deliveryIncluded: boolean;
  total: number;
  createdAt: string;
  acceptedAt: string | null;
  readyAt: string | null;
  deliveredAt: string | null;
  preparationMinutes: number | null;
  cancellationReason: string | null;
  publicationId: string | null;
  pickup: boolean;
  items: Array<{ name: string; price: number; quantity: number; imageUrl: string }>;
  payment: { method: 'CASH' | 'CARD'; status: RestaurantPaymentStage; reason: string | null; hasReceipt: boolean } | null;
  assignment: { id: string; courierId: string; courierName: string; stage: RestaurantCourierStage; isDemo: boolean; pickupCode: string | null } | null;
  tickets: Array<{ id: string; text: string; resolvedAt: string | null; createdAt: string }>;
  activity: RestaurantActivityItem[];
}

export interface RestaurantActivityItem {
  id: string;
  actor: string;
  action: string;
  detail: string | null;
  createdAt: string;
}

export interface RestaurantCourierTask {
  orderId: string;
  number: string;
  stage: RestaurantCourierStage;
  district: string;
  distanceKm: number | null;
  branchAddress: string;
  branchPoint: { latitude: number; longitude: number } | null;
  address: { point: { latitude: number; longitude: number } | null; text: string; entrance: string; note: string; contact: string } | null;
  cashDue: number;
}

export interface RestaurantPublicationItem {
  id: string;
  title: string;
  caption: string;
  mediaRef: string;
  mediaType: RestaurantMediaKind;
  dishId: string | null;
  publishedAt: string | null;
  createdAt: string;
  views: number;
  likes: number;
  comments: number;
  orders: number;
}

export interface RestaurantPublicationDetails {
  series: Array<{ date: string; value: number }>;
  comments: Array<{ id: string; author: string; text: string; createdAt: string }>;
}

export interface RestaurantGuestReview {
  id: string;
  customerId: string;
  customer: string;
  rating: number;
  text: string;
  reply: string | null;
  createdAt: string;
  orderNumber: string;
}

export interface RestaurantGuestSummary {
  id: string;
  name: string;
  completedOrders: number;
  lastOrderAt: string;
  totalSpent: number;
}

export interface RestaurantStatistics {
  days: number;
  completed: number;
  cancelled: number;
  revenue: number;
  averageReceipt: number;
  averageAcceptanceMinutes: number | null;
  averagePreparationMinutes: number | null;
  cancellations: Array<{ label: string; count: number }>;
  dishes: Array<{ name: string; quantity: number; revenue: number }>;
  series: Array<{ date: string; completed: number; revenue: number }>;
  publications: Array<{ id: string; title: string; views: number; orders: number; delivered: number }>;
  paymentTotals: Record<'CASH' | 'CARD', number>;
  payments: Array<{ number: string; date: string; method: 'CASH' | 'CARD'; status: 'PAID' | 'REFUNDED'; amount: number }>;
  paymentCount: number;
  newCustomers: number;
  returningCustomers: number;
}

export interface RestaurantBranchData {
  branch: RestaurantBranch;
  categories: RestaurantMenuCategory[];
  dishes: RestaurantMenuDish[];
  orders: RestaurantWorkOrder[];
  team: RestaurantTeamPerson[];
  publications: RestaurantPublicationItem[];
  reviews: RestaurantGuestReview[];
  guests: RestaurantGuestSummary[];
  activity: RestaurantActivityItem[];
}

export interface RestaurantAssistantAnswer {
  text: string;
  section: 'orders' | 'menu' | 'publications' | 'analytics';
  draft?: { title: string; caption: string; dishId: string };
}
