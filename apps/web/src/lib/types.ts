// Shared API response types. Kept in one place so every portal stays in sync with the backend.

export type Role = 'customer' | 'restaurant_owner' | 'restaurant_staff' | 'driver' | 'admin';

export interface User {
  id: string;
  role: Role;
  fullName: string;
  email: string | null;
  phone: string | null;
  emailVerified: boolean;
  phoneVerified: boolean;
  avatarUrl: string | null;
  status: string;
  createdAt: string;
}

export interface AppConfigInfo {
  brand: string;
  currency: string;
  city: string;
  tagline?: string;
  paynowConfigured: boolean;
  zipitConfigured: boolean;
  bankTransferConfigured?: boolean;
  googleClientId: string | null;
  whatsappConfigured: boolean;
  smsConfigured: boolean;
  otpDevMode: boolean;
  supportPhone: string;
  supportWhatsApp: string;
}

export type VerticalId = 'food' | 'groceries' | 'retail' | 'services' | 'parcel';

export interface VerticalInfo {
  id: VerticalId;
  label: string;
  tagline: string;
  cover: string;
  merchantCount: number;
  href?: string;
}

export interface PaymentMethodInfo {
  id: 'cash' | 'ecocash' | 'onemoney' | 'innbucks' | 'card' | 'zipit' | 'bank_transfer';
  label: string;
  description: string;
  provider: 'cash' | 'paynow' | 'zipit' | 'bank_transfer';
  available: boolean;
  reason: string | null;
}

export interface City {
  id: string;
  name: string;
  slug: string;
  country: string;
  currency: string;
  centerLat: number;
  centerLng: number;
  isActive: boolean;
}

export interface Collection {
  slug: string;
  label: string;
  emoji: string;
  description: string;
  filter: { cuisine?: string; deals?: string; q?: string };
}

export interface RestaurantCard {
  id: string;
  vertical: VerticalId;
  name: string;
  slug: string;
  description: string;
  cuisines: string[];
  logoUrl: string | null;
  coverUrl: string | null;
  suburb: string;
  addressLine: string;
  citySlug: string;
  lat: number;
  lng: number;
  rating: number;
  ratingCount: number;
  prepTimeMinutes: number;
  minOrderCents: number;
  deliveryRadiusKm: number;
  isOpen: boolean;
  isFeatured: boolean;
  hasDeals: boolean;
  popularItems: Array<{ name: string; image: string | null }>;
  distanceKm: number | null;
  deliveryFeeCents: number | null;
  etaMinutes: number | null;
  deliversTo: boolean;
  zoneName: string | null;
}

export interface MenuOption {
  id: string;
  name: string;
  priceDeltaCents: number;
  isAvailable: boolean;
}

export interface MenuOptionGroup {
  id: string;
  name: string;
  required: boolean;
  minSelect: number;
  maxSelect: number;
  options: MenuOption[];
}

export interface MenuItem {
  id: string;
  categoryId: string;
  name: string;
  description: string;
  priceCents: number;
  originalPriceCents: number | null;
  imageUrl: string | null;
  isAvailable: boolean;
  isMealDeal: boolean;
  isPopular: boolean;
  tags: string[];
  prepTimeMinutes: number;
  optionGroups: MenuOptionGroup[];
}

export interface MenuCategory {
  id: string;
  name: string;
  items: MenuItem[];
}

export interface PublicVoucher {
  code: string;
  description: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  minOrderCents: number;
  maxDiscountCents: number | null;
  restaurantId: string | null;
  firstOrderOnly: boolean;
  expiresAt: string | null;
}

export interface RestaurantDetail extends RestaurantCard {
  phone: string;
  openingHours: Record<string, { open?: string; close?: string; closed?: boolean }>;
  isOpenOverride: boolean | null;
  currency: string;
}

export interface Address {
  id: string;
  label: string;
  cityId: string;
  cityName?: string;
  suburb: string;
  street: string;
  landmark: string | null;
  instructions: string | null;
  lat: number;
  lng: number;
  isDefault: boolean;
}

export interface PricedOption {
  groupId: string;
  groupName: string;
  optionId: string;
  name: string;
  priceDeltaCents: number;
}

export interface Quote {
  restaurantId: string;
  restaurantName: string;
  restaurantOpen: boolean;
  currency: string;
  items: Array<PricedItem>;
  subtotalCents: number;
  deliveryFeeCents: number;
  discountCents: number;
  totalCents: number;
  deliveryDistanceKm: number;
  zoneId: string;
  zoneName: string;
  commissionRate: number;
  commissionCents: number;
  restaurantPayoutCents: number;
  driverPayCents: number;
  platformNetCents: number;
  estimatedPrepMinutes: number;
  estimatedDeliveryMinutes: number;
  voucher: { id: string; code: string; description: string } | null;
  address: { id: string; label: string; suburb: string; street: string; landmark: string | null; cityId: string };
}

export interface PricedItem {
  menuItemId: string;
  name: string;
  unitPriceCents: number;
  optionTotalCents: number;
  quantity: number;
  options: PricedOption[];
  lineTotalCents: number;
  specialInstructions: string | null;
  imageUrl: string | null;
  categoryId: string;
}

export interface PaymentInfo {
  id: string;
  orderId: string;
  provider: string;
  method: string;
  amountCents: number;
  currency: string;
  status: string;
  providerReference: string | null;
  redirectUrl: string | null;
  instructions: string | null;
  paidAt: string | null;
  createdAt: string;
}

export interface OrderEvent {
  id: string;
  type: string;
  message: string;
  actorType: string;
  createdAt: string;
  metadata: Record<string, unknown>;
}

export interface OrderItem {
  id: string;
  menuItemId?: string;
  name: string;
  unitPriceCents: number;
  optionTotalCents: number;
  quantity: number;
  options: Array<{ optionId?: string; groupId?: string; name: string; groupName?: string; priceDeltaCents?: number }>;
  lineTotalCents: number;
  specialInstructions: string | null;
  imageUrl: string | null;
}

export interface OrderDetail {
  id: string;
  orderNumber: string;
  vertical: VerticalId;
  pickupAddressText: string | null;
  pickupLat: number | null;
  pickupLng: number | null;
  parcelDescription: string | null;
  parcelSize: string | null;
  scheduledFor: string | null;
  status: string;
  paymentStatus: string;
  paymentMethod: string;
  currency: string;
  subtotalCents: number;
  deliveryFeeCents: number;
  discountCents: number;
  totalCents: number;
  voucherCode: string | null;
  commissionRate: number;
  commissionCents: number;
  restaurantPayoutCents: number;
  driverPayCents: number;
  platformNetCents: number;
  deliveryDistanceKm: number;
  estimatedPrepMinutes: number;
  estimatedDeliveryMinutes: number;
  deliveryCode?: string;
  delivery: { addressText: string; landmark: string | null; instructions: string | null; lat: number; lng: number };
  customerNote: string | null;
  createdAt: string;
  acceptedAt: string | null;
  readyAt: string | null;
  pickedUpAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  restaurant: { id: string; name: string; logoUrl: string | null; coverUrl: string | null; addressLine: string; suburb: string; phone: string; lat: number; lng: number };
  customer: { id: string; fullName: string; phone: string | null };
  driver: { id: string; fullName: string; phone: string; vehicleType: string; vehicleRegistration: string | null; rating: number } | null;
  items: OrderItem[];
  events: OrderEvent[];
  payment: PaymentInfo | null;
  payments?: PaymentInfo[];
  deliveryRecord: { id: string; driverId: string; status: string; expiresAt: string; acceptedAt: string | null; arrivedAt: string | null; pickedUpAt: string | null; deliveredAt: string | null } | null;
  review: { id: string; restaurantRating: number; driverRating: number | null; restaurantComment: string | null; driverComment: string | null; createdAt: string } | null;
}

export interface OrderSummary {
  id: string;
  orderNumber: string;
  vertical: VerticalId;
  status: string;
  paymentStatus: string;
  paymentMethod: string;
  totalCents: number;
  itemCount: number;
  itemsPreview: string;
  hasReview: boolean;
  restaurant: { id: string; name: string; slug: string; logoUrl: string | null; suburb: string; coverUrl: string | null };
  driverName: string | null;
  createdAt: string;
  deliveredAt: string | null;
  deliveryCode: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  type: string;
  data: Record<string, unknown>;
  channel: string;
  deliveryStatus: string;
  readAt: string | null;
  createdAt: string;
}

export interface Complaint {
  id: string;
  orderId: string | null;
  orderNumber?: string | null;
  subject: string;
  description: string;
  category: string;
  status: string;
  resolutionNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

// ---------- Restaurant portal ----------
export interface RestaurantProfile {
  id: string;
  name: string;
  slug: string;
  description: string;
  cuisines: string[];
  logoUrl: string | null;
  coverUrl: string | null;
  phone: string;
  email: string;
  addressLine: string;
  suburb: string;
  cityId: string;
  lat: number;
  lng: number;
  status: 'pending' | 'approved' | 'rejected' | 'suspended';
  rejectionReason: string | null;
  commissionRate: number;
  prepTimeMinutes: number;
  minOrderCents: number;
  deliveryRadiusKm: number;
  openingHours: Record<string, { open?: string; close?: string; closed?: boolean }>;
  isOpenOverride: boolean | null;
  isOpen: boolean;
  rating: number;
  ratingCount: number;
  isFeatured: boolean;
  businessRegistration: string | null;
  taxNumber: string | null;
  payoutMethod: string | null;
  payoutDetailsSaved: boolean;
  staffRole: string | null;
  createdAt: string;
  approvedAt: string | null;
}

export interface RestaurantOrder {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  paymentMethod: string;
  totalCents: number;
  subtotalCents: number;
  commissionCents: number;
  restaurantPayoutCents: number;
  estimatedPrepMinutes: number;
  customerNote: string | null;
  deliveryAddress: string;
  deliveryLandmark: string | null;
  deliveryInstructions: string | null;
  createdAt: string;
  acceptedAt: string | null;
  readyAt: string | null;
  pickedUpAt: string | null;
  deliveredAt: string | null;
  cancellationReason: string | null;
  customer: { name: string; phone: string };
  driver: { id: string; name: string; phone: string } | null;
  delivery: { id: string; status: string; expiresAt: string } | null;
  items: Array<{ id: string; name: string; quantity: number; unitPriceCents: number; optionTotalCents: number; lineTotalCents: number; options: Array<{ name: string; groupName?: string }>; specialInstructions: string | null }>;
}

export interface MenuCategoryAdmin {
  id: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  items: Array<MenuItem & { sortOrder: number }>;
}

export interface RestaurantAnalytics {
  today: { salesCents: number; orders: number };
  week: { salesCents: number; orders: number };
  month: { salesCents: number; orders: number; commissionCents: number; avgOrderCents: number };
  lifetime: { salesCents: number; orders: number };
  activeOrders: number;
  rejectedOrders: number;
  pendingPayoutCents: number;
  pendingPayoutEntries: number;
  rating: number;
  ratingCount: number;
  isOpen: boolean;
  topItems: Array<{ name: string; quantity: number; revenueCents: number }>;
}

export interface RestaurantReview {
  id: string;
  orderNumber: string;
  customerName: string;
  restaurantRating: number;
  driverRating: number | null;
  restaurantComment: string | null;
  createdAt: string;
}

export interface PayoutInfo {
  id: string;
  amountCents: number;
  status: string;
  reference: string | null;
  notes: string | null;
  paidAt: string | null;
  createdAt: string;
}

export interface RestaurantPayouts {
  pendingCents: number;
  pendingEntries: Array<{ id: string; orderId: string; orderNumber: string; amountCents: number; createdAt: string }>;
  payouts: PayoutInfo[];
}

export interface StaffMember {
  id: string;
  userId: string;
  role: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  status: string;
  createdAt: string;
}

// ---------- Driver ----------
export interface DriverProfile {
  userId: string;
  fullName: string;
  phone: string;
  email: string | null;
  vehicleType: 'bicycle' | 'motorcycle' | 'car';
  vehicleRegistration: string | null;
  vehicleMakeModel: string | null;
  profilePhotoUrl: string | null;
  idDocumentUrl: string | null;
  licenceDocumentUrl: string | null;
  vehicleDocumentUrl: string | null;
  emergencyContactName: string;
  emergencyContactPhone: string;
  payoutMethod: string;
  status: 'pending' | 'approved' | 'rejected' | 'suspended';
  rejectionReason: string | null;
  isOnline: boolean;
  lastLat: number | null;
  lastLng: number | null;
  lastLocationAt: string | null;
  rating: number;
  ratingCount: number;
  totalDeliveries: number;
  approvedAt: string | null;
  createdAt: string;
}

export interface DriverEarnings {
  todayCents: number;
  todayDeliveries: number;
  weekCents: number;
  weekDeliveries: number;
  lifetimeCents: number;
  lifetimeDeliveries: number;
  pendingPayoutCents: number;
}

export interface DispatchOffer {
  deliveryId: string;
  orderId: string;
  orderNumber: string;
  restaurantName: string;
  restaurantAddress: string;
  pickupSuburb: string;
  pickupLat: number;
  pickupLng: number;
  dropoffSuburb: string;
  dropoffAddress: string;
  dropoffLandmark: string | null;
  customerName: string;
  customerPhone: string | null;
  itemsSummary: string;
  itemCount: number;
  distanceToRestaurantKm: number;
  deliveryDistanceKm: number;
  driverPayCents: number;
  expiresAt: string;
  status: string;
  note: string | null;
}

export interface ActiveDelivery {
  deliveryId: string;
  orderId: string;
  orderNumber: string;
  status: 'accepted' | 'arrived_at_restaurant' | 'out_for_delivery';
  orderStatus: string;
  restaurant: { name: string; address: string; suburb: string; lat: number; lng: number };
  customer: { name: string; phone: string };
  dropoff: { address: string; landmark: string | null; instructions: string | null; lat: number; lng: number; note: string | null };
  items: Array<{ name: string; quantity: number }>;
  distanceToRestaurantKm: number;
  deliveryDistanceKm: number;
  driverPayCents: number;
  totalCents: number;
  paymentMethod: string;
  cashToCollect: number;
  expiresAt: string;
}

export interface DriverDeliveryHistory {
  deliveryId: string;
  orderId: string;
  orderNumber: string;
  status: string;
  restaurantName: string;
  driverPayCents: number;
  orderTotalCents: number;
  paymentMethod: string;
  deliveredAt: string | null;
  createdAt: string;
}

// ---------- Admin ----------
export interface PlatformRevenue {
  commissionCents: number;
  deliveryMarginCents: number;
  deliverySubsidyCents: number;
  promoExpenseCents: number;
  refundExpenseCents: number;
  netRevenueCents: number;
}

export interface AdminOverview {
  metrics: {
    totalOrders: number;
    todayOrders: number;
    monthOrders: number;
    deliveredOrders: number;
    activeOrders: number;
    cancelledOrders: number;
    cancellationRate: number;
    todayGmvCents: number;
    weekGmvCents: number;
    monthGmvCents: number;
    lifetimeGmvCents: number;
    monthCommissionCents: number;
    lifetimeCommissionCents: number;
    monthDiscountsCents: number;
    avgDeliveryMinutes: number;
    activeCustomers: number;
    totalCustomers: number;
    restaurants: { total: number; approved: number; pending: number };
    drivers: { total: number; approved: number; online: number; pending: number };
    pendingPayoutsCents: number;
    platform: PlatformRevenue;
  };
  topRestaurants: Array<{ id: string; name: string; suburb: string; rating: number; orders: number; revenueCents: number }>;
  topMeals: Array<{ name: string; quantity: number; revenueCents: number }>;
  chart: Array<{ date: string; label: string; orders: number; gmvCents: number; commissionCents: number }>;
  statusBreakdown: Array<{ status: string; count: number }>;
}

export interface AdminOrder {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  paymentMethod: string;
  totalCents: number;
  subtotalCents: number;
  commissionCents: number;
  driverPayCents: number;
  platformNetCents: number;
  customer: { id: string; name: string; phone: string };
  restaurant: { id: string; name: string; suburb: string };
  driver: { id: string; name: string } | null;
  delivery: { id: string; status: string; expiresAt: string } | null;
  createdAt: string;
  deliveredAt: string | null;
  cancellationReason: string | null;
}

export interface AdminRestaurant {
  id: string;
  vertical: VerticalId;
  name: string;
  slug: string;
  description: string;
  cuisines: string[];
  logoUrl: string | null;
  coverUrl: string | null;
  phone: string;
  email: string;
  addressLine: string;
  suburb: string;
  cityId: string;
  cityName: string;
  lat: number;
  lng: number;
  status: string;
  rejectionReason: string | null;
  commissionRate: number;
  prepTimeMinutes: number;
  minOrderCents: number;
  deliveryRadiusKm: number;
  rating: number;
  ratingCount: number;
  isFeatured: boolean;
  featuredUntil: string | null;
  businessRegistration: string | null;
  taxNumber: string | null;
  payoutMethod: string | null;
  payoutDetailsSaved: boolean;
  owner: { id: string; name: string; email: string; phone: string; status: string };
  menuCount: number;
  orderCount: number;
  pendingPayoutCents: number;
  createdAt: string;
  approvedAt: string | null;
}

export interface AdminDriver {
  userId: string;
  fullName: string;
  email: string | null;
  phone: string;
  userStatus: string;
  nationalId: string | null;
  licenceNumber: string | null;
  licenceExpiry: string | null;
  vehicleType: string;
  vehicleRegistration: string | null;
  vehicleMakeModel: string | null;
  profilePhotoUrl: string | null;
  idDocumentUrl: string | null;
  licenceDocumentUrl: string | null;
  vehicleDocumentUrl: string | null;
  emergencyContactName: string;
  emergencyContactPhone: string;
  payoutMethod: string;
  payoutDetails: Record<string, string> | null;
  status: string;
  rejectionReason: string | null;
  isOnline: boolean;
  lastLat: number | null;
  lastLng: number | null;
  lastLocationAt: string | null;
  rating: number;
  ratingCount: number;
  totalDeliveries: number;
  pendingPayoutCents: number;
  approvedAt: string | null;
  createdAt: string;
}

export interface AdminUser extends User {
  orderCount: number;
  spentCents: number;
  restaurantName: string | null;
  driverStatus: string | null;
}

export interface AdminCity {
  id: string;
  name: string;
  slug: string;
  country: string;
  currency: string;
  centerLat: number;
  centerLng: number;
  isActive: boolean;
  zones: Array<{
    id: string;
    cityId: string;
    name: string;
    baseFeeCents: number;
    perKmCents: number;
    minFeeCents: number;
    maxDistanceKm: number;
    surgeMultiplier: number;
    isActive: boolean;
  }>;
}

export interface AdminVoucher {
  id: string;
  code: string;
  description: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  minOrderCents: number;
  maxDiscountCents: number | null;
  restaurantId: string | null;
  restaurantName: string | null;
  firstOrderOnly: boolean;
  maxUses: number | null;
  perUserLimit: number;
  usedCount: number;
  redemptions: number;
  discountGivenCents: number;
  startsAt: string | null;
  expiresAt: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface AdminCampaign {
  id: string;
  restaurantId: string;
  restaurantName: string;
  type: 'featured_placement' | 'search_boost' | 'homepage_banner';
  startsAt: string;
  endsAt: string;
  amountCents: number;
  status: string;
  notes: string | null;
  createdAt: string;
}

export interface AdminComplaint {
  id: string;
  orderId: string | null;
  orderNumber: string | null;
  orderStatus: string | null;
  orderTotalCents: number | null;
  paymentMethod: string | null;
  customer: { id: string; name: string; phone: string };
  restaurantName: string | null;
  subject: string;
  description: string;
  category: string;
  status: string;
  resolutionNote: string | null;
  refundId: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface AdminPayment extends PaymentInfo {
  orderNumber: string;
  orderStatus: string;
  restaurantName: string;
  customerName: string;
}

export interface AdminRefund {
  id: string;
  paymentId: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  method: string;
  provider: string;
  paymentAmountCents: number;
  amountCents: number;
  reason: string;
  status: string;
  providerRefundRef: string | null;
  createdAt: string;
  processedAt: string | null;
}

export interface AdminPayouts {
  pending: Array<{ partyType: 'restaurant' | 'driver'; partyId: string; partyName: string | null; partyPhone: string | null; payoutMethod: string | null; amountCents: number; entries: number }>;
  payouts: Array<{ id: string; partyType: string; partyId: string; partyName: string | null; amountCents: number; status: string; reference: string | null; notes: string | null; paidAt: string | null; createdAt: string }>;
}

export interface LedgerTransaction {
  id: string;
  orderId: string | null;
  orderNumber: string | null;
  type: string;
  description: string;
  createdAt: string;
  entries: Array<{ id: string; account: string; partyType: string | null; partyId: string | null; direction: 'debit' | 'credit'; amountCents: number; payoutStatus: string | null }>;
}

export interface AuditLog {
  id: string;
  actorId: string | null;
  actorName: string;
  actorRole: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown>;
  ip: string | null;
  createdAt: string;
}

export interface ConfigStatus {
  environment: string;
  database: string;
  redis: boolean;
  paynow: { configured: boolean; reason: string | null; resultUrl: string; returnUrl: string };
  zipit: { configured: boolean; reason: string | null };
  bankTransfer: { configured: boolean; reason: string | null };
  whatsapp: { configured: boolean };
  sms: { configured: boolean };
  google: { configured: boolean };
  otpDevMode: boolean;
  seedDemoData: boolean;
  pricing: {
    defaultCommissionRate: number;
    driverBasePayCents: number;
    driverPerKmCents: number;
    driverMaxActiveDeliveries: number;
    offerTtlSeconds: number;
  };
}
