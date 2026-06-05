// frontend/src/pages/inventory/BOMList.tsx
import { useState } from 'react';
import {
  Container, Title, Button, Group, Modal, Stack, TextInput,
  Textarea, NumberInput, Select, ActionIcon, Table, Badge, Text, Divider, Paper,
} from '@mantine/core';
import { DataTable } from 'mantine-datatable';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { IconPlus, IconTrash, IconCalculator } from '@tabler/icons-react';
import { inventoryApi, BOM, Product } from '../../api/endpoints';
import { useAuthStore, isTO } from '../../store/authStore';

interface LineForm {
  component_id: number | null;
  component_name: string;
  component_sku: string;
  quantity: number;
  unit_of_measure: string;
  sequence: number;
}

interface BOMForm {
  product_id: number | null;
  version: string;
  notes: string;
  lines: LineForm[];
}

const emptyLine = (): LineForm => ({ component_id: null, component_name: '', component_sku: '', quantity: 1, unit_of_measure: 'EA', sequence: 0 });
const defaultForm: BOMForm = { product_id: null, version: '1.0', notes: '', lines: [] };

export default function BOMList() {
  const { user } = useAuthStore();
  const to = isTO(user);
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [detailBOM, setDetailBOM] = useState<BOM | null>(null);
  const [form, setForm] = useState<BOMForm>(defaultForm);

  const { data: boms = [], isLoading } = useQuery({
    queryKey: ['boms'],
    queryFn: inventoryApi.getBOMs,
  });

  const { data: products = [] } = useQuery({
    queryKey: ['products'],
    queryFn: () => inventoryApi.getProducts(),
  });

  // Finished products for the BOM product selector
  const finishedProducts = (products as Product[]).filter(p => p.product_type !== 'component');
  // Component/raw material products for the line selector
  const componentProducts = (products as Product[]).filter(p => p.product_type === 'component');

  const productOptions = finishedProducts.map((p) => ({
    value: String(p.id),
    label: `${p.sku} — ${p.name}`,
  }));

  const componentOptions = componentProducts.map((p) => ({
    value: String(p.id),
    label: `${p.sku} — ${p.name}`,
  }));

  const createMutation = useMutation({
    mutationFn: inventoryApi.createBOM,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['boms'] });
      setCreateOpen(false);
      setForm(defaultForm);
      notifications.show({ message: 'BOM created', color: 'green' });
    },
    onError: (e: any) =>
      notifications.show({ message: e.response?.data?.detail || 'Failed to create BOM', color: 'red' }),
  });

  const deleteMutation = useMutation({
    mutationFn: inventoryApi.deleteBOM,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['boms'] });
      notifications.show({ message: 'BOM deleted', color: 'red' });
    },
  });

  const applyMutation = useMutation({
    mutationFn: inventoryApi.updateProduct,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['products'] });
      notifications.show({ message: 'Product cost price updated', color: 'green' });
    },
    onError: (e: any) => notifications.show({ message: e?.response?.data?.detail || 'Failed', color: 'red' }),
  });

  const addLine = () =>
    setForm((f) => ({ ...f, lines: [...f.lines, { ...emptyLine(), sequence: f.lines.length }] }));

  const removeLine = (i: number) =>
    setForm((f) => ({ ...f, lines: f.lines.filter((_, idx) => idx !== i) }));

  const updateLine = (i: number, field: keyof LineForm, value: any) =>
    setForm((f) => {
      const lines = [...f.lines];
      lines[i] = { ...lines[i], [field]: value };
      return { ...f, lines };
    });

  const handleCreate = () => {
    if (!form.product_id) return;
    createMutation.mutate({
      product_id: form.product_id,
      version: form.version,
      notes: form.notes || undefined,
      lines: form.lines
        .filter((l) => l.component_name.trim() !== '' || l.component_id)
        .map((l, i) => ({
          component_id: l.component_id || undefined,
          component_name: l.component_name,
          component_sku: l.component_sku || undefined,
          quantity: l.quantity,
          unit_of_measure: l.unit_of_measure,
          sequence: i,
        })),
    });
  };

  // When a component product is selected from the dropdown, auto-fill name/sku
  const selectComponent = (lineIdx: number, productId: string | null) => {
    const p = componentProducts.find(c => String(c.id) === productId);
    setForm(f => {
      const lines = [...f.lines];
      lines[lineIdx] = {
        ...lines[lineIdx],
        component_id: p ? p.id : null,
        component_name: p ? p.name : lines[lineIdx].component_name,
        component_sku: p ? p.sku : lines[lineIdx].component_sku,
        unit_of_measure: p ? p.unit_of_measure : lines[lineIdx].unit_of_measure,
      };
      return { ...f, lines };
    });
  };

  const confirmDelete = (bom: BOM) =>
    modals.openConfirmModal({
      title: 'Delete BOM',
      children: `Delete BOM for "${bom.product_name ?? `Product #${bom.product_id}`}" v${bom.version}?`,
      labels: { confirm: 'Delete', cancel: 'Cancel' },
      confirmProps: { color: 'red' },
      onConfirm: () => deleteMutation.mutate(bom.id),
    });

  return (
    <Container size="xl">
      <Group justify="space-between" mb="lg">
        <Title>Bills of Materials</Title>
        {to && (
          <Button leftSection={<IconPlus size={16} />} onClick={() => setCreateOpen(true)}>
            Create BOM
          </Button>
        )}
      </Group>

      <DataTable
        records={boms}
        fetching={isLoading}
        highlightOnHover
        onRowClick={({ record }) => setDetailBOM(record)}
        style={{ cursor: 'pointer' }}
        columns={[
          { accessor: 'product_sku', title: 'SKU' },
          { accessor: 'product_name', title: 'Product' },
          { accessor: 'version', title: 'Version' },
          {
            accessor: 'is_active',
            title: 'Status',
            render: (b) => (
              <Badge color={b.is_active ? 'green' : 'gray'}>{b.is_active ? 'Active' : 'Inactive'}</Badge>
            ),
          },
          {
            accessor: 'lines',
            title: 'Components',
            render: (b) => (
              <Text c="dimmed" size="sm">
                {b.lines.length} component{b.lines.length !== 1 ? 's' : ''}
              </Text>
            ),
          },
          {
            accessor: 'actions',
            title: '',
            textAlign: 'right',
            render: (b) => to ? (
              <ActionIcon
                color="red"
                variant="subtle"
                onClick={(e) => { e.stopPropagation(); confirmDelete(b); }}
              >
                <IconTrash size={16} />
              </ActionIcon>
            ) : null,
          },
        ]}
      />

      {/* Detail Modal */}
      <Modal
        opened={!!detailBOM}
        onClose={() => setDetailBOM(null)}
        title={detailBOM ? `BOM: ${detailBOM.product_name ?? `#${detailBOM.product_id}`} — v${detailBOM.version}` : ''}
        size="lg"
      >
        {detailBOM && (() => {
          const parentProduct = (products as Product[]).find(p => p.id === detailBOM.product_id);
          const overheadPerUnit = Number(parentProduct?.overhead_per_unit ?? 0);

          const linesCost = detailBOM.lines.map(line => {
            const comp = line.component_id
              ? (products as Product[]).find(p => p.id === line.component_id)
              : null;
            const unitCost = comp ? Number(comp.cost_price) : 0;
            return { ...line, unitCost, lineTotal: unitCost * Number(line.quantity) };
          });
          const componentTotal = linesCost.reduce((s, l) => s + l.lineTotal, 0);
          const grandTotal = componentTotal + overheadPerUnit;

          return (
            <Stack>
              {detailBOM.notes && <Text c="dimmed">{detailBOM.notes}</Text>}
              <Table striped highlightOnHover withTableBorder>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>#</Table.Th>
                    <Table.Th>Component</Table.Th>
                    <Table.Th>SKU</Table.Th>
                    <Table.Th ta="right">Qty</Table.Th>
                    {to && <Table.Th ta="right">Cost/Unit</Table.Th>}
                    {to && <Table.Th ta="right">Line Total</Table.Th>}
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {linesCost.length === 0 ? (
                    <Table.Tr>
                      <Table.Td colSpan={to ? 6 : 4}><Text c="dimmed" ta="center">No components defined</Text></Table.Td>
                    </Table.Tr>
                  ) : linesCost.map((line) => (
                    <Table.Tr key={line.id}>
                      <Table.Td c="dimmed">{line.sequence + 1}</Table.Td>
                      <Table.Td>{line.component_name}</Table.Td>
                      <Table.Td c="dimmed">{line.component_sku || '—'}</Table.Td>
                      <Table.Td ta="right">{Number(line.quantity)}</Table.Td>
                      {to && <Table.Td ta="right" c="dimmed">
                        {line.unitCost > 0 ? `$${line.unitCost.toFixed(2)}` : <Text span c="orange" size="sm">no price</Text>}
                      </Table.Td>}
                      {to && <Table.Td ta="right" fw={600}>
                        {line.unitCost > 0 ? `$${line.lineTotal.toFixed(2)}` : '—'}
                      </Table.Td>}
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>

              {to && (
                <>
                  <Divider label="Cost Summary" />
                  <Paper withBorder p="sm">
                    <Group justify="space-between">
                      <Text size="sm">Component Cost (per unit)</Text>
                      <Text size="sm" fw={600}>${componentTotal.toFixed(2)}</Text>
                    </Group>
                    <Group justify="space-between" mt={4}>
                      <Text size="sm">Overhead / Unit</Text>
                      <Text size="sm" fw={600} c="blue">${overheadPerUnit.toFixed(2)}</Text>
                    </Group>
                    <Divider my={6} />
                    <Group justify="space-between">
                      <Text fw={700}>Total Unit Cost</Text>
                      <Text fw={700} c="teal">${grandTotal.toFixed(2)}</Text>
                    </Group>
                    <Group justify="space-between" mt={4}>
                      <Text size="sm" c="dimmed">Current product cost price</Text>
                      <Text size="sm" c="dimmed">${Number(parentProduct?.cost_price ?? 0).toFixed(2)}</Text>
                    </Group>
                    {grandTotal > 0 && grandTotal !== Number(parentProduct?.cost_price ?? 0) && (
                      <Button
                        mt="sm" fullWidth variant="light" color="teal"
                        leftSection={<IconCalculator size={16} />}
                        loading={applyMutation.isPending}
                        onClick={() => applyMutation.mutate({ id: detailBOM.product_id, cost_price: grandTotal })}
                      >
                        Apply ${grandTotal.toFixed(2)} to Product Cost Price
                      </Button>
                    )}
                  </Paper>
                </>
              )}
            </Stack>
          );
        })()}
      </Modal>

      {/* Create Modal */}
      <Modal opened={createOpen} onClose={() => setCreateOpen(false)} title="Create BOM" size="lg">
        <Stack>
          <Select
            label="Product"
            placeholder="Select product"
            required
            data={productOptions}
            value={form.product_id ? String(form.product_id) : null}
            onChange={(v) => setForm((f) => ({ ...f, product_id: v ? Number(v) : null }))}
            searchable
          />
          <TextInput
            label="Version"
            value={form.version}
            onChange={(e) => setForm((f) => ({ ...f, version: e.target.value }))}
          />
          <Textarea
            label="Notes"
            value={form.notes}
            onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
          />

          <Group justify="space-between" mt="xs">
            <Text fw={500}>Components</Text>
            <Button size="xs" variant="light" leftSection={<IconPlus size={14} />} onClick={addLine}>
              Add Line
            </Button>
          </Group>

          {form.lines.length === 0 && (
            <Text c="dimmed" size="sm" ta="center">No components added yet</Text>
          )}

          {form.lines.map((line, i) => (
            <Stack key={i} gap="xs" style={{ borderLeft: '3px solid var(--mantine-color-teal-4)', paddingLeft: 12 }}>
              <Group align="flex-end" wrap="nowrap">
                <Select
                  label={i === 0 ? 'Component (from stock)' : undefined}
                  placeholder="Select existing component…"
                  data={componentOptions}
                  value={line.component_id ? String(line.component_id) : null}
                  onChange={(v) => selectComponent(i, v)}
                  searchable
                  clearable
                  style={{ flex: 3 }}
                />
                <NumberInput
                  label={i === 0 ? 'Qty Required' : undefined}
                  value={line.quantity}
                  onChange={(v) => updateLine(i, 'quantity', Number(v))}
                  min={1}
                  allowDecimal={false}
                  style={{ flex: 1 }}
                />
                <Select
                  label={i === 0 ? 'Unit' : undefined}
                  value={line.unit_of_measure}
                  onChange={(v) => updateLine(i, 'unit_of_measure', v || 'EA')}
                  data={['EA', 'KG', 'L', 'M', 'M2', 'M3', 'PCS', 'BOX', 'SET', 'HR'].map(u => ({ value: u, label: u }))}
                  allowDeselect={false}
                  style={{ flex: 1 }}
                />
                <ActionIcon color="red" variant="subtle" mb={4} onClick={() => removeLine(i)}>
                  <IconTrash size={16} />
                </ActionIcon>
              </Group>
              {/* Allow manual override if component isn't in the system */}
              {!line.component_id && (
                <Group wrap="nowrap">
                  <TextInput
                    placeholder="Or type component name manually"
                    value={line.component_name}
                    onChange={(e) => updateLine(i, 'component_name', e.target.value)}
                    style={{ flex: 3 }}
                    size="xs"
                  />
                  <TextInput
                    placeholder="SKU (optional)"
                    value={line.component_sku}
                    onChange={(e) => updateLine(i, 'component_sku', e.target.value)}
                    style={{ flex: 2 }}
                    size="xs"
                  />
                </Group>
              )}
            </Stack>
          ))}

          <Button
            mt="sm"
            loading={createMutation.isPending}
            onClick={handleCreate}
            disabled={!form.product_id}
          >
            Create
          </Button>
        </Stack>
      </Modal>
    </Container>
  );
}
