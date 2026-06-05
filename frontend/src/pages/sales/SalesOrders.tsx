// frontend/src/pages/sales/SalesOrders.tsx
import { useState, useMemo } from 'react';
import {
  Title, Button, Table, Badge, Group, Modal, Stack, TextInput,
  Textarea, NumberInput, Select, ActionIcon, Text, Divider, Alert,
  Paper, Tabs, Pagination, SegmentedControl, MultiSelect,
} from '@mantine/core';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import {
  IconPlus, IconTrash, IconAlertTriangle, IconPackage,
  IconPrinter, IconSearch, IconCheck, IconX, IconSend,
} from '@tabler/icons-react';
import { salesApi, inventoryApi, projectsApi, SalesOrder, Product, StockSummaryItem, Client } from '../../api/endpoints';
import { printSalesOrder } from '../../utils/printOrder';
import { useAuthStore, isTO, isAccountant, isInventory } from '../../store/authStore';

const STATUS_COLOR: Record<string, string> = {
  draft: 'gray',
  confirmed: 'blue',
  shipped: 'orange',
  completed: 'green',
  cancelled: 'red',
};

const STATUS_NEXT: Record<string, { label: string; next: string; color?: string } | null> = {
  draft:     { label: 'Confirm Order', next: 'confirmed', color: 'blue' },
  confirmed: { label: 'Ship & Deduct Stock', next: 'shipped', color: 'teal' },
  shipped:   { label: 'Mark Completed', next: 'completed', color: 'green' },
  completed: null,
  cancelled: null,
};

interface LineForm {
  product_id: number | null;
  quantity: number;
  unit_price: number;
  discount: number;
}

interface OrderForm {
  order_number: string;
  client_id: number | null;
  customer_name: string;
  customer_email: string;
  notes: string;
  lines: LineForm[];
}

function genOrderNumber() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  return `SO-${date}-${Math.floor(Math.random() * 9000) + 1000}`;
}

const emptyLine = (): LineForm => ({ product_id: null, quantity: 1, unit_price: 0, discount: 0 });
const defaultForm = (): OrderForm => ({
  order_number: genOrderNumber(),
  client_id: null,
  customer_name: '',
  customer_email: '',
  notes: '',
  lines: [emptyLine()],
});

const PAGE_SIZE = 20;

export default function SalesOrders() {
  const { user } = useAuthStore();
  const to = isTO(user);
  const inv = isInventory(user);
  const acct = isAccountant(user);
  const canManage = to || inv;
  const showFinancials = to || acct;
  const qc = useQueryClient();

  const [createOpen, setCreateOpen] = useState(false);
  const [detail, setDetail] = useState<SalesOrder | null>(null);
  const [form, setForm] = useState<OrderForm>(defaultForm());
  const [shipError, setShipError] = useState<{ product_name: string; product_sku?: string; needed: number; available: number }[] | null>(null);
  const [search, setSearch] = useState('');
  const [filterClientIds, setFilterClientIds] = useState<string[]>([]);
  const [filterInvoiced, setFilterInvoiced] = useState('all');
  const [draftPage, setDraftPage] = useState(1);
  const [activePage, setActivePage] = useState(1);
  const [donePage, setDonePage] = useState(1);

  const { data: orders = [] } = useQuery({
    queryKey: ['sales-orders'],
    queryFn: () => salesApi.getOrders(),
  });

  const { data: products = [] } = useQuery({
    queryKey: ['products'],
    queryFn: () => inventoryApi.getProducts(),
  });

  const { data: stockItems = [] } = useQuery({
    queryKey: ['stock-summary'],
    queryFn: inventoryApi.getStockSummary,
  });

  const { data: clients = [] } = useQuery({
    queryKey: ['clients'],
    queryFn: projectsApi.getClients,
  });

  const clientMap = Object.fromEntries((clients as Client[]).map(c => [c.id, c]));
  const clientOptions = (clients as Client[]).map(c => ({
    value: String(c.id),
    label: c.name + (c.contact_person ? ` — ${c.contact_person}` : ''),
  }));

  const onClientSelect = (val: string | null) => {
    const client = val ? clientMap[Number(val)] : null;
    setForm(f => ({
      ...f,
      client_id: client ? client.id : null,
      customer_name: client ? client.name : '',
      customer_email: client ? (client.email || '') : '',
    }));
  };

  const finishedProducts = (products as Product[]).filter(p => p.product_type !== 'component');
  const productMap = Object.fromEntries(finishedProducts.map(p => [p.id, p]));
  const productOptions = finishedProducts.map(p => ({ value: String(p.id), label: `${p.sku} — ${p.name}` }));
  const stockMap = Object.fromEntries((stockItems as StockSummaryItem[]).map(s => [s.product_id, s]));

  const createMutation = useMutation({
    mutationFn: salesApi.createOrder,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sales-orders'] });
      qc.invalidateQueries({ queryKey: ['stats'] });
      setCreateOpen(false);
      setForm(defaultForm());
      notifications.show({ message: 'Sales order created', color: 'green' });
    },
    onError: (e: any) =>
      notifications.show({ message: e.response?.data?.detail || 'Failed to create order', color: 'red' }),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: string }) => salesApi.updateStatus(id, status),
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ['sales-orders'] });
      qc.invalidateQueries({ queryKey: ['stats'] });
      qc.invalidateQueries({ queryKey: ['stock-summary'] });
      setDetail(updated);
      setShipError(null);
      if (updated.status === 'shipped') {
        notifications.show({ message: 'Order shipped — stock deducted from inventory', color: 'teal' });
      }
    },
    onError: (e: any) => {
      const d = e?.response?.data?.detail;
      if (d && typeof d === 'object' && d.code === 'insufficient_stock') {
        setShipError(d.shortfalls);
      } else {
        notifications.show({ message: typeof d === 'string' ? d : 'Failed', color: 'red' });
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: salesApi.deleteOrder,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sales-orders'] });
      qc.invalidateQueries({ queryKey: ['stats'] });
      notifications.show({ message: 'Order deleted', color: 'red' });
    },
    onError: (e: any) =>
      notifications.show({ message: e?.response?.data?.detail || 'Cannot delete', color: 'red' }),
  });

  const addLine = () => setForm(f => ({ ...f, lines: [...f.lines, emptyLine()] }));
  const removeLine = (i: number) => setForm(f => ({ ...f, lines: f.lines.filter((_, idx) => idx !== i) }));
  const updateLine = (i: number, field: keyof LineForm, value: any) =>
    setForm(f => { const lines = [...f.lines]; lines[i] = { ...lines[i], [field]: value }; return { ...f, lines }; });

  const onProductSelect = (i: number, val: string | null) => {
    const product = val ? productMap[Number(val)] : null;
    setForm(f => {
      const lines = [...f.lines];
      lines[i] = { ...lines[i], product_id: product ? product.id : null, unit_price: product ? Number(product.unit_price) : 0 };
      return { ...f, lines };
    });
  };

  const lineTotal = (l: LineForm) => l.quantity * l.unit_price * (1 - l.discount / 100);
  const orderTotal = form.lines.reduce((s, l) => s + lineTotal(l), 0);

  const handleCreate = () => {
    const validLines = form.lines.filter(l => l.product_id !== null);
    if (!form.client_id || validLines.length === 0) return;
    createMutation.mutate({
      order_number: form.order_number,
      client_id: form.client_id || undefined,
      customer_name: form.customer_name,
      customer_email: form.customer_email || undefined,
      notes: form.notes || undefined,
      lines: validLines.map(l => ({ product_id: l.product_id!, quantity: l.quantity, unit_price: l.unit_price, discount: l.discount })),
    });
  };

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return (orders as SalesOrder[]).filter(o => {
      if (q && !o.order_number.toLowerCase().includes(q) && !o.customer_name.toLowerCase().includes(q)) return false;
      if (filterClientIds.length > 0 && !filterClientIds.includes(String(o.client_id))) return false;
      if (filterInvoiced === 'invoiced' && !o.invoice_id) return false;
      if (filterInvoiced === 'uninvoiced' && o.invoice_id) return false;
      return true;
    });
  }, [orders, search, filterClientIds, filterInvoiced]);

  const draft    = filtered.filter(o => o.status === 'draft');
  const active   = filtered.filter(o => ['confirmed', 'shipped'].includes(o.status));
  const done     = filtered.filter(o => ['completed', 'cancelled'].includes(o.status));

  const confirmDelete = (order: SalesOrder) =>
    modals.openConfirmModal({
      title: 'Delete order',
      children: `Delete order "${order.order_number}"?`,
      labels: { confirm: 'Delete', cancel: 'Cancel' },
      confirmProps: { color: 'red' },
      onConfirm: () => deleteMutation.mutate(order.id),
    });

  const OrderTable = ({ rows }: { rows: SalesOrder[] }) => (
    <Table striped highlightOnHover>
      <Table.Thead>
        <Table.Tr>
          <Table.Th>Order #</Table.Th>
          <Table.Th>Customer</Table.Th>
          <Table.Th>Status</Table.Th>
          <Table.Th>Lines</Table.Th>
          {showFinancials && <Table.Th>Total</Table.Th>}
          <Table.Th>Date</Table.Th>
          <Table.Th>Actions</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {rows.length === 0 ? (
          <Table.Tr><Table.Td colSpan={7}><Text ta="center" c="dimmed" py="md">No orders</Text></Table.Td></Table.Tr>
        ) : rows.map(o => (
          <Table.Tr key={o.id} style={{ cursor: 'pointer' }} onClick={() => { setDetail(o); setShipError(null); }}>
            <Table.Td fw={600}>{o.order_number}</Table.Td>
            <Table.Td>{o.customer_name}</Table.Td>
            <Table.Td><Badge color={STATUS_COLOR[o.status] ?? 'gray'} variant="light">{o.status}</Badge></Table.Td>
            <Table.Td>{o.lines.length}</Table.Td>
            {showFinancials && <Table.Td>${Number(o.total_amount).toFixed(2)}</Table.Td>}
            <Table.Td>{new Date(o.created_at).toLocaleDateString()}</Table.Td>
            <Table.Td>
              <Group gap="xs" wrap="nowrap" onClick={e => e.stopPropagation()}>
                <ActionIcon variant="light" color="gray" title="Print" onClick={() => printSalesOrder(o)}>
                  <IconPrinter size={15} />
                </ActionIcon>
                {canManage && (o.status === 'draft' || o.status === 'cancelled') && (
                  <ActionIcon color="red" variant="subtle" onClick={() => confirmDelete(o)}>
                    <IconTrash size={16} />
                  </ActionIcon>
                )}
              </Group>
            </Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );

  return (
    <div>
      <Group justify="space-between" mb="lg">
        <div>
          <Title order={2}>Sales Orders</Title>
          <Text size="sm" c="dimmed">Direct stock fulfillment — sells finished goods from existing inventory</Text>
        </div>
        {canManage && (
          <Button leftSection={<IconPlus size={16} />} onClick={() => setCreateOpen(true)}>
            New Sales Order
          </Button>
        )}
      </Group>

      <Group mb="md" align="flex-end" wrap="wrap">
        <TextInput
          placeholder="Search by order # or customer…"
          leftSection={<IconSearch size={16} />}
          value={search}
          onChange={e => { setSearch(e.target.value); setDraftPage(1); setActivePage(1); setDonePage(1); }}
          w={260}
        />
        <MultiSelect
          placeholder="All clients"
          data={clientOptions}
          value={filterClientIds}
          onChange={v => { setFilterClientIds(v); setDraftPage(1); setActivePage(1); setDonePage(1); }}
          clearable searchable
          w={260}
        />
        <SegmentedControl
          value={filterInvoiced}
          onChange={v => { setFilterInvoiced(v); setDraftPage(1); setActivePage(1); setDonePage(1); }}
          data={[
            { label: 'All', value: 'all' },
            { label: 'Invoiced', value: 'invoiced' },
            { label: 'Uninvoiced', value: 'uninvoiced' },
          ]}
        />
      </Group>

      <Tabs defaultValue="active">
        <Tabs.List mb="md">
          <Tabs.Tab value="active" leftSection={<IconSend size={16} />}>
            Active <Badge size="xs" ml={4} color="blue">{active.length}</Badge>
          </Tabs.Tab>
          <Tabs.Tab value="draft">
            Draft <Badge size="xs" ml={4} color="gray">{draft.length}</Badge>
          </Tabs.Tab>
          <Tabs.Tab value="done" leftSection={<IconCheck size={16} />}>
            Completed / Cancelled <Badge size="xs" ml={4} color="green">{done.length}</Badge>
          </Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="active">
          <OrderTable rows={active.slice((activePage - 1) * PAGE_SIZE, activePage * PAGE_SIZE)} />
          {active.length > PAGE_SIZE && (
            <Group justify="center" mt="md">
              <Pagination value={activePage} onChange={setActivePage} total={Math.ceil(active.length / PAGE_SIZE)} size="sm" />
            </Group>
          )}
        </Tabs.Panel>

        <Tabs.Panel value="draft">
          <OrderTable rows={draft.slice((draftPage - 1) * PAGE_SIZE, draftPage * PAGE_SIZE)} />
          {draft.length > PAGE_SIZE && (
            <Group justify="center" mt="md">
              <Pagination value={draftPage} onChange={setDraftPage} total={Math.ceil(draft.length / PAGE_SIZE)} size="sm" />
            </Group>
          )}
        </Tabs.Panel>

        <Tabs.Panel value="done">
          <OrderTable rows={done.slice((donePage - 1) * PAGE_SIZE, donePage * PAGE_SIZE)} />
          {done.length > PAGE_SIZE && (
            <Group justify="center" mt="md">
              <Pagination value={donePage} onChange={setDonePage} total={Math.ceil(done.length / PAGE_SIZE)} size="sm" />
            </Group>
          )}
        </Tabs.Panel>
      </Tabs>

      {/* ── Detail Modal ── */}
      <Modal
        opened={!!detail}
        onClose={() => { setDetail(null); setShipError(null); }}
        title={detail ? `Order: ${detail.order_number}` : ''}
        size="xl"
      >
        {detail && (
          <Stack>
            <Group justify="space-between">
              <div>
                <Text fw={600}>{detail.customer_name}</Text>
                {detail.customer_email && <Text size="sm" c="dimmed">{detail.customer_email}</Text>}
              </div>
              <Group gap="xs">
                <Badge size="lg" color={STATUS_COLOR[detail.status] ?? 'gray'}>
                  {detail.status.charAt(0).toUpperCase() + detail.status.slice(1)}
                </Badge>
                <ActionIcon variant="light" color="gray" title="Print order" onClick={() => printSalesOrder(detail)}>
                  <IconPrinter size={16} />
                </ActionIcon>
              </Group>
            </Group>

            {detail.notes && <Text size="sm" c="dimmed">{detail.notes}</Text>}
            <Divider />

            <Table striped highlightOnHover withTableBorder>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>SKU</Table.Th>
                  <Table.Th>Product</Table.Th>
                  <Table.Th>Qty</Table.Th>
                  {showFinancials && <Table.Th>Unit Price</Table.Th>}
                  {showFinancials && <Table.Th>Discount</Table.Th>}
                  {showFinancials && <Table.Th>Total</Table.Th>}
                  {detail.status === 'confirmed' && <Table.Th>On Hand</Table.Th>}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {detail.lines.map(line => {
                  const onHand = Number(stockMap[line.product_id]?.on_hand ?? 0);
                  const short = detail.status === 'confirmed' && Number(line.quantity) > onHand;
                  return (
                    <Table.Tr key={line.id}>
                      <Table.Td>{line.product_sku}</Table.Td>
                      <Table.Td>{line.product_name}</Table.Td>
                      <Table.Td>{Number(line.quantity)}</Table.Td>
                      {showFinancials && <Table.Td>${Number(line.unit_price).toFixed(2)}</Table.Td>}
                      {showFinancials && <Table.Td>{Number(line.discount)}%</Table.Td>}
                      {showFinancials && <Table.Td>${Number(line.line_total).toFixed(2)}</Table.Td>}
                      {detail.status === 'confirmed' && (
                        <Table.Td>
                          <Badge color={short ? 'red' : 'green'} variant="light">{onHand.toFixed(0)} EA</Badge>
                        </Table.Td>
                      )}
                    </Table.Tr>
                  );
                })}
              </Table.Tbody>
            </Table>

            <Group justify="flex-end">
              <Text fw={700} size="lg">Total: ${Number(detail.total_amount).toFixed(2)}</Text>
            </Group>

            {shipError && (
              <Alert icon={<IconAlertTriangle size={16} />} color="red" title="Insufficient stock — cannot ship">
                <Stack gap="xs">
                  {shipError.map((s, i) => (
                    <Text key={i} size="sm">
                      <b>{s.product_name}</b>{s.product_sku ? ` (${s.product_sku})` : ''} — need <b>{s.needed}</b>, available <b>{s.available.toFixed(0)}</b>
                    </Text>
                  ))}
                  <Text size="xs" c="dimmed" mt="xs">
                    Use Production Orders to manufacture the missing quantity, then retry shipping.
                  </Text>
                </Stack>
              </Alert>
            )}

            {detail.status === 'confirmed' && (
              <Alert icon={<IconPackage size={14} />} color="blue" p="xs">
                Shipping will immediately deduct all line quantities from inventory stock.
              </Alert>
            )}

            <Divider />

            <Group>
              {STATUS_NEXT[detail.status] && (
                <Button
                  color={STATUS_NEXT[detail.status]!.color}
                  leftSection={<IconCheck size={16} />}
                  loading={statusMutation.isPending}
                  onClick={() => {
                    setShipError(null);
                    statusMutation.mutate({ id: detail.id, status: STATUS_NEXT[detail.status]!.next });
                  }}
                >
                  {STATUS_NEXT[detail.status]!.label}
                </Button>
              )}
              {detail.status !== 'completed' && detail.status !== 'cancelled' && (
                <Button
                  variant="outline"
                  color="red"
                  leftSection={<IconX size={16} />}
                  loading={statusMutation.isPending}
                  onClick={() => statusMutation.mutate({ id: detail.id, status: 'cancelled' })}
                >
                  Cancel Order
                </Button>
              )}
            </Group>
          </Stack>
        )}
      </Modal>

      {/* ── Create Modal ── */}
      <Modal opened={createOpen} onClose={() => setCreateOpen(false)} title="New Sales Order" size="xl">
        <Stack>
          <Alert icon={<IconPackage size={14} />} color="blue" p="xs">
            Sales orders sell directly from stock. No production is triggered — use Work Orders for manufactured-to-order items.
          </Alert>

          <Group grow>
            <TextInput
              label="Order Number"
              value={form.order_number}
              onChange={e => setForm(f => ({ ...f, order_number: e.target.value }))}
            />
            <Select
              label="Client"
              placeholder="Select client..."
              data={clientOptions}
              value={form.client_id ? String(form.client_id) : null}
              onChange={onClientSelect}
              searchable
              required
            />
          </Group>
          <Group grow>
            <TextInput
              label="Customer Email"
              description="Auto-filled from client record"
              value={form.customer_email}
              onChange={e => setForm(f => ({ ...f, customer_email: e.target.value }))}
            />
            <Textarea
              label="Notes"
              value={form.notes}
              onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
              autosize
              minRows={1}
            />
          </Group>

          <Group justify="space-between" mt="xs">
            <Text fw={500}>Order Lines</Text>
            <Button size="xs" variant="light" leftSection={<IconPlus size={14} />} onClick={addLine}>
              Add Line
            </Button>
          </Group>

          {form.lines.map((line, i) => {
            const onHand = line.product_id ? Number(stockMap[line.product_id]?.on_hand ?? 0) : null;
            const insufficient = onHand !== null && line.quantity > onHand;
            return (
              <Paper key={i} withBorder={insufficient} p={insufficient ? 'xs' : 0}
                style={{ borderColor: insufficient ? 'var(--mantine-color-orange-5)' : undefined }}>
                <Group align="flex-end" wrap="nowrap">
                  <Select
                    label={i === 0 ? 'Product' : undefined}
                    description={onHand !== null ? `On hand: ${onHand.toFixed(0)}` : undefined}
                    placeholder="Select product"
                    data={productOptions}
                    value={line.product_id ? String(line.product_id) : null}
                    onChange={v => onProductSelect(i, v)}
                    searchable
                    style={{ flex: 3 }}
                  />
                  <NumberInput
                    label={i === 0 ? 'Qty' : undefined}
                    value={line.quantity}
                    onChange={v => updateLine(i, 'quantity', Number(v))}
                    min={1}
                    allowDecimal={false}
                    error={insufficient ? `Only ${onHand} on hand` : undefined}
                    style={{ flex: 1 }}
                  />
                  <NumberInput
                    label={i === 0 ? 'Unit Price' : undefined}
                    value={line.unit_price}
                    onChange={v => updateLine(i, 'unit_price', Number(v))}
                    min={0}
                    decimalScale={2}
                    prefix="$"
                    style={{ flex: 1 }}
                  />
                  <NumberInput
                    label={i === 0 ? 'Disc %' : undefined}
                    value={line.discount}
                    onChange={v => updateLine(i, 'discount', Number(v))}
                    min={0}
                    max={100}
                    style={{ flex: 1 }}
                  />
                  <Text size="sm" mb={4} style={{ flex: 1, textAlign: 'right' }}>
                    ${lineTotal(line).toFixed(2)}
                  </Text>
                  <ActionIcon color="red" variant="subtle" mb={4} onClick={() => removeLine(i)}>
                    <IconTrash size={16} />
                  </ActionIcon>
                </Group>
              </Paper>
            );
          })}

          <Group justify="flex-end">
            <Text fw={700}>Total: ${orderTotal.toFixed(2)}</Text>
          </Group>

          <Button
            mt="sm"
            loading={createMutation.isPending}
            onClick={handleCreate}
            disabled={!form.client_id || form.lines.every(l => !l.product_id)}
          >
            Create Order
          </Button>
        </Stack>
      </Modal>
    </div>
  );
}
