export type PaymentMethod =
  | 'Cash'
  | 'Transfer'
  | 'POS'
  | 'Credit';

export type DebtType =
  | 'customer'
  | 'supplier';

export type SyncStatus =
  | 'idle'
  | 'syncing'
  | 'synced'
  | 'offline'
  | 'error';

export type ThemePreference =
  | 'light'
  | 'dark'
  | 'system';

export type LanguagePreference =
  | 'en'
  | 'pcm'
  | 'yo'
  | 'ha'
  | 'ig';

export type InvoiceStatus =
  | 'draft'
  | 'sent'
  | 'paid'
  | 'overdue';


export interface UserProfile {
  uid: string;

  ojaTag: string;

  phoneNumber: string;

  firstName: string;

  lastName: string;

  otherName?: string;

  preferredLanguage:
    LanguagePreference;

  onboardingCompleted: boolean;

  businessProfileCompleted: boolean;

  gettingStartedSeenAt?: string | null;

  securityQuestion?: string;
}


export interface BusinessProfile {
  businessName: string;
  category: string;
  phone: string;
  address: string;
  currency: string;
  logoUrl?: string;
}

export interface DocumentBrandingSnapshot {
  businessName: string;
  category?: string;
  phone?: string;
  address?: string;
  logoUrl?: string;
  capturedAt: string;
}


export interface Product {
  id: string;
  name: string;
  category: string;

  costPrice: number;

  sellingPrice: number;

  stock: number;

  reorderLevel: number;

  expiryDate?: string;

  barcode?: string;

  imageUrl?: string;

  storeId?: string;

  createdAt: string;

  updatedAt?: string;
}


export interface Sale {
  id: string;

  itemName: string;

  quantity: number;

  unitPrice: number;

  total: number;

  paymentMethod: PaymentMethod;

  customer?: string;

  customerId?: string;

  brandingSnapshot?: DocumentBrandingSnapshot;

  storeId?: string;

  createdAt: string;
}


export interface Expense {
  id: string;

  category: string;

  description: string;

  amount: number;

  storeId?: string;

  createdAt: string;
}


export interface Debt {
  id: string;

  type: DebtType;

  name: string;

  phone?: string;

  amount: number;

  paid: number;

  dueDate?: string;

  storeId?: string;

  createdAt: string;
}


export interface Customer {
  id: string;

  name: string;

  phone: string;

  address?: string;

  notes?: string;

  tags?: string[];

  whatsappOptIn?: boolean;

  createdAt: string;
}


export interface InvoiceLine {
  id: string;

  description: string;

  quantity: number;

  unitPrice: number;
}


export interface Invoice {
  id: string;

  invoiceNumber: string;

  customerId?: string;

  customerName: string;

  customerPhone?: string;

  items: InvoiceLine[];

  subtotal: number;

  total: number;

  status: InvoiceStatus;

  dueDate?: string;

  note?: string;

  brandingSnapshot?: DocumentBrandingSnapshot;

  storeId?: string;

  createdAt: string;
}


export interface StoreData {
  products: Product[];

  sales: Sale[];

  expenses: Expense[];

  debts: Debt[];

  customers: Customer[];

  invoices: Invoice[];
}


export interface NotificationPreferences {
  lowStock: boolean;

  debtReminders: boolean;

  dailySummary: boolean;

  syncProblems: boolean;
}

export interface InventoryPreferences {
  expiryWarningDays: number;
}


export type AppSection =
  | 'home'
  | 'sales'
  | 'expenses'
  | 'inventory'
  | 'debts'
  | 'customers'
  | 'invoices'
  | 'tax'
  | 'stores'
  | 'auditors'
  | 'more';

export type StoreSelection = 'all' | string;

export interface StorePermissions {
  view: boolean;
  sales: boolean;
  expenses: boolean;
  inventory: boolean;
  debts: boolean;
  reports: boolean;
  settings: boolean;
}

export interface BusinessStore {
  id: string;
  businessId?: string | null;
  name: string;
  code: string;
  address: string;
  phone: string;
  isDefault: boolean;
  isActive: boolean;
  role: 'owner' | 'manager' | string;
  permissions: StorePermissions;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface StoreMember {
  id: string;
  storeId: string;
  memberUserId: string;
  memberName: string;
  memberOjaTag: string;
  role: string;
  permissions: StorePermissions;
  createdAt?: string | null;
}

export type AuditorScopeType = 'stores' | 'business';
export type AuditorGrantStatus = 'pending' | 'active' | 'revoked' | 'declined';

export interface AuditorAccessGrant {
  id: string;
  ownerUserId: string;
  businessName: string;
  auditorUserId: string;
  auditorName: string;
  auditorOjaTag: string;
  role: 'auditor';
  readOnly: true;
  scopeType: AuditorScopeType;
  storeIds: string[];
  authorizedStores: Array<{ id: string; name: string; code: string }>;
  allowExports: boolean;
  status: AuditorGrantStatus;
  createdAt?: string | null;
  acceptedAt?: string | null;
  revokedAt?: string | null;
}

export interface AccessAuditEvent {
  id: string;
  grantId?: string | null;
  actorUserId?: string | null;
  eventType: string;
  scopeSummary: string;
  outcome: 'allowed' | 'denied' | string;
  createdAt?: string | null;
}

export interface AuditorWorkspacePayload {
  readOnly: true;
  role: 'auditor';
  business: BusinessProfile | null;
  grant: AuditorAccessGrant;
  authorizedStores: BusinessStore[];
  data: StoreData;
}

export interface UserNotificationItem {
  id: string;
  ticketId?: string | null;
  kind: 'support_reply' | 'system' | string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt?: string | null;
}

export interface SupportTicketItem {
  id: string;
  category: string;
  subject: string;
  message: string;
  status: 'open' | 'answered' | 'closed' | string;
  adminReply?: string;
  repliedBy?: string;
  repliedAt?: string | null;
  createdAt?: string | null;
}

export interface AdminAccount {
  id: string;
  email: string;
  role: string;
  lastLoginAt?: string | null;
}

export interface AdminUserRow {
  uid: string;
  ojaTag: string;
  phoneNumber: string;
  firstName: string;
  lastName: string;
  otherName?: string;
  preferredLanguage: LanguagePreference;
  securityQuestion?: string;
  isActive: boolean;
  isPinLocked: boolean;
  isRecoveryLocked: boolean;
  failedPinAttempts: number;
  failedRecoveryAttempts: number;
  lockedUntilEpoch?: number | null;
  recoveryLockedUntilEpoch?: number | null;
  businessName?: string;
  businessCategory?: string;
  createdAt?: string | null;
}

export interface AdminTicketRow extends SupportTicketItem {
  userId: string;
  userName: string;
  userPhone: string;
  userOjaTag: string;
  businessName?: string;
}

export interface AdminOverviewStats {
  totalUsers: number;
  activeUsers: number;
  deactivatedUsers: number;
  lockedUsers: number;
  totalTickets: number;
  openTickets: number;
  answeredTickets: number;
}

export interface SystemBroadcastItem {
  id: string;
  kind: 'info' | 'update' | 'maintenance';
  title: string;
  message: string;
  isActive: boolean;
  updatedBy?: string;
  updatedAt?: string | null;
}

export type AiRecordCategory = 'sale' | 'expense' | 'inventory' | 'debt_payment';

export interface AiParsedRecordDraft {
  category: AiRecordCategory;
  itemName?: string | null;
  quantity?: number | null;
  unitPrice?: number | null;
  computedTotal?: number | null;
  paymentMethod?: PaymentMethod | null;
  customerName?: string | null;
  expenseCategory?: 'Transport' | 'Supplies' | 'Rent' | 'Utilities' | 'Salary' | 'Other' | null;
  description?: string | null;
  amount?: number | null;
  transactionDate?: string | null;
  inventoryAction?: 'add_product' | 'restock' | 'adjust_stock' | null;
  productCategory?: string | null;
  costPrice?: number | null;
  sellingPrice?: number | null;
  stockDelta?: number | null;
  matchedProductName?: string | null;
  matchedDebtName?: string | null;
  debtType?: DebtType | null;
  explicitFields: string[];
  inferredFields: string[];
  missingFields: string[];
  warnings: string[];
}

export interface AiProductRecognitionDraft {
  productName?: string | null;
  brandOrText?: string | null;
  category?: string | null;
  packageSize?: string | null;
  possibleMatchName?: string | null;
  confidence: 'high' | 'medium' | 'low';
  uncertainFields: string[];
  notes: string[];
  requiresReview: boolean;
}