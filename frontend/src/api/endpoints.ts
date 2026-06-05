// frontend/src/api/endpoints.ts
import apiClient from './client';
import { User } from '../store/authStore';

export interface LoginRequest {
  username: string;
  password: string;
}

export interface LoginResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  user: import('../store/authStore').User;
}

export interface Product {
  id: number;
  sku: string;
  name: string;
  description?: string;
  product_type: string;
  unit_price: number;
  cost_price: number;
  overhead_per_unit: number;
  unit_of_measure: string;
  min_stock_level: number;
  max_stock_level: number;
  created_at: string;
}

export interface BOMLine {
  id: number;
  component_id?: number;
  component_sku?: string;
  component_name?: string;
  quantity: number;
  unit_of_measure: string;
  sequence: number;
}

export interface BOM {
  id: number;
  product_id: number;
  product_name?: string;
  product_sku?: string;
  version: string;
  is_active: boolean;
  notes?: string;
  lines: BOMLine[];
  created_at: string;
}

export interface RoleBasic {
  id: number;
  name: string;
}

export interface UserWithRoles extends User {
  roles: RoleBasic[];
  locked_until?: string | null;
  failed_login_attempts?: number;
}

export interface Role {
  id: number;
  name: string;
  description?: string;
  created_at: string;
}

// ── Projects ─────────────────────────────────────────────────────────────────

export interface Client {
  id: number;
  name: string;
  contact_person?: string;
  email?: string;
  phone?: string;
  address?: string;
  created_at: string;
}

export interface Project {
  id: number;
  project_number: string;
  name: string;
  client_id?: number;
  client_name?: string;
  status: string;
  start_date?: string;
  end_date?: string;
  notes?: string;
  created_at: string;
}

export interface WorkOrderLine {
  id: number;
  product_id: number;
  product_name?: string;
  product_sku?: string;
  quantity_requested: number;
  quantity_delivered: number;
  unit_price: number;
}

export interface WorkOrder {
  id: number;
  work_order_number: string;
  project_id?: number;
  project_name?: string;
  client_name?: string;
  client_id?: number;
  status: string;
  overhead_cost: number;
  notes?: string;
  lines: WorkOrderLine[];
  created_at: string;
  invoice_id?: number;
  invoice_number?: string;
  invoice_status?: string;
  invoice_total?: number;
}

export interface InvoiceLine {
  id: number;
  description: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface InvoiceResponse {
  id: number;
  invoice_number: string;
  work_order_id?: number;
  work_order_number?: string;
  client_id?: number;
  client_name?: string;
  client_email?: string;
  client_phone?: string;
  client_address?: string;
  status: string;
  issue_date?: string;
  due_date?: string;
  subtotal: number;
  overhead_amount: number;
  tax_rate: number;
  tax_amount: number;
  discount_amount: number;
  total_amount: number;
  notes?: string;
  payment_terms?: string;
  issued_by_id?: number;
  issued_by_name?: string;
  reviewed_by_id?: number;
  reviewed_by_name?: string;
  review_notes?: string;
  version: number;
  lines: InvoiceLine[];
  created_at: string;
}

export interface AggregatedInvoiceLine {
  product_id: number;
  sku: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface MultiWOAggregateResponse {
  lines: AggregatedInvoiceLine[];
  client_id?: number;
  client_name?: string;
  work_order_ids: number[];
}

export interface BOQLine {
  product_id?: number;
  sku?: string;
  name: string;
  unit_of_measure: string;
  total_quantity: number;
}

export interface BOQResponse {
  project_id: number;
  project_name: string;
  lines: BOQLine[];
  total_items: number;
}

export interface DeliveryNoteLine {
  id: number;
  product_id?: number;
  product_name: string;
  product_sku?: string;
  quantity: number;
  unit_of_measure: string;
}

export interface DeliveryNote {
  id: number;
  note_number: string;
  client_id?: number;
  client_name?: string;
  work_order_id?: number;
  work_order_number?: string;
  invoice_id?: number;
  invoice_number?: string;
  delivery_date?: string;
  recipient_name?: string;
  recipient_signature?: string;
  shipping_address?: string;
  notes?: string;
  status: string;
  created_by_id?: number;
  lines: DeliveryNoteLine[];
  created_at: string;
}

export interface ExchangeRate {
  id: number;
  egp_per_usd: number;
  effective_date: string;
  is_active: boolean;
  created_at: string;
}

export interface NotificationCounts {
  pending_production_orders: number;
  pending_adjustment_requests: number;
  invoices_pending_review: number;
  uninvoiced_completed: number;
  total: number;
}

// ── Production ────────────────────────────────────────────────────────────────

export interface ProductionOrderLine {
  id: number;
  component_id?: number;
  component_name: string;
  component_sku?: string;
  quantity_required: number;
  quantity_consumed: number;
}

export interface ProductionOrder {
  id: number;
  order_number: string;
  work_order_id?: number;
  work_order_number?: string;
  product_id: number;
  product_name?: string;
  product_sku?: string;
  quantity_requested: number;
  quantity_approved?: number;
  quantity_produced: number;
  status: string;
  requested_by_id?: number;
  requested_by_name?: string;
  approved_by_id?: number;
  approved_by_name?: string;
  notes?: string;
  approval_notes?: string;
  lines: ProductionOrderLine[];
  created_at: string;
}

// ── Stock Adjustment Requests ─────────────────────────────────────────────────

export interface AdjustmentRequest {
  id: number;
  product_id: number;
  product_name?: string;
  product_sku?: string;
  quantity: number;
  movement_type: string;
  reason?: string;
  status: string; // pending / approved / denied / executed
  requested_by_id?: number;
  requested_by_name?: string;
  reviewed_by_id?: number;
  reviewed_by_name?: string;
  review_notes?: string;
  production_order_id?: number;
  created_at: string;
}

// ── Stock ─────────────────────────────────────────────────────────────────────

export interface StockSummaryItem {
  product_id: number;
  sku: string;
  name: string;
  product_type: string;
  unit_of_measure: string;
  cost_price: number;
  on_hand: number;
  produced_quantity: number;
  min_stock_level: number;
  max_stock_level: number;
  is_low: boolean;
  is_over: boolean;
}

export interface StockMovement {
  id: number;
  product_id: number;
  movement_type: string;
  quantity: number;
  reference_id?: number;
  reference_type?: string;
  notes?: string;
  performed_by_id?: number;
  created_at: string;
}

// ── Sales ─────────────────────────────────────────────────────────────────────

export interface SalesOrderLine {
  id: number;
  product_id: number;
  product_name?: string;
  product_sku?: string;
  quantity: number;
  unit_price: number;
  discount: number;
  line_total: number;
}

export interface SalesOrder {
  id: number;
  order_number: string;
  client_id?: number;
  customer_name: string;
  customer_email?: string;
  status: string;
  total_amount: number;
  notes?: string;
  invoice_id?: number;
  lines: SalesOrderLine[];
  created_at: string;
}

// ── Dashboard Stats ───────────────────────────────────────────────────────────

export interface DashboardStats {
  total_products: number;
  active_orders: number;
  total_revenue: number;
  total_boms: number;
  active_work_orders: number;
  total_overhead: number;
  pending_production: number;
  completed_production: number;
  total_material_cost: number;
  profit: number;
  products_delivered: {
    product_id: number;
    sku: string;
    name: string;
    quantity_delivered: number;
    revenue: number;
    profit: number;
  }[];
}

// ── API clients ───────────────────────────────────────────────────────────────

export const authApi = {
  login: async (credentials: LoginRequest): Promise<LoginResponse> => {
    const { data } = await apiClient.post<LoginResponse>('/api/auth/login', credentials);
    return data;
  },
  me: async () => {
    const { data } = await apiClient.get('/api/auth/me');
    return data;
  },
  initAdmin: async () => {
    const { data } = await apiClient.post('/api/auth/init-admin');
    return data;
  },
  logout: async () => {
    const { data } = await apiClient.post('/api/auth/logout');
    return data;
  },
  changePassword: async (current_password: string, new_password: string) => {
    const { data } = await apiClient.post('/api/auth/change-password', { current_password, new_password });
    return data;
  },
  unlockUser: async (userId: number) => {
    const { data } = await apiClient.post(`/api/auth/unlock/${userId}`);
    return data;
  },
  getLoginHistory: async () => {
    const { data } = await apiClient.get('/api/auth/login-history');
    return data as Array<{
      id: number;
      username: string;
      ip_address: string;
      success: boolean;
      failure_reason?: string;
      timestamp: string;
    }>;
  },
  getAuditLogs: async (skip = 0, limit = 500) => {
    const { data } = await apiClient.get('/api/auth/audit-logs', { params: { skip, limit } });
    return data as Array<{
      id: number;
      username?: string;
      action: string;
      entity_type: string;
      entity_id?: number;
      summary?: string;
      ip_address?: string;
      timestamp: string;
    }>;
  },
};

export const inventoryApi = {
  getProducts: async (skip = 0, limit = 100) => {
    const { data } = await apiClient.get<Product[]>('/api/inventory/products', { params: { skip, limit } });
    return data;
  },
  createProduct: async (product: Partial<Product>) => {
    const { data } = await apiClient.post('/api/inventory/products', product);
    return data;
  },
  updateProduct: async ({ id, ...product }: Partial<Product> & { id: number }) => {
    const { data } = await apiClient.put(`/api/inventory/products/${id}`, product);
    return data;
  },
  deleteProduct: async (id: number) => {
    const { data } = await apiClient.delete(`/api/inventory/products/${id}`);
    return data;
  },
  importProducts: async (file: File, templateName?: string) => {
    const formData = new FormData();
    formData.append('file', file);
    if (templateName) formData.append('template_name', templateName);
    const { data } = await apiClient.post('/api/inventory/products/import', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return data;
  },
  exportProducts: async () => {
    const { data } = await apiClient.get('/api/inventory/products/export', { responseType: 'blob' });
    return data;
  },
  getBOMs: async () => {
    const { data } = await apiClient.get<BOM[]>('/api/inventory/boms');
    return data;
  },
  createBOM: async (bom: {
    product_id: number;
    version: string;
    notes?: string;
    lines: { component_name: string; component_sku?: string; component_id?: number; quantity: number; unit_of_measure: string; sequence: number }[];
  }) => {
    const { data } = await apiClient.post('/api/inventory/boms', bom);
    return data;
  },
  deleteBOM: async (id: number) => {
    const { data } = await apiClient.delete(`/api/inventory/boms/${id}`);
    return data;
  },
  getStockSummary: async () => {
    const { data } = await apiClient.get<StockSummaryItem[]>('/api/inventory/stock-summary');
    return data;
  },
  createStockMovement: async (mv: {
    product_id: number;
    movement_type: string;
    quantity: number;
    notes?: string;
  }) => {
    const { data } = await apiClient.post('/api/inventory/stock-movements', mv);
    return data;
  },
  getStockMovements: async (product_id?: number) => {
    const { data } = await apiClient.get<StockMovement[]>('/api/inventory/stock-movements', {
      params: product_id ? { product_id } : {},
    });
    return data;
  },
  deliver: async (payload: {
    work_order_id: number;
    work_order_line_id: number;
    quantity: number;
    notes?: string;
  }) => {
    const { data } = await apiClient.post('/api/inventory/deliver', payload);
    return data;
  },
  getAdjustmentRequests: async () => {
    const { data } = await apiClient.get<AdjustmentRequest[]>('/api/inventory/adjustment-requests');
    return data;
  },
  createAdjustmentRequest: async (payload: {
    product_id: number;
    quantity: number;
    movement_type: string;
    reason?: string;
    production_order_id?: number;
  }) => {
    const { data } = await apiClient.post('/api/inventory/adjustment-requests', payload);
    return data;
  },
  reviewAdjustmentRequest: async (id: number, body: { decision: string; review_notes?: string }) => {
    const { data } = await apiClient.put(`/api/inventory/adjustment-requests/${id}/review`, body);
    return data;
  },
  executeAdjustmentRequest: async (id: number) => {
    const { data } = await apiClient.put(`/api/inventory/adjustment-requests/${id}/execute`, {});
    return data;
  },
};

export const projectsApi = {
  getClients: async () => {
    const { data } = await apiClient.get<Client[]>('/api/projects/clients');
    return data;
  },
  createClient: async (client: { name: string; contact_person?: string; email?: string; phone?: string; address?: string }) => {
    const { data } = await apiClient.post('/api/projects/clients', client);
    return data;
  },
  deleteClient: async (id: number) => {
    const { data } = await apiClient.delete(`/api/projects/clients/${id}`);
    return data;
  },
  getProjects: async () => {
    const { data } = await apiClient.get<Project[]>('/api/projects/projects');
    return data;
  },
  createProject: async (p: { project_number: string; name: string; client_id?: number; status?: string; start_date?: string; end_date?: string; notes?: string }) => {
    const { data } = await apiClient.post('/api/projects/projects', p);
    return data;
  },
  updateProject: async ({ id, ...p }: Partial<Project> & { id: number }) => {
    const { data } = await apiClient.put(`/api/projects/projects/${id}`, p);
    return data;
  },
  deleteProject: async (id: number) => {
    const { data } = await apiClient.delete(`/api/projects/projects/${id}`);
    return data;
  },
  getWorkOrders: async () => {
    const { data } = await apiClient.get<WorkOrder[]>('/api/projects/work-orders');
    return data;
  },
  createWorkOrder: async (wo: {
    work_order_number: string;
    project_id?: number;
    overhead_cost: number;
    notes?: string;
    lines: { product_id: number; quantity_requested: number; unit_price: number }[];
  }) => {
    const { data } = await apiClient.post('/api/projects/work-orders', wo);
    return data;
  },
  updateWorkOrder: async ({ id, ...wo }: Partial<WorkOrder> & { id: number }) => {
    const { data } = await apiClient.put(`/api/projects/work-orders/${id}`, wo);
    return data;
  },
  deleteWorkOrder: async (id: number) => {
    const { data } = await apiClient.delete(`/api/projects/work-orders/${id}`);
    return data;
  },
  getInvoices: async () => {
    const { data } = await apiClient.get<InvoiceResponse[]>('/api/projects/invoices');
    return data;
  },
  getInvoice: async (id: number) => {
    const { data } = await apiClient.get<InvoiceResponse>(`/api/projects/invoices/${id}`);
    return data;
  },
  createInvoice: async (invoice: {
    invoice_number: string;
    work_order_id?: number;
    work_order_ids?: number[];
    sales_order_id?: number;
    delivery_note_ids?: number[];
    client_id?: number;
    issue_date?: string;
    due_date?: string;
    tax_rate?: number;
    discount_amount?: number;
    overhead_amount?: number;
    notes?: string;
    payment_terms?: string;
    lines: { description: string; quantity: number; unit_price: number }[];
  }) => {
    const { data } = await apiClient.post<InvoiceResponse>('/api/projects/invoices', invoice);
    return data;
  },
  createInvoiceFromWO: async (woId: number) => {
    const { data } = await apiClient.post<InvoiceResponse>(`/api/projects/invoices/from-work-order/${woId}`);
    return data;
  },
  updateInvoiceStatus: async (id: number, body: { status?: string; due_date?: string; notes?: string; payment_terms?: string }) => {
    const { data } = await apiClient.put<InvoiceResponse>(`/api/projects/invoices/${id}/status`, body);
    return data;
  },
  deleteInvoice: async (id: number) => {
    const { data } = await apiClient.delete(`/api/projects/invoices/${id}`);
    return data;
  },
};

export const productionApi = {
  getOrders: async (status?: string) => {
    const { data } = await apiClient.get<ProductionOrder[]>('/api/production/orders', {
      params: status ? { status } : {},
    });
    return data;
  },
  createOrder: async (order: {
    order_number: string;
    work_order_id?: number;
    product_id: number;
    quantity_requested: number;
    notes?: string;
    lines: { component_name: string; component_sku?: string; component_id?: number; quantity_required: number }[];
  }) => {
    const { data } = await apiClient.post('/api/production/orders', order);
    return data;
  },
  approve: async (id: number, decision: { decision: string; quantity_approved?: number; approval_notes?: string }) => {
    const { data } = await apiClient.put(`/api/production/orders/${id}/approve`, decision);
    return data as ProductionOrder;
  },
  execute: async (id: number) => {
    const { data } = await apiClient.put(`/api/production/orders/${id}/execute`, {});
    return data as ProductionOrder;
  },
  deleteOrder: async (id: number) => {
    const { data } = await apiClient.delete(`/api/production/orders/${id}`);
    return data;
  },
};

export const adminApi = {
  getUsers: async () => {
    const { data } = await apiClient.get<UserWithRoles[]>('/api/auth/users');
    return data;
  },
  createUser: async (user: { username: string; email: string; password: string; full_name?: string; is_superuser?: boolean }) => {
    const { data } = await apiClient.post('/api/auth/users', user);
    return data;
  },
  updateUser: async ({ id, ...user }: { id: number; full_name?: string; email?: string; is_active?: boolean; password?: string }) => {
    const { data } = await apiClient.put(`/api/auth/users/${id}`, user);
    return data;
  },
  deleteUser: async (id: number) => {
    const { data } = await apiClient.delete(`/api/auth/users/${id}`);
    return data;
  },
  assignRoles: async (userId: number, roleIds: number[]) => {
    const { data } = await apiClient.put(`/api/auth/users/${userId}/roles`, { role_ids: roleIds });
    return data;
  },
  getRoles: async () => {
    const { data } = await apiClient.get<Role[]>('/api/auth/roles');
    return data;
  },
  createRole: async (role: { name: string; description?: string }) => {
    const { data } = await apiClient.post('/api/auth/roles', role);
    return data;
  },
  deleteRole: async (id: number) => {
    const { data } = await apiClient.delete(`/api/auth/roles/${id}`);
    return data;
  },
};

export const salesApi = {
  getOrders: async (skip = 0, limit = 100) => {
    const { data } = await apiClient.get<SalesOrder[]>('/api/sales/orders', { params: { skip, limit } });
    return data;
  },
  createOrder: async (order: {
    order_number: string;
    client_id?: number;
    customer_name: string;
    customer_email?: string;
    notes?: string;
    lines: { product_id: number; quantity: number; unit_price: number; discount: number }[];
  }) => {
    const { data } = await apiClient.post('/api/sales/orders', order);
    return data;
  },
  updateStatus: async (id: number, status: string) => {
    const { data } = await apiClient.put(`/api/sales/orders/${id}/status`, { status });
    return data as SalesOrder;
  },
  deleteOrder: async (id: number) => {
    const { data } = await apiClient.delete(`/api/sales/orders/${id}`);
    return data;
  },
};

export const statsApi = {
  get: async () => {
    const { data } = await apiClient.get<DashboardStats>('/api/auth/stats');
    return data;
  },
};

export const notificationApi = {
  getCounts: async () => {
    const { data } = await apiClient.get<NotificationCounts>('/api/auth/notifications/counts');
    return data;
  },
};

export const exchangeRateApi = {
  get: async () => {
    const { data } = await apiClient.get<ExchangeRate>('/api/auth/exchange-rate');
    return data;
  },
  set: async (egp_per_usd: number, effective_date: string) => {
    const { data } = await apiClient.put<ExchangeRate>('/api/auth/exchange-rate', { egp_per_usd, effective_date });
    return data;
  },
};

// Extend projectsApi with new endpoints
export const deliveryApi = {
  getAll: async () => {
    const { data } = await apiClient.get<DeliveryNote[]>('/api/projects/delivery-notes');
    return data;
  },
  get: async (id: number) => {
    const { data } = await apiClient.get<DeliveryNote>(`/api/projects/delivery-notes/${id}`);
    return data;
  },
  create: async (payload: {
    note_number: string;
    client_id?: number;
    work_order_id?: number;
    invoice_id?: number;
    delivery_date?: string;
    recipient_name?: string;
    recipient_signature?: string;
    shipping_address?: string;
    notes?: string;
    lines: { product_id?: number; product_name: string; product_sku?: string; quantity: number; unit_of_measure: string }[];
  }) => {
    const { data } = await apiClient.post<DeliveryNote>('/api/projects/delivery-notes', payload);
    return data;
  },
  updateStatus: async (id: number, status: string) => {
    const { data } = await apiClient.put<DeliveryNote>(`/api/projects/delivery-notes/${id}/status`, { status });
    return data;
  },
  delete: async (id: number) => {
    const { data } = await apiClient.delete(`/api/projects/delivery-notes/${id}`);
    return data;
  },
};

export const boqApi = {
  get: async (projectId: number) => {
    const { data } = await apiClient.get<BOQResponse>(`/api/projects/projects/${projectId}/boq`);
    return data;
  },
};

export const multiWOApi = {
  aggregate: async (work_order_ids: number[]) => {
    const { data } = await apiClient.post<MultiWOAggregateResponse>('/api/projects/invoices/aggregate-work-orders', { work_order_ids });
    return data;
  },
};

export const invoiceReviewApi = {
  submit: async (id: number, version: number) => {
    const { data } = await apiClient.put<InvoiceResponse>(`/api/projects/invoices/${id}/status`, { status: 'pending_review', version });
    return data;
  },
  review: async (id: number, decision: 'approved' | 'rejected', review_notes?: string) => {
    const { data } = await apiClient.post<InvoiceResponse>(
      `/api/projects/invoices/${id}/review`,
      null,
      { params: { decision, review_notes } }
    );
    return data;
  },
};
