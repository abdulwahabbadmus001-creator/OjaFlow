import type {
  AccessAuditEvent,
  AdminAccount,
  AdminOverviewStats,
  AdminTicketRow,
  AdminUserRow,
  AiParsedRecordDraft,
  AiProductRecognitionDraft,
  AiRecordCategory,
  AuditorAccessGrant,
  AuditorScopeType,
  AuditorWorkspacePayload,
  BusinessProfile,
  BusinessStore,
  LanguagePreference,
  StoreData,
  StoreMember,
  SupportTicketItem,
  SystemBroadcastItem,
  UserNotificationItem,
  UserProfile
} from '../types';

const API_BASE = (
  import.meta.env.VITE_API_BASE_URL || '/api'
).replace(/\/$/, '');

export const CSRF_KEY = 'ojaflow:csrf';
export const SESSION_TOKEN_KEY = 'ojaflow:session_token';
const ADMIN_CSRF_KEY = 'ojaflow:admin:csrf';
const ADMIN_TOKEN_KEY = 'ojaflow:admin:session_token';

function readPersistedValue(key: string): string {
  if (typeof window === 'undefined') return '';
  try {
    const localVal = localStorage.getItem(key);
    if (localVal) return localVal;
    const sessionVal = sessionStorage.getItem(key);
    if (sessionVal) {
      localStorage.setItem(key, sessionVal);
      return sessionVal;
    }
  } catch {
    // ignore storage access errors
  }
  return '';
}

let csrfToken = readPersistedValue(CSRF_KEY);
let sessionToken = readPersistedValue(SESSION_TOKEN_KEY);
let adminCsrfToken =
  (typeof window !== 'undefined' && sessionStorage.getItem(ADMIN_CSRF_KEY)) || '';
let adminSessionToken =
  (typeof window !== 'undefined' && sessionStorage.getItem(ADMIN_TOKEN_KEY)) || '';

export function rememberCsrf(value?: string) {
  if (!value) return;

  csrfToken = value;
  try {
    localStorage.setItem(CSRF_KEY, value);
    sessionStorage.setItem(CSRF_KEY, value);
  } catch {
    // ignore storage quota errors
  }
}

export function rememberSessionToken(value?: string) {
  if (!value) return;

  sessionToken = value;
  try {
    localStorage.setItem(SESSION_TOKEN_KEY, value);
    sessionStorage.setItem(SESSION_TOKEN_KEY, value);
  } catch {
    // ignore storage quota errors
  }
}

export function getSessionToken(): string {
  const persisted = readPersistedValue(SESSION_TOKEN_KEY);
  if (persisted && persisted !== sessionToken) {
    sessionToken = persisted;
  }
  return sessionToken;
}

export function getCsrfToken(): string {
  const persisted = readPersistedValue(CSRF_KEY);
  if (persisted && persisted !== csrfToken) {
    csrfToken = persisted;
  }
  return csrfToken;
}

export function syncTokensFromStorage(): void {
  sessionToken = readPersistedValue(SESSION_TOKEN_KEY);
  csrfToken = readPersistedValue(CSRF_KEY);
}

function getAdminCsrfToken(): string {
  if (typeof window !== 'undefined') {
    const stored = sessionStorage.getItem(ADMIN_CSRF_KEY) || '';
    if (stored && stored !== adminCsrfToken) {
      adminCsrfToken = stored;
    }
  }
  return adminCsrfToken;
}

function getAdminSessionToken(): string {
  if (typeof window !== 'undefined') {
    const stored = sessionStorage.getItem(ADMIN_TOKEN_KEY) || '';
    if (stored && stored !== adminSessionToken) {
      adminSessionToken = stored;
    }
  }
  return adminSessionToken;
}

function rememberAdminCsrf(value?: string) {
  if (!value) return;

  adminCsrfToken = value;
  sessionStorage.setItem(ADMIN_CSRF_KEY, value);
}

function rememberAdminToken(value?: string) {
  if (!value) return;

  adminSessionToken = value;
  sessionStorage.setItem(ADMIN_TOKEN_KEY, value);
}

export function clearCsrf() {
  csrfToken = '';
  sessionToken = '';
  try {
    localStorage.removeItem(CSRF_KEY);
    localStorage.removeItem(SESSION_TOKEN_KEY);
    sessionStorage.removeItem(CSRF_KEY);
    sessionStorage.removeItem(SESSION_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export function clearAdminCsrf() {
  adminCsrfToken = '';
  adminSessionToken = '';
  sessionStorage.removeItem(ADMIN_CSRF_KEY);
  sessionStorage.removeItem(ADMIN_TOKEN_KEY);
}

export function hasAdminToken(): boolean {
  return Boolean(adminSessionToken || sessionStorage.getItem(ADMIN_TOKEN_KEY));
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

const SAFE_HTTP_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const PUBLIC_USER_AUTH_PATHS = [
  '/auth/login',
  '/auth/register',
  '/auth/recovery/',
  '/auth/forgot/'
];

export function requiresUserCsrf(
  path: string,
  method?: string,
  explicitCsrf = false
): boolean {
  if (path.startsWith('/admin')) return false;
  if (explicitCsrf) return true;
  const normalizedMethod = (method || 'GET').toUpperCase();
  if (SAFE_HTTP_METHODS.has(normalizedMethod)) return false;
  if (
    PUBLIC_USER_AUTH_PATHS.some(
      prefix => path === prefix || path.startsWith(prefix)
    )
  ) {
    return false;
  }
  return true;
}

function isCsrfMismatchError(status: number, message: string): boolean {
  return status === 403 && /security token mismatch/i.test(message);
}

let inflightCsrfRefresh: Promise<{
  csrfToken: string;
  expired: boolean;
}> | null = null;

async function refreshUserCsrfToken(): Promise<{
  csrfToken: string;
  expired: boolean;
}> {
  if (inflightCsrfRefresh) {
    return inflightCsrfRefresh;
  }

  inflightCsrfRefresh = (async () => {
    const headers = new Headers();
    const activeSessionToken = getSessionToken();
    if (activeSessionToken) {
      headers.set('Authorization', `Bearer ${activeSessionToken}`);
    }

    try {
      const res = await fetch(`${API_BASE}/auth/session`, {
        method: 'GET',
        headers,
        credentials: 'include'
      });

      if (res.status === 401) {
        return { csrfToken: '', expired: true };
      }
      if (!res.ok) {
        return { csrfToken: '', expired: false };
      }

      const data = await res.json().catch(() => ({}));
      const nextCsrf =
        typeof data.csrfToken === 'string' ? data.csrfToken : '';
      if (nextCsrf) {
        rememberCsrf(nextCsrf);
      }
      if (typeof data.accessToken === 'string' && data.accessToken) {
        rememberSessionToken(data.accessToken);
      }
      return { csrfToken: nextCsrf, expired: false };
    } catch {
      return { csrfToken: '', expired: false };
    } finally {
      inflightCsrfRefresh = null;
    }
  })();

  return inflightCsrfRefresh;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  csrf = false,
  _hasRetriedCsrf = false
): Promise<T> {
  const headers = new Headers(options.headers || {});
  const isAdminPath = path.startsWith('/admin');
  const needsCsrf = requiresUserCsrf(path, options.method, csrf);

  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const activeSessionToken = getSessionToken();
  let activeCsrfToken = getCsrfToken();

  if (needsCsrf && !activeCsrfToken && !_hasRetriedCsrf) {
    const refreshed = await refreshUserCsrfToken();
    if (refreshed.expired) {
      throw new ApiError(
        'Your session has expired. Please log in again.',
        401
      );
    }
    if (refreshed.csrfToken) {
      activeCsrfToken = refreshed.csrfToken;
    }
  }

  if (isAdminPath) {
    const activeAdminToken = getAdminSessionToken();
    if (activeAdminToken && !headers.has('X-Admin-Authorization')) {
      headers.set('X-Admin-Authorization', `Bearer ${activeAdminToken}`);
    }
    const normalizedMethod = (options.method || 'GET').toUpperCase();
    const activeAdminCsrf = getAdminCsrfToken();
    if (
      !SAFE_HTTP_METHODS.has(normalizedMethod) &&
      path !== '/admin/login' &&
      activeAdminCsrf &&
      !headers.has('X-Admin-CSRF-Token')
    ) {
      headers.set('X-Admin-CSRF-Token', activeAdminCsrf);
    }
  } else if (activeSessionToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${activeSessionToken}`);
  }

  if (needsCsrf && activeCsrfToken) {
    headers.set('X-CSRF-Token', activeCsrfToken);
  }

  let response: Response;

  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
      credentials: 'include'
    });
  } catch {
    throw new ApiError(
      'OjaFlow could not connect right now. Check your internet connection and try again.',
      0
    );
  }

  const data = await response
    .json()
    .catch(() => ({}));

  if (!response.ok) {
    let message = 'Request failed.';
    if (typeof data.detail === 'string') {
      message = data.detail;
    } else if (Array.isArray(data.detail) && data.detail[0]?.msg) {
      message = String(data.detail[0].msg).replace(/^Value error,\s*/i, '');
    } else if (typeof data.error === 'string') {
      message = data.error;
    } else if (data.error && typeof data.error.message === 'string') {
      message = data.error.message;
    }

    // Safe single-retry recovery ONLY when FastAPI's current_auth_csrf rejected the
    // request before route execution due to a stale/missing CSRF token.
    if (
      needsCsrf &&
      !_hasRetriedCsrf &&
      isCsrfMismatchError(response.status, message)
    ) {
      const refreshed = await refreshUserCsrfToken();
      if (refreshed.expired) {
        throw new ApiError(
          'Your session has expired. Please log in again.',
          401
        );
      }
      if (refreshed.csrfToken && refreshed.csrfToken !== activeCsrfToken) {
        return request<T>(path, options, csrf, true);
      }
    }

    throw new ApiError(message, response.status);
  }

  if (!isAdminPath && data.csrfToken) {
    rememberCsrf(data.csrfToken);
  }
  if (!isAdminPath && data.accessToken) {
    rememberSessionToken(data.accessToken);
  }

  return data as T;
}

export type RemoteStoreSnapshot = {
  data: StoreData;
  version: number;
  updatedAt?: string | null;
};

export type AuthResult = {
  profile: UserProfile;
  business: BusinessProfile | null;
  store?: RemoteStoreSnapshot;
  csrfToken: string;
  accessToken?: string;
};

export const api = {
  health: () =>
    request<{ ok: boolean }>('/health'),

  session: () =>
    request<AuthResult>('/auth/session'),

  loginPassword: (
    identifier: string,
    pin: string
  ) =>
    request<AuthResult>(
      '/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({
          identifier,
          phone: identifier,
          pin,
          password: pin
        })
      }
    ),

  logout: async () => {
    const result = await request<{ ok: boolean }>(
      '/auth/logout',
      {
        method: 'POST',
        body: '{}'
      },
      true
    );

    clearCsrf();

    return result;
  },

  register: (payload: {
    phone: string;
    firstName: string;
    lastName: string;
    otherName?: string;
    pin?: string;
    password?: string;
    securityQuestion: string;
    securityAnswer: string;
    preferredLanguage: string;
  }) => {
    const pin = payload.pin || payload.password || '';
    return request<AuthResult>(
      '/auth/register',
      {
        method: 'POST',
        body: JSON.stringify({
          ...payload,
          pin,
          password: pin
        })
      }
    );
  },

  recoveryQuestions: (lang = 'en') =>
    request<{
      questions: string[];
      byLanguage?: Record<string, string[]>;
    }>(`/auth/recovery/questions?lang=${encodeURIComponent(lang)}`),

  recoveryQuestion: (
    identifier: string,
    preferredLanguage: LanguagePreference = 'en'
  ) =>
    request<{
      securityQuestion: string;
      preferredLanguage?: LanguagePreference;
    }>(
      '/auth/recovery/question',
      {
        method: 'POST',
        body: JSON.stringify({
          identifier,
          phone: identifier,
          preferredLanguage
        })
      }
    ),

  recoveryVerifyAnswer: (
    identifier: string,
    securityAnswer: string
  ) =>
    request<{ ok: boolean; recoveryToken: string }>(
      '/auth/recovery/verify-answer',
      {
        method: 'POST',
        body: JSON.stringify({
          identifier,
          phone: identifier,
          securityAnswer
        })
      }
    ),

  recoveryResetPin: (payload: {
    recoveryToken?: string;
    identifier?: string;
    securityAnswer?: string;
    newPin: string;
  }) =>
    request<AuthResult>(
      '/auth/recovery/reset-pin',
      {
        method: 'POST',
        body: JSON.stringify({
          recoveryToken: payload.recoveryToken,
          identifier: payload.identifier,
          phone: payload.identifier,
          securityAnswer: payload.securityAnswer,
          newPin: payload.newPin,
          newPassword: payload.newPin
        })
      }
    ),

  updateSecurityQuestion: (payload: {
    currentPin: string;
    securityQuestion: string;
    securityAnswer: string;
    preferredLanguage?: LanguagePreference;
  }) =>
    request<{ ok: boolean; profile: UserProfile }>(
      '/account/security-question',
      {
        method: 'POST',
        body: JSON.stringify({
          currentPin: payload.currentPin,
          currentPassword: payload.currentPin,
          securityQuestion: payload.securityQuestion,
          securityAnswer: payload.securityAnswer,
          ...(payload.preferredLanguage
            ? { preferredLanguage: payload.preferredLanguage }
            : {})
        })
      },
      true
    ),

  forgotStart: (
    phone: string
  ) =>
    request<{
      challengeId: string;
      phone: string;
    }>(
      '/auth/forgot/request-otp',
      {
        method: 'POST',
        body: JSON.stringify({
          phone
        })
      }
    ),

  forgotVerify: (
    challengeId: string,
    code: string,
    newPin: string
  ) =>
    request<{ ok: boolean }>(
      '/auth/forgot/verify',
      {
        method: 'POST',
        body: JSON.stringify({
          challengeId,
          code,
          newPin,
          newPassword: newPin
        })
      }
    ),

  verifyPassword: (
    pin: string
  ) =>
    request<{ ok: boolean }>(
      '/account/verify-password',
      {
        method: 'POST',
        body: JSON.stringify({
          pin,
          password: pin
        })
      },
      true
    ),

  saveProfile: (
    profile: UserProfile,
    business?: BusinessProfile
  ) =>
    request<{
      profile: UserProfile;
      business: BusinessProfile | null;
    }>(
      '/account/profile',
      {
        method: 'PUT',
        body: JSON.stringify({
          profile,
          business
        })
      },
      true
    ),

  changePassword: (
    currentPin: string,
    newPin: string
  ) =>
    request<{ ok: boolean; csrfToken?: string; accessToken?: string }>(
      '/account/change-password',
      {
        method: 'POST',
        body: JSON.stringify({
          currentPin,
          currentPassword: currentPin,
          newPin,
          newPassword: newPin
        })
      },
      true
    ),

  deleteAccount: async (
    pin: string,
    confirmation: string
  ) => {
    const result = await request<{ ok: boolean }>(
      '/account/delete',
      {
        method: 'POST',
        body: JSON.stringify({
          pin,
          password: pin,
          confirmation
        })
      },
      true
    );

    clearCsrf();

    return result;
  },

  loadStore: () =>
    request<{
      data: StoreData;
      version: number;
      updatedAt?: string;
    }>('/store'),

  uploadProductImage: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<{
      imageId: string;
      imageUrl: string;
      contentType: string;
      sizeBytes: number;
    }>(
      '/media/products',
      {
        method: 'POST',
        body: form
      },
      true
    );
  },

  deleteProductImage: (imageUrl: string) => {
    const prefix = '/api/media/products/';
    if (!imageUrl.startsWith(prefix)) {
      return Promise.resolve({ ok: true });
    }
    const remainder = imageUrl.slice(prefix.length);
    return request<{ ok: boolean }>(
      `/media/products/${remainder}`,
      {
        method: 'DELETE'
      },
      true
    );
  },

  uploadBusinessLogo: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<{
      imageId: string;
      imageUrl: string;
      logoUrl: string;
      contentType: string;
      sizeBytes: number;
    }>(
      '/media/business-logo',
      {
        method: 'POST',
        body: form
      },
      true
    );
  },

  deleteBusinessLogo: (logoUrl: string) => {
    const prefix = '/api/media/business-logo/';
    if (!logoUrl.startsWith(prefix)) {
      return Promise.resolve({ ok: true });
    }
    const remainder = logoUrl.slice(prefix.length);
    return request<{ ok: boolean }>(
      `/media/business-logo/${remainder}`,
      {
        method: 'DELETE'
      },
      true
    );
  },

  markGettingStartedSeen: () =>
    request<{
      ok: boolean;
      gettingStartedSeenAt: string | null;
      profile: UserProfile;
    }>(
      '/account/getting-started/seen',
      {
        method: 'POST',
        body: '{}'
      },
      true
    ),

  saveStore: (
    data: StoreData,
    version: number
  ) =>
    request<{
      data: StoreData;
      version: number;
      updatedAt?: string;
    }>(
      '/store',
      {
        method: 'PUT',
        body: JSON.stringify({
          data,
          version
        })
      },
      true
    ),

  ojaChat: (
    message: string,
    context: unknown,
    business: unknown,
    history: Array<{
      role: 'user' | 'assistant';
      text: string;
    }>,
    language?: string
  ) =>
    request<{
      reply?: string;
      text?: string;
    }>(
      '/chat',
      {
        method: 'POST',
        body: JSON.stringify({
          message,
          context,
          business,
          history,
          ...(language
            ? { preferredLanguage: language }
            : {})
        })
      },
      true
    ),

  transcribeAudio: (
    audioBase64: string,
    mimeType: string,
    preferredLanguage: LanguagePreference = 'en'
  ) =>
    request<{ transcript: string }>(
      '/chat/transcribe',
      {
        method: 'POST',
        body: JSON.stringify({
          audioBase64,
          mimeType,
          preferredLanguage
        })
      },
      true
    ),

  supportTicket: (
    category: string,
    subject: string,
    message: string
  ) =>
    request<{
      ok: boolean;
      ticketId: string;
      ticket?: SupportTicketItem;
    }>(
      '/support/ticket',
      {
        method: 'POST',
        body: JSON.stringify({
          category,
          subject,
          message
        })
      },
      true
    ),

  mySupportTickets: () =>
    request<{ tickets: SupportTicketItem[] }>('/support/tickets'),

  myNotifications: () =>
    request<{
      unreadCount: number;
      notifications: UserNotificationItem[];
    }>('/support/notifications'),

  markNotificationRead: (notificationId: string) =>
    request<{ ok: boolean }>(
      `/support/notifications/${encodeURIComponent(notificationId)}/read`,
      {
        method: 'POST',
        body: '{}'
      },
      true
    ),

  markAllNotificationsRead: () =>
    request<{ ok: boolean }>(
      '/support/notifications/read-all',
      {
        method: 'POST',
        body: '{}'
      },
      true
    ),

  adminLogin: async (email: string, password: string) => {
    const res = await request<{
      admin: AdminAccount;
      csrfToken: string;
      accessToken?: string;
    }>('/admin/login', {
      method: 'POST',
      body: JSON.stringify({
        email: email.trim(),
        password: password.trim()
      })
    });
    rememberAdminCsrf(res.csrfToken);
    if (res.accessToken) {
      rememberAdminToken(res.accessToken);
    }
    return res;
  },

  adminSession: async () => {
    const res = await request<{
      admin: AdminAccount;
      csrfToken: string;
    }>('/admin/session');
    rememberAdminCsrf(res.csrfToken);
    return res;
  },

  adminLogout: async () => {
    const res = await request<{ ok: boolean }>(
      '/admin/logout',
      {
        method: 'POST',
        headers: adminCsrfToken
          ? { 'X-Admin-CSRF-Token': adminCsrfToken }
          : undefined,
        body: '{}'
      }
    );
    clearAdminCsrf();
    return res;
  },

  adminOverview: () =>
    request<{
      stats: AdminOverviewStats;
      users: AdminUserRow[];
      tickets: AdminTicketRow[];
    }>('/admin/overview'),

  adminListUsers: (q = '') =>
    request<{ users: AdminUserRow[] }>(
      `/admin/users?q=${encodeURIComponent(q)}`
    ),

  adminUnlockUser: (userId: string) =>
    request<{ ok: boolean; user: AdminUserRow }>(
      `/admin/users/${encodeURIComponent(userId)}/unlock`,
      {
        method: 'POST',
        headers: adminCsrfToken
          ? { 'X-Admin-CSRF-Token': adminCsrfToken }
          : undefined,
        body: '{}'
      }
    ),

  adminResetUserPin: (userId: string, newPin: string) =>
    request<{ ok: boolean; user: AdminUserRow }>(
      `/admin/users/${encodeURIComponent(userId)}/reset-pin`,
      {
        method: 'POST',
        headers: adminCsrfToken
          ? { 'X-Admin-CSRF-Token': adminCsrfToken }
          : undefined,
        body: JSON.stringify({ newPin })
      }
    ),

  adminUpdateUserStatus: (userId: string, isActive: boolean) =>
    request<{ ok: boolean; user: AdminUserRow }>(
      `/admin/users/${encodeURIComponent(userId)}/status`,
      {
        method: 'POST',
        headers: adminCsrfToken
          ? { 'X-Admin-CSRF-Token': adminCsrfToken }
          : undefined,
        body: JSON.stringify({ isActive })
      }
    ),

  adminDeleteUser: (userId: string) =>
    request<{ ok: boolean; deletedUserId: string }>(
      `/admin/users/${encodeURIComponent(userId)}`,
      {
        method: 'DELETE',
        headers: adminCsrfToken
          ? { 'X-Admin-CSRF-Token': adminCsrfToken }
          : undefined
      }
    ),

  adminListTickets: (status = '') =>
    request<{ tickets: AdminTicketRow[] }>(
      `/admin/tickets?status=${encodeURIComponent(status)}`
    ),

  adminReplyTicket: (
    ticketId: string,
    reply: string,
    status: 'open' | 'answered' | 'closed' = 'answered'
  ) =>
    request<{ ok: boolean; ticket: AdminTicketRow }>(
      `/admin/tickets/${encodeURIComponent(ticketId)}/reply`,
      {
        method: 'POST',
        headers: adminCsrfToken
          ? { 'X-Admin-CSRF-Token': adminCsrfToken }
          : undefined,
        body: JSON.stringify({ reply, status })
      }
    ),

  activeBroadcast: () =>
    request<{ broadcast: SystemBroadcastItem | null }>('/support/broadcast'),

  adminGetBroadcast: () =>
    request<{ broadcast: SystemBroadcastItem | null }>('/admin/broadcast'),

  adminSaveBroadcast: (payload: {
    kind: 'info' | 'update' | 'maintenance';
    title: string;
    message: string;
    isActive: boolean;
  }) =>
    request<{ ok: boolean; broadcast: SystemBroadcastItem | null }>(
      '/admin/broadcast',
      {
        method: 'POST',
        headers: adminCsrfToken
          ? { 'X-Admin-CSRF-Token': adminCsrfToken }
          : undefined,
        body: JSON.stringify(payload)
      }
    ),

  parseAiRecord: (payload: {
    category: AiRecordCategory;
    text: string;
    preferredLanguage?: LanguagePreference;
    productNames?: string[];
    customerNames?: string[];
    debtNames?: string[];
  }) =>
    request<AiParsedRecordDraft>(
      '/ai/parse-record',
      {
        method: 'POST',
        body: JSON.stringify(payload)
      },
      true
    ),

  recognizeProductPhoto: (file: File, existingProducts: string[] = []) => {
    const form = new FormData();
    form.append('file', file);
    form.append('existingProducts', JSON.stringify(existingProducts.slice(0, 80)));
    return request<AiProductRecognitionDraft>(
      '/ai/recognize-product',
      {
        method: 'POST',
        body: form
      },
      true
    );
  },

  explainTaxRule: (payload: {
    ruleId: string;
    question: string;
    preferredLanguage?: LanguagePreference;
  }) =>
    request<{
      ruleId: string;
      ruleVersion: string;
      explanation: string;
      sourceUrl: string;
      disclaimer: string;
    }>(
      '/tax/explain',
      {
        method: 'POST',
        body: JSON.stringify(payload)
      },
      true
    ),

  listStores: () =>
    request<{ stores: BusinessStore[]; defaultStoreId: string }>('/stores'),

  createStore: (payload: {
    name: string;
    code?: string;
    address?: string;
    phone?: string;
  }) =>
    request<{ store: BusinessStore }>(
      '/stores',
      {
        method: 'POST',
        body: JSON.stringify(payload)
      },
      true
    ),

  updateStore: (
    storeId: string,
    payload: {
      name?: string;
      address?: string;
      phone?: string;
      isActive?: boolean;
    }
  ) =>
    request<{ store: BusinessStore }>(
      `/stores/${encodeURIComponent(storeId)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload)
      },
      true
    ),

  getStoreScopedData: (storeId: string) =>
    request<{ store: BusinessStore; data: StoreData; version: number }>(
      `/stores/${encodeURIComponent(storeId)}/data`
    ),

  listStoreMembers: (storeId: string) =>
    request<{ members: StoreMember[] }>(
      `/stores/${encodeURIComponent(storeId)}/members`
    ),

  addStoreMember: (
    storeId: string,
    payload: { identifier: string; permissions?: Record<string, boolean> }
  ) =>
    request<{ member: StoreMember }>(
      `/stores/${encodeURIComponent(storeId)}/members`,
      {
        method: 'POST',
        body: JSON.stringify(payload)
      },
      true
    ),

  revokeStoreMember: (storeId: string, memberId: string) =>
    request<{ ok: boolean }>(
      `/stores/${encodeURIComponent(storeId)}/members/${encodeURIComponent(memberId)}`,
      { method: 'DELETE' },
      true
    ),

  listAuditorGrants: () =>
    request<{ grants: AuditorAccessGrant[] }>('/auditors/grants'),

  inviteAuditor: (payload: {
    identifier: string;
    scopeType: AuditorScopeType;
    storeIds: string[];
    allowExports: boolean;
  }) =>
    request<{ grant: AuditorAccessGrant }>(
      '/auditors/grants',
      {
        method: 'POST',
        body: JSON.stringify(payload)
      },
      true
    ),

  updateAuditorGrant: (
    grantId: string,
    payload: {
      scopeType?: AuditorScopeType;
      storeIds?: string[];
      allowExports?: boolean;
    }
  ) =>
    request<{ grant: AuditorAccessGrant }>(
      `/auditors/grants/${encodeURIComponent(grantId)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload)
      },
      true
    ),

  revokeAuditorGrant: (grantId: string) =>
    request<{ ok: boolean }>(
      `/auditors/grants/${encodeURIComponent(grantId)}/revoke`,
      { method: 'POST', body: '{}' },
      true
    ),

  listAuditorAuditLog: () =>
    request<{ events: AccessAuditEvent[] }>('/auditors/audit-log'),

  listMyAuditorEngagements: () =>
    request<{ engagements: AuditorAccessGrant[] }>('/auditors/my-access'),

  acceptAuditorInvitation: (grantId: string) =>
    request<{ ok: boolean }>(
      `/auditors/my-access/${encodeURIComponent(grantId)}/accept`,
      { method: 'POST', body: '{}' },
      true
    ),

  declineAuditorInvitation: (grantId: string) =>
    request<{ ok: boolean }>(
      `/auditors/my-access/${encodeURIComponent(grantId)}/decline`,
      { method: 'POST', body: '{}' },
      true
    ),

  readAuditorWorkspace: (grantId: string, storeId?: string) => {
    const qs = storeId && storeId !== 'all' ? `?storeId=${encodeURIComponent(storeId)}` : '';
    return request<AuditorWorkspacePayload>(
      `/auditors/workspace/${encodeURIComponent(grantId)}${qs}`
    );
  },

  exportAuditorWorkspaceJson: (grantId: string, storeId?: string) => {
    const qs = new URLSearchParams({ format: 'json' });
    if (storeId && storeId !== 'all') qs.set('storeId', storeId);
    return request<Record<string, unknown>>(
      `/auditors/workspace/${encodeURIComponent(grantId)}/export?${qs.toString()}`
    );
  }
};
