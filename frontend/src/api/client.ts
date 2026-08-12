const API_BASE = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000';

export interface AuthResponse {
  accessToken: string;
  user: { id: string; email: string; isAdmin: boolean };
}

// register() no longer logs the caller in — the account needs email
// verification and admin approval first, so there's nothing to persist yet.
export interface RegisterResponse {
  message: string;
}

export interface AdminUser {
  id: string;
  email: string;
  isAdmin: boolean;
  emailVerified: boolean;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  workspaces: { workspaceId: string; workspaceName: string; role: 'owner' | 'member' }[];
}

export interface Workspace {
  id: string;
  name: string;
  createdAt: string;
  role: 'owner' | 'member';
  logoDataUrl?: string | null;
  // Explicit override for which daily Signal the Dashboard's revenue figures
  // come from — null means it's still auto-detected (see FinancialSummary.revenueSignalName).
  revenueSignalId: string | null;
  // Same idea, for the Costs tab — see FinancialSummary.costSignalName.
  costSignalId: string | null;
  // Inventory dashboard signal overrides — no auto-detect fallback for any
  // of these (see InventorySummary), so null just means "not set up yet".
  stockUnitsSignalId: string | null;
  stockWeightSignalId: string | null;
  reorderThresholdSignalId: string | null;
}

export interface Connection {
  id: string;
  name: string;
  host: string;
  port: number;
  database: string;
  username: string;
  encryptOption: boolean;
  trustServerCertificate: boolean;
  executionMode: 'direct' | 'agent';
  createdAt: string;
  updatedAt: string;
}

export interface ConnectionInput {
  name: string;
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
  encrypt: boolean;
  trustServerCertificate: boolean;
  executionMode?: 'direct' | 'agent';
}

// Only present in the response right after a token is generated
// (create, or an update/regenerate that (re)issues one) — never on a plain fetch.
export interface ConnectionWithToken extends Connection {
  agentToken?: string;
}

export interface TestResult {
  success: boolean;
  message: string;
  serverVersion?: string | null;
}

export interface Signal {
  id: string;
  name: string;
  unit: string | null;
  aggregationLevel: 'daily' | 'high_frequency' | 'static';
  workspaceId: string;
  createdAt: string;
  _count: { dailyValues: number; highFrequencyValues: number; staticValues: number };
}

export interface CreateSignalInput {
  name: string;
  unit?: string;
  aggregationLevel: 'daily' | 'high_frequency' | 'static';
}

export interface EntityRecord {
  id: string;
  name: string;
  type: string;
  createdAt: string;
  valueCount: number;
}

export interface Entity {
  id: string;
  name: string;
  type: string;
  workspaceId: string;
  createdAt: string;
}

export interface StaticDataRow {
  entityId: string;
  entityName: string;
  values: Record<string, string>;
}

export interface StaticDataResult {
  columns: string[];
  columnUnits: Record<string, string | null>;
  rows: StaticDataRow[];
}

export interface Unit {
  id: string;
  code: string;
  name: string | null;
  createdAt: string;
  workspaceId: string;
}

export interface UnitConversionRate {
  id: string;
  rate: number;
  effectiveFrom: string;
  createdAt: string;
  workspaceId: string;
  fromUnitId: string;
  fromUnit: Unit;
  toUnitId: string;
  toUnit: Unit;
}

export interface WorkspaceStats {
  entityCount: number;
  signalCount: number;
  connectionCount: number;
  sourceCount: number;
  totalValues: number;
}

export interface FinancialTopProduct {
  entityId: string;
  entityName: string;
  revenue: number;
  units: number | null;
}

export interface FinancialActiveProduct {
  entityId: string;
  entityName: string;
  revenue: number;
  units: number | null;
}

export interface FinancialCostDriver {
  entityId: string;
  entityName: string;
  cost: number;
}

export interface ProductProfitability {
  entityId: string;
  entityName: string;
  revenue: number;
  cost: number;
  profit: number;
  marginPct: number | null;
}

export interface FinancialSummary {
  available: boolean;
  currency: string | null;
  availableCurrencies: string[];
  revenueSignalName: string | null;
  totalRevenue: number;
  revenueChangePct: number | null;
  previousRevenue: number | null;
  totalUnits: number | null;
  unitsChangePct: number | null;
  previousUnits: number | null;
  avgPricePerUnit: number | null;
  activeProducts: number;
  activeProductsList: FinancialActiveProduct[];
  salesByWeekday: { weekday: number; value: number }[];
  topProducts: FinancialTopProduct[];
  costAvailable: boolean;
  costSignalName: string | null;
  totalCost: number;
  costChangePct: number | null;
  previousCost: number | null;
  grossProfit: number | null;
  previousGrossProfit: number | null;
  grossProfitChangePct: number | null;
  grossMarginPct: number | null;
  previousGrossMarginPct: number | null;
  costByWeekday: { weekday: number; value: number }[];
  topCostDrivers: FinancialCostDriver[];
  productProfitability: ProductProfitability[];
}

export interface InventoryItem {
  entityId: string;
  entityName: string;
  entityType: string;
  unitsQty: number | null;
  weightQty: number | null;
  reorderThreshold: number | null;
  isLow: boolean;
  lastUpdatedAt: string | null;
  isStale: boolean;
}

export interface InventoryTypeBreakdown {
  type: string;
  unitsQty: number;
  weightQty: number;
  skuCount: number;
}

export interface InventorySummary {
  available: boolean;
  stockUnitsSignalName: string | null;
  stockWeightSignalName: string | null;
  unitsUnit: string | null;
  weightUnit: string | null;
  totalSkusTracked: number;
  totalUnitsInStock: number | null;
  totalWeightInStock: number | null;
  lowStockCount: number;
  staleCount: number;
  byType: InventoryTypeBreakdown[];
  items: InventoryItem[];
}

export interface RevenueHistory {
  available: boolean;
  currency: string | null;
  history: { date: string; value: number }[];
}

export interface TopEntity {
  entityId: string;
  entityName: string;
  total: number;
}

export interface ValueRecord {
  entityId: string;
  entityName: string;
  timestamp: string;
  value: number;
  unit: string | null;
}

export interface ValueFilters {
  from?: string;
  to?: string;
  entityIds?: string[];
  displayUnit?: string;
}

export interface SignalColumnInput {
  column: string;
  signal: string;
  unit?: string;
}

// Everything the Data page needs to reproduce a configuration exactly — dates
// are stored as a relative preset ("last30", "all", ...), not fixed from/to
// values, so a saved view stays "last 12 months" rather than freezing in time.
export interface DataViewConfig {
  mode: 'timeseries' | 'static';
  // timeseries fields
  signalId?: string;
  preset?: string;
  period?: string;
  method?: string;
  cumulative?: boolean;
  groupByEntity?: boolean;
  viewMode?: string;
  chartType?: string;
  selectedEntities?: string[];
  hierarchySelections?: { hierarchyId: string; entityId: string; label: string; memberNames: string[] }[];
  highlightOn?: boolean;
  highlightMode?: string;
  highlightStartMonth?: number;
  highlightEndMonth?: number;
  highlightWeekdays?: number[];
  highlightColor?: string;
  // static-mode fields
  staticEntityType?: string;
}

export interface SavedView {
  id: string;
  name: string;
  config: DataViewConfig;
  createdAt: string;
  workspaceId: string;
}

export interface DataSource {
  id: string;
  name: string;
  type: 'sql' | 'file' | 'manual' | 'formula';
  query: string | null;
  queryStartMode: 'date' | 'expression' | null;
  queryStartValue: string | null;
  queryEndMode: 'date' | 'expression' | null;
  queryEndValue: string | null;
  // formula-type only — e.g. "signal('quantity') * signal('unit_price')"
  formula: string | null;
  entityColumn: string;
  entityType: string;
  timestampColumn: string | null;
  aggregationLevel: 'daily' | 'high_frequency' | 'static';
  signalColumns: SignalColumnInput[];
  lastRunAt: string | null;
  lastRunStatus: 'success' | 'failed' | 'running' | null;
  lastRunMessage: string | null;
  runStage: 'connecting' | 'fetching' | 'mapping' | 'writing' | 'queued' | null;
  runStartedAt: string | null;
  scheduleFrequency: 'every_10_minutes' | 'every_30_minutes' | 'hourly' | 'daily' | 'weekly' | 'monthly' | null;
  scheduleHour: number | null;
  scheduleDayOfWeek: number | null;
  scheduleDayOfMonth: number | null;
  nextRunAt: string | null;
  connectionId: string | null;
  fileId: string | null;
  sheetName: string | null;
  headerRow: number;
  parentEntityColumn: string | null;
  parentEntityType: string | null;
  hierarchyId: string | null;
  workspaceId: string;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduleInput {
  frequency: 'every_10_minutes' | 'every_30_minutes' | 'hourly' | 'daily' | 'weekly' | 'monthly' | null;
  hour?: number;
  dayOfWeek?: number;
  dayOfMonth?: number;
}

export interface CreateSourceInput {
  name: string;
  type: 'sql' | 'file' | 'formula';
  // sql-type only
  connectionId?: string;
  query?: string;
  // sql-type only — optional {{startDate}}/{{endDate}} substitution for `query`.
  queryStartMode?: 'date' | 'expression' | '';
  queryStartValue?: string;
  queryEndMode?: 'date' | 'expression' | '';
  queryEndValue?: string;
  // file-type only
  fileId?: string;
  sheetName?: string;
  headerRow?: number;
  // formula-type only — e.g. "signal('quantity') * signal('unit_price')"
  formula?: string;
  // Not applicable to formula-type sources (their rows are computed, not
  // read from a column) — the backend fills this in itself for those.
  entityColumn?: string;
  entityType: string;
  timestampColumn?: string;
  aggregationLevel: 'daily' | 'high_frequency' | 'static';
  signalColumns: SignalColumnInput[];
  // Optional hierarchy import mapping — set all three together, or none.
  parentEntityColumn?: string;
  parentEntityType?: string;
  hierarchyId?: string;
}

export interface Hierarchy {
  id: string;
  name: string;
  createdAt: string;
  workspaceId: string;
  nodeCount: number;
}

export interface HierarchyTreeNode {
  entityId: string;
  name: string;
  type: string;
  parentEntityId: string | null;
}

export interface HierarchyRollup {
  entityId: string;
  name: string;
  members: { id: string; name: string }[];
}

export interface EntityDescendant {
  entityId: string;
  name: string;
  type: string;
  hierarchyId: string;
  hierarchyName: string;
}

export interface SheetPreview {
  name: string;
  columns: string[];
  rowCount: number;
  sampleRows: Record<string, unknown>[];
  headerRow: number;
}

export interface UploadedFile {
  id: string;
  filename: string;
  sheets: SheetPreview[];
  createdAt: string;
  sizeBytes: number;
}

class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

let authToken: string | null = localStorage.getItem('accessToken');

export function setAuthToken(token: string | null) {
  authToken = token;
  if (token) {
    localStorage.setItem('accessToken', token);
  } else {
    localStorage.removeItem('accessToken');
  }
}

export function getAuthToken() {
  return authToken;
}

// Fires when an already-authenticated request comes back 401 (expired/invalid
// token) so the app can force a logout + redirect to login instead of every
// page just showing its own "Could not load X" error forever. Registered by
// AuthProvider. Login/register calls are excluded (see callers below) since a
// wrong-password attempt also 401s and must NOT be treated as "session expired".
let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

function handleUnauthorized(path: string, status: number) {
  if (status === 401 && !path.startsWith('/auth/')) {
    unauthorizedHandler?.();
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const contentType = res.headers.get('content-type') ?? '';
  const body = contentType.includes('application/json') ? await res.json() : undefined;

  if (!res.ok) {
    handleUnauthorized(path, res.status);
    const message = body?.message ?? res.statusText;
    throw new ApiError(res.status, Array.isArray(message) ? message.join(', ') : message);
  }
  return body as T;
}

async function uploadRequest<T>(path: string, formData: FormData): Promise<T> {
  const headers: Record<string, string> = {};
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  // Deliberately no Content-Type header — the browser sets multipart/form-data
  // with the correct boundary itself when the body is a FormData instance.
  const res = await fetch(`${API_BASE}${path}`, { method: 'POST', headers, body: formData });
  const contentType = res.headers.get('content-type') ?? '';
  const body = contentType.includes('application/json') ? await res.json() : undefined;

  if (!res.ok) {
    handleUnauthorized(path, res.status);
    const message = body?.message ?? res.statusText;
    throw new ApiError(res.status, Array.isArray(message) ? message.join(', ') : message);
  }
  return body as T;
}

export const api = {
  register: (email: string, password: string) =>
    request<RegisterResponse>('/auth/register', { method: 'POST', body: JSON.stringify({ email, password }) }),

  verifyEmail: (token: string) =>
    request<{ message: string }>(`/auth/verify-email?token=${encodeURIComponent(token)}`),

  login: (email: string, password: string) =>
    request<AuthResponse>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),

  // Admin — platform-level user management (isAdmin-gated server-side).
  listAllUsers: () => request<AdminUser[]>('/admin/users'),

  listAllWorkspaces: () => request<{ id: string; name: string }[]>('/admin/workspaces'),

  approveUser: (userId: string) => request<AdminUser>(`/admin/users/${userId}/approve`, { method: 'POST' }),

  rejectUser: (userId: string) => request<AdminUser>(`/admin/users/${userId}/reject`, { method: 'POST' }),

  setUserStatus: (userId: string, status: 'pending' | 'approved' | 'rejected') =>
    request<AdminUser>(`/admin/users/${userId}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }),

  setUserEmailVerified: (userId: string, emailVerified: boolean) =>
    request<AdminUser>(`/admin/users/${userId}/email-verified`, {
      method: 'PATCH',
      body: JSON.stringify({ emailVerified }),
    }),

  deleteUser: (userId: string) => request<{ deleted: boolean }>(`/admin/users/${userId}`, { method: 'DELETE' }),

  grantWorkspaceAccess: (userId: string, workspaceId: string) =>
    request(`/admin/users/${userId}/workspaces`, { method: 'POST', body: JSON.stringify({ workspaceId }) }),

  revokeWorkspaceAccess: (userId: string, workspaceId: string) =>
    request<{ revoked: boolean }>(`/admin/users/${userId}/workspaces/${workspaceId}`, { method: 'DELETE' }),

  // Workspaces — the top-level tenant boundary. Every other resource below is scoped to one.
  listWorkspaces: () => request<Workspace[]>('/workspaces'),

  createWorkspace: (name: string) =>
    request<Workspace>('/workspaces', { method: 'POST', body: JSON.stringify({ name }) }),

  wipeWorkspaceData: (workspaceId: string) =>
    request<{ wiped: boolean }>(`/workspaces/${workspaceId}/wipe-data`, { method: 'POST' }),

  updateWorkspaceLogo: (workspaceId: string, logoDataUrl: string | null) =>
    request<Workspace>(`/workspaces/${workspaceId}/logo`, {
      method: 'PATCH',
      body: JSON.stringify({ logoDataUrl }),
    }),

  // signalId: null clears the override, reverting to auto-detect.
  updateWorkspaceRevenueSignal: (workspaceId: string, signalId: string | null) =>
    request<Workspace>(`/workspaces/${workspaceId}/revenue-signal`, {
      method: 'PATCH',
      body: JSON.stringify({ signalId }),
    }),

  updateWorkspaceCostSignal: (workspaceId: string, signalId: string | null) =>
    request<Workspace>(`/workspaces/${workspaceId}/cost-signal`, {
      method: 'PATCH',
      body: JSON.stringify({ signalId }),
    }),

  updateWorkspaceStockUnitsSignal: (workspaceId: string, signalId: string | null) =>
    request<Workspace>(`/workspaces/${workspaceId}/stock-units-signal`, {
      method: 'PATCH',
      body: JSON.stringify({ signalId }),
    }),

  updateWorkspaceStockWeightSignal: (workspaceId: string, signalId: string | null) =>
    request<Workspace>(`/workspaces/${workspaceId}/stock-weight-signal`, {
      method: 'PATCH',
      body: JSON.stringify({ signalId }),
    }),

  updateWorkspaceReorderThresholdSignal: (workspaceId: string, signalId: string | null) =>
    request<Workspace>(`/workspaces/${workspaceId}/reorder-threshold-signal`, {
      method: 'PATCH',
      body: JSON.stringify({ signalId }),
    }),

  getStats: (workspaceId: string) => request<WorkspaceStats>(`/workspaces/${workspaceId}/stats`),

  getFinancialSummary: (workspaceId: string, from: string, to: string, displayUnit?: string, entityType?: string) => {
    const params = new URLSearchParams({ from, to });
    if (displayUnit) params.set('displayUnit', displayUnit);
    if (entityType) params.set('entityType', entityType);
    return request<FinancialSummary>(`/workspaces/${workspaceId}/financial-summary?${params.toString()}`);
  },

  getRevenueHistory: (workspaceId: string, displayUnit?: string) => {
    const params = new URLSearchParams();
    if (displayUnit) params.set('displayUnit', displayUnit);
    return request<RevenueHistory>(`/workspaces/${workspaceId}/revenue-history?${params.toString()}`);
  },

  getInventorySummary: (workspaceId: string) =>
    request<InventorySummary>(`/workspaces/${workspaceId}/inventory-summary`),

  listConnections: (workspaceId: string) => request<Connection[]>(`/workspaces/${workspaceId}/connections`),

  createConnection: (workspaceId: string, input: ConnectionInput) =>
    request<ConnectionWithToken>(`/workspaces/${workspaceId}/connections`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  updateConnection: (workspaceId: string, id: string, input: Partial<ConnectionInput>) =>
    request<ConnectionWithToken>(`/workspaces/${workspaceId}/connections/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),

  regenerateAgentToken: (workspaceId: string, id: string) =>
    request<{ agentToken: string }>(`/workspaces/${workspaceId}/connections/${id}/agent-token`, { method: 'POST' }),

  deleteConnection: (workspaceId: string, id: string) =>
    request<{ deleted: boolean }>(`/workspaces/${workspaceId}/connections/${id}`, { method: 'DELETE' }),

  testSavedConnection: (workspaceId: string, id: string) =>
    request<TestResult>(`/workspaces/${workspaceId}/connections/${id}/test`, { method: 'POST' }),

  testAdHocConnection: (workspaceId: string, input: ConnectionInput) =>
    request<TestResult>(`/workspaces/${workspaceId}/connections/test-connection`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  // Sources — saved pull/ingest jobs that populate a workspace's shared entity/signal pool.
  listSources: (workspaceId: string) => request<DataSource[]>(`/workspaces/${workspaceId}/sources`),

  getSource: (workspaceId: string, sourceId: string) =>
    request<DataSource>(`/workspaces/${workspaceId}/sources/${sourceId}`),

  createSource: (workspaceId: string, input: CreateSourceInput) =>
    request<DataSource>(`/workspaces/${workspaceId}/sources`, { method: 'POST', body: JSON.stringify(input) }),

  updateSource: (workspaceId: string, sourceId: string, input: Partial<CreateSourceInput>) =>
    request<DataSource>(`/workspaces/${workspaceId}/sources/${sourceId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),

  deleteSource: (workspaceId: string, sourceId: string) =>
    request<{ deleted: boolean }>(`/workspaces/${workspaceId}/sources/${sourceId}`, { method: 'DELETE' }),

  runSource: (workspaceId: string, sourceId: string) =>
    request<{ started: true }>(`/workspaces/${workspaceId}/sources/${sourceId}/run`, { method: 'POST' }),

  updateSourceSchedule: (workspaceId: string, sourceId: string, input: ScheduleInput) =>
    request<DataSource>(`/workspaces/${workspaceId}/sources/${sourceId}/schedule`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),

  // Uploaded files — the source of "file"-type sources.
  uploadFile: (workspaceId: string, file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return uploadRequest<UploadedFile>(`/workspaces/${workspaceId}/files`, formData);
  },

  listFiles: (workspaceId: string) => request<UploadedFile[]>(`/workspaces/${workspaceId}/files`),

  deleteFile: (workspaceId: string, fileId: string) =>
    request<{ deleted: true }>(`/workspaces/${workspaceId}/files/${fileId}`, { method: 'DELETE' }),

  // Re-parses an already-uploaded file's sheet with a chosen header row —
  // lets the user correct a wrong auto-detected header without re-uploading.
  previewSheet: (workspaceId: string, fileId: string, sheetName: string, headerRow: number) =>
    request<SheetPreview>(
      `/workspaces/${workspaceId}/files/${fileId}/preview?sheetName=${encodeURIComponent(sheetName)}&headerRow=${headerRow}`,
    ),

  // Generic data query — works for any signal stored by any source in the workspace.
  listSignals: (workspaceId: string) => request<Signal[]>(`/workspaces/${workspaceId}/signals`),

  createSignal: (workspaceId: string, input: CreateSignalInput) =>
    request<Signal>(`/workspaces/${workspaceId}/signals`, { method: 'POST', body: JSON.stringify(input) }),

  updateSignal: (workspaceId: string, signalId: string, input: { unit?: string }) =>
    request<Signal>(`/workspaces/${workspaceId}/signals/${signalId}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),

  deleteSignal: (workspaceId: string, signalId: string) =>
    request<{ deleted: boolean }>(`/workspaces/${workspaceId}/signals/${signalId}`, { method: 'DELETE' }),

  // Pre-aggregated sparkline points — not the raw per-entity value rows.
  getSignalTrend: (workspaceId: string, signalId: string, days = 30, displayUnit?: string) => {
    const params = new URLSearchParams({ days: String(days) });
    if (displayUnit) params.set('displayUnit', displayUnit);
    return request<{ values: number[] }>(`/workspaces/${workspaceId}/signals/${signalId}/trend?${params.toString()}`);
  },

  listEntities: (workspaceId: string, signalId: string, options: { search?: string; limit?: number; type?: string } = {}) => {
    const params = new URLSearchParams({ signalId, limit: String(options.limit ?? 10) });
    if (options.search) params.set('search', options.search);
    if (options.type) params.set('type', options.type);
    return request<TopEntity[]>(`/workspaces/${workspaceId}/entities?${params.toString()}`);
  },

  // Full entity list for the Entities management tab (and Manual Entry's row
  // list, scoped to one type) — same endpoint as listEntities, just omitting
  // signalId so the backend returns every matching entity instead of a ranked top-N.
  listAllEntities: (workspaceId: string, search?: string, type?: string) => {
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (type) params.set('type', type);
    return request<EntityRecord[]>(`/workspaces/${workspaceId}/entities?${params.toString()}`);
  },

  createEntity: (workspaceId: string, input: { name: string; type: string }) =>
    request<Entity>(`/workspaces/${workspaceId}/entities`, { method: 'POST', body: JSON.stringify(input) }),

  listEntityTypes: (workspaceId: string) => request<string[]>(`/workspaces/${workspaceId}/entity-types`),

  deleteEntity: (workspaceId: string, entityId: string, cascadeChildren = false) =>
    request<{ deleted: boolean; descendantsDeleted: number }>(
      `/workspaces/${workspaceId}/entities/${entityId}?cascadeChildren=${cascadeChildren}`,
      { method: 'DELETE' },
    ),

  // Hierarchies — named trees of entities. An entity can sit in more than one.
  listHierarchies: (workspaceId: string) => request<Hierarchy[]>(`/workspaces/${workspaceId}/hierarchies`),

  createHierarchy: (workspaceId: string, name: string) =>
    request<Hierarchy>(`/workspaces/${workspaceId}/hierarchies`, { method: 'POST', body: JSON.stringify({ name }) }),

  deleteHierarchy: (workspaceId: string, hierarchyId: string) =>
    request<{ deleted: boolean }>(`/workspaces/${workspaceId}/hierarchies/${hierarchyId}`, { method: 'DELETE' }),

  getHierarchyTree: (workspaceId: string, hierarchyId: string) =>
    request<HierarchyTreeNode[]>(`/workspaces/${workspaceId}/hierarchies/${hierarchyId}/tree`),

  // parentEntityId: null makes it a root node in this hierarchy.
  upsertHierarchyNode: (workspaceId: string, hierarchyId: string, entityId: string, parentEntityId: string | null) =>
    request<HierarchyTreeNode>(`/workspaces/${workspaceId}/hierarchies/${hierarchyId}/nodes`, {
      method: 'PUT',
      body: JSON.stringify({ entityId, parentEntityId }),
    }),

  bulkUpsertHierarchyNodes: (workspaceId: string, hierarchyId: string, entityIds: string[], parentEntityId: string | null) =>
    request<{ added: number; skipped: { entityId: string; reason: string }[] }>(
      `/workspaces/${workspaceId}/hierarchies/${hierarchyId}/nodes/bulk`,
      { method: 'PUT', body: JSON.stringify({ entityIds, parentEntityId }) },
    ),

  removeHierarchyNode: (workspaceId: string, hierarchyId: string, entityId: string) =>
    request<{ removed: boolean }>(`/workspaces/${workspaceId}/hierarchies/${hierarchyId}/nodes/${entityId}`, {
      method: 'DELETE',
    }),

  // Entity itself + every descendant within one hierarchy — how the Data
  // page expands a rolled-up parent selection into its underlying members.
  getHierarchyRollup: (workspaceId: string, hierarchyId: string, entityId: string) =>
    request<HierarchyRollup>(`/workspaces/${workspaceId}/hierarchies/${hierarchyId}/rollup/${entityId}`),

  // Every descendant across *every* hierarchy — used by the entity-delete
  // confirmation to show what a cascade would take with it.
  getEntityDescendants: (workspaceId: string, entityId: string) =>
    request<{ descendants: EntityDescendant[]; uniqueEntityIds: string[] }>(
      `/workspaces/${workspaceId}/hierarchies/descendants/${entityId}`,
    ),

  // One cell of the Manual Entry grid — an empty `value` clears it.
  upsertManualValue: (
    workspaceId: string,
    input: { entityId: string; signalId: string; date?: string; value: string },
  ) =>
    request<{ cleared: true } | Record<string, unknown>>(`/workspaces/${workspaceId}/manual-values`, {
      method: 'PUT',
      body: JSON.stringify(input),
    }),

  listValues: (workspaceId: string, signalId: string, filters: ValueFilters = {}) => {
    const params = new URLSearchParams({ signalId });
    if (filters.from) params.set('from', filters.from);
    if (filters.to) params.set('to', filters.to);
    if (filters.entityIds && filters.entityIds.length > 0) params.set('entities', filters.entityIds.join(','));
    if (filters.displayUnit) params.set('displayUnit', filters.displayUnit);
    return request<ValueRecord[]>(`/workspaces/${workspaceId}/values?${params.toString()}`);
  },

  listStaticEntityTypes: (workspaceId: string) =>
    request<string[]>(`/workspaces/${workspaceId}/static-entity-types`),

  getStaticData: (workspaceId: string, entityType: string, displayUnit?: string) => {
    const params = new URLSearchParams({ entityType });
    if (displayUnit) params.set('displayUnit', displayUnit);
    return request<StaticDataResult>(`/workspaces/${workspaceId}/static-data?${params.toString()}`);
  },

  // Units + conversion rates.
  listUnits: (workspaceId: string) => request<Unit[]>(`/workspaces/${workspaceId}/units`),

  createUnit: (workspaceId: string, input: { code: string; name?: string }) =>
    request<Unit>(`/workspaces/${workspaceId}/units`, { method: 'POST', body: JSON.stringify(input) }),

  deleteUnit: (workspaceId: string, unitId: string) =>
    request<{ deleted: boolean }>(`/workspaces/${workspaceId}/units/${unitId}`, { method: 'DELETE' }),

  listUnitRates: (workspaceId: string, fromCode?: string, toCode?: string) => {
    const params = new URLSearchParams();
    if (fromCode) params.set('fromCode', fromCode);
    if (toCode) params.set('toCode', toCode);
    return request<UnitConversionRate[]>(`/workspaces/${workspaceId}/unit-rates?${params.toString()}`);
  },

  createUnitRate: (
    workspaceId: string,
    input: { fromCode: string; toCode: string; rate: number; effectiveFrom: string },
  ) =>
    request<UnitConversionRate>(`/workspaces/${workspaceId}/unit-rates`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  deleteUnitRate: (workspaceId: string, rateId: string) =>
    request<{ deleted: boolean }>(`/workspaces/${workspaceId}/unit-rates/${rateId}`, { method: 'DELETE' }),

  getConvertibleTargets: (workspaceId: string, fromCode: string) =>
    request<string[]>(`/workspaces/${workspaceId}/unit-targets?from=${encodeURIComponent(fromCode)}`),

  // Saved Data-page views — scoped to one workspace, same isolation as everything else.
  listSavedViews: (workspaceId: string) => request<SavedView[]>(`/workspaces/${workspaceId}/saved-views`),

  getSavedView: (workspaceId: string, viewId: string) =>
    request<SavedView>(`/workspaces/${workspaceId}/saved-views/${viewId}`),

  createSavedView: (workspaceId: string, name: string, config: DataViewConfig) =>
    request<SavedView>(`/workspaces/${workspaceId}/saved-views`, {
      method: 'POST',
      body: JSON.stringify({ name, config }),
    }),

  deleteSavedView: (workspaceId: string, viewId: string) =>
    request<{ deleted: boolean }>(`/workspaces/${workspaceId}/saved-views/${viewId}`, { method: 'DELETE' }),
};

export { ApiError };
