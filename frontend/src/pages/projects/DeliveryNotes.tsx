// frontend/src/pages/projects/DeliveryNotes.tsx
import { useState } from 'react';
import {
  Title, Button, Table, Badge, Group, Modal, Stack, TextInput,
  Textarea, Select, ActionIcon, Text, Divider, NumberInput, Paper, SegmentedControl, MultiSelect,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { modals } from '@mantine/modals';
import { IconPlus, IconTrash, IconEye, IconPrinter, IconSearch } from '@tabler/icons-react';
import { deliveryApi, projectsApi, inventoryApi, DeliveryNote } from '../../api/endpoints';
import { useAuthStore, isTO, isInventory } from '../../store/authStore';
import { printHeader, printFooter } from '../../utils/brand';

const STATUS_COLOR: Record<string, string> = {
  draft: 'gray', issued: 'blue', delivered: 'green', cancelled: 'red',
};

function genNoteNumber() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `DN-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${Math.floor(Math.random() * 9000) + 1000}`;
}

const DN_STYLES = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 12px; color: #111; background: #fff; padding: 32px; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 20px; }
  .meta-box { border: 1px solid #ddd; padding: 10px 14px; border-radius: 4px; }
  .meta-label { font-size: 10px; text-transform: uppercase; color: #888; letter-spacing: 0.5px; margin-bottom: 6px; }
  .meta-value { font-size: 13px; font-weight: 600; }
  .meta-sub { font-size: 11px; color: #666; margin-top: 2px; }
  .badge { display: inline-block; padding: 2px 8px; border-radius: 10px; font-size: 11px; font-weight: 600; text-transform: uppercase; }
  .badge-gray { background: #eee; color: #555; }
  .badge-blue { background: #dbeafe; color: #1d4ed8; }
  .badge-green { background: #dcfce7; color: #15803d; }
  .badge-red { background: #fee2e2; color: #b91c1c; }
  .section-title { font-size: 11px; text-transform: uppercase; color: #888; letter-spacing: 0.5px; font-weight: 600; margin: 20px 0 8px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
  th { background: #f4f4f4; text-align: left; padding: 7px 10px; font-size: 11px; text-transform: uppercase; color: #555; letter-spacing: 0.4px; border-bottom: 1px solid #ddd; }
  td { padding: 7px 10px; border-bottom: 1px solid #eee; font-size: 12px; vertical-align: top; }
  tr:last-child td { border-bottom: none; }
  .fw-bold { font-weight: 700; }
  .notes-box { background: #fafafa; border: 1px solid #e5e5e5; border-radius: 4px; padding: 10px 14px; font-size: 12px; color: #444; margin-bottom: 20px; }
  .signatures { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 24px; margin-top: 40px; }
  .sig-line { border-top: 1px solid #888; padding-top: 6px; font-size: 11px; color: #555; }
  @media print { body { padding: 16px; } @page { margin: 15mm; size: A4; } }
`;

function printDeliveryNote(note: DeliveryNote) {
  const statusMap: Record<string, string> = { draft: 'gray', issued: 'blue', delivered: 'green', cancelled: 'red' };
  const statusBadge = `<span class="badge badge-${statusMap[note.status] ?? 'gray'}">${note.status}</span>`;
  const dateStr = note.delivery_date
    ? new Date(note.delivery_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
    : new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

  const rows = note.lines.map((l, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${l.product_sku || '—'}</td>
      <td class="fw-bold">${l.product_name}</td>
      <td style="text-align:right">${l.quantity}</td>
      <td>${l.unit_of_measure}</td>
    </tr>`).join('');

  const html = `
    ${printHeader('Delivery Note', note.note_number, 'Date: ' + dateStr, statusBadge)}
    <div class="meta">
      ${note.client_name ? `
      <div class="meta-box">
        <div class="meta-label">Client</div>
        <div class="meta-value">${note.client_name}</div>
      </div>` : ''}
      ${note.work_order_number ? `
      <div class="meta-box">
        <div class="meta-label">Work Order</div>
        <div class="meta-value">${note.work_order_number}</div>
      </div>` : ''}
      ${note.shipping_address ? `
      <div class="meta-box" style="grid-column: span 2">
        <div class="meta-label">Ship To</div>
        <div class="meta-value">${note.shipping_address}</div>
      </div>` : ''}
      ${note.recipient_name ? `
      <div class="meta-box">
        <div class="meta-label">Recipient</div>
        <div class="meta-value">${note.recipient_name}</div>
      </div>` : ''}
    </div>
    ${note.notes ? `<div class="notes-box"><strong>Notes:</strong> ${note.notes}</div>` : ''}
    <div class="section-title">Items</div>
    <table>
      <thead>
        <tr><th>#</th><th>SKU</th><th>Description</th><th style="text-align:right">Qty</th><th>Unit</th></tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="signatures">
      <div class="sig-line">Prepared By (TO)</div>
      <div class="sig-line">Received By</div>
      <div class="sig-line">Authorized By</div>
    </div>
    ${printFooter()}`;

  const win = window.open('', '_blank', 'width=900,height=700');
  if (!win) return;
  win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Delivery Note — ${note.note_number}</title><style>${DN_STYLES}</style></head><body>${html}</body></html>`);
  win.document.close();
  win.onload = () => { win.focus(); win.print(); };
}

export default function DeliveryNotes() {
  const { user } = useAuthStore();
  const to = isTO(user);
  const inv = isInventory(user);
  const canManage = to || inv;
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [filterClientIds, setFilterClientIds] = useState<string[]>([]);
  const [filterInvoiced, setFilterInvoiced] = useState('all');
  const [detail, setDetail] = useState<DeliveryNote | null>(null);
  const [createModal, { open: openCreate, close: closeCreate }] = useDisclosure(false);

  const { data: notes = [] } = useQuery({
    queryKey: ['delivery-notes'],
    queryFn: deliveryApi.getAll,
  });

  const { data: workOrders = [] } = useQuery({
    queryKey: ['work-orders'],
    queryFn: projectsApi.getWorkOrders,
  });

  const { data: clients = [] } = useQuery({
    queryKey: ['clients'],
    queryFn: projectsApi.getClients,
  });

  const { data: projects = [] } = useQuery({
    queryKey: ['projects'],
    queryFn: projectsApi.getProjects,
  });

  const { data: products = [] } = useQuery({
    queryKey: ['products'],
    queryFn: () => inventoryApi.getProducts(),
  });

  const productOptions = (products as any[]).map(p => ({ value: String(p.id), label: `${p.sku} — ${p.name}` }));
  const productMap = Object.fromEntries((products as any[]).map(p => [String(p.id), p]));

  // Guided WO selection state
  const [selectedProjectId, setSelectedProjectId] = useState('');

  // Form state
  const [form, setForm] = useState({
    note_number: genNoteNumber(),
    client_id: '',
    work_order_id: '',
    delivery_date: '',
    recipient_name: '',
    shipping_address: '',
    notes: '',
  });

  // Cascading filter helpers (must come after form state)
  const filteredProjects = (projects as any[]).filter(p =>
    !form.client_id || String(p.client_id) === form.client_id
  );
  const filteredWOs = (workOrders as any[]).filter(w =>
    w.status === 'in_progress' &&
    (!selectedProjectId || String(w.project_id) === selectedProjectId)
  );
  const [lines, setLines] = useState<{ product_id: string; product_name: string; product_sku: string; quantity: number; unit_of_measure: string }[]>([
    { product_id: '', product_name: '', product_sku: '', quantity: 1, unit_of_measure: 'EA' },
  ]);

  // Remaining qty per product_id for the selected WO
  const selectedWO = form.work_order_id
    ? (workOrders as any[]).find(w => String(w.id) === form.work_order_id)
    : null;
  const woRemainingMap: Record<number, number> = {};
  if (selectedWO?.lines) {
    for (const l of selectedWO.lines) {
      woRemainingMap[l.product_id] = Math.max(0, Number(l.quantity_requested) - Number(l.quantity_delivered ?? 0));
    }
  }

  const addLine = () => setLines(prev => [...prev, { product_id: '', product_name: '', product_sku: '', quantity: 1, unit_of_measure: 'EA' }]);
  const removeLine = (i: number) => setLines(prev => prev.filter((_, idx) => idx !== i));

  const resetForm = () => {
    setForm({ note_number: genNoteNumber(), client_id: '', work_order_id: '', delivery_date: '', recipient_name: '', shipping_address: '', notes: '' });
    setSelectedProjectId('');
    setLines([{ product_id: '', product_name: '', product_sku: '', quantity: 1, unit_of_measure: 'EA' }]);
  };

  const createMutation = useMutation({
    mutationFn: deliveryApi.create,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['delivery-notes'] });
      closeCreate();
      resetForm();
      notifications.show({ message: 'Delivery note created', color: 'green' });
    },
    onError: (e: any) => notifications.show({ message: e?.response?.data?.detail || 'Failed', color: 'red' }),
  });

  const deleteMutation = useMutation({
    mutationFn: deliveryApi.delete,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['delivery-notes'] }),
    onError: (e: any) => notifications.show({ message: e?.response?.data?.detail || 'Cannot delete', color: 'red' }),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: string }) => deliveryApi.updateStatus(id, status),
    onSuccess: (updated) => {
      qc.invalidateQueries({ queryKey: ['delivery-notes'] });
      qc.invalidateQueries({ queryKey: ['projects'] });
      qc.invalidateQueries({ queryKey: ['work-orders'] });
      setDetail(updated);
    },
    onError: (e: any) => notifications.show({ message: e?.response?.data?.detail || 'Failed', color: 'red' }),
  });

  const DN_NEXT: Record<string, { label: string; status: string; color: string }[]> = {
    draft: [{ label: 'Issue', status: 'issued', color: 'blue' }, { label: 'Cancel', status: 'cancelled', color: 'red' }],
    issued: [{ label: 'Mark Delivered', status: 'delivered', color: 'green' }, { label: 'Cancel', status: 'cancelled', color: 'red' }],
    delivered: [],
    cancelled: [],
  };

  const handleCreate = () => {
    const validLines = lines.filter(l => l.product_name.trim());
    if (validLines.length === 0) return;
    createMutation.mutate({
      note_number: form.note_number,
      client_id: form.client_id ? Number(form.client_id) : undefined,
      work_order_id: form.work_order_id ? Number(form.work_order_id) : undefined,
      delivery_date: form.delivery_date || undefined,
      recipient_name: form.recipient_name || undefined,
      shipping_address: form.shipping_address || undefined,
      notes: form.notes || undefined,
      lines: validLines.map(l => ({
        product_id: l.product_id ? Number(l.product_id) : undefined,
        product_name: l.product_name,
        product_sku: l.product_sku || undefined,
        quantity: l.quantity,
        unit_of_measure: l.unit_of_measure,
      })),
    });
  };

  const filtered = (notes as DeliveryNote[]).filter(n => {
    const q = search.toLowerCase();
    if (q && !n.note_number.toLowerCase().includes(q) && !(n.client_name || '').toLowerCase().includes(q)) return false;
    if (filterClientIds.length > 0 && !filterClientIds.includes(String(n.client_id))) return false;
    if (filterInvoiced === 'invoiced' && !n.invoice_id) return false;
    if (filterInvoiced === 'uninvoiced' && n.invoice_id) return false;
    return true;
  });

  return (
    <div>
      <Group justify="space-between" mb="lg">
        <Title order={2}>Delivery Notes</Title>
        {canManage && (
          <Button leftSection={<IconPlus size={16} />} onClick={() => { resetForm(); openCreate(); }}>
            New Delivery Note
          </Button>
        )}
      </Group>

      <Group mb="md" align="flex-end" wrap="wrap">
        <TextInput
          placeholder="Search by note # or client…"
          leftSection={<IconSearch size={16} />}
          value={search}
          onChange={e => setSearch(e.target.value)}
          w={260}
        />
        <MultiSelect
          placeholder="All clients"
          data={(clients as any[]).map(c => ({ value: String(c.id), label: c.name }))}
          value={filterClientIds}
          onChange={setFilterClientIds}
          clearable searchable
          w={260}
        />
        <SegmentedControl
          value={filterInvoiced}
          onChange={setFilterInvoiced}
          data={[
            { label: 'All', value: 'all' },
            { label: 'Invoiced', value: 'invoiced' },
            { label: 'Uninvoiced', value: 'uninvoiced' },
          ]}
        />
      </Group>

      <Table striped highlightOnHover>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Note #</Table.Th>
            <Table.Th>Client</Table.Th>
            <Table.Th>Work Order</Table.Th>
            <Table.Th>Delivery Date</Table.Th>
            <Table.Th>Status</Table.Th>
            <Table.Th>Items</Table.Th>
            <Table.Th>Actions</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {filtered.length === 0 ? (
            <Table.Tr><Table.Td colSpan={7}><Text ta="center" c="dimmed" py="md">No delivery notes yet</Text></Table.Td></Table.Tr>
          ) : filtered.map(n => (
            <Table.Tr key={n.id}>
              <Table.Td fw={600}>{n.note_number}</Table.Td>
              <Table.Td>{n.client_name || '—'}</Table.Td>
              <Table.Td>{n.work_order_number || '—'}</Table.Td>
              <Table.Td>{n.delivery_date || '—'}</Table.Td>
              <Table.Td><Badge color={STATUS_COLOR[n.status] || 'gray'} variant="light">{n.status}</Badge></Table.Td>
              <Table.Td>{n.lines.length}</Table.Td>
              <Table.Td>
                <Group gap="xs">
                  <ActionIcon variant="subtle" onClick={() => setDetail(n)}><IconEye size={16} /></ActionIcon>
                  <ActionIcon variant="light" color="gray" onClick={() => printDeliveryNote(n)}><IconPrinter size={15} /></ActionIcon>
                  {canManage && (
                    <ActionIcon color="red" variant="subtle" onClick={() => modals.openConfirmModal({
                      title: 'Delete delivery note',
                      children: `Delete note "${n.note_number}"?`,
                      labels: { confirm: 'Delete', cancel: 'Cancel' },
                      confirmProps: { color: 'red' },
                      onConfirm: () => deleteMutation.mutate(n.id),
                    })}>
                      <IconTrash size={16} />
                    </ActionIcon>
                  )}
                </Group>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>

      {/* ── Detail Modal ── */}
      <Modal opened={!!detail} onClose={() => setDetail(null)} title={`Delivery Note — ${detail?.note_number}`} size="lg">
        {detail && (
          <Stack>
            <Group justify="space-between">
              <div>
                <Text size="sm"><b>Client:</b> {detail.client_name || '—'}</Text>
                {detail.work_order_number && <Text size="sm"><b>Work Order:</b> {detail.work_order_number}</Text>}
                {detail.delivery_date && <Text size="sm"><b>Date:</b> {detail.delivery_date}</Text>}
                {detail.recipient_name && <Text size="sm"><b>Recipient:</b> {detail.recipient_name}</Text>}
                {detail.shipping_address && <Text size="sm"><b>Address:</b> {detail.shipping_address}</Text>}
              </div>
              <Group gap="xs">
                <Badge color={STATUS_COLOR[detail.status] || 'gray'}>{detail.status}</Badge>
                {canManage && (DN_NEXT[detail.status] || []).map(t => (
                  <Button
                    key={t.status}
                    size="xs"
                    color={t.color}
                    variant="light"
                    loading={statusMutation.isPending}
                    onClick={() => statusMutation.mutate({ id: detail.id, status: t.status })}
                  >
                    {t.label}
                  </Button>
                ))}
                <ActionIcon variant="light" color="gray" onClick={() => printDeliveryNote(detail)}>
                  <IconPrinter size={15} />
                </ActionIcon>
              </Group>
            </Group>
            {detail.notes && <Text size="sm" c="dimmed">{detail.notes}</Text>}
            <Divider label="Items" />
            <Table striped withTableBorder>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>SKU</Table.Th>
                  <Table.Th>Product</Table.Th>
                  <Table.Th>Qty</Table.Th>
                  <Table.Th>Unit</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {detail.lines.map(l => (
                  <Table.Tr key={l.id}>
                    <Table.Td ff="monospace">{l.product_sku || '—'}</Table.Td>
                    <Table.Td>{l.product_name}</Table.Td>
                    <Table.Td fw={600}>{l.quantity}</Table.Td>
                    <Table.Td c="dimmed">{l.unit_of_measure}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Stack>
        )}
      </Modal>

      {/* ── Create Modal ── */}
      <Modal opened={createModal} onClose={closeCreate} title="New Delivery Note" size="xl">
        <Stack>
          <Group grow>
            <TextInput label="Note Number" value={form.note_number} onChange={e => setForm(f => ({ ...f, note_number: e.target.value }))} />
            <TextInput label="Delivery Date" placeholder="YYYY-MM-DD" value={form.delivery_date} onChange={e => setForm(f => ({ ...f, delivery_date: e.target.value }))} />
          </Group>
          {/* Step 1: Client */}
          <Select
            label="1. Client"
            placeholder="Select client…"
            data={(clients as any[]).map(c => ({ value: String(c.id), label: c.name }))}
            value={form.client_id}
            onChange={v => {
              setForm(f => ({ ...f, client_id: v || '', work_order_id: '' }));
              setSelectedProjectId('');
              setLines([{ product_id: '', product_name: '', product_sku: '', quantity: 1, unit_of_measure: 'EA' }]);
            }}
            searchable clearable
          />
          {/* Step 2: Project */}
          <Select
            label="2. Project"
            placeholder="Select project…"
            disabled={!form.client_id}
            data={filteredProjects.map((p: any) => ({ value: String(p.id), label: `${p.project_number} — ${p.name}` }))}
            value={selectedProjectId}
            onChange={v => {
              setSelectedProjectId(v || '');
              setForm(f => ({ ...f, work_order_id: '' }));
              setLines([{ product_id: '', product_name: '', product_sku: '', quantity: 1, unit_of_measure: 'EA' }]);
            }}
            searchable clearable
          />
          {/* Step 3: Work Order (in-progress only) */}
          <Select
            label="3. Work Order (in progress)"
            placeholder={!selectedProjectId ? 'Select a project first…' : filteredWOs.length === 0 ? 'No in-progress work orders' : 'Select work order…'}
            disabled={!selectedProjectId}
            data={filteredWOs.map((w: any) => ({ value: String(w.id), label: w.work_order_number }))}
            value={form.work_order_id}
            onChange={v => {
              setForm(f => ({ ...f, work_order_id: v || '' }));
              const wo = v ? (workOrders as any[]).find(w => String(w.id) === v) : null;
              if (wo?.lines?.length) {
                setLines(wo.lines
                  .filter((l: any) => Number(l.quantity_requested) - Number(l.quantity_delivered ?? 0) > 0)
                  .map((l: any) => ({
                    product_id: String(l.product_id),
                    product_name: l.product_name || '',
                    product_sku: l.product_sku || '',
                    quantity: Math.max(1, Number(l.quantity_requested) - Number(l.quantity_delivered ?? 0)),
                    unit_of_measure: productMap[String(l.product_id)]?.unit_of_measure || 'EA',
                  }))
                );
              }
            }}
            searchable clearable
          />
          <Group grow>
            <TextInput label="Recipient Name" value={form.recipient_name} onChange={e => setForm(f => ({ ...f, recipient_name: e.target.value }))} />
            <TextInput label="Shipping Address" value={form.shipping_address} onChange={e => setForm(f => ({ ...f, shipping_address: e.target.value }))} />
          </Group>
          <Textarea label="Notes" value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} autosize minRows={2} />

          <Divider label="Items" labelPosition="center" />

          {lines.map((line, i) => (
            <Paper key={i} withBorder p="xs">
              <Group align="flex-end" wrap="nowrap">
                <Select
                  label={i === 0 ? 'Product (optional)' : undefined}
                  placeholder="Pick from catalog…"
                  data={productOptions}
                  value={line.product_id || null}
                  onChange={v => {
                    const prod = v ? productMap[v] : null;
                    setLines(prev => prev.map((l, idx) => idx !== i ? l : {
                      ...l,
                      product_id: v || '',
                      product_name: prod ? prod.name : l.product_name,
                      product_sku: prod ? prod.sku : l.product_sku,
                      unit_of_measure: prod ? prod.unit_of_measure : l.unit_of_measure,
                    }));
                  }}
                  searchable clearable
                  style={{ flex: 2 }}
                />
                <TextInput
                  label={i === 0 ? 'Description' : undefined}
                  placeholder="Item description"
                  value={line.product_name}
                  onChange={e => setLines(prev => prev.map((l, idx) => idx !== i ? l : { ...l, product_name: e.target.value }))}
                  style={{ flex: 2 }}
                />
                <NumberInput
                  label={i === 0 ? 'Qty' : undefined}
                  value={line.quantity}
                  min={1}
                  max={line.product_id && woRemainingMap[Number(line.product_id)] != null
                    ? woRemainingMap[Number(line.product_id)]
                    : undefined}
                  description={line.product_id && woRemainingMap[Number(line.product_id)] != null
                    ? `Max: ${woRemainingMap[Number(line.product_id)]}`
                    : undefined}
                  error={line.product_id && woRemainingMap[Number(line.product_id)] != null && line.quantity > woRemainingMap[Number(line.product_id)]
                    ? `Exceeds remaining (${woRemainingMap[Number(line.product_id)]})`
                    : undefined}
                  onChange={v => setLines(prev => prev.map((l, idx) => idx !== i ? l : { ...l, quantity: Number(v) || 1 }))}
                  style={{ flex: 1 }}
                />
                <TextInput
                  label={i === 0 ? 'Unit' : undefined}
                  value={line.unit_of_measure}
                  onChange={e => setLines(prev => prev.map((l, idx) => idx !== i ? l : { ...l, unit_of_measure: e.target.value }))}
                  style={{ flex: 1 }}
                />
                <ActionIcon color="red" variant="subtle" mb={4} onClick={() => removeLine(i)}>
                  <IconTrash size={16} />
                </ActionIcon>
              </Group>
            </Paper>
          ))}

          <Button variant="light" leftSection={<IconPlus size={14} />} onClick={addLine}>
            Add Item
          </Button>

          <Button
            loading={createMutation.isPending}
            onClick={handleCreate}
            disabled={
              lines.every(l => !l.product_name.trim()) ||
              lines.some(l => l.product_id && woRemainingMap[Number(l.product_id)] != null && l.quantity > woRemainingMap[Number(l.product_id)])
            }
          >
            Create Delivery Note
          </Button>
        </Stack>
      </Modal>
    </div>
  );
}
