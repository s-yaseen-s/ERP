// frontend/src/pages/billing/Invoices.tsx
import { useState } from 'react';
import {
  Title, Button, Table, Badge, Group, Modal, TextInput, Textarea, Select,
  NumberInput, ActionIcon, Text, Stack, Divider, Paper, Grid, Tabs, Checkbox,
  Alert, SegmentedControl,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { IconPlus, IconTrash, IconPrinter, IconFileInvoice, IconCheck, IconAlertCircle, IconSend, IconX } from '@tabler/icons-react';
import { modals } from '@mantine/modals';
import { projectsApi, salesApi, deliveryApi, InvoiceResponse, SalesOrder, DeliveryNote, multiWOApi, invoiceReviewApi, exchangeRateApi } from '../../api/endpoints';
import { useAuthStore, isTO, isAccountant } from '../../store/authStore';

const STATUS_COLORS: Record<string, string> = {
  draft: 'gray', sent: 'blue', paid: 'green', cancelled: 'red',
  pending_review: 'orange', approved: 'teal', rejected: 'red',
};

// ── Print template ────────────────────────────────────────────────────────────
function invoiceHTML(inv: InvoiceResponse): string {
  const blue = '#0033A0';
  const red  = '#CC2222';
  const lines = inv.lines.map(l => `
    <tr>
      <td style="padding:7px 10px;border-bottom:1px solid #e5e7eb">${l.description}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #e5e7eb;text-align:right">${Number(l.quantity).toFixed(2)}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #e5e7eb;text-align:right">$${Number(l.unit_price).toFixed(2)}</td>
      <td style="padding:7px 10px;border-bottom:1px solid #e5e7eb;text-align:right;font-weight:700">$${Number(l.line_total).toFixed(2)}</td>
    </tr>`).join('');
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Invoice ${inv.invoice_number}</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:'Segoe UI',Arial,sans-serif;color:#111;font-size:13px;padding:40px;max-width:820px;margin:0 auto}
  .info-grid{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-bottom:28px}
  table{width:100%;border-collapse:collapse;margin-bottom:16px}
  thead tr{background:${blue};color:white}
  thead th{padding:10px 8px;text-align:left;font-weight:600;font-size:12px}
  .totals{margin-left:auto;width:300px}
  .total-row td{background:${blue};color:white;font-weight:700;padding:8px 10px}
  @media print{button{display:none}@page{margin:15mm;size:A4}}
</style></head>
<body>
<div style="display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid ${red};padding-bottom:14px;margin-bottom:24px">
  <div>
    <img src="/logo.png" alt="Logo" height="64" onerror="this.style.display='none'">
  </div>
  <div style="text-align:right">
    <div style="font-size:30px;font-weight:900;color:${blue}">INVOICE</div>
    <div style="font-size:16px;font-weight:700">${inv.invoice_number}</div>
  </div>
</div>
<div class="info-grid">
  <div>
    <h3 style="font-size:10px;text-transform:uppercase;color:#9ca3af;margin-bottom:6px">Bill To</h3>
    ${inv.client_name ? `<p style="font-weight:700;font-size:14px">${inv.client_name}</p>` : '<p>—</p>'}
    ${inv.client_email ? `<p>${inv.client_email}</p>` : ''}
    ${inv.client_address ? `<p>${inv.client_address}</p>` : ''}
  </div>
  <div style="text-align:right">
    <h3 style="font-size:10px;text-transform:uppercase;color:#9ca3af;margin-bottom:6px">Details</h3>
    <p><b>Issue Date:</b> ${inv.issue_date || '—'}</p>
    <p><b>Due Date:</b> ${inv.due_date || '—'}</p>
    ${inv.payment_terms ? `<p><b>Terms:</b> ${inv.payment_terms}</p>` : ''}
    ${inv.work_order_number ? `<p><b>Work Order:</b> ${inv.work_order_number}</p>` : ''}
  </div>
</div>
<table>
  <thead><tr>
    <th style="width:50%">Description</th>
    <th style="text-align:right">Qty</th>
    <th style="text-align:right">Unit Price</th>
    <th style="text-align:right">Total</th>
  </tr></thead>
  <tbody>${lines}</tbody>
</table>
<div class="totals">
  <table>
    <tr class="total-row"><td>TOTAL DUE</td><td style="text-align:right">$${Number(inv.total_amount).toFixed(2)}</td></tr>
  </table>
</div>
${inv.notes ? `<div style="margin-top:24px;padding:12px;background:#f9fafb;border-left:3px solid ${red};font-size:12px">${inv.notes}</div>` : ''}
<div style="margin-top:48px;display:grid;grid-template-columns:1fr 1fr;gap:40px">
  <div style="border-top:1px solid #888;padding-top:6px;font-size:11px;color:#555">Authorized Signature</div>
  <div style="border-top:1px solid #888;padding-top:6px;font-size:11px;color:#555">Client Acknowledgement</div>
</div>
<div style="margin-top:24px;border-top:1px solid #ddd;padding-top:10px;font-size:10px;color:#aaa;text-align:center">
  Printed ${new Date().toLocaleString()}
</div>
</body></html>`;
}

function printInvoice(inv: InvoiceResponse) {
  const win = window.open('', '_blank', 'width=900,height=700');
  if (!win) { notifications.show({ message: 'Allow pop-ups to print invoices', color: 'yellow' }); return; }
  win.document.write(invoiceHTML(inv));
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 400);
}

// ── Main component ────────────────────────────────────────────────────────────
export default function Invoices() {
  const qc = useQueryClient();
  const { user } = useAuthStore();
  const to = isTO(user);
  const acct = isAccountant(user);

  const { data: invoices = [] } = useQuery({ queryKey: ['invoices'], queryFn: projectsApi.getInvoices });
  const { data: clients = [] } = useQuery({ queryKey: ['clients'], queryFn: projectsApi.getClients });
  const { data: workOrders = [] } = useQuery({ queryKey: ['work-orders'], queryFn: projectsApi.getWorkOrders });
  const { data: projects = [] } = useQuery({ queryKey: ['projects'], queryFn: projectsApi.getProjects });
  const { data: salesOrders = [] } = useQuery({ queryKey: ['sales-orders'], queryFn: () => salesApi.getOrders(0, 500) });
  const { data: deliveryNotes = [] } = useQuery({ queryKey: ['delivery-notes'], queryFn: deliveryApi.getAll });
  const { data: exchangeRate } = useQuery({ queryKey: ['exchange-rate'], queryFn: exchangeRateApi.get, retry: false });

  const [createModal, { open: openCreate, close: closeCreate }] = useDisclosure(false);
  const [selectedInv, setSelectedInv] = useState<InvoiceResponse | null>(null);

  // Form state
  const [form, setForm] = useState({
    invoice_number: '', work_order_id: '', client_id: '', sales_order_id: '',
    issue_date: new Date().toISOString().slice(0, 10), due_date: '',
    tax_rate: 0, discount_amount: 0, notes: '', payment_terms: 'Net 30',
  });
  const [lines, setLines] = useState<{ description: string; quantity: number; unit_price: number }[]>([
    { description: '', quantity: 1, unit_price: 0 },
  ]);

  // Feature 3: Multi-WO selection
  const [selectedWOIds, setSelectedWOIds] = useState<number[]>([]);
  const [aggregating, setAggregating] = useState(false);

  // Guided invoice basis
  const [invoiceBasis, setInvoiceBasis] = useState<'delivery_note' | 'sales_order' | 'work_order' | 'manual'>('delivery_note');
  const [dnClientId, setDnClientId] = useState('');
  const [dnProjectId, setDnProjectId] = useState('');
  const [dnWOId, setDnWOId] = useState('');
  const [selectedDNIds, setSelectedDNIds] = useState<number[]>([]);

  // Derived lists for DN guided flow
  const dnProjects = projects.filter(p => !dnClientId || String(p.client_id) === dnClientId);
  const dnWOs = workOrders.filter(w => !dnProjectId || String(w.project_id) === dnProjectId);
  const dnAvailable = (deliveryNotes as DeliveryNote[]).filter(
    dn => dn.status === 'delivered' && !dn.invoice_id && (!dnWOId || String(dn.work_order_id) === dnWOId),
  );

  const autoPopulateFromDNs = () => {
    const selDNs = (deliveryNotes as DeliveryNote[]).filter(dn => selectedDNIds.includes(dn.id));
    if (selDNs.length === 0) return;
    const wo = workOrders.find(w => String(w.id) === dnWOId);
    const woPriceMap = new Map<number, number>();
    if (wo) wo.lines.forEach(l => woPriceMap.set(l.product_id, Number(l.unit_price)));
    const lineMap = new Map<string, { description: string; quantity: number; unit_price: number }>();
    selDNs.forEach(dn => {
      dn.lines.forEach(l => {
        const key = l.product_id ? String(l.product_id) : l.product_name;
        const unitPrice = l.product_id ? (woPriceMap.get(l.product_id) ?? 0) : 0;
        const desc = l.product_sku ? `${l.product_name} (${l.product_sku})` : l.product_name;
        const ex = lineMap.get(key);
        if (ex) { ex.quantity += Number(l.quantity); }
        else { lineMap.set(key, { description: desc, quantity: Number(l.quantity), unit_price: unitPrice }); }
      });
    });
    setLines(Array.from(lineMap.values()));
    if (dnClientId) setForm(f => ({ ...f, client_id: dnClientId }));
    notifications.show({ message: `Loaded lines from ${selDNs.length} delivery note(s)`, color: 'green' });
  };

  const autoPopulateFromSO = (soId: string) => {
    const so = (salesOrders as SalesOrder[]).find(s => String(s.id) === soId);
    if (!so) return;
    setLines(so.lines.map(l => ({
      description: l.product_name || `Product #${l.product_id}`,
      quantity: Number(l.quantity),
      unit_price: Number(l.unit_price),
    })));
    setForm(f => ({ ...f, sales_order_id: soId, client_id: so.client_id ? String(so.client_id) : f.client_id }));
  };

  function autoInvNumber() {
    const d = new Date();
    const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    return `INV-${ymd}-${Math.floor(Math.random() * 9000 + 1000)}`;
  }

  const subtotal = lines.reduce((s, l) => s + l.quantity * l.unit_price, 0);
  const taxAmount = subtotal * form.tax_rate / 100;
  const total = subtotal + taxAmount - form.discount_amount;

  // Feature 3: Calculate Bill from selected WOs
  const handleCalculateBill = async () => {
    if (selectedWOIds.length === 0) {
      notifications.show({ message: 'Select at least one work order', color: 'yellow' });
      return;
    }
    setAggregating(true);
    try {
      const result = await multiWOApi.aggregate(selectedWOIds);
      if (result.client_id && !form.client_id) {
        setForm(f => ({ ...f, client_id: String(result.client_id) }));
      }
      setLines(result.lines.map(l => ({
        description: `${l.name} (${l.sku})`,
        quantity: Number(l.quantity),
        unit_price: Number(l.unit_price),
      })));
      notifications.show({ message: `Loaded ${result.lines.length} product line(s)`, color: 'green' });
    } catch (e: any) {
      notifications.show({ message: e?.response?.data?.detail || 'Failed to aggregate', color: 'red' });
    } finally {
      setAggregating(false);
    }
  };

  const createInvoice = useMutation({
    mutationFn: projectsApi.createInvoice,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['invoices'] });
      qc.invalidateQueries({ queryKey: ['projects'] });
      qc.invalidateQueries({ queryKey: ['work-orders'] });
      qc.invalidateQueries({ queryKey: ['notification-counts'] });
      closeCreate();
      notifications.show({ message: 'Invoice created', color: 'green' });
    },
    onError: (e: any) => notifications.show({ message: e?.response?.data?.detail || 'Failed', color: 'red' }),
  });

  const updateStatus = useMutation({
    mutationFn: ({ id, status }: { id: number; status: string }) =>
      projectsApi.updateInvoiceStatus(id, { status }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['invoices'] });
      qc.invalidateQueries({ queryKey: ['projects'] });
      qc.invalidateQueries({ queryKey: ['work-orders'] });
      qc.invalidateQueries({ queryKey: ['notification-counts'] });
    },
    onError: (e: any) => notifications.show({ message: e?.response?.data?.detail || 'Failed', color: 'red' }),
  });

  // Feature 9: Submit for review (Accountant)
  const submitForReview = useMutation({
    mutationFn: (inv: InvoiceResponse) => invoiceReviewApi.submit(inv.id, inv.version),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['invoices'] });
      qc.invalidateQueries({ queryKey: ['notification-counts'] });
      notifications.show({ message: 'Invoice submitted for review', color: 'teal' });
    },
    onError: (e: any) => notifications.show({ message: e?.response?.data?.detail || 'Failed', color: 'red' }),
  });

  // Feature 9: Review (TO approves/rejects)
  const reviewInvoice = useMutation({
    mutationFn: ({ inv, decision, notes }: { inv: InvoiceResponse; decision: 'approved' | 'rejected'; notes?: string }) =>
      invoiceReviewApi.review(inv.id, decision, notes),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['invoices'] });
      qc.invalidateQueries({ queryKey: ['notification-counts'] });
      notifications.show({ message: 'Invoice reviewed', color: 'green' });
    },
    onError: (e: any) => notifications.show({ message: e?.response?.data?.detail || 'Failed', color: 'red' }),
  });

  const deleteInvoice = useMutation({
    mutationFn: projectsApi.deleteInvoice,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['invoices'] }),
  });

  const submitCreate = () => {
    if (!form.invoice_number) return notifications.show({ message: 'Invoice number required', color: 'red' });
    createInvoice.mutate({
      invoice_number: form.invoice_number,
      work_order_id: form.work_order_id ? Number(form.work_order_id) : undefined,
      work_order_ids: invoiceBasis === 'work_order' ? selectedWOIds : [],
      sales_order_id: form.sales_order_id ? Number(form.sales_order_id) : undefined,
      delivery_note_ids: invoiceBasis === 'delivery_note' ? selectedDNIds : [],
      client_id: form.client_id ? Number(form.client_id) : undefined,
      issue_date: form.issue_date || undefined,
      due_date: form.due_date || undefined,
      tax_rate: form.tax_rate,
      discount_amount: form.discount_amount,
      overhead_amount: 0,
      notes: form.notes || undefined,
      payment_terms: form.payment_terms || undefined,
      lines: lines.filter(l => l.description).map(l => ({
        description: l.description, quantity: l.quantity, unit_price: l.unit_price,
      })),
    });
  };

  // Group invoices by status
  const draft = invoices.filter(i => i.status === 'draft');
  const sent = invoices.filter(i => i.status === 'sent');
  const paid = invoices.filter(i => i.status === 'paid');
  const pending_review = invoices.filter(i => i.status === 'pending_review');
  const approved = invoices.filter(i => i.status === 'approved');

  const totalPaid = paid.reduce((s, i) => s + Number(i.total_amount), 0);
  const totalOutstanding = sent.reduce((s, i) => s + Number(i.total_amount), 0);

  const InvoiceTable = ({ rows }: { rows: InvoiceResponse[] }) => (
    <Table striped highlightOnHover>
      <Table.Thead>
        <Table.Tr>
          <Table.Th>Invoice #</Table.Th>
          <Table.Th>Client</Table.Th>
          <Table.Th>Issue Date</Table.Th>
          <Table.Th>Due Date</Table.Th>
          <Table.Th>Total</Table.Th>
          <Table.Th>Status</Table.Th>
          <Table.Th>Actions</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {rows.length === 0 ? (
          <Table.Tr><Table.Td colSpan={7}><Text ta="center" c="dimmed" py="sm">No invoices</Text></Table.Td></Table.Tr>
        ) : rows.map(inv => (
          <Table.Tr key={inv.id} style={{ cursor: 'pointer' }} onClick={() => setSelectedInv(inv)}>
            <Table.Td fw={700}>{inv.invoice_number}</Table.Td>
            <Table.Td>{inv.client_name || '—'}</Table.Td>
            <Table.Td>{inv.issue_date || '—'}</Table.Td>
            <Table.Td>{inv.due_date || '—'}</Table.Td>
            <Table.Td fw={700} c="blue">${Number(inv.total_amount).toFixed(2)}</Table.Td>
            <Table.Td><Badge color={STATUS_COLORS[inv.status] || 'gray'}>{inv.status.replace('_', ' ')}</Badge></Table.Td>
            <Table.Td>
              <Group gap="xs" onClick={e => e.stopPropagation()}>
                <ActionIcon variant="light" color="blue" title="Print" onClick={() => printInvoice(inv)}>
                  <IconPrinter size={16} />
                </ActionIcon>
                {/* Accountant: submit own draft for review */}
                {acct && inv.status === 'draft' && inv.issued_by_id === user?.id && (
                  <ActionIcon variant="light" color="orange" title="Submit for Review"
                    onClick={() => submitForReview.mutate(inv)}>
                    <IconSend size={16} />
                  </ActionIcon>
                )}
                {/* TO: direct status transitions — no review gate */}
                {to && inv.status === 'draft' && (
                  <ActionIcon variant="light" color="teal" title="Approve"
                    onClick={() => updateStatus.mutate({ id: inv.id, status: 'approved' })}>
                    <IconCheck size={16} />
                  </ActionIcon>
                )}
                {to && inv.status === 'pending_review' && (
                  <>
                    <ActionIcon variant="light" color="green" title="Approve"
                      onClick={() => reviewInvoice.mutate({ inv, decision: 'approved' })}>
                      <IconCheck size={16} />
                    </ActionIcon>
                    <ActionIcon variant="light" color="red" title="Reject"
                      onClick={() => {
                        const notes = window.prompt('Rejection reason (optional):') || undefined;
                        reviewInvoice.mutate({ inv, decision: 'rejected', notes });
                      }}>
                      <IconX size={16} />
                    </ActionIcon>
                  </>
                )}
                {to && inv.status === 'approved' && (
                  <ActionIcon variant="light" color="green" title="Mark as Paid"
                    onClick={() => updateStatus.mutate({ id: inv.id, status: 'paid' })}>
                    <IconFileInvoice size={16} />
                  </ActionIcon>
                )}
                {to && (
                  <ActionIcon color="red" variant="subtle" title="Delete"
                    onClick={() => modals.openConfirmModal({
                      title: 'Delete invoice',
                      children: `Delete invoice ${inv.invoice_number}?`,
                      labels: { confirm: 'Delete', cancel: 'Cancel' },
                      confirmProps: { color: 'red' },
                      onConfirm: () => deleteInvoice.mutate(inv.id),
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
  );

  return (
    <div>
      <Group justify="space-between" mb="lg">
        <Title order={2}>Invoices & Billing</Title>
        {(to || acct) && (
          <Button leftSection={<IconPlus size={16} />} onClick={() => {
            setForm({ invoice_number: autoInvNumber(), work_order_id: '', client_id: '', sales_order_id: '',
              issue_date: new Date().toISOString().slice(0, 10), due_date: '',
              tax_rate: 0, discount_amount: 0, notes: '', payment_terms: 'Net 30' });
            setLines([{ description: '', quantity: 1, unit_price: 0 }]);
            setSelectedWOIds([]);
            setInvoiceBasis('delivery_note');
            setDnClientId(''); setDnProjectId(''); setDnWOId(''); setSelectedDNIds([]);
            openCreate();
          }}>
            New Invoice
          </Button>
        )}
      </Group>

      {/* Summary */}
      <Grid mb="md">
        <Grid.Col span={3}>
          <Paper withBorder p="md" ta="center">
            <Text size="xs" c="dimmed" tt="uppercase">Paid</Text>
            <Text fw={700} size="xl" c="green">${totalPaid.toFixed(2)}</Text>
            <Text size="xs" c="dimmed">{paid.length} invoice(s)</Text>
          </Paper>
        </Grid.Col>
        <Grid.Col span={3}>
          <Paper withBorder p="md" ta="center">
            <Text size="xs" c="dimmed" tt="uppercase">Outstanding</Text>
            <Text fw={700} size="xl" c="orange">${totalOutstanding.toFixed(2)}</Text>
            <Text size="xs" c="dimmed">{sent.length} invoice(s)</Text>
          </Paper>
        </Grid.Col>
        <Grid.Col span={3}>
          <Paper withBorder p="md" ta="center">
            <Text size="xs" c="dimmed" tt="uppercase">Pending Review</Text>
            <Text fw={700} size="xl" c="yellow">{pending_review.length}</Text>
            <Text size="xs" c="dimmed">awaiting approval</Text>
          </Paper>
        </Grid.Col>
        <Grid.Col span={3}>
          <Paper withBorder p="md" ta="center">
            <Text size="xs" c="dimmed" tt="uppercase">Draft</Text>
            <Text fw={700} size="xl" c="gray">{draft.length}</Text>
            <Text size="xs" c="dimmed">unpublished</Text>
          </Paper>
        </Grid.Col>
      </Grid>

      <Tabs defaultValue="draft">
        <Tabs.List>
          <Tabs.Tab value="draft">Draft ({draft.length})</Tabs.Tab>
          {to && <Tabs.Tab value="pending_review">Pending Review ({pending_review.length})</Tabs.Tab>}
          <Tabs.Tab value="approved">Approved ({approved.length})</Tabs.Tab>
          <Tabs.Tab value="sent">Sent ({sent.length})</Tabs.Tab>
          <Tabs.Tab value="paid">Paid ({paid.length})</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="draft" pt="md"><InvoiceTable rows={draft} /></Tabs.Panel>
        <Tabs.Panel value="pending_review" pt="md"><InvoiceTable rows={pending_review} /></Tabs.Panel>
        <Tabs.Panel value="approved" pt="md"><InvoiceTable rows={approved} /></Tabs.Panel>
        <Tabs.Panel value="sent" pt="md"><InvoiceTable rows={sent} /></Tabs.Panel>
        <Tabs.Panel value="paid" pt="md"><InvoiceTable rows={paid} /></Tabs.Panel>
      </Tabs>

      {/* Invoice detail drawer */}
      <Modal opened={!!selectedInv} onClose={() => setSelectedInv(null)} title={`Invoice: ${selectedInv?.invoice_number}`} size="lg">
        {selectedInv && (
          <Stack>
            <Group>
              <Text fw={600}>Status:</Text>
              <Badge color={STATUS_COLORS[selectedInv.status] || 'gray'}>{selectedInv.status.replace('_', ' ')}</Badge>
            </Group>
            {selectedInv.review_notes && (
              <Alert color="orange" icon={<IconAlertCircle size={16} />}>
                <Text size="sm"><b>Review Notes:</b> {selectedInv.review_notes}</Text>
              </Alert>
            )}
            <Group><Text fw={600}>Client:</Text><Text>{selectedInv.client_name || '—'}</Text></Group>
            <Group><Text fw={600}>Issued by:</Text><Text>{selectedInv.issued_by_name || '—'}</Text></Group>
            <Table striped>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Description</Table.Th><Table.Th>Qty</Table.Th>
                  <Table.Th>Unit Price</Table.Th><Table.Th>Total</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {selectedInv.lines.map(l => (
                  <Table.Tr key={l.id}>
                    <Table.Td>{l.description}</Table.Td>
                    <Table.Td>{Number(l.quantity).toFixed(2)}</Table.Td>
                    <Table.Td>${Number(l.unit_price).toFixed(2)}</Table.Td>
                    <Table.Td fw={600}>${Number(l.line_total).toFixed(2)}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
            <Divider />
            <Group justify="flex-end">
              <Stack gap={2}>
                <Group justify="space-between"><Text size="sm">Subtotal</Text><Text size="sm">${Number(selectedInv.subtotal).toFixed(2)}</Text></Group>
                {Number(selectedInv.tax_rate) > 0 && <Group justify="space-between"><Text size="sm">Tax ({Number(selectedInv.tax_rate)}%)</Text><Text size="sm">${Number(selectedInv.tax_amount).toFixed(2)}</Text></Group>}
                {Number(selectedInv.discount_amount) > 0 && <Group justify="space-between"><Text size="sm">Discount</Text><Text size="sm">-${Number(selectedInv.discount_amount).toFixed(2)}</Text></Group>}
                <Group justify="space-between">
                  <Text fw={700}>Total Due</Text>
                  <Stack gap={0} align="flex-end">
                    <Text fw={700} c="blue">${Number(selectedInv.total_amount).toFixed(2)}</Text>
                    {exchangeRate && <Text size="xs" c="dimmed">≈ EGP {(Number(selectedInv.total_amount) * exchangeRate.egp_per_usd).toLocaleString('en-US', { maximumFractionDigits: 0 })}</Text>}
                  </Stack>
                </Group>
              </Stack>
            </Group>
            <Group>
              <Button leftSection={<IconPrinter size={16} />} variant="light" onClick={() => printInvoice(selectedInv)}>Print</Button>
            </Group>
          </Stack>
        )}
      </Modal>

      {/* Create Invoice Modal */}
      <Modal opened={createModal} onClose={closeCreate} title="New Invoice" size="xl">
        <Stack>
          {/* Header fields */}
          <Group grow>
            <TextInput label="Invoice Number" required value={form.invoice_number}
              onChange={e => setForm(f => ({ ...f, invoice_number: e.target.value }))} />
            <Select label="Client (override)" data={clients.map(c => ({ value: String(c.id), label: c.name }))}
              value={form.client_id} onChange={v => setForm(f => ({ ...f, client_id: v || '' }))}
              clearable searchable placeholder="Auto-set by selection below" />
          </Group>
          <Group grow>
            <TextInput label="Issue Date" type="date" value={form.issue_date}
              onChange={e => setForm(f => ({ ...f, issue_date: e.target.value }))} />
            <TextInput label="Due Date" type="date" value={form.due_date}
              onChange={e => setForm(f => ({ ...f, due_date: e.target.value }))} />
          </Group>

          {/* Basis selector */}
          <Divider label="Invoice based on" labelPosition="center" />
          <SegmentedControl
            value={invoiceBasis}
            onChange={v => {
              setInvoiceBasis(v as typeof invoiceBasis);
              setDnClientId(''); setDnProjectId(''); setDnWOId(''); setSelectedDNIds([]);
              setForm(f => ({ ...f, sales_order_id: '' }));
              setSelectedWOIds([]);
            }}
            data={[
              { label: 'Delivery Note', value: 'delivery_note' },
              { label: 'Sales Order', value: 'sales_order' },
              { label: 'Work Orders', value: 'work_order' },
              { label: 'Manual', value: 'manual' },
            ]}
            fullWidth
          />

          {/* ── Delivery Note guided flow ── */}
          {invoiceBasis === 'delivery_note' && (
            <Stack gap="sm">
              <Group grow>
                <Select label="Client" searchable clearable placeholder="Select client"
                  data={clients.map(c => ({ value: String(c.id), label: c.name }))}
                  value={dnClientId}
                  onChange={v => { setDnClientId(v || ''); setDnProjectId(''); setDnWOId(''); setSelectedDNIds([]); setForm(f => ({ ...f, client_id: v || '' })); }}
                />
                <Select label="Project" searchable clearable placeholder="Select project"
                  disabled={!dnClientId}
                  data={dnProjects.map(p => ({ value: String(p.id), label: `${p.project_number} — ${p.name}` }))}
                  value={dnProjectId}
                  onChange={v => { setDnProjectId(v || ''); setDnWOId(''); setSelectedDNIds([]); }}
                />
              </Group>
              <Select label="Work Order" searchable clearable placeholder="Select work order"
                disabled={!dnProjectId}
                data={dnWOs.map(w => ({ value: String(w.id), label: `${w.work_order_number} — ${w.project_name || ''}` }))}
                value={dnWOId}
                onChange={v => { setDnWOId(v || ''); setSelectedDNIds([]); }}
              />
              {dnWOId && (
                <>
                  <Text size="sm" fw={500}>Delivered (uninvoiced) delivery notes:</Text>
                  {dnAvailable.length === 0 ? (
                    <Text size="sm" c="dimmed">No uninvoiced delivered notes for this work order.</Text>
                  ) : (
                    <Paper withBorder p="sm" style={{ maxHeight: 160, overflowY: 'auto' }}>
                      {dnAvailable.map(dn => (
                        <Checkbox key={dn.id} mb="xs"
                          label={`${dn.note_number} — ${dn.delivery_date || 'no date'} (${dn.lines.length} line(s))`}
                          checked={selectedDNIds.includes(dn.id)}
                          onChange={e => setSelectedDNIds(ids =>
                            e.currentTarget.checked ? [...ids, dn.id] : ids.filter(id => id !== dn.id)
                          )}
                        />
                      ))}
                    </Paper>
                  )}
                  <Button variant="light" disabled={selectedDNIds.length === 0} onClick={autoPopulateFromDNs}>
                    Load Lines from {selectedDNIds.length} note(s)
                  </Button>
                </>
              )}
            </Stack>
          )}

          {/* ── Sales Order flow ── */}
          {invoiceBasis === 'sales_order' && (
            <Select
              label="Sales Order"
              description="Completed, uninvoiced sales orders — lines are auto-populated"
              searchable clearable placeholder="Select a sales order…"
              data={(salesOrders as SalesOrder[])
                .filter(so => so.status === 'completed' && !(so as any).invoice_id)
                .map(so => ({ value: String(so.id), label: `${so.order_number} — ${so.customer_name} ($${Number(so.total_amount).toFixed(2)})` }))}
              value={form.sales_order_id}
              onChange={v => { setForm(f => ({ ...f, sales_order_id: v || '' })); if (v) autoPopulateFromSO(v); }}
            />
          )}

          {/* ── Work Order multi-selector ── */}
          {invoiceBasis === 'work_order' && (
            <Stack gap="sm">
              <Text size="sm" c="dimmed">Select work orders to aggregate product lines</Text>
              <Paper withBorder p="sm" style={{ maxHeight: 180, overflowY: 'auto' }}>
                {workOrders.length === 0 ? (
                  <Text size="sm" c="dimmed">No work orders available</Text>
                ) : workOrders.filter(wo => wo.status !== 'cancelled').map(wo => (
                  <Checkbox key={wo.id} mb="xs"
                    label={`${wo.work_order_number} — ${wo.project_name || '—'} (${wo.client_name || '—'})`}
                    checked={selectedWOIds.includes(wo.id)}
                    onChange={e => setSelectedWOIds(ids =>
                      e.currentTarget.checked ? [...ids, wo.id] : ids.filter(id => id !== wo.id)
                    )}
                  />
                ))}
              </Paper>
              <Button variant="light" loading={aggregating} onClick={handleCalculateBill}
                disabled={selectedWOIds.length === 0}>
                Calculate Bill ({selectedWOIds.length} WO selected)
              </Button>
            </Stack>
          )}

          {/* ── Invoice Lines (always editable) ── */}
          <Divider label="Invoice Lines" labelPosition="center" />
          {lines.map((line, idx) => (
            <Group key={idx} align="flex-end">
              <TextInput style={{ flex: 3 }} label={idx === 0 ? 'Description' : undefined}
                value={line.description}
                onChange={e => setLines(ls => ls.map((l, i) => i === idx ? { ...l, description: e.target.value } : l))} />
              <NumberInput style={{ flex: 1 }} label={idx === 0 ? 'Qty' : undefined}
                min={0} value={line.quantity}
                onChange={v => setLines(ls => ls.map((l, i) => i === idx ? { ...l, quantity: Number(v) || 0 } : l))} />
              <NumberInput style={{ flex: 1 }} label={idx === 0 ? 'Unit Price' : undefined}
                min={0} decimalScale={2} value={line.unit_price}
                onChange={v => setLines(ls => ls.map((l, i) => i === idx ? { ...l, unit_price: Number(v) || 0 } : l))} />
              <Text style={{ flex: 1, paddingBottom: 6 }}>${(line.quantity * line.unit_price).toFixed(2)}</Text>
              <ActionIcon color="red" variant="subtle" onClick={() => setLines(ls => ls.filter((_, i) => i !== idx))}>
                <IconTrash size={16} />
              </ActionIcon>
            </Group>
          ))}
          <Button variant="subtle" size="sm" leftSection={<IconPlus size={14} />}
            onClick={() => setLines(ls => [...ls, { description: '', quantity: 1, unit_price: 0 }])}>
            Add Line
          </Button>

          <Divider />
          <Group grow>
            <NumberInput label="Tax Rate (%)" min={0} max={100} value={form.tax_rate}
              onChange={v => setForm(f => ({ ...f, tax_rate: Number(v) || 0 }))} />
            <NumberInput label="Discount Amount" min={0} decimalScale={2} value={form.discount_amount}
              onChange={v => setForm(f => ({ ...f, discount_amount: Number(v) || 0 }))} />
            <TextInput label="Payment Terms" value={form.payment_terms}
              onChange={e => setForm(f => ({ ...f, payment_terms: e.target.value }))} />
          </Group>
          <Textarea label="Notes" value={form.notes}
            onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
          <Paper withBorder p="sm">
            <Group justify="space-between"><Text size="sm">Subtotal</Text><Text size="sm">${subtotal.toFixed(2)}</Text></Group>
            {form.tax_rate > 0 && <Group justify="space-between"><Text size="sm">Tax ({form.tax_rate}%)</Text><Text size="sm">${taxAmount.toFixed(2)}</Text></Group>}
            {form.discount_amount > 0 && <Group justify="space-between"><Text size="sm">Discount</Text><Text size="sm">-${form.discount_amount.toFixed(2)}</Text></Group>}
            <Divider my={4} />
            <Group justify="space-between"><Text fw={700}>Total</Text><Text fw={700} c="blue">${total.toFixed(2)}</Text></Group>
          </Paper>
          <Button onClick={submitCreate} loading={createInvoice.isPending}>Create Invoice</Button>
        </Stack>
      </Modal>
    </div>
  );
}
