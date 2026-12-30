import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  Batch,
  Claim,
  ClaimType,
  CompanySettings,
  Distributor,
  DmsDatabase,
  Invoice,
  Order,
  OrderItem,
  PaymentMode,
  Permission,
  Product,
  Retailer,
  RoleName,
  Scheme,
  TabId,
  User,
} from '../types/schema';
import {
  getTabPath,
  hasPermission,
  isResetPasswordPath,
  isSetupPath,
  LOGIN_PATH,
  parseRoutePath,
  RESET_PASSWORD_PATH,
  ROLES_BY_ID,
  SETUP_PATH,
} from '../config/rbac';
import {
  addDaysISO,
  API_CONFIG,
  apiRequest,
  changePasswordApi,
  clearAccessToken,
  createEmptyRemoteDatabase,
  fetchBootstrapApi,
  fetchMeApi,
  fetchRolesApi,
  forgotPasswordApi,
  getAccessToken,
  loginApi,
  logoutApi,
  makeId,
  mapApiUserToFrontend,
  normalizeBackendPermissions,
  refreshAccessTokenApi,
  registerCompanyApi,
  resetPasswordConfirmApi,
  ROLE_ID_TO_BACKEND_NAME,
  setAccessToken,
  todayISO,
  type ApiRolePayload,
} from '../services/api';
import { getPasswordValidationError } from '../utils/passwordValidation';

interface ToastMessage {
  id: string;
  text: string;
  type: 'ok' | 'error';
}

interface Session {
  userId: string;
  roleId?: RoleName;
}

export interface LoginResult {
  ok: boolean;
  error?: string;
}

interface DmsContextValue {
  db: DmsDatabase;
  isRemoteApi: boolean;
  isBootstrapping: boolean;
  authUser: User | null;
  currentUser: User | null;
  currentRole: RoleName | null;
  isPreviewMode: boolean;
  previewUser: User | null;
  enterPreviewMode: (userId: string) => void;
  exitPreviewMode: () => void;
  userRoleFilter: RoleName | 'all';
  setUserRoleFilter: (role: RoleName | 'all') => void;
  openUsersByRole: (role: RoleName | 'all') => void;
  activeTab: TabId;
  setActiveTab: (tab: TabId) => void;
  allowedTabs: TabId[];
  can: (perm: Permission) => boolean;
  toast: ToastMessage | null;
  notify: (text: string, type?: 'ok' | 'error') => void;
  printInvoice: Invoice | null;
  setPrintInvoice: (inv: Invoice | null) => void;
  refreshBootstrap: () => Promise<void>;

  // Auth & Multi-Company Registration
  hasSuperAdmin: boolean;
  authView: 'login' | 'setup';
  openAuthView: (view: 'login' | 'setup') => void;
  isResetPasswordView: boolean;
  resetPasswordParams: { uidb64: string; token: string } | null;
  openResetPasswordView: (uidb64?: string, token?: string) => void;
  closeResetPasswordView: () => void;
  setupSuccessNotice: string | null;
  clearSetupSuccessNotice: () => void;
  registerInitialSuperAdmin: (data: {
    name: string;
    businessName?: string;
    email: string;
    contactNumber: string;
    password: string;
    address?: string;
    gstNo?: string;
  }) => Promise<LoginResult> | LoginResult;
  loginWithCredentials: (
    email: string,
    password: string,
    rememberMe?: boolean
  ) => Promise<LoginResult> | LoginResult;
  changePassword: (currentPassword: string, newPassword: string) => Promise<LoginResult>;
  requestPasswordReset: (email: string) => Promise<LoginResult>;
  confirmPasswordReset: (
    uidb64: string,
    token: string,
    newPassword: string
  ) => Promise<LoginResult>;
  logout: () => void;
  resetToInitialSetup: () => void;
  restoreDemoAccounts: () => void;

  // Helper getters
  getProduct: (id: string) => Product | undefined;
  getDistributor: (id: string) => Distributor | undefined;
  getRetailer: (id: string) => Retailer | undefined;
  getProductStock: (productId: string) => number;
  getDistributorPendingAmount: (distributorId: string) => number;
  getRetailerPendingAmount: (retailerId: string) => number;
  calcLineWithScheme: (
    product: Product,
    qty: number,
    orderType: 'P' | 'S'
  ) => { rate: number; discount: number; freeQty: number; tax: number; schemeName?: string };

  // Super Admin / Masters
  addUser: (data: Omit<User, 'id' | 'password_hash' | 'silo_id'> & { password?: string }) => boolean;
  updateUser: (
    userId: string,
    data: {
      name: string;
      email: string;
      phone: string;
      role_id: RoleName;
      linked_entity_id: string | null;
    }
  ) => boolean;
  toggleUserStatus: (userId: string) => void;
  updateUserRole: (userId: string, roleId: RoleName) => void;
  addTerritory: (data: { name: string; region: string; city: string }) => Promise<boolean>;
  addDistributor: (data: Omit<Distributor, 'id' | 'status'>) => void;
  setDistributorStatus: (id: string, status: Distributor['status']) => void;
  addCategory: (name: string) => Promise<boolean>;
  addProduct: (data: Omit<Product, 'id' | 'status'>) => void;
  toggleProductStatus: (id: string) => void;
  updateProductRate: (id: string, ptr: number, pts: number, mrp: number) => void;
  addBeat: (data: { name: string; route: string; salesman_id: string }) => Promise<boolean>;
  addRetailer: (data: Omit<Retailer, 'id' | 'status' | 'phone'> & { phone?: string }) => void;
  updateSettings: (settings: CompanySettings) => void;
  resetAllDemoData: () => void;

  // Stock
  addStockBatch: (productId: string, batchNo: string, expiry: string, qty: number) => void;
  adjustBatchQty: (batchId: string, delta: number, reason: string) => void;

  // Workflow 1: Primary Order -> Approve -> Dispatch -> GRN
  createPrimaryOrder: (items: { product_id: string; qty: number }[], notes?: string) => boolean;
  updatePrimaryOrderStatus: (orderId: string, status: 'Approved' | 'Rejected' | 'Dispatched') => void;
  receivePrimaryOrderGRN: (orderId: string) => void;

  // Workflow 2: Secondary Order -> Approve & Bill -> Delivery POD -> Payment
  createSecondaryOrder: (
    retailerId: string,
    items: { product_id: string; qty: number }[],
    notes?: string
  ) => boolean;
  billAndDispatchSecondaryOrder: (orderId: string) => boolean;
  rejectSecondaryOrder: (orderId: string) => void;
  markDispatchDelivered: (dispatchId: string, podNote: string) => void;
  markDispatchFailed: (dispatchId: string, reason: string) => void;
  recordPayment: (invoiceId: string, amount: number, mode: PaymentMode, refNo: string) => boolean;

  // Workflow 3: Offers & Claims -> Credit Note
  addScheme: (scheme: Omit<Scheme, 'id' | 'status'>) => void;
  toggleSchemeStatus: (schemeId: string) => void;
  createClaim: (type: ClaimType, amount: number, reason: string, proof: string) => void;
  resolveClaim: (claimId: string, decision: 'Approved' | 'Rejected') => void;

  // Workflow 4: Distributor-to-Distributor Transfers (Distributor_DOC.docx)
  createTransferDemand: (
    productId: string,
    requiredQuantity: number,
    priority?: 'LOW' | 'MEDIUM' | 'HIGH',
    requiredByDate?: string
  ) => Promise<boolean>;
  requestStockTransfer: (
    sourceInventoryId: string,
    requestedQuantity: number,
    demandId?: string,
    remarks?: string
  ) => Promise<boolean>;
  approveStockTransfer: (transferId: string) => Promise<void>;
  completeStockTransfer: (transferId: string) => Promise<void>;
  rejectStockTransfer: (transferId: string, remarks?: string) => Promise<void>;
  cancelStockTransfer: (transferId: string, remarks?: string) => Promise<void>;
}

const DmsContext = createContext<DmsContextValue | null>(null);

function resolveRouteTab(
  role: RoleName | null,
  tabs: TabId[],
  pathname: string
): { tab: TabId; canonicalPath: string; blockedReason?: string } {
  if (!role) {
    return { tab: 'home', canonicalPath: LOGIN_PATH };
  }
  const parsed = parseRoutePath(pathname);
  if (parsed.isLogin || parsed.isRoot) {
    return { tab: 'home', canonicalPath: getTabPath(role, 'home') };
  }
  if (parsed.routeRole !== null && parsed.routeRole !== role) {
    return {
      tab: 'home',
      canonicalPath: getTabPath(role, 'home'),
      blockedReason: 'Access denied: redirected to your assigned dashboard.',
    };
  }
  if (!parsed.routeTab || !tabs.includes(parsed.routeTab)) {
    return {
      tab: 'home',
      canonicalPath: getTabPath(role, 'home'),
      blockedReason: 'Access denied: you do not have permission for that section.',
    };
  }
  return { tab: parsed.routeTab, canonicalPath: getTabPath(role, parsed.routeTab) };
}

export const DmsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const isRemoteApi = API_CONFIG.USE_REMOTE_API;

  const [db, setDb] = useState<DmsDatabase>(() => createEmptyRemoteDatabase());
  const [session, setSession] = useState<Session | null>(null);
  const [remoteAuthUser, setRemoteAuthUser] = useState<User | null>(null);
  const [remoteRoles, setRemoteRoles] = useState<ApiRolePayload[]>([]);
  const [backendPermissions, setBackendPermissions] = useState<Permission[]>([]);
  const [isBootstrapping, setIsBootstrapping] = useState<boolean>(true);

  const [previewUserId, setPreviewUserId] = useState<string | null>(null);
  const [userRoleFilter, setUserRoleFilter] = useState<RoleName | 'all'>('all');
  const [setupSuccessNotice, setSetupSuccessNotice] = useState<string | null>(null);

  // In multi-company backend mode, company registration stays open (`hasSuperAdmin = false`)
  // so multiple independent companies can register cleanly alongside Sign In.
  const hasSuperAdmin = useMemo(() => {
    if (isRemoteApi) return false;
    return db.users.some((u) => u.role_id === 'super_admin');
  }, [isRemoteApi, db.users]);

  const [authViewState, setAuthViewState] = useState<'login' | 'setup'>(() =>
    isSetupPath(window.location.pathname) ? 'setup' : 'login'
  );
  const authView: 'login' | 'setup' = !hasSuperAdmin ? authViewState : 'login';

  const [isResetPasswordView, setIsResetPasswordView] = useState<boolean>(() =>
    isResetPasswordPath(window.location.pathname)
  );
  const [resetPasswordParams, setResetPasswordParams] = useState<{
    uidb64: string;
    token: string;
  } | null>(() => {
    if (!isResetPasswordPath(window.location.pathname)) return null;
    const params = new URLSearchParams(window.location.search);
    const uidb64 = params.get('uid') ?? '';
    const token = params.get('token') ?? '';
    return uidb64 || token ? { uidb64, token } : null;
  });

  const [activeTabState, setActiveTabState] = useState<TabId>('home');

  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [printInvoice, setPrintInvoice] = useState<Invoice | null>(null);

  const notify = useCallback((text: string, type: 'ok' | 'error' = 'ok') => {
    const id = makeId('T');
    setToast({ id, text, type });
    window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 3500);
  }, []);

  const notifyRef = useRef(notify);
  useEffect(() => {
    notifyRef.current = notify;
  }, [notify]);

  const refreshBootstrap = useCallback(async () => {
    if (!isRemoteApi || !getAccessToken()) return;
    const freshDb = await fetchBootstrapApi();
    setDb(freshDb);
  }, [isRemoteApi]);

  // Restore session silently via HttpOnly refresh cookie (zero localStorage/sessionStorage)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const access = await refreshAccessTokenApi();
        if (!access || cancelled) {
          return;
        }
        const me = await fetchMeApi();
        const freshDb = await fetchBootstrapApi();
        const rolesList = await fetchRolesApi().catch(() => []);
        if (cancelled) return;
        const mappedUser = mapApiUserToFrontend(me);
        setRemoteAuthUser(mappedUser);
        setBackendPermissions(normalizeBackendPermissions(me.role?.permissions));
        setRemoteRoles(rolesList);
        setDb(freshDb);
        const resolved = resolveRouteTab(
          mappedUser.role_id,
          ROLES_BY_ID[mappedUser.role_id].tabs,
          window.location.pathname
        );
        setActiveTabState(resolved.tab);
      } catch {
        if (!cancelled) {
          clearAccessToken();
          setRemoteAuthUser(null);
          setBackendPermissions([]);
          setDb(createEmptyRemoteDatabase());
        }
      } finally {
        if (!cancelled) setIsBootstrapping(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const authUser = useMemo(() => {
    if (isRemoteApi) return remoteAuthUser;
    if (!session) return null;
    const found = db.users.find((u) => u.id === session.userId && u.status === 'Active') ?? null;
    if (!found) return null;
    if (session.roleId && found.role_id !== session.roleId) return null;
    return found;
  }, [isRemoteApi, remoteAuthUser, session, db.users]);

  const previewUser = useMemo(() => {
    if (!authUser || authUser.role_id !== 'super_admin' || !previewUserId) return null;
    return db.users.find((u) => u.id === previewUserId) ?? null;
  }, [authUser, previewUserId, db.users]);

  const isPreviewMode = Boolean(authUser?.role_id === 'super_admin' && previewUser);
  const currentUser = isPreviewMode && previewUser ? previewUser : authUser;
  const currentRole = currentUser?.role_id ?? null;
  const allowedTabs: TabId[] = useMemo(
    () => (currentRole ? ROLES_BY_ID[currentRole].tabs : []),
    [currentRole]
  );

  const activeTab: TabId = currentRole && allowedTabs.includes(activeTabState) ? activeTabState : 'home';

  const can = (perm: Permission) => {
    if (!currentRole) return false;
    if (isPreviewMode) {
      return perm.endsWith(':view') && hasPermission(currentRole, perm);
    }
    if (isRemoteApi && backendPermissions.length > 0) {
      return backendPermissions.includes(perm);
    }
    return hasPermission(currentRole, perm);
  };

  useEffect(() => {
    if (isBootstrapping) return;
    if (!currentRole) {
      if (isResetPasswordView) {
        if (!isResetPasswordPath(window.location.pathname)) {
          window.history.replaceState(null, '', RESET_PASSWORD_PATH);
        }
        return;
      }
      if (isSetupPath(window.location.pathname) && hasSuperAdmin) {
        window.history.replaceState(null, '', LOGIN_PATH);
        notifyRef.current('Initial Super Admin setup is already complete. Please sign in.', 'error');
        return;
      }
      if (authView === 'setup') {
        if (!isSetupPath(window.location.pathname)) {
          window.history.replaceState(null, '', SETUP_PATH);
        }
        return;
      }
      if (window.location.pathname !== LOGIN_PATH) {
        window.history.replaceState(null, '', LOGIN_PATH);
      }
      return;
    }

    const resolved = resolveRouteTab(currentRole, allowedTabs, window.location.pathname);
    if (resolved.blockedReason) {
      notifyRef.current(resolved.blockedReason, 'error');
      window.history.replaceState(null, '', resolved.canonicalPath);
      return;
    }

    const desiredPath = getTabPath(currentRole, activeTab);
    if (window.location.pathname !== desiredPath) {
      window.history.replaceState(null, '', desiredPath);
    }
  }, [isBootstrapping, currentRole, allowedTabs, activeTab, authView, hasSuperAdmin, isResetPasswordView]);

  useEffect(() => {
    const onPopState = () => {
      if (!currentRole) {
        if (isResetPasswordPath(window.location.pathname)) {
          const params = new URLSearchParams(window.location.search);
          const uidb64 = params.get('uid') ?? '';
          const token = params.get('token') ?? '';
          setIsResetPasswordView(true);
          setResetPasswordParams(uidb64 || token ? { uidb64, token } : null);
          return;
        }
        setIsResetPasswordView(false);
        setResetPasswordParams(null);
        if (isSetupPath(window.location.pathname) && !hasSuperAdmin) {
          setAuthViewState('setup');
        } else {
          setAuthViewState('login');
          window.history.replaceState(null, '', LOGIN_PATH);
        }
        return;
      }
      const resolved = resolveRouteTab(currentRole, allowedTabs, window.location.pathname);
      setActiveTabState(resolved.tab);
      if (resolved.blockedReason) {
        notifyRef.current(resolved.blockedReason, 'error');
      }
      if (window.location.pathname !== resolved.canonicalPath) {
        window.history.replaceState(null, '', resolved.canonicalPath);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [currentRole, allowedTabs, hasSuperAdmin]);

  const setActiveTab = useCallback(
    (tab: TabId) => {
      if (!currentRole) {
        window.history.replaceState(null, '', LOGIN_PATH);
        return;
      }
      if (!allowedTabs.includes(tab)) {
        notifyRef.current('Not allowed for your role.', 'error');
        setActiveTabState('home');
        window.history.replaceState(null, '', getTabPath(currentRole, 'home'));
        return;
      }
      setActiveTabState(tab);
      const target = getTabPath(currentRole, tab);
      if (window.location.pathname !== target) {
        window.history.pushState(null, '', target);
      }
    },
    [currentRole, allowedTabs]
  );

  const pushAudit = (prev: DmsDatabase, action: string, details: string): DmsDatabase['audit_logs'] => [
    {
      id: makeId('LOG'),
      date: todayISO(),
      user_name: authUser?.name ?? 'System',
      role_id: authUser?.role_id ?? 'super_admin',
      action,
      details,
    },
    ...prev.audit_logs.slice(0, 49),
  ];

  const guardPreviewReadOnly = (): boolean => {
    if (isPreviewMode) {
      notify('Preview Mode is read-only. Exit Preview to perform actions.', 'error');
      return true;
    }
    return false;
  };

  const runRemoteAction = (fn: () => Promise<unknown>, successMsg?: string) => {
    fn()
      .then(async () => {
        await refreshBootstrap();
        if (successMsg) notify(successMsg);
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : 'Server request failed.';
        notify(msg, 'error');
      });
  };

  const resolveBackendRoleId = (roleId: RoleName): number => {
    const backendName = ROLE_ID_TO_BACKEND_NAME[roleId];
    const match = remoteRoles.find((r) => r.name === backendName);
    if (match) return match.id;
    const order: RoleName[] = [
      'super_admin',
      'company_manager',
      'distributor',
      'salesman',
      'retailer',
      'accountant',
      'delivery_staff',
    ];
    return order.indexOf(roleId) + 1;
  };

  // ── Preview Mode ───────────────────────────────────────────────────────

  const enterPreviewMode = (userId: string) => {
    if (authUser?.role_id !== 'super_admin') {
      notify('Only Super Admin can preview other dashboards.', 'error');
      return;
    }
    const target = db.users.find((u) => u.id === userId);
    if (!target) {
      notify('User account not found.', 'error');
      return;
    }
    setPreviewUserId(target.id);
    setActiveTabState('home');
    window.history.replaceState(null, '', getTabPath(target.role_id, 'home'));
    window.scrollTo({ top: 0 });
    notify(`Previewing ${ROLES_BY_ID[target.role_id].name} Dashboard (Read-Only)`);
  };

  const exitPreviewMode = () => {
    if (!authUser) return;
    setPreviewUserId(null);
    setActiveTabState('home');
    window.history.replaceState(null, '', getTabPath(authUser.role_id, 'home'));
    window.scrollTo({ top: 0 });
    notify('Returned to Super Admin Dashboard.');
  };

  const openUsersByRole = (role: RoleName | 'all') => {
    if (authUser?.role_id !== 'super_admin' || isPreviewMode) return;
    setUserRoleFilter(role);
    setActiveTab('users');
  };

  // ── Auth ───────────────────────────────────────────────────────────────

  const openAuthView = (view: 'login' | 'setup') => {
    setIsResetPasswordView(false);
    setResetPasswordParams(null);
    if (view === 'setup' && hasSuperAdmin) {
      notify('Initial Super Admin setup is already complete. Please sign in.', 'error');
      setAuthViewState('login');
      window.history.replaceState(null, '', LOGIN_PATH);
      return;
    }
    setAuthViewState(view);
    window.history.replaceState(null, '', view === 'setup' ? SETUP_PATH : LOGIN_PATH);
    window.scrollTo({ top: 0 });
  };

  const openResetPasswordView = (uidb64?: string, token?: string) => {
    setResetPasswordParams(uidb64 || token ? { uidb64: uidb64 ?? '', token: token ?? '' } : null);
    setIsResetPasswordView(true);
    window.history.replaceState(null, '', RESET_PASSWORD_PATH);
    window.scrollTo({ top: 0 });
  };

  const closeResetPasswordView = () => {
    setIsResetPasswordView(false);
    setResetPasswordParams(null);
    setAuthViewState('login');
    window.history.replaceState(null, '', LOGIN_PATH);
    window.scrollTo({ top: 0 });
  };

  const clearSetupSuccessNotice = () => setSetupSuccessNotice(null);

  const registerInitialSuperAdmin = async (data: {
    name: string;
    businessName?: string;
    email: string;
    contactNumber: string;
    password: string;
    address?: string;
    gstNo?: string;
  }): Promise<LoginResult> => {
    const nameTrim = data.name.trim();
    const businessTrim = data.businessName?.trim() ?? '';
    const emailNormalized = data.email.trim().toLowerCase();
    const contactTrim = data.contactNumber.trim();
    const contactDigits = contactTrim.replace(/\D/g, '');
    const addressTrim = data.address?.trim() ?? '';

    if (!nameTrim) {
      const error = 'Please enter full name.';
      notify(error, 'error');
      return { ok: false, error };
    }
    if (isRemoteApi && !businessTrim) {
      const error = 'Please enter your Company / Business Name.';
      notify(error, 'error');
      return { ok: false, error };
    }
    if (!emailNormalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNormalized)) {
      const error = 'Please enter a valid email address.';
      notify(error, 'error');
      return { ok: false, error };
    }
    if (
      !contactTrim ||
      !/^[+\d][\d\s()-]*$/.test(contactTrim) ||
      contactDigits.length < 7 ||
      contactDigits.length > 15
    ) {
      const error = 'Please enter a valid contact number (7–15 digits).';
      notify(error, 'error');
      return { ok: false, error };
    }

    const pwdError = getPasswordValidationError(data.password);
    if (pwdError) {
      notify(pwdError, 'error');
      return { ok: false, error: pwdError };
    }

    if (isRemoteApi) {
      try {
        const res = await registerCompanyApi({
          company_name: businessTrim,
          name: nameTrim,
          email: emailNormalized,
          phone: contactTrim,
          password: data.password,
          address: addressTrim,
          gst_no: data.gstNo?.trim() ?? '',
        });
        setAccessToken(res.access);
        const mappedUser = mapApiUserToFrontend(res.user);
        setRemoteAuthUser(mappedUser);
        setBackendPermissions(normalizeBackendPermissions(res.user.role?.permissions));
        const rolesList = await fetchRolesApi().catch(() => []);
        setRemoteRoles(rolesList);
        const freshDb = await fetchBootstrapApi();
        setDb(freshDb);
        setActiveTabState('home');
        window.history.replaceState(null, '', getTabPath(mappedUser.role_id, 'home'));
        window.scrollTo({ top: 0 });
        notify(`Company "${businessTrim}" registered! Welcome, ${mappedUser.name}.`);
        return { ok: true };
      } catch (err: unknown) {
        const error = err instanceof Error ? err.message : 'Company registration failed.';
        notify(error, 'error');
        return { ok: false, error };
      }
    }

    // Offline demo mode disabled — backend + PostgreSQL required
    return { ok: false, error: 'Backend API is required to register a company.' };
  };

  const loginWithCredentials = async (
    email: string,
    password: string,
    _rememberMe = true
  ): Promise<LoginResult> => {
    const q = email.trim().toLowerCase();
    if (!q || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(q)) {
      const error = 'Please enter a valid email address.';
      notify(error, 'error');
      return { ok: false, error };
    }
    if (!password) {
      const error = 'Please enter your password.';
      notify(error, 'error');
      return { ok: false, error };
    }

    if (isRemoteApi) {
      try {
        const res = await loginApi(q, password);
        setAccessToken(res.access);
        const mappedUser = mapApiUserToFrontend(res.user);
        setRemoteAuthUser(mappedUser);
        setBackendPermissions(normalizeBackendPermissions(res.user.role?.permissions));
        const rolesList = await fetchRolesApi().catch(() => []);
        setRemoteRoles(rolesList);
        const freshDb = await fetchBootstrapApi();
        setDb(freshDb);
        setPreviewUserId(null);
        setUserRoleFilter('all');
        setSetupSuccessNotice(null);
        setActiveTabState('home');
        window.history.replaceState(null, '', getTabPath(mappedUser.role_id, 'home'));
        window.scrollTo({ top: 0 });
        notify(`Welcome, ${mappedUser.name}!`);
        return { ok: true };
      } catch (err: unknown) {
        const error = err instanceof Error ? err.message : 'Unable to sign in.';
        notify(error, 'error');
        return { ok: false, error };
      }
    }

    return { ok: false, error: 'Backend API is required to sign in.' };
  };

  const logout = () => {
    if (isRemoteApi) {
      if (getAccessToken()) {
        logoutApi().catch(() => undefined);
      }
      clearAccessToken();
      setRemoteAuthUser(null);
      setBackendPermissions([]);
      setRemoteRoles([]);
      setDb(createEmptyRemoteDatabase());
    }
    setPreviewUserId(null);
    setUserRoleFilter('all');
    setSession(null);
    setActiveTabState('home');
    setPrintInvoice(null);
    setAuthViewState('login');
    window.history.replaceState(null, '', LOGIN_PATH);
    window.scrollTo({ top: 0 });
  };

  const changePassword = async (
    currentPassword: string,
    newPassword: string
  ): Promise<LoginResult> => {
    if (guardPreviewReadOnly()) {
      return { ok: false, error: 'Preview Mode is read-only. Exit Preview to change your password.' };
    }
    if (!authUser) {
      return { ok: false, error: 'You must be signed in to change your password.' };
    }
    if (!currentPassword) {
      const error = 'Please enter your current password.';
      notify(error, 'error');
      return { ok: false, error };
    }
    const pwdError = getPasswordValidationError(newPassword);
    if (pwdError) {
      notify(pwdError, 'error');
      return { ok: false, error: pwdError };
    }
    if (newPassword === currentPassword) {
      const error = 'New password must be different from your current password.';
      notify(error, 'error');
      return { ok: false, error };
    }

    if (isRemoteApi) {
      try {
        await changePasswordApi(currentPassword, newPassword);
        clearAccessToken();
        setRemoteAuthUser(null);
        setBackendPermissions([]);
        setRemoteRoles([]);
        setDb(createEmptyRemoteDatabase());
        setPreviewUserId(null);
        setUserRoleFilter('all');
        setSession(null);
        setActiveTabState('home');
        setPrintInvoice(null);
        setSetupSuccessNotice('Password changed successfully. Please sign in with your new password.');
        setAuthViewState('login');
        window.history.replaceState(null, '', LOGIN_PATH);
        window.scrollTo({ top: 0 });
        notify('Password changed! Please sign in again.');
        return { ok: true };
      } catch (err: unknown) {
        const error = err instanceof Error ? err.message : 'Could not change password.';
        notify(error, 'error');
        return { ok: false, error };
      }
    }

    return { ok: false, error: 'Backend API is required to change password.' };
  };

  const requestPasswordReset = async (targetEmail: string): Promise<LoginResult> => {
    const emailNormalized = targetEmail.trim().toLowerCase();
    if (!emailNormalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNormalized)) {
      const error = 'Please enter a valid email address.';
      return { ok: false, error };
    }
    if (!isRemoteApi) {
      return { ok: true };
    }
    try {
      await forgotPasswordApi(emailNormalized);
      return { ok: true };
    } catch (err: unknown) {
      const error = err instanceof Error ? err.message : 'Could not request password reset.';
      notify(error, 'error');
      return { ok: false, error };
    }
  };

  const confirmPasswordReset = async (
    uidb64: string,
    token: string,
    newPassword: string
  ): Promise<LoginResult> => {
    const uidTrim = uidb64.trim();
    const tokenTrim = token.trim();
    if (!uidTrim || !tokenTrim) {
      const error = 'Reset link parameters (UID and token) are required.';
      return { ok: false, error };
    }
    const pwdError = getPasswordValidationError(newPassword);
    if (pwdError) {
      notify(pwdError, 'error');
      return { ok: false, error: pwdError };
    }
    if (!isRemoteApi) {
      return {
        ok: false,
        error: 'Password reset token confirmation requires backend server mode.',
      };
    }
    try {
      await resetPasswordConfirmApi({
        uidb64: uidTrim,
        token: tokenTrim,
        new_password: newPassword,
      });
      setIsResetPasswordView(false);
      setResetPasswordParams(null);
      setSetupSuccessNotice('Password reset successful. Please sign in with your new password.');
      setAuthViewState('login');
      window.history.replaceState(null, '', LOGIN_PATH);
      window.scrollTo({ top: 0 });
      notify('Password reset successful! Please sign in.');
      return { ok: true };
    } catch (err: unknown) {
      const error = err instanceof Error ? err.message : 'Could not reset password.';
      notify(error, 'error');
      return { ok: false, error };
    }
  };

  const resetToInitialSetup = () => {
    if (isRemoteApi) {
      openAuthView('setup');
      return;
    }
    if (isPreviewMode) {
      notify('Exit Preview Mode before resetting setup state.', 'error');
      return;
    }
    setDb((prev) => ({
      ...prev,
      users: prev.users.filter((u) => u.role_id !== 'super_admin'),
      audit_logs: pushAudit(
        prev,
        'Initial Setup Reset',
        'Cleared Super Admin account for one-time registration testing (business data preserved)'
      ),
    }));
    setPreviewUserId(null);
    setUserRoleFilter('all');
    setSession(null);
    setSetupSuccessNotice(null);
    setActiveTabState('home');
    setPrintInvoice(null);
    setAuthViewState('setup');
    window.history.replaceState(null, '', SETUP_PATH);
    window.scrollTo({ top: 0 });
    notify('Initial Super Admin setup unlocked. Business records preserved.');
  };

  const restoreDemoAccounts = () => {
    notify('Demo accounts are disabled in production mode.', 'error');
  };

  // ── Helpers ────────────────────────────────────────────────────────────

  const getProduct = (id: string) => db.products.find((p) => p.id === id);
  const getDistributor = (id: string) => db.distributors.find((d) => d.id === id);
  const getRetailer = (id: string) => db.retailers.find((r) => r.id === id);

  const getProductStock = (productId: string) =>
    db.batches.filter((b) => b.product_id === productId).reduce((sum, b) => sum + b.qty, 0);

  const getDistributorPendingAmount = (distributorId: string) =>
    db.invoices
      .filter((i) => i.order_type === 'P' && i.party_id === distributorId && i.status !== 'Paid')
      .reduce((sum, i) => sum + Math.max(0, i.total - i.paid_amount), 0);

  const getRetailerPendingAmount = (retailerId: string) =>
    db.invoices
      .filter((i) => i.order_type === 'S' && i.party_id === retailerId && i.status !== 'Paid')
      .reduce((sum, i) => sum + Math.max(0, i.total - i.paid_amount), 0);

  const calcLineWithScheme = (product: Product, qty: number, orderType: 'P' | 'S') => {
    const rate = orderType === 'P' ? product.pts : product.ptr;
    const base = rate * qty;
    let discount = 0;
    let freeQty = 0;
    let schemeName: string | undefined;

    if (orderType === 'S') {
      const today = todayISO();
      const matching = db.schemes.find(
        (s) =>
          s.status === 'Active' &&
          s.start <= today &&
          s.end >= today &&
          s.product_ids.includes(product.id) &&
          qty >= s.rule_json.min_qty
      );
      if (matching) {
        schemeName = matching.name;
        if (matching.type === 'PERCENT_DISCOUNT' && matching.rule_json.discount_percent) {
          discount = Math.round((base * matching.rule_json.discount_percent) / 100);
        } else if (
          matching.type === 'FREE_GOODS' &&
          matching.rule_json.buy_qty &&
          matching.rule_json.free_qty
        ) {
          freeQty = Math.floor(qty / matching.rule_json.buy_qty) * matching.rule_json.free_qty;
        }
      }
    }

    const taxable = Math.max(0, base - discount);
    const tax = Math.round((taxable * product.tax_rate) / 100);
    return { rate, discount, freeQty, tax, schemeName };
  };

  // ── Super Admin / Masters ──────────────────────────────────────────────

  const isValidPhone = (raw: string): boolean => {
    const trimmed = raw.trim();
    const digits = trimmed.replace(/\D/g, '');
    return /^[+\d][\d\s()-]*$/.test(trimmed) && digits.length >= 7 && digits.length <= 15;
  };

  const addUser = (data: Omit<User, 'id' | 'password_hash' | 'silo_id'> & { password?: string }): boolean => {
    if (guardPreviewReadOnly()) return false;
    if (data.role_id === 'super_admin') {
      notify('Only one Super Admin is permitted. Choose one of the six operational roles.', 'error');
      return false;
    }
    const nameTrim = data.name.trim();
    if (!nameTrim) {
      notify('Please enter full name.', 'error');
      return false;
    }
    const emailNormalized = data.email.trim().toLowerCase();
    if (!emailNormalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNormalized)) {
      notify('Please enter a valid email address.', 'error');
      return false;
    }
    const phoneTrim = data.phone.trim();
    if (!phoneTrim || !isValidPhone(phoneTrim)) {
      notify('Please enter a valid contact number (7–15 digits).', 'error');
      return false;
    }
    if (db.users.some((u) => u.email.trim().toLowerCase() === emailNormalized)) {
      notify('An account with this email already exists.', 'error');
      return false;
    }
    const rawPassword = data.password ?? '';
    const pwdError = getPasswordValidationError(rawPassword);
    if (pwdError) {
      notify(pwdError, 'error');
      return false;
    }

    if (isRemoteApi) {
      const payload = {
        name: nameTrim,
        email: emailNormalized,
        phone: phoneTrim,
        password: rawPassword,
        role_id: resolveBackendRoleId(data.role_id),
        status: data.status === 'Inactive' ? 'inactive' : 'active',
        linked_distributor_id:
          (data.role_id === 'distributor' || data.role_id === 'salesman') && data.linked_entity_id
            ? Number(data.linked_entity_id)
            : null,
        linked_retailer_id:
          data.role_id === 'retailer' && data.linked_entity_id ? Number(data.linked_entity_id) : null,
      };
      runRemoteAction(
        () => apiRequest('/auth/users/', { method: 'POST', body: JSON.stringify(payload) }),
        `User "${nameTrim}" created.`
      );
      return true;
    }

    notify('Backend API is required to add users.', 'error');
    return false;
  };

  const updateUser = (
    userId: string,
    data: {
      name: string;
      email: string;
      phone: string;
      role_id: RoleName;
      linked_entity_id: string | null;
    }
  ): boolean => {
    if (guardPreviewReadOnly()) return false;
    const existing = db.users.find((u) => u.id === userId);
    if (!existing) {
      notify('User account not found.', 'error');
      return false;
    }
    if (data.role_id === 'super_admin' && existing.role_id !== 'super_admin') {
      notify('Cannot assign Super Admin role to another account.', 'error');
      return false;
    }
    const nameTrim = data.name.trim();
    const emailNormalized = data.email.trim().toLowerCase();
    const phoneTrim = data.phone.trim();
    if (!nameTrim || !emailNormalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNormalized)) {
      notify('Please enter valid name and email details.', 'error');
      return false;
    }
    if (phoneTrim ? !isValidPhone(phoneTrim) : Boolean(existing.phone.trim())) {
      notify('Please enter a valid contact number (7–15 digits).', 'error');
      return false;
    }
    if (db.users.some((u) => u.id !== userId && u.email.trim().toLowerCase() === emailNormalized)) {
      notify('Another account already uses this email address.', 'error');
      return false;
    }
    const effectiveRole = existing.role_id === 'super_admin' ? 'super_admin' : data.role_id;

    if (isRemoteApi) {
      const payload = {
        name: nameTrim,
        email: emailNormalized,
        phone: phoneTrim,
        role_id: resolveBackendRoleId(effectiveRole),
        linked_distributor_id:
          (effectiveRole === 'distributor' || effectiveRole === 'salesman') && data.linked_entity_id
            ? Number(data.linked_entity_id)
            : null,
        linked_retailer_id:
          effectiveRole === 'retailer' && data.linked_entity_id ? Number(data.linked_entity_id) : null,
      };
      runRemoteAction(
        () => apiRequest(`/auth/users/${userId}/`, { method: 'PATCH', body: JSON.stringify(payload) }),
        `Updated "${nameTrim}".`
      );
      return true;
    }

    const effectiveLink =
      effectiveRole === 'retailer' || effectiveRole === 'distributor' || effectiveRole === 'salesman'
        ? data.linked_entity_id
        : null;
    setDb((prev) => ({
      ...prev,
      users: prev.users.map((u) =>
        u.id === userId
          ? {
              ...u,
              name: nameTrim,
              email: emailNormalized,
              phone: phoneTrim,
              role_id: effectiveRole,
              linked_entity_id: effectiveLink,
            }
          : u
      ),
      audit_logs: pushAudit(prev, 'User Updated', `Updated details for ${nameTrim}`),
    }));
    notify(`Updated "${nameTrim}".`);
    return true;
  };

  const toggleUserStatus = (userId: string) => {
    if (guardPreviewReadOnly()) return;
    if (userId === authUser?.id) {
      notify('You cannot turn off your own account.', 'error');
      return;
    }
    const target = db.users.find((u) => u.id === userId);
    if (!target) return;
    if (isRemoteApi) {
      const nextStatus = target.status === 'Active' ? 'inactive' : 'active';
      runRemoteAction(
        () => apiRequest(`/auth/users/${userId}/`, { method: 'PATCH', body: JSON.stringify({ status: nextStatus }) }),
        'User status updated.'
      );
      return;
    }
    setDb((prev) => ({
      ...prev,
      users: prev.users.map((u) =>
        u.id === userId ? { ...u, status: u.status === 'Active' ? 'Inactive' : 'Active' } : u
      ),
      audit_logs: pushAudit(prev, 'User Updated', `Changed status for user ${userId}`),
    }));
    notify('User status updated.');
  };

  const updateUserRole = (userId: string, roleId: RoleName) => {
    if (guardPreviewReadOnly()) return;
    if (userId === authUser?.id) {
      notify('You cannot change your own role.', 'error');
      return;
    }
    if (roleId === 'super_admin') {
      notify('Super Admin role cannot be assigned to additional accounts.', 'error');
      return;
    }
    if (isRemoteApi) {
      runRemoteAction(
        () =>
          apiRequest(`/auth/users/${userId}/`, {
            method: 'PATCH',
            body: JSON.stringify({ role_id: resolveBackendRoleId(roleId) }),
          }),
        `Role updated to ${ROLES_BY_ID[roleId].name}.`
      );
      return;
    }
    setDb((prev) => ({
      ...prev,
      users: prev.users.map((u) => {
        if (u.id !== userId) return u;
        const linked =
          roleId === 'retailer'
            ? u.linked_entity_id && u.linked_entity_id.startsWith('RET-')
              ? u.linked_entity_id
              : prev.retailers[0]?.id ?? 'RET-1'
            : roleId === 'distributor' || roleId === 'salesman'
              ? u.linked_entity_id && u.linked_entity_id.startsWith('DIST-')
                ? u.linked_entity_id
                : prev.distributors[0]?.id ?? 'DIST-1'
              : null;
        return { ...u, role_id: roleId, linked_entity_id: linked };
      }),
      audit_logs: pushAudit(prev, 'User Role Updated', `Assigned ${ROLES_BY_ID[roleId].name} to user ${userId}`),
    }));
    notify(`Role updated to ${ROLES_BY_ID[roleId].name}.`);
  };

  const addTerritory = async (data: { name: string; region: string; city: string }): Promise<boolean> => {
    if (guardPreviewReadOnly()) return false;
    const name = data.name.trim();
    const region = data.region.trim();
    const city = data.city.trim();
    if (!name || !region || !city) {
      notify('Territory name, region, and city are required.', 'error');
      return false;
    }
    if (isRemoteApi) {
      try {
        await apiRequest('/dms/territories/', {
          method: 'POST',
          body: JSON.stringify({ name, region, city }),
        });
        await refreshBootstrap();
        notify(`Territory "${name}" created.`);
        return true;
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Could not create territory.', 'error');
        return false;
      }
    }
    setDb((prev) => ({
      ...prev,
      territories: [...prev.territories, { id: makeId('TER'), name, region, city }],
      audit_logs: pushAudit(prev, 'Territory Added', `${name} (${city}, ${region})`),
    }));
    notify(`Territory "${name}" created.`);
    return true;
  };

  const addCategory = async (rawName: string): Promise<boolean> => {
    if (guardPreviewReadOnly()) return false;
    const name = rawName.trim();
    if (!name) {
      notify('Category name is required.', 'error');
      return false;
    }
    if (isRemoteApi) {
      try {
        await apiRequest('/dms/categories/', {
          method: 'POST',
          body: JSON.stringify({ name }),
        });
        await refreshBootstrap();
        notify(`Category "${name}" created.`);
        return true;
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Could not create category.', 'error');
        return false;
      }
    }
    setDb((prev) => ({
      ...prev,
      categories: [...prev.categories, { id: makeId('CAT'), name, brand_id: 'BRD-1' }],
      audit_logs: pushAudit(prev, 'Category Added', name),
    }));
    notify(`Category "${name}" created.`);
    return true;
  };

  const addBeat = async (data: { name: string; route: string; salesman_id: string }): Promise<boolean> => {
    if (guardPreviewReadOnly()) return false;
    const name = data.name.trim();
    const route = data.route.trim();
    if (!name || !route || !data.salesman_id) {
      notify('Beat name, route, and assigned salesman are required.', 'error');
      return false;
    }
    if (isRemoteApi) {
      try {
        await apiRequest('/dms/beats/', {
          method: 'POST',
          body: JSON.stringify({
            name,
            route,
            salesman: Number(data.salesman_id),
          }),
        });
        await refreshBootstrap();
        notify(`Route "${name}" created.`);
        return true;
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Could not create route.', 'error');
        return false;
      }
    }
    setDb((prev) => ({
      ...prev,
      beats: [...prev.beats, { id: makeId('BEAT'), name, route, salesman_id: data.salesman_id }],
      audit_logs: pushAudit(prev, 'Beat Added', `${name} — ${route}`),
    }));
    notify(`Route "${name}" created.`);
    return true;
  };

  const addDistributor = (data: Omit<Distributor, 'id' | 'status'>) => {
    if (guardPreviewReadOnly()) return;
    if (isRemoteApi) {
      runRemoteAction(
        () =>
          apiRequest('/dms/distributors/', {
            method: 'POST',
            body: JSON.stringify({
              ...data,
              territory: Number(data.territory_id),
            }),
          }),
        `Distributor "${data.name}" added as Pending.`
      );
      return;
    }
    const dist: Distributor = { ...data, id: makeId('DIST'), status: 'Pending' };
    setDb((prev) => ({
      ...prev,
      distributors: [...prev.distributors, dist],
      audit_logs: pushAudit(prev, 'Distributor Added', `${dist.name} (Pending approval)`),
    }));
    notify(`Distributor "${dist.name}" added as Pending.`);
  };

  const setDistributorStatus = (id: string, status: Distributor['status']) => {
    if (guardPreviewReadOnly()) return;
    if (isRemoteApi) {
      runRemoteAction(
        () => apiRequest(`/dms/distributors/${id}/status/`, { method: 'PATCH', body: JSON.stringify({ status }) }),
        `Distributor marked as ${status}.`
      );
      return;
    }
    setDb((prev) => ({
      ...prev,
      distributors: prev.distributors.map((d) => (d.id === id ? { ...d, status } : d)),
      audit_logs: pushAudit(prev, 'Distributor Status', `Distributor ${id} set to ${status}`),
    }));
    notify(`Distributor marked as ${status}.`);
  };

  const addProduct = (data: Omit<Product, 'id' | 'status'>) => {
    if (guardPreviewReadOnly()) return;
    if (isRemoteApi) {
      runRemoteAction(
        () =>
          apiRequest('/dms/products/', {
            method: 'POST',
            body: JSON.stringify({
              ...data,
              category: Number(data.category_id),
            }),
          }),
        `Product "${data.name}" added.`
      );
      return;
    }
    const prod: Product = { ...data, id: makeId('PRD'), status: 'Active' };
    setDb((prev) => ({
      ...prev,
      products: [...prev.products, prod],
      audit_logs: pushAudit(prev, 'Product Added', `${prod.name} (${prod.sku})`),
    }));
    notify(`Product "${prod.name}" added.`);
  };

  const toggleProductStatus = (id: string) => {
    if (guardPreviewReadOnly()) return;
    const prod = db.products.find((p) => p.id === id);
    if (!prod) return;
    if (isRemoteApi) {
      const nextStatus = prod.status === 'Active' ? 'Inactive' : 'Active';
      runRemoteAction(
        () => apiRequest(`/dms/products/${id}/`, { method: 'PATCH', body: JSON.stringify({ status: nextStatus }) }),
        'Product status updated.'
      );
      return;
    }
    setDb((prev) => ({
      ...prev,
      products: prev.products.map((p) =>
        p.id === id ? { ...p, status: p.status === 'Active' ? 'Inactive' : 'Active' } : p
      ),
    }));
    notify('Product status updated.');
  };

  const updateProductRate = (id: string, ptr: number, pts: number, mrp: number) => {
    if (guardPreviewReadOnly()) return;
    if (isRemoteApi) {
      runRemoteAction(
        () => apiRequest(`/dms/products/${id}/`, { method: 'PATCH', body: JSON.stringify({ ptr, pts, mrp }) }),
        'Product price updated.'
      );
      return;
    }
    setDb((prev) => ({
      ...prev,
      products: prev.products.map((p) => (p.id === id ? { ...p, ptr, pts, mrp } : p)),
      audit_logs: pushAudit(prev, 'Price Updated', `Updated prices for product ${id}`),
    }));
    notify('Product price updated.');
  };

  const addRetailer = (data: Omit<Retailer, 'id' | 'status' | 'phone'> & { phone?: string }) => {
    if (guardPreviewReadOnly()) return;
    if (isRemoteApi) {
      runRemoteAction(
        () =>
          apiRequest('/dms/retailers/', {
            method: 'POST',
            body: JSON.stringify({
              ...data,
              phone: data.phone?.trim() || '9800000000',
              distributor: Number(data.distributor_id),
              beat: Number(data.beat_id),
            }),
          }),
        `Shop "${data.name}" added.`
      );
      return;
    }
    const ret: Retailer = { ...data, id: makeId('RET'), phone: data.phone || '', status: 'Active' };
    setDb((prev) => ({
      ...prev,
      retailers: [...prev.retailers, ret],
      audit_logs: pushAudit(prev, 'Shop Added', `${ret.name} (${ret.type})`),
    }));
    notify(`Shop "${ret.name}" added.`);
  };

  const updateSettings = (settings: CompanySettings) => {
    if (guardPreviewReadOnly()) return;
    if (isRemoteApi) {
      runRemoteAction(
        () =>
          apiRequest('/auth/company/', {
            method: 'PATCH',
            body: JSON.stringify({
              name: settings.company_name,
              gst_no: settings.gst_no,
              address: settings.address,
              phone: settings.phone,
              invoice_prefix: settings.invoice_prefix,
              order_prefix: settings.order_prefix,
              default_credit_days: settings.default_credit_days,
            }),
          }),
        'Company settings saved.'
      );
      return;
    }
    setDb((prev) => ({
      ...prev,
      settings,
      audit_logs: pushAudit(prev, 'Settings Saved', `Updated company settings`),
    }));
    notify('Settings saved.');
  };

  const resetAllDemoData = () => {
    refreshBootstrap().catch(() => undefined);
    notify('Synced latest company data from server.');
  };

  // ── Stock ──────────────────────────────────────────────────────────────

  const addStockBatch = (productId: string, batchNo: string, expiry: string, qty: number) => {
    if (guardPreviewReadOnly()) return;
    if (qty <= 0) {
      notify('Quantity must be more than 0.', 'error');
      return;
    }
    if (isRemoteApi) {
      runRemoteAction(
        () =>
          apiRequest('/dms/batches/', {
            method: 'POST',
            body: JSON.stringify({
              product: Number(productId),
              warehouse: db.warehouses[0]?.id ? Number(db.warehouses[0].id) : undefined,
              batch_no: batchNo.trim() || `B-${todayISO().slice(2, 7)}`,
              expiry,
              qty,
            }),
          }),
        `Added ${qty} units to stock.`
      );
      return;
    }
    const batch: Batch = {
      id: makeId('BAT'),
      product_id: productId,
      warehouse_id: db.warehouses[0]?.id ?? 'WH-1',
      batch_no: batchNo.trim() || `B-${todayISO().slice(2, 7)}`,
      expiry,
      qty,
    };
    setDb((prev) => ({
      ...prev,
      batches: [batch, ...prev.batches],
      audit_logs: pushAudit(prev, 'Stock Added', `Added ${qty} units (batch ${batch.batch_no})`),
    }));
    notify(`Added ${qty} units to stock.`);
  };

  const adjustBatchQty = (batchId: string, delta: number, reason: string) => {
    if (guardPreviewReadOnly()) return;
    if (isRemoteApi) {
      runRemoteAction(
        () => apiRequest(`/dms/batches/${batchId}/adjust/`, { method: 'POST', body: JSON.stringify({ delta, reason }) }),
        'Stock updated.'
      );
      return;
    }
    setDb((prev) => ({
      ...prev,
      batches: prev.batches.map((b) => (b.id === batchId ? { ...b, qty: Math.max(0, b.qty + delta) } : b)),
      audit_logs: pushAudit(prev, 'Stock Adjusted', `Batch ${batchId}: ${delta >= 0 ? '+' : ''}${delta} (${reason})`),
    }));
    notify('Stock updated.');
  };

  // ── Workflow 1: Primary Order -> Approve -> Dispatch -> GRN ────────────

  const createPrimaryOrder = (items: { product_id: string; qty: number }[], notes?: string): boolean => {
    if (guardPreviewReadOnly()) return false;
    const valid = items.filter((i) => i.qty > 0);
    if (!valid.length) {
      notify('Please select at least 1 item and quantity.', 'error');
      return false;
    }
    if (isRemoteApi) {
      runRemoteAction(
        () =>
          apiRequest('/dms/orders/', {
            method: 'POST',
            body: JSON.stringify({
              type: 'P',
              distributor_id: currentUser?.linked_entity_id ? Number(currentUser.linked_entity_id) : undefined,
              items: valid.map((i) => ({ product_id: Number(i.product_id), qty: i.qty })),
              notes: notes || '',
            }),
          }),
        'Company purchase order submitted!'
      );
      return true;
    }

    const distId = currentUser?.linked_entity_id || 'DIST-1';
    const dist = getDistributor(distId);
    const orderId = makeId('ORDP');
    const orderItems: OrderItem[] = [];
    let subtotal = 0;
    let discountTotal = 0;
    let taxTotal = 0;

    for (const line of valid) {
      const prod = getProduct(line.product_id);
      if (!prod) continue;
      const calc = calcLineWithScheme(prod, line.qty, 'P');
      subtotal += calc.rate * line.qty;
      discountTotal += calc.discount;
      taxTotal += calc.tax;
      orderItems.push({
        id: makeId('OI'),
        order_id: orderId,
        product_id: prod.id,
        qty: line.qty,
        free_qty: 0,
        rate: calc.rate,
        discount: calc.discount,
        tax: calc.tax,
      });
    }

    const total = subtotal - discountTotal + taxTotal;
    const pending = getDistributorPendingAmount(distId);
    if (dist && pending + total > dist.credit_limit) {
      notify(
        `Credit limit warning: Pending + new order exceeds ₹${dist.credit_limit.toLocaleString('en-IN')}. Sent for manager check.`,
        'error'
      );
    }

    const orderNo = `PO-${1000 + db.orders.filter((o) => o.type === 'P').length + 1}`;
    const order: Order = {
      id: orderId,
      order_no: orderNo,
      type: 'P',
      from_id: distId,
      to_id: 'COMPANY',
      created_by_user_id: currentUser?.id ?? 'USR-DIST',
      date: todayISO(),
      status: 'Submitted',
      subtotal,
      discount_total: discountTotal,
      tax_total: taxTotal,
      total,
      notes,
      items: orderItems,
    };
    setDb((prev) => ({
      ...prev,
      orders: [order, ...prev.orders],
      audit_logs: pushAudit(prev, 'Company Order Placed', `${orderNo} for ₹${total.toLocaleString('en-IN')}`),
    }));
    notify(`Order ${orderNo} sent to company for approval!`);
    return true;
  };

  const updatePrimaryOrderStatus = (orderId: string, status: 'Approved' | 'Rejected' | 'Dispatched') => {
    if (guardPreviewReadOnly()) return;
    if (isRemoteApi) {
      runRemoteAction(
        () => apiRequest(`/dms/orders/${orderId}/status/`, { method: 'PATCH', body: JSON.stringify({ status }) }),
        `Order marked as ${status}.`
      );
      return;
    }
    setDb((prev) => ({
      ...prev,
      orders: prev.orders.map((o) => (o.id === orderId ? { ...o, status } : o)),
      audit_logs: pushAudit(prev, `Company Order ${status}`, `Order ${orderId} marked ${status}`),
    }));
    notify(`Order marked as ${status}.`);
  };

  const receivePrimaryOrderGRN = (orderId: string) => {
    if (guardPreviewReadOnly()) return;
    if (isRemoteApi) {
      runRemoteAction(
        () => apiRequest(`/dms/orders/${orderId}/grn/`, { method: 'POST', body: JSON.stringify({}) }),
        'Goods received! Stock updated & bill created.'
      );
      return;
    }
    const order = db.orders.find((o) => o.id === orderId);
    if (!order || order.status === 'Received') return;
    const dist = getDistributor(order.from_id);
    const whId = db.warehouses[0]?.id ?? 'WH-1';
    const expDate = addDaysISO(todayISO(), 365);

    const newBatches: Batch[] = order.items.map((item, idx) => ({
      id: makeId('BAT'),
      product_id: item.product_id,
      warehouse_id: whId,
      batch_no: `GRN-${order.order_no.slice(-4)}-${idx + 1}`,
      expiry: expDate,
      qty: item.qty,
    }));

    const invNo = `${db.settings.invoice_prefix}-${1000 + db.invoices.length + 1}`;
    const newInvoice: Invoice = {
      id: makeId('INV'),
      order_id: order.id,
      order_type: 'P',
      party_id: order.from_id,
      party_name: dist?.name ?? 'Distributor',
      invoice_no: invNo,
      date: todayISO(),
      due_date: addDaysISO(todayISO(), db.settings.default_credit_days),
      subtotal: order.subtotal,
      discount_total: order.discount_total,
      tax_total: order.tax_total,
      total: order.total,
      paid_amount: 0,
      status: 'Unpaid',
    };

    setDb((prev) => ({
      ...prev,
      orders: prev.orders.map((o) => (o.id === orderId ? { ...o, status: 'Received' } : o)),
      batches: [...newBatches, ...prev.batches],
      invoices: [newInvoice, ...prev.invoices],
      audit_logs: pushAudit(
        prev,
        'Goods Received (GRN)',
        `${order.order_no} added to stock & created bill ${invNo}`
      ),
    }));
    notify(`Goods received! Stock updated & bill ${invNo} created.`);
  };

  // ── Workflow 2: Secondary Order -> Bill & Dispatch -> POD -> Payment ───

  const createSecondaryOrder = (
    retailerId: string,
    items: { product_id: string; qty: number }[],
    notes?: string
  ): boolean => {
    if (guardPreviewReadOnly()) return false;
    const valid = items.filter((i) => i.qty > 0);
    if (!retailerId || !valid.length) {
      notify('Please pick a shop and at least 1 item.', 'error');
      return false;
    }

    const qtyByProduct: Record<string, number> = {};
    for (const line of valid) {
      qtyByProduct[line.product_id] = (qtyByProduct[line.product_id] ?? 0) + line.qty;
    }
    for (const [prodId, reqQty] of Object.entries(qtyByProduct)) {
      const stock = getProductStock(prodId);
      const prod = getProduct(prodId);
      if (!isRemoteApi && reqQty > stock) {
        notify(`Not enough stock for ${prod?.name ?? 'item'} (only ${stock} available).`, 'error');
        return false;
      }
    }

    if (isRemoteApi) {
      runRemoteAction(
        () =>
          apiRequest('/dms/orders/', {
            method: 'POST',
            body: JSON.stringify({
              type: 'S',
              retailer_id: Number(retailerId),
              items: valid.map((i) => ({ product_id: Number(i.product_id), qty: i.qty })),
              notes: notes || '',
            }),
          }),
        'Order placed successfully!'
      );
      return true;
    }

    const orderId = makeId('ORDS');
    const orderItems: OrderItem[] = [];
    let subtotal = 0;
    let discountTotal = 0;
    let taxTotal = 0;
    const schemesUsed: string[] = [];

    for (const line of valid) {
      const prod = getProduct(line.product_id);
      if (!prod) continue;
      const calc = calcLineWithScheme(prod, line.qty, 'S');
      subtotal += calc.rate * line.qty;
      discountTotal += calc.discount;
      taxTotal += calc.tax;
      if (calc.schemeName) schemesUsed.push(calc.schemeName);
      orderItems.push({
        id: makeId('OI'),
        order_id: orderId,
        product_id: prod.id,
        qty: line.qty,
        free_qty: calc.freeQty,
        rate: calc.rate,
        discount: calc.discount,
        tax: calc.tax,
      });
    }

    const total = subtotal - discountTotal + taxTotal;
    const orderNo = `SO-${2000 + db.orders.filter((o) => o.type === 'S').length + 1}`;
    const order: Order = {
      id: orderId,
      order_no: orderNo,
      type: 'S',
      from_id: retailerId,
      to_id: 'DIST-1',
      created_by_user_id: currentUser?.id ?? 'USR-RET',
      date: todayISO(),
      status: 'Submitted',
      subtotal,
      discount_total: discountTotal,
      tax_total: taxTotal,
      total,
      scheme_applied_name: schemesUsed.length ? schemesUsed.join(', ') : undefined,
      notes,
      items: orderItems,
    };

    setDb((prev) => ({
      ...prev,
      orders: [order, ...prev.orders],
      audit_logs: pushAudit(prev, 'Shop Order Placed', `${orderNo} for ₹${total.toLocaleString('en-IN')}`),
    }));
    notify(
      currentRole === 'retailer'
        ? 'Order placed successfully.'
        : schemesUsed.length
          ? `Order ${orderNo} placed with offer applied!`
          : `Order ${orderNo} placed successfully!`
    );
    return true;
  };

  const billAndDispatchSecondaryOrder = (orderId: string): boolean => {
    if (guardPreviewReadOnly()) return false;
    if (isRemoteApi) {
      runRemoteAction(
        () => apiRequest(`/dms/orders/${orderId}/bill-dispatch/`, { method: 'POST', body: JSON.stringify({}) }),
        'Bill created, stock reduced & sent for delivery!'
      );
      return true;
    }
    const order = db.orders.find((o) => o.id === orderId);
    if (!order || order.status !== 'Submitted') return false;
    const ret = getRetailer(order.from_id);

    const nextBatches = db.batches.map((b) => ({ ...b }));
    for (const item of order.items) {
      let remaining = item.qty + item.free_qty;
      const productBatches = nextBatches
        .filter((b) => b.product_id === item.product_id && b.qty > 0)
        .sort((a, b) => a.expiry.localeCompare(b.expiry));
      const available = productBatches.reduce((s, b) => s + b.qty, 0);
      if (available < remaining) {
        const prod = getProduct(item.product_id);
        notify(`Not enough stock to bill ${prod?.name ?? 'item'} (${available} left).`, 'error');
        return false;
      }
      for (const batch of productBatches) {
        if (remaining <= 0) break;
        const take = Math.min(batch.qty, remaining);
        batch.qty -= take;
        remaining -= take;
      }
    }

    const invNo = `${db.settings.invoice_prefix}-${1000 + db.invoices.length + 1}`;
    const invoice: Invoice = {
      id: makeId('INV'),
      order_id: order.id,
      order_type: 'S',
      party_id: order.from_id,
      party_name: ret?.name ?? 'Shop',
      invoice_no: invNo,
      date: todayISO(),
      due_date: addDaysISO(todayISO(), db.settings.default_credit_days),
      subtotal: order.subtotal,
      discount_total: order.discount_total,
      tax_total: order.tax_total,
      total: order.total,
      paid_amount: 0,
      status: 'Unpaid',
    };

    const dispatch = {
      id: makeId('DSP'),
      order_id: order.id,
      invoice_id: invoice.id,
      retailer_name: ret?.name ?? 'Shop',
      address: ret?.address ?? 'Local address',
      phone: ret?.phone ?? '',
      driver_id: 'USR-DEL',
      vehicle: 'MH-12-AB-4321',
      status: 'Out for Delivery' as const,
    };

    setDb((prev) => ({
      ...prev,
      batches: nextBatches,
      orders: prev.orders.map((o) => (o.id === orderId ? { ...o, status: 'Dispatched' } : o)),
      invoices: [invoice, ...prev.invoices],
      dispatches: [dispatch, ...prev.dispatches],
      audit_logs: pushAudit(
        prev,
        'Bill & Dispatch Created',
        `${invNo} generated for ${ret?.name ?? 'Shop'} & sent to delivery`
      ),
    }));
    setPrintInvoice(invoice);
    notify(`Bill ${invNo} created, stock reduced & sent for delivery!`);
    return true;
  };

  const rejectSecondaryOrder = (orderId: string) => {
    if (guardPreviewReadOnly()) return;
    if (isRemoteApi) {
      runRemoteAction(
        () => apiRequest(`/dms/orders/${orderId}/status/`, { method: 'PATCH', body: JSON.stringify({ status: 'Rejected' }) }),
        'Order rejected.'
      );
      return;
    }
    setDb((prev) => ({
      ...prev,
      orders: prev.orders.map((o) => (o.id === orderId ? { ...o, status: 'Rejected' } : o)),
      audit_logs: pushAudit(prev, 'Shop Order Rejected', `Order ${orderId} rejected`),
    }));
    notify('Order rejected.');
  };

  const markDispatchDelivered = (dispatchId: string, podNote: string) => {
    if (guardPreviewReadOnly()) return;
    if (isRemoteApi) {
      runRemoteAction(
        () => apiRequest(`/dms/dispatches/${dispatchId}/deliver/`, { method: 'POST', body: JSON.stringify({ pod_note: podNote }) }),
        'Marked delivered!'
      );
      return;
    }
    const disp = db.dispatches.find((d) => d.id === dispatchId);
    if (!disp) return;
    setDb((prev) => ({
      ...prev,
      dispatches: prev.dispatches.map((d) =>
        d.id === dispatchId
          ? { ...d, status: 'Delivered', pod_note: podNote || 'Received in good condition', delivered_at: todayISO() }
          : d
      ),
      orders: prev.orders.map((o) => (o.id === disp.order_id ? { ...o, status: 'Delivered' } : o)),
      audit_logs: pushAudit(prev, 'Delivered (POD)', `${disp.retailer_name} — ${podNote}`),
    }));
    notify(`Marked delivered to ${disp.retailer_name}!`);
  };

  const markDispatchFailed = (dispatchId: string, reason: string) => {
    if (guardPreviewReadOnly()) return;
    if (isRemoteApi) {
      runRemoteAction(
        () => apiRequest(`/dms/dispatches/${dispatchId}/fail/`, { method: 'POST', body: JSON.stringify({ pod_note: reason }) }),
        'Marked as could not deliver.'
      );
      return;
    }
    setDb((prev) => ({
      ...prev,
      dispatches: prev.dispatches.map((d) =>
        d.id === dispatchId ? { ...d, status: 'Failed' } : d
      ),
      audit_logs: pushAudit(prev, 'Delivery Failed', `Dispatch ${dispatchId}: ${reason || 'Shop closed'}`),
    }));
    notify('Marked as could not deliver.');
  };

  const recordPayment = (invoiceId: string, amount: number, mode: PaymentMode, refNo: string): boolean => {
    if (guardPreviewReadOnly()) return false;
    const inv = db.invoices.find((i) => i.id === invoiceId);
    if (!inv || amount <= 0) {
      notify('Enter a valid amount more than ₹0.', 'error');
      return false;
    }
    const remaining = inv.total - inv.paid_amount;
    if (amount > remaining) {
      notify(`Amount cannot be more than pending balance (₹${remaining.toLocaleString('en-IN')}).`, 'error');
      return false;
    }
    if (isRemoteApi) {
      runRemoteAction(
        () =>
          apiRequest('/dms/payments/', {
            method: 'POST',
            body: JSON.stringify({ invoice_id: Number(invoiceId), mode, amount, ref_no: refNo }),
          }),
        'Payment recorded.'
      );
      return true;
    }

    const newPaid = inv.paid_amount + amount;
    const status = newPaid >= inv.total ? 'Paid' : 'Partial';

    setDb((prev) => ({
      ...prev,
      payments: [
        {
          id: makeId('PAY'),
          invoice_id: invoiceId,
          mode,
          amount,
          date: todayISO(),
          ref_no: refNo.trim() || `${mode.toUpperCase().slice(0, 3)}-${Math.floor(Math.random() * 9000 + 1000)}`,
          recorded_by_user_id: currentUser?.id ?? 'USR-ACC',
        },
        ...prev.payments,
      ],
      invoices: prev.invoices.map((i) =>
        i.id === invoiceId ? { ...i, paid_amount: newPaid, status } : i
      ),
      audit_logs: pushAudit(
        prev,
        'Payment Recorded',
        `₹${amount.toLocaleString('en-IN')} (${mode}) for ${inv.invoice_no}`
      ),
    }));
    notify('Payment recorded.');
    return true;
  };

  // ── Workflow 3: Offers & Claims -> Auto Credit Note ────────────────────

  const addScheme = (data: Omit<Scheme, 'id' | 'status'>) => {
    if (guardPreviewReadOnly()) return;
    if (isRemoteApi) {
      runRemoteAction(
        () =>
          apiRequest('/dms/schemes/', {
            method: 'POST',
            body: JSON.stringify({
              ...data,
              product_ids: data.product_ids.map((id) => Number(id)),
            }),
          }),
        `Offer "${data.name}" created!`
      );
      return;
    }
    const scheme: Scheme = { ...data, id: makeId('SCH'), status: 'Active' };
    setDb((prev) => ({
      ...prev,
      schemes: [scheme, ...prev.schemes],
      audit_logs: pushAudit(prev, 'Offer Added', scheme.name),
    }));
    notify(`Offer "${scheme.name}" created!`);
  };

  const toggleSchemeStatus = (schemeId: string) => {
    if (guardPreviewReadOnly()) return;
    if (isRemoteApi) {
      runRemoteAction(
        () => apiRequest(`/dms/schemes/${schemeId}/toggle/`, { method: 'PATCH', body: JSON.stringify({}) }),
        'Offer status updated.'
      );
      return;
    }
    setDb((prev) => ({
      ...prev,
      schemes: prev.schemes.map((s) =>
        s.id === schemeId ? { ...s, status: s.status === 'Active' ? 'Inactive' : 'Active' } : s
      ),
    }));
    notify('Offer status updated.');
  };

  const createClaim = (type: ClaimType, amount: number, reason: string, proof: string) => {
    if (guardPreviewReadOnly()) return;
    if (amount <= 0) {
      notify('Enter a valid claim amount.', 'error');
      return;
    }
    if (isRemoteApi) {
      runRemoteAction(
        () =>
          apiRequest('/dms/claims/', {
            method: 'POST',
            body: JSON.stringify({
              distributor_id: currentUser?.linked_entity_id ? Number(currentUser.linked_entity_id) : undefined,
              type,
              amount,
              reason: reason.trim() || `${type} claim`,
              proof: proof.trim() || '',
            }),
          }),
        'Claim submitted to Company Manager!'
      );
      return;
    }
    const distId = currentUser?.linked_entity_id || 'DIST-1';
    const claim: Claim = {
      id: makeId('CLM'),
      distributor_id: distId,
      type,
      amount,
      date: todayISO(),
      status: 'Pending',
      reason: reason.trim() || `${type} claim`,
      proof: proof.trim() || 'attached-proof.jpg',
    };
    setDb((prev) => ({
      ...prev,
      claims: [claim, ...prev.claims],
      audit_logs: pushAudit(prev, 'Claim Raised', `${type} claim for ₹${amount.toLocaleString('en-IN')}`),
    }));
    notify('Claim submitted to Company Manager!');
  };

  const resolveClaim = (claimId: string, decision: 'Approved' | 'Rejected') => {
    if (guardPreviewReadOnly()) return;
    if (isRemoteApi) {
      runRemoteAction(
        () => apiRequest(`/dms/claims/${claimId}/resolve/`, { method: 'POST', body: JSON.stringify({ status: decision }) }),
        decision === 'Approved' ? 'Claim approved & Credit Note issued!' : 'Claim rejected.'
      );
      return;
    }
    const claim = db.claims.find((c) => c.id === claimId);
    if (!claim) return;
    const dist = getDistributor(claim.distributor_id);

    setDb((prev) => {
      const nextNotes =
        decision === 'Approved'
          ? [
              {
                id: makeId('CN'),
                note_no: `CN-${500 + prev.credit_notes.length + 1}`,
                invoice_id: null,
                claim_id: claim.id,
                party_id: claim.distributor_id,
                party_name: dist?.name ?? 'Distributor',
                amount: claim.amount,
                date: todayISO(),
                reason: `${claim.type} claim approved: ${claim.reason}`,
              },
              ...prev.credit_notes,
            ]
          : prev.credit_notes;

      return {
        ...prev,
        claims: prev.claims.map((c) => (c.id === claimId ? { ...c, status: decision } : c)),
        credit_notes: nextNotes,
        audit_logs: pushAudit(
          prev,
          `Claim ${decision}`,
          decision === 'Approved'
            ? `Approved ₹${claim.amount.toLocaleString('en-IN')} & issued Credit Note`
            : `Rejected claim ${claim.id}`
        ),
      };
    });

    notify(
      decision === 'Approved'
        ? `Claim approved! Credit note created for ₹${claim.amount.toLocaleString('en-IN')}.`
        : 'Claim rejected.'
    );
  };

  // ── Workflow 4: Distributor-to-Distributor Transfers ───────────────────

  const createTransferDemand = async (
    productId: string,
    requiredQuantity: number,
    priority: 'LOW' | 'MEDIUM' | 'HIGH' = 'MEDIUM',
    requiredByDate?: string
  ): Promise<boolean> => {
    if (guardPreviewReadOnly() || !isRemoteApi) return false;
    try {
      await apiRequest('/dms/transfers/demands/', {
        method: 'POST',
        body: JSON.stringify({
          product_id: Number(productId),
          required_quantity: requiredQuantity,
          priority,
          required_by_date: requiredByDate || null,
        }),
      });
      await refreshBootstrap();
      notify('Stock demand created.');
      return true;
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not create demand.', 'error');
      return false;
    }
  };

  const requestStockTransfer = async (
    sourceInventoryId: string,
    requestedQuantity: number,
    demandId?: string,
    remarks?: string
  ): Promise<boolean> => {
    if (guardPreviewReadOnly() || !isRemoteApi) return false;
    try {
      await apiRequest('/dms/transfers/requests/', {
        method: 'POST',
        body: JSON.stringify({
          source_inventory_id: Number(sourceInventoryId),
          requested_quantity: requestedQuantity,
          demand_id: demandId ? Number(demandId) : undefined,
          remarks: remarks || '',
        }),
      });
      await refreshBootstrap();
      notify('Stock transfer request submitted.');
      return true;
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not create transfer request.', 'error');
      return false;
    }
  };

  const approveStockTransfer = async (transferId: string) => {
    if (guardPreviewReadOnly() || !isRemoteApi) return;
    try {
      await apiRequest(`/dms/transfers/requests/${transferId}/approve/`, { method: 'POST', body: JSON.stringify({}) });
      await refreshBootstrap();
      notify('Transfer approved.');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not approve transfer.', 'error');
    }
  };

  const completeStockTransfer = async (transferId: string) => {
    if (guardPreviewReadOnly() || !isRemoteApi) return;
    try {
      await apiRequest(`/dms/transfers/requests/${transferId}/complete/`, { method: 'POST', body: JSON.stringify({}) });
      await refreshBootstrap();
      notify('Transfer completed & distributor stock updated!');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not complete transfer.', 'error');
    }
  };

  const rejectStockTransfer = async (transferId: string, remarks?: string) => {
    if (guardPreviewReadOnly() || !isRemoteApi) return;
    try {
      await apiRequest(`/dms/transfers/requests/${transferId}/reject/`, {
        method: 'POST',
        body: JSON.stringify({ remarks: remarks || '' }),
      });
      await refreshBootstrap();
      notify('Transfer rejected.');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not reject transfer.', 'error');
    }
  };

  const cancelStockTransfer = async (transferId: string, remarks?: string) => {
    if (guardPreviewReadOnly() || !isRemoteApi) return;
    try {
      await apiRequest(`/dms/transfers/requests/${transferId}/cancel/`, {
        method: 'POST',
        body: JSON.stringify({ remarks: remarks || '' }),
      });
      await refreshBootstrap();
      notify('Transfer cancelled.');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not cancel transfer.', 'error');
    }
  };

  return (
    <DmsContext.Provider
      value={{
        db,
        isRemoteApi,
        isBootstrapping,
        authUser,
        currentUser,
        currentRole,
        isPreviewMode,
        previewUser,
        enterPreviewMode,
        exitPreviewMode,
        userRoleFilter,
        setUserRoleFilter,
        openUsersByRole,
        activeTab,
        setActiveTab,
        allowedTabs,
        can,
        toast,
        notify,
        printInvoice,
        setPrintInvoice,
        refreshBootstrap,
        hasSuperAdmin,
        authView,
        openAuthView,
        isResetPasswordView,
        resetPasswordParams,
        openResetPasswordView,
        closeResetPasswordView,
        setupSuccessNotice,
        clearSetupSuccessNotice,
        registerInitialSuperAdmin,
        loginWithCredentials,
        changePassword,
        requestPasswordReset,
        confirmPasswordReset,
        logout,
        resetToInitialSetup,
        restoreDemoAccounts,
        getProduct,
        getDistributor,
        getRetailer,
        getProductStock,
        getDistributorPendingAmount,
        getRetailerPendingAmount,
        calcLineWithScheme,
        addUser,
        updateUser,
        toggleUserStatus,
        updateUserRole,
        addTerritory,
        addDistributor,
        setDistributorStatus,
        addCategory,
        addProduct,
        toggleProductStatus,
        updateProductRate,
        addBeat,
        addRetailer,
        updateSettings,
        resetAllDemoData,
        addStockBatch,
        adjustBatchQty,
        createPrimaryOrder,
        updatePrimaryOrderStatus,
        receivePrimaryOrderGRN,
        createSecondaryOrder,
        billAndDispatchSecondaryOrder,
        rejectSecondaryOrder,
        markDispatchDelivered,
        markDispatchFailed,
        recordPayment,
        addScheme,
        toggleSchemeStatus,
        createClaim,
        resolveClaim,
        createTransferDemand,
        requestStockTransfer,
        approveStockTransfer,
        completeStockTransfer,
        rejectStockTransfer,
        cancelStockTransfer,
      }}
    >
      {children}
    </DmsContext.Provider>
  );
};

export function useDms() {
  const ctx = useContext(DmsContext);
  if (!ctx) throw new Error('useDms must be used inside DmsProvider');
  return ctx;
}
