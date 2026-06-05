// frontend/src/pages/production/ProductionOrders.tsx
import { useState, useMemo } from 'react';
import {
  Title, Button, Table, Badge, Group, Modal, TextInput, Textarea, Select,
  NumberInput, ActionIcon, Text, Stack, Divider, Paper, Tabs, Alert, Pagination,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { IconPlus, IconTrash, IconCheck, IconPlayerPlay, IconAlertCircle, IconPrinter, IconSearch } from '@tabler/icons-react';
import { productionApi, inventoryApi, projectsApi, ProductionOrder, Product, BOM } from '../../api/endpoints';
import { printProductionOrder } from '../../utils/printOrder';
import { useAuthStore, isTO, isProduction } from '../../store/authStore';

const STATUS_COLORS: Record<string, string> = {
  pending: 'yellow', approved: 'green', partial_approved: 'teal',
  denied: 'red', in_progress: 'blue', completed: 'gray',
};

export default function ProductionOrders() {
  const { user } = useAuthStore();
  const to = isTO(user);
  const prod = isProduction(user);
  const qc = useQueryClient();

  const { data: orders = [] } = useQuery({
    queryKey: ['production-orders'],
    queryFn: () => productionApi.getOrders(),
  });
  const { data: products = [] } = useQuery({ queryKey: ['products'], queryFn: () => inventoryApi.getProducts() });
  const { data: workOrders = [] } = useQuery({ queryKey: ['work-orders'], queryFn: projectsApi.getWorkOrders });
  const { data: boms = [] } = useQuery({ queryKey: ['boms'], queryFn: inventoryApi.getBOMs });

  const finishedProducts = (products as Product[]).filter(p => p.product_type !== 'component');
  const componentProducts = (products as Product[]).filter(p => p.product_type === 'component');
  const componentOptions = componentProducts.map(p => ({ value: String(p.id), label: `${p.sku} — ${p.name}` }));

  // ── Create order ──────────────────────────────────────────────────────────
  const [createModal, { open: openCreate, close: closeCreate }] = useDisclosure(false);
  const [form, setForm] = useState({ order_number: '', product_id: '', quantity_requested: 1, work_order_id: '', notes: '' });
  const [lines, setLines] = useState<{ component_id: number | null; component_name: string; component_sku: string; quantity_required: number }[]>([]);
  const [selectedBomId, setSelectedBomId] = useState('');

  const addLine = () => setLines(prev => [...prev, { component_id: null, component_name: '', component_sku: '', quantity_required: 1 }]);
  const removeLine = (i: number) => setLines(prev => prev.filter((_, idx) => idx !== i));

  const selectComponent = (lineIdx: number, productId: string | null) => {
    const p = componentProducts.find(c => String(c.id) === productId);
    setLines(prev => prev.map((l, i) => i !== lineIdx ? l : {
      ...l,
      component_id: p ? p.id : null,
      component_name: p ? p.name : l.component_name,
      component_sku: p ? p.sku : l.component_sku,
    }));
  };

  const applyBom = (bom: BOM) => {
    if (bom.lines.length > 0) {
      setLines(bom.lines.map(l => ({
        component_id: l.component_id || null,
        component_name: l.component_name || '',
        component_sku: l.component_sku || '',
        quantity_required: Number(l.quantity),
      })));
      notifications.show({ message: `Loaded ${bom.lines.length} component(s) from BOM v${bom.version}`, color: 'teal' });
    } else {
      setLines([]);
    }
  };

  const handleProductSelect = (v: string | null) => {
    setForm(f => ({ ...f, product_id: v || '' }));
    setSelectedBomId('');
    setLines([]);
    if (v) {
      const activeBoms = (boms as BOM[]).filter(b => b.product_id === Number(v) && b.is_active);
      if (activeBoms.length === 1) {
        applyBom(activeBoms[0]);
      }
      // if multiple active BOMs, the BOM version selector will appear and user picks manually
    }
  };

  const handleBomSelect = (v: string | null) => {
    setSelectedBomId(v || '');
    setLines([]);
    if (v) {
      const bom = (boms as BOM[]).find(b => String(b.id) === v);
      if (bom) applyBom(bom);
    }
  };

  const createOrder = useMutation({
    mutationFn: productionApi.createOrder,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['production-orders'] });
      closeCreate();
      setLines([]);
      setSelectedBomId('');
      setForm({ order_number: '', product_id: '', quantity_requested: 1, work_order_id: '', notes: '' });
      notifications.show({ message: 'Production order created', color: 'green' });
    },
    onError: (e: any) => notifications.show({ message: e?.response?.data?.detail || 'Failed', color: 'red' }),
  });

  const submitCreate = () => {
    if (!form.product_id) return notifications.show({ message: 'Select a product', color: 'red' });
    createOrder.mutate({
      order_number: form.order_number || `PO-${Date.now().toString().slice(-6)}`,
      product_id: Number(form.product_id),
      quantity_requested: form.quantity_requested,
      work_order_id: form.work_order_id ? Number(form.work_order_id) : undefined,
      notes: form.notes || undefined,
      lines: lines.filter(l => l.component_name || l.component_id).map(l => ({
        component_name: l.component_name,
        component_sku: l.component_sku || undefined,
        component_id: l.component_id || undefined,
        quantity_required: l.quantity_required,
      })),
    });
  };

  // ── Approve / deny ────────────────────────────────────────────────────────
  const [approveModal, { open: openApprove, close: closeApprove }] = useDisclosure(false);
  const [selectedOrder, setSelectedOrder] = useState<ProductionOrder | null>(null);
  const [approvalForm, setApprovalForm] = useState({ decision: 'approved', quantity_approved: 0, approval_notes: '' });

  const approve = useMutation({
    mutationFn: ({ id, body }: { id: number; body: any }) => productionApi.approve(id, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['production-orders'] });
      closeApprove();
      notifications.show({ message: 'Decision recorded', color: 'green' });
    },
    onError: (e: any) => notifications.show({ message: e?.response?.data?.detail || 'Failed', color: 'red' }),
  });

  const submitApproval = () => {
    if (!selectedOrder) return;
    approve.mutate({
      id: selectedOrder.id,
      body: {
        decision: approvalForm.decision,
        quantity_approved: approvalForm.decision === 'partial_approved' ? approvalForm.quantity_approved : undefined,
        approval_notes: approvalForm.approval_notes || undefined,
      },
    });
  };

  // ── Execute ───────────────────────────────────────────────────────────────
  const [executeError, setExecuteError] = useState<{
    all_shortfalls: { component_id: number | null; component_name: string; needed: number; available: number; shortfall: number }[];
    adjustment_request_ids: number[];
  } | null>(null);
  const [execErrModal, { open: openExecErr, close: closeExecErr }] = useDisclosure(false);

  const execute = useMutation({
    mutationFn: (id: number) => productionApi.execute(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['production-orders'] });
      qc.invalidateQueries({ queryKey: ['stock-summary'] });
      notifications.show({ message: 'Production completed — stock updated', color: 'green' });
    },
    onError: (e: any) => {
      const detail = e?.response?.data?.detail;
      if (detail && typeof detail === 'object' && detail.code === 'insufficient_stock') {
        setExecuteError({
          all_shortfalls: detail.all_shortfalls ?? [{
            component_id: detail.component_id,
            component_name: detail.component_name,
            needed: detail.needed,
            available: detail.available,
            shortfall: detail.shortfall,
          }],
          adjustment_request_ids: detail.adjustment_request_ids ?? [],
        });
        openExecErr();
      } else {
        notifications.show({ message: typeof detail === 'string' ? detail : 'Failed to execute', color: 'red' });
      }
    },
  });

  // ── Delete ────────────────────────────────────────────────────────────────
  const deleteOrder = useMutation({
    mutationFn: productionApi.deleteOrder,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['production-orders'] }),
    onError: (e: any) => notifications.show({ message: e?.response?.data?.detail || 'Cannot delete', color: 'red' }),
  });

  const [poSearch, setPoSearch] = useState('');
  const [poPendingPage, setPoPendingPage] = useState(1);
  const [poActivePage, setPoActivePage] = useState(1);
  const [poDonePage, setPoDonePage] = useState(1);
  const PO_PAGE = 20;

  const poFiltered = useMemo(() => {
    const q = poSearch.toLowerCase();
    return orders.filter(o =>
      !q || o.order_number.toLowerCase().includes(q) ||
      (o.product_name || '').toLowerCase().includes(q) ||
      o.status.toLowerCase().includes(q) ||
      (o.requested_by_name || '').toLowerCase().includes(q)
    );
  }, [orders, poSearch]);

  const pending = poFiltered.filter(o => o.status === 'pending');
  const active = poFiltered.filter(o => ['approved', 'partial_approved', 'in_progress'].includes(o.status));
  const done = poFiltered.filter(o => ['completed', 'denied'].includes(o.status));

  const OrderTable = ({ rows }: { rows: ProductionOrder[] }) => (
    <Table striped highlightOnHover>
      <Table.Thead>
        <Table.Tr>
          <Table.Th>Order #</Table.Th>
          <Table.Th>Product</Table.Th>
          <Table.Th>Qty Req.</Table.Th>
          <Table.Th>Qty Appr.</Table.Th>
          <Table.Th>Produced</Table.Th>
          <Table.Th>Work Order</Table.Th>
          <Table.Th>Status</Table.Th>
          <Table.Th>Requested By</Table.Th>
          <Table.Th>Actions</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {rows.length === 0 ? (
          <Table.Tr><Table.Td colSpan={9}><Text ta="center" c="dimmed">No orders</Text></Table.Td></Table.Tr>
        ) : rows.map(o => (
          <Table.Tr key={o.id}>
            <Table.Td fw={600}>{o.order_number}</Table.Td>
            <Table.Td>{o.product_name} <Text span size="xs" c="dimmed">({o.product_sku})</Text></Table.Td>
            <Table.Td>{Number(o.quantity_requested)}</Table.Td>
            <Table.Td>{o.quantity_approved != null ? Number(o.quantity_approved) : '—'}</Table.Td>
            <Table.Td>{Number(o.quantity_produced)}</Table.Td>
            <Table.Td>{o.work_order_number || '—'}</Table.Td>
            <Table.Td><Badge color={STATUS_COLORS[o.status] || 'gray'}>{o.status}</Badge></Table.Td>
            <Table.Td>{o.requested_by_name || '—'}</Table.Td>
            <Table.Td>
              <Group gap="xs">
                {to && o.status === 'pending' && (
                  <Button size="xs" color="green" leftSection={<IconCheck size={12} />}
                    onClick={() => { setSelectedOrder(o); setApprovalForm({ decision: 'approved', quantity_approved: Number(o.quantity_requested), approval_notes: '' }); openApprove(); }}>
                    Review
                  </Button>
                )}
                {(to || prod) && (o.status === 'approved' || o.status === 'partial_approved') && (
                  <Button size="xs" color="blue" leftSection={<IconPlayerPlay size={12} />}
                    onClick={() => execute.mutate(o.id)} loading={execute.isPending}
                    disabled={o.lines.length === 0}
                    title={o.lines.length === 0 ? 'No components defined — cannot execute' : undefined}>
                    Execute
                  </Button>
                )}
                {(to || prod) && (o.status === 'pending' || o.status === 'denied') && (
                  <ActionIcon color="red" variant="subtle" onClick={() => deleteOrder.mutate(o.id)}>
                    <IconTrash size={16} />
                  </ActionIcon>
                )}
                <ActionIcon variant="subtle" color="gray" title="Print" onClick={() => printProductionOrder(o)}>
                  <IconPrinter size={15} />
                </ActionIcon>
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
        <Title order={2}>Production Orders</Title>
        {(to || prod) && (
          <Button leftSection={<IconPlus size={16} />} onClick={openCreate}>Request Production</Button>
        )}
      </Group>

      {to && pending.length > 0 && (
        <Alert icon={<IconAlertCircle size={16} />} color="yellow" mb="md">
          {pending.length} production order(s) awaiting your approval.
        </Alert>
      )}

      <TextInput
        placeholder="Search by order #, product, status, or requester…"
        leftSection={<IconSearch size={16} />}
        value={poSearch}
        onChange={e => { setPoSearch(e.target.value); setPoPendingPage(1); setPoActivePage(1); setPoDonePage(1); }}
        mb="md"
      />

      <Tabs defaultValue="pending">
        <Tabs.List mb="md">
          <Tabs.Tab value="pending">Pending <Badge ml="xs" color="yellow">{pending.length}</Badge></Tabs.Tab>
          <Tabs.Tab value="active">Approved / In Progress <Badge ml="xs" color="blue">{active.length}</Badge></Tabs.Tab>
          <Tabs.Tab value="done">Completed / Denied <Badge ml="xs" color="gray">{done.length}</Badge></Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="pending">
          <OrderTable rows={pending.slice((poPendingPage - 1) * PO_PAGE, poPendingPage * PO_PAGE)} />
          {Math.ceil(pending.length / PO_PAGE) > 1 && (
            <Group justify="center" mt="md">
              <Pagination value={poPendingPage} onChange={setPoPendingPage} total={Math.ceil(pending.length / PO_PAGE)} size="sm" />
            </Group>
          )}
        </Tabs.Panel>
        <Tabs.Panel value="active">
          <OrderTable rows={active.slice((poActivePage - 1) * PO_PAGE, poActivePage * PO_PAGE)} />
          {Math.ceil(active.length / PO_PAGE) > 1 && (
            <Group justify="center" mt="md">
              <Pagination value={poActivePage} onChange={setPoActivePage} total={Math.ceil(active.length / PO_PAGE)} size="sm" />
            </Group>
          )}
        </Tabs.Panel>
        <Tabs.Panel value="done">
          <OrderTable rows={done.slice((poDonePage - 1) * PO_PAGE, poDonePage * PO_PAGE)} />
          {Math.ceil(done.length / PO_PAGE) > 1 && (
            <Group justify="center" mt="md">
              <Pagination value={poDonePage} onChange={setPoDonePage} total={Math.ceil(done.length / PO_PAGE)} size="sm" />
            </Group>
          )}
        </Tabs.Panel>
      </Tabs>

      {/* ── Create Modal ── */}
      <Modal opened={createModal} onClose={closeCreate} title="Request Production Order" size="lg">
        <Stack>
          <Group grow>
            <TextInput label="Order Number" placeholder="Auto if blank" value={form.order_number}
              onChange={e => setForm(f => ({ ...f, order_number: e.target.value }))} />
            <Select
              label="Product to Produce"
              data={finishedProducts.map(p => ({ value: String(p.id), label: `${p.sku} — ${p.name}` }))}
              value={form.product_id}
              onChange={handleProductSelect}
              searchable required
            />
          </Group>
          {/* BOM version selector — shown only when the product has multiple active BOMs */}
          {form.product_id && (boms as BOM[]).filter(b => b.product_id === Number(form.product_id) && b.is_active).length > 1 && (
            <Select
              label="BOM Version"
              description="This product has multiple active BOM versions — select which one to use"
              data={(boms as BOM[])
                .filter(b => b.product_id === Number(form.product_id) && b.is_active)
                .map(b => ({ value: String(b.id), label: `v${b.version}${b.notes ? ` — ${b.notes}` : ''}` }))}
              value={selectedBomId || null}
              onChange={handleBomSelect}
              placeholder="Select BOM version..."
              required
            />
          )}
          <Group grow>
            <NumberInput label="Quantity Requested" value={form.quantity_requested} min={1} allowDecimal={false}
              onChange={v => setForm(f => ({ ...f, quantity_requested: Number(v) || 1 }))} />
            <Select
              label="Work Order (optional)"
              data={workOrders.filter(w => w.status !== 'completed' && w.status !== 'cancelled').map(w => ({ value: String(w.id), label: `${w.work_order_number}${w.project_name ? ` — ${w.project_name}` : ''}` }))}
              value={form.work_order_id}
              onChange={v => setForm(f => ({ ...f, work_order_id: v || '' }))}
              clearable
            />
          </Group>
          <Textarea label="Notes" value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />

          <Divider label="Components Required" />

          {/* Production role: read-only BOM preview — components are set by TO via BOMs */}
          {!to ? (
            lines.length === 0 ? (
              <Alert icon={<IconAlertCircle size={16} />} color={form.product_id ? 'orange' : 'gray'}>
                {form.product_id
                  ? 'No BOM defined for this product. Contact TO to configure the components first.'
                  : 'Select a product to see its required components from the BOM.'}
              </Alert>
            ) : (
              <Table withTableBorder striped>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>#</Table.Th>
                    <Table.Th>Component</Table.Th>
                    <Table.Th>SKU</Table.Th>
                    <Table.Th ta="right">Per Unit</Table.Th>
                    <Table.Th ta="right">Total × {form.quantity_requested}</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {lines.map((line, i) => (
                    <Table.Tr key={i}>
                      <Table.Td c="dimmed">{i + 1}</Table.Td>
                      <Table.Td>{line.component_name || `Component #${line.component_id}`}</Table.Td>
                      <Table.Td c="dimmed">{line.component_sku || '—'}</Table.Td>
                      <Table.Td ta="right" c="dimmed">{line.quantity_required}</Table.Td>
                      <Table.Td ta="right" fw={700} c="teal">
                        {+(line.quantity_required * form.quantity_requested).toFixed(3)}
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            )
          ) : (
            /* TO: fully editable component list */
            <>
              {lines.map((line, i) => (
                <Stack key={i} gap="xs" style={{ borderLeft: '3px solid var(--mantine-color-teal-4)', paddingLeft: 12 }}>
                  <Group align="flex-end" wrap="nowrap">
                    <Select
                      label={i === 0 ? 'Component' : undefined}
                      placeholder="Select component..."
                      data={componentOptions}
                      value={line.component_id ? String(line.component_id) : null}
                      onChange={v => selectComponent(i, v)}
                      searchable clearable
                      style={{ flex: 3 }}
                    />
                    <NumberInput
                      label={i === 0 ? 'Per Unit' : undefined}
                      value={line.quantity_required} min={1} allowDecimal={false}
                      onChange={v => setLines(prev => prev.map((l, idx) => idx === i ? { ...l, quantity_required: Number(v) || 1 } : l))}
                      style={{ flex: 1 }}
                    />
                    <Stack gap={2} style={{ flex: 1 }}>
                      {i === 0 && <Text size="xs" c="dimmed">Total</Text>}
                      <Text fw={700} c="teal" size="sm" pt={i === 0 ? 4 : 6}>
                        {+(line.quantity_required * form.quantity_requested).toFixed(3)}
                      </Text>
                    </Stack>
                    <ActionIcon color="red" variant="subtle" mb={4} onClick={() => removeLine(i)}>
                      <IconTrash size={16} />
                    </ActionIcon>
                  </Group>
                  {!line.component_id && (
                    <Group wrap="nowrap">
                      <TextInput
                        placeholder="Or type component name manually"
                        value={line.component_name}
                        onChange={e => setLines(prev => prev.map((l, idx) => idx === i ? { ...l, component_name: e.target.value } : l))}
                        style={{ flex: 3 }} size="xs"
                      />
                      <TextInput
                        placeholder="SKU (optional)"
                        value={line.component_sku}
                        onChange={e => setLines(prev => prev.map((l, idx) => idx === i ? { ...l, component_sku: e.target.value } : l))}
                        style={{ flex: 2 }} size="xs"
                      />
                    </Group>
                  )}
                </Stack>
              ))}
              <Button variant="light" leftSection={<IconPlus size={14} />} onClick={addLine}>Add Component</Button>
            </>
          )}
          <Button
            onClick={submitCreate}
            loading={createOrder.isPending}
            disabled={
              !form.product_id ||
              (!to && lines.length === 0) ||
              !!(form.product_id && (boms as BOM[]).filter(b => b.product_id === Number(form.product_id) && b.is_active).length > 1 && !selectedBomId)
            }
            title={
              !to && lines.length === 0 && form.product_id ? 'No BOM defined — ask TO to configure components first' :
              (boms as BOM[]).filter(b => b.product_id === Number(form.product_id) && b.is_active).length > 1 && !selectedBomId ? 'Select a BOM version first' :
              undefined
            }
          >
            Submit Request
          </Button>
        </Stack>
      </Modal>

      {/* ── Execute Error Modal ── */}
      <Modal opened={execErrModal} onClose={() => { closeExecErr(); setExecuteError(null); }} title="Insufficient Component Stock" size="lg">
        {executeError && (
          <Stack>
            <Alert icon={<IconAlertCircle size={16} />} color="red">
              <Text fw={600} mb="xs">Cannot execute — {executeError.all_shortfalls.length} component(s) have insufficient stock</Text>
            </Alert>

            <Table withTableBorder striped>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Component</Table.Th>
                  <Table.Th ta="right">Required</Table.Th>
                  <Table.Th ta="right">Available</Table.Th>
                  <Table.Th ta="right" c="red">Shortfall</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {executeError.all_shortfalls.map((sf, i) => (
                  <Table.Tr key={i}>
                    <Table.Td>{sf.component_name}</Table.Td>
                    <Table.Td ta="right">{sf.needed.toFixed(3)}</Table.Td>
                    <Table.Td ta="right">{sf.available.toFixed(3)}</Table.Td>
                    <Table.Td ta="right" fw={700} c="red">{sf.shortfall.toFixed(3)}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>

            {executeError.adjustment_request_ids.length > 0 ? (
              <Alert icon={<IconAlertCircle size={16} />} color="blue">
                <Text size="sm">
                  Stock replenishment requests have been automatically raised (IDs: {executeError.adjustment_request_ids.join(', ')}).
                  An Inventory Manager or TO must approve them before you can retry execution.
                </Text>
              </Alert>
            ) : (
              <Text size="sm" c="dimmed">
                Contact your Inventory Management team to restock the components above before retrying.
              </Text>
            )}

            <Button variant="subtle" onClick={() => { closeExecErr(); setExecuteError(null); }}>
              Close
            </Button>
          </Stack>
        )}
      </Modal>

      {/* ── Approve Modal ── */}
      <Modal opened={approveModal} onClose={closeApprove} title={`Review: ${selectedOrder?.order_number}`}>
        {selectedOrder && (
          <Stack>
            <Paper withBorder p="sm">
              <Text><b>Product:</b> {selectedOrder.product_name} ({selectedOrder.product_sku})</Text>
              <Text><b>Quantity Requested:</b> {Number(selectedOrder.quantity_requested)}</Text>
              {selectedOrder.notes && <Text size="sm" c="dimmed">{selectedOrder.notes}</Text>}
            </Paper>

            {selectedOrder.lines.length > 0 && (
              <>
                <Text fw={600}>
                  Components — {Number(selectedOrder.quantity_requested)} unit{Number(selectedOrder.quantity_requested) !== 1 ? 's' : ''} to produce:
                </Text>
                <Table withTableBorder striped>
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>Component</Table.Th>
                      <Table.Th>SKU</Table.Th>
                      <Table.Th ta="right">Per Unit</Table.Th>
                      <Table.Th ta="right">Total Required</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {selectedOrder.lines.map(l => (
                      <Table.Tr key={l.id}>
                        <Table.Td>{l.component_name}</Table.Td>
                        <Table.Td c="dimmed">{l.component_sku || '—'}</Table.Td>
                        <Table.Td ta="right" c="dimmed">{Number(l.quantity_required)}</Table.Td>
                        <Table.Td ta="right" fw={700} c="teal">
                          {+(Number(l.quantity_required) * Number(selectedOrder.quantity_requested)).toFixed(3)}
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </>
            )}

            <Divider label="Decision" />
            <Select
              label="Decision"
              data={[
                { value: 'approved', label: 'Approve Full Quantity' },
                { value: 'partial_approved', label: 'Approve Partial Quantity' },
                { value: 'denied', label: 'Deny' },
              ]}
              value={approvalForm.decision}
              onChange={v => setApprovalForm(f => ({ ...f, decision: v || 'approved' }))}
            />
            {approvalForm.decision === 'partial_approved' && (
              <NumberInput
                label={`Quantity to Approve (max ${Number(selectedOrder.quantity_requested)})`}
                value={approvalForm.quantity_approved}
                min={1} max={Number(selectedOrder.quantity_requested)} allowDecimal={false}
                onChange={v => setApprovalForm(f => ({ ...f, quantity_approved: Number(v) || 1 }))}
              />
            )}
            <Textarea label="Notes (optional)" value={approvalForm.approval_notes}
              onChange={e => setApprovalForm(f => ({ ...f, approval_notes: e.target.value }))} />
            <Group>
              <Button
                color={approvalForm.decision === 'denied' ? 'red' : 'green'}
                onClick={submitApproval}
                loading={approve.isPending}
                fullWidth
              >
                {approvalForm.decision === 'denied' ? 'Deny Order' :
                  approvalForm.decision === 'partial_approved' ? `Approve ${approvalForm.quantity_approved} units` :
                  'Approve Full Order'}
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>
    </div>
  );
}
