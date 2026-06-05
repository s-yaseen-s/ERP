// frontend/src/pages/inventory/ProductList.tsx
import { useState, useMemo, useEffect } from 'react';
import {
  Container, Title, Button, Group, Modal, FileInput, ActionIcon,
  TextInput, NumberInput, Textarea, Stack, Grid, Text, Select, Tabs, Pagination,
} from '@mantine/core';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { DataTable } from 'mantine-datatable';
import { IconPlus, IconFileImport, IconFileExport, IconTrash, IconEdit, IconPackage, IconTool, IconSearch } from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import { modals } from '@mantine/modals';
import { inventoryApi, Product } from '../../api/endpoints';
import { useAuthStore, isTO, isAccountant } from '../../store/authStore';

const defaultForm = (type: 'finished' | 'component') => ({
  sku: '', name: '', description: '', product_type: type,
  unit_price: 0, cost_price: 0, overhead_per_unit: 0, unit_of_measure: 'EA',
  min_stock_level: 0, max_stock_level: 0,
});

type FormShape = ReturnType<typeof defaultForm>;

// Defined outside ProductList so React doesn't remount it on every keystroke
function ProductForm({ values, onChange, onSubmit, submitLabel, loading, showTypeSelector = false }: {
  values: FormShape;
  onChange: (v: FormShape) => void;
  onSubmit: () => void;
  submitLabel: string;
  loading: boolean;
  showTypeSelector?: boolean;
}) {
  const overheadErr = values.product_type !== 'component' && values.overhead_per_unit > values.unit_price
    ? `Overhead ($${values.overhead_per_unit.toFixed(2)}) cannot exceed unit price ($${values.unit_price.toFixed(2)})`
    : null;
  const stockErr = values.max_stock_level > 0 && values.min_stock_level > values.max_stock_level
    ? `Min (${values.min_stock_level}) cannot be greater than max (${values.max_stock_level})`
    : null;
  const hasErrors = !!(overheadErr || stockErr);

  return (
    <Stack>
      {showTypeSelector && (
        <Select
          label="Type"
          value={values.product_type}
          onChange={v => onChange({ ...values, product_type: (v || 'finished') as 'finished' | 'component' })}
          data={[
            { value: 'finished', label: 'Finished Product' },
            { value: 'component', label: 'Component / Raw Material' },
          ]}
          allowDeselect={false}
        />
      )}
      <Grid>
        <Grid.Col span={4}>
          <TextInput label="SKU" required value={values.sku} onChange={e => onChange({ ...values, sku: e.target.value })} />
        </Grid.Col>
        <Grid.Col span={8}>
          <TextInput label="Name" required value={values.name} onChange={e => onChange({ ...values, name: e.target.value })} />
        </Grid.Col>
      </Grid>
      <Textarea label="Description" value={values.description} onChange={e => onChange({ ...values, description: e.target.value })} autosize minRows={2} />
      <Grid>
        {values.product_type !== 'component' && (
          <Grid.Col span={3}>
            <Stack gap={4}>
              <Text size="sm" fw={500}>Component Cost ($)</Text>
              <Text size="xs" c="dimmed">Set via BOM → Apply to Product</Text>
              <Text fw={700} size="md" c={values.cost_price > 0 ? 'teal' : 'dimmed'}>
                ${values.cost_price.toFixed(2)}
              </Text>
            </Stack>
          </Grid.Col>
        )}
        {values.product_type !== 'component' && (
          <Grid.Col span={3}>
            <NumberInput label="Unit Price ($)" description="Selling price per unit" value={values.unit_price} min={0} decimalScale={2}
              onChange={v => onChange({ ...values, unit_price: Number(v) || 0 })} />
          </Grid.Col>
        )}
        {values.product_type !== 'component' && (
          <Grid.Col span={3}>
            <NumberInput label="Overhead / Unit ($)" description="Labour, utilities…" value={values.overhead_per_unit} min={0} decimalScale={2}
              error={overheadErr}
              onChange={v => onChange({ ...values, overhead_per_unit: Number(v) || 0 })} />
          </Grid.Col>
        )}
        <Grid.Col span={values.product_type !== 'component' ? 3 : 6}>
          <Select
            label="Unit of Measure"
            value={values.unit_of_measure}
            onChange={v => onChange({ ...values, unit_of_measure: v || 'EA' })}
            data={['EA', 'KG', 'L', 'M', 'M2', 'M3', 'PCS', 'BOX', 'SET', 'HR'].map(u => ({ value: u, label: u }))}
            allowDeselect={false}
          />
        </Grid.Col>
        {values.product_type === 'component' && (
          <Grid.Col span={6}>
            <NumberInput label="Unit Cost ($)" description="Cost per unit of this component" value={values.cost_price} min={0} decimalScale={2}
              onChange={v => onChange({ ...values, cost_price: Number(v) || 0 })} />
          </Grid.Col>
        )}
      </Grid>
      <Grid>
        <Grid.Col span={6}>
          <NumberInput label="Min Stock Level" description="Alert when stock falls below" value={values.min_stock_level} min={0} allowDecimal={false}
            error={stockErr}
            onChange={v => onChange({ ...values, min_stock_level: Number(v) || 0 })} />
        </Grid.Col>
        <Grid.Col span={6}>
          <NumberInput label="Max Stock Level" description="Alert when stock exceeds" value={values.max_stock_level} min={0} allowDecimal={false}
            error={stockErr ? ' ' : undefined}
            onChange={v => onChange({ ...values, max_stock_level: Number(v) || 0 })} />
        </Grid.Col>
      </Grid>
      <Button onClick={onSubmit} loading={loading} disabled={hasErrors}>{submitLabel}</Button>
    </Stack>
  );
}

export default function ProductList() {
  const { user } = useAuthStore();
  const to = isTO(user);
  const acct = isAccountant(user);
  const showFinancials = to || acct;
  const [activeTab, setActiveTab] = useState<'finished' | 'component'>('finished');
  const [createOpened, setCreateOpened] = useState(false);
  const [importOpened, setImportOpened] = useState(false);
  const [editProduct, setEditProduct] = useState<Product | null>(null);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [form, setForm] = useState<FormShape>(defaultForm('finished'));
  const [editForm, setEditForm] = useState<FormShape>(defaultForm('finished'));
  const qc = useQueryClient();

  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 25;

  const { data: products = [], isLoading } = useQuery({
    queryKey: ['products'],
    queryFn: () => inventoryApi.getProducts(0, 500),
  });

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return (products as Product[]).filter(p =>
      !q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q)
    );
  }, [products, search]);

  const filteredFinished = useMemo(() => filtered.filter(p => p.product_type !== 'component'), [filtered]);
  const filteredComponents = useMemo(() => filtered.filter(p => p.product_type === 'component'), [filtered]);
  const currentList = activeTab === 'finished' ? filteredFinished : filteredComponents;
  const totalPages = Math.ceil(currentList.length / PAGE_SIZE);
  const paginated = currentList.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const finished = (products as Product[]).filter(p => p.product_type !== 'component');
  const components = (products as Product[]).filter(p => p.product_type === 'component');

  useEffect(() => setPage(1), [search, activeTab]);

  const createMutation = useMutation({
    mutationFn: inventoryApi.createProduct,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['products'] });
      setCreateOpened(false);
      setForm(defaultForm(activeTab));
      notifications.show({ message: activeTab === 'component' ? 'Component created' : 'Product created', color: 'green' });
    },
    onError: (e: any) => notifications.show({ message: e?.response?.data?.detail || 'Failed', color: 'red' }),
  });

  const updateMutation = useMutation({
    mutationFn: inventoryApi.updateProduct,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['products'] });
      setEditProduct(null);
      notifications.show({ message: 'Saved', color: 'green' });
    },
    onError: (e: any) => notifications.show({ message: e?.response?.data?.detail || 'Failed', color: 'red' }),
  });

  const deleteMutation = useMutation({
    mutationFn: inventoryApi.deleteProduct,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['products'] });
      notifications.show({ message: 'Deleted', color: 'red' });
    },
  });

  const importMutation = useMutation({
    mutationFn: (file: File) => inventoryApi.importProducts(file),
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ['products'] });
      setImportOpened(false);
      setImportFile(null);
      if (data.success) {
        notifications.show({ message: `Imported ${data.imported_rows} of ${data.total_rows} products`, color: 'green' });
      } else {
        const firstError = data.errors[0];
        const detail = firstError
          ? `Row ${firstError.row}: ${Array.isArray(firstError.errors) ? firstError.errors.join(', ') : firstError.errors}`
          : 'Unknown error';
        notifications.show({
          title: `Import failed (${data.errors.length} error${data.errors.length > 1 ? 's' : ''})`,
          message: detail, color: 'red', autoClose: 8000,
        });
      }
    },
  });

  const handleExport = async () => {
    const blob = await inventoryApi.exportProducts();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'products.xlsx';
    a.click();
  };

  const openEdit = (product: Product) => {
    setEditForm({
      sku: product.sku,
      name: product.name,
      description: product.description || '',
      product_type: (product.product_type as 'finished' | 'component') || 'finished',
      unit_price: Number(product.unit_price),
      cost_price: Number(product.cost_price),
      overhead_per_unit: Number(product.overhead_per_unit),
      unit_of_measure: product.unit_of_measure,
      min_stock_level: product.min_stock_level,
      max_stock_level: product.max_stock_level,
    });
    setEditProduct(product);
  };

  const openCreate = () => {
    setForm(defaultForm(activeTab));
    setCreateOpened(true);
  };

  const columns = [
    { accessor: 'sku', title: 'SKU', render: (p: Product) => <Text ff="monospace" size="sm">{p.sku}</Text> },
    { accessor: 'name', title: 'Name' },
    ...(showFinancials ? [{
      accessor: 'cost_price', title: 'Cost Price',
      render: (p: Product) => `$${Number(p.cost_price).toFixed(2)}`,
    }] : []),
    ...(showFinancials && activeTab === 'finished' ? [{
      accessor: 'unit_price', title: 'Unit Price',
      render: (p: Product) => `$${Number(p.unit_price).toFixed(2)}`,
    }] : []),
    { accessor: 'unit_of_measure', title: 'Unit' },
    {
      accessor: 'stock_levels', title: 'Min / Max Stock',
      render: (p: Product) => <Text size="sm">{p.min_stock_level} / {p.max_stock_level || '∞'}</Text>,
    },
    {
      accessor: 'actions', title: '', textAlign: 'right' as const,
      render: (product: Product) => to ? (
        <Group gap="xs" justify="flex-end">
          <ActionIcon variant="subtle" onClick={e => { e.stopPropagation(); openEdit(product); }}>
            <IconEdit size={16} />
          </ActionIcon>
          <ActionIcon color="red" variant="subtle" onClick={e => {
            e.stopPropagation();
            modals.openConfirmModal({
              title: `Delete ${product.product_type === 'component' ? 'component' : 'product'}`,
              children: `Delete "${product.name}"?`,
              labels: { confirm: 'Delete', cancel: 'Cancel' },
              confirmProps: { color: 'red' },
              onConfirm: () => deleteMutation.mutate(product.id),
            });
          }}>
            <IconTrash size={16} />
          </ActionIcon>
        </Group>
      ) : null,
    },
  ];

  return (
    <Container size="xl">
      <Group justify="space-between" mb="lg">
        <Title>Products & Components</Title>
        <Group>
          {to && <Button leftSection={<IconFileImport size={16} />} variant="light" onClick={() => setImportOpened(true)}>Import</Button>}
          {to && <Button leftSection={<IconFileExport size={16} />} variant="light" onClick={handleExport}>Export</Button>}
          {to && (
            <Button
              leftSection={<IconPlus size={16} />}
              color={activeTab === 'component' ? 'teal' : 'blue'}
              onClick={openCreate}
            >
              {activeTab === 'component' ? 'Create Component' : 'Create Product'}
            </Button>
          )}
        </Group>
      </Group>

      <TextInput
        placeholder="Search by name or SKU…"
        leftSection={<IconSearch size={16} />}
        value={search}
        onChange={e => setSearch(e.target.value)}
        mb="md"
      />

      <Tabs value={activeTab} onChange={v => setActiveTab(v as 'finished' | 'component')}>
        <Tabs.List mb="md">
          <Tabs.Tab value="finished" leftSection={<IconPackage size={16} />}>
            Finished Products ({filteredFinished.length}{search ? `/${finished.length}` : ''})
          </Tabs.Tab>
          <Tabs.Tab value="component" leftSection={<IconTool size={16} />}>
            Components / Raw Materials ({filteredComponents.length}{search ? `/${components.length}` : ''})
          </Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="finished">
          <DataTable
            records={paginated}
            fetching={isLoading}
            onRowClick={to ? ({ record }) => openEdit(record) : undefined}
            highlightOnHover
            style={{ cursor: to ? 'pointer' : 'default' }}
            columns={columns}
          />
          {totalPages > 1 && (
            <Group justify="center" mt="md">
              <Pagination value={page} onChange={setPage} total={totalPages} size="sm" />
            </Group>
          )}
        </Tabs.Panel>

        <Tabs.Panel value="component">
          <DataTable
            records={paginated}
            fetching={isLoading}
            onRowClick={to ? ({ record }) => openEdit(record) : undefined}
            highlightOnHover
            style={{ cursor: to ? 'pointer' : 'default' }}
            columns={columns}
          />
          {totalPages > 1 && (
            <Group justify="center" mt="md">
              <Pagination value={page} onChange={setPage} total={totalPages} size="sm" />
            </Group>
          )}
        </Tabs.Panel>
      </Tabs>

      {/* Create Modal */}
      <Modal
        opened={createOpened}
        onClose={() => setCreateOpened(false)}
        title={activeTab === 'component' ? 'Create Component' : 'Create Product'}
        size="lg"
      >
        <ProductForm
          values={form}
          onChange={setForm}
          onSubmit={() => createMutation.mutate(form)}
          submitLabel={activeTab === 'component' ? 'Create Component' : 'Create Product'}
          loading={createMutation.isPending}
        />
      </Modal>

      {/* Edit Modal */}
      <Modal
        opened={!!editProduct}
        onClose={() => setEditProduct(null)}
        title={`Edit: ${editProduct?.name ?? ''}`}
        size="lg"
      >
        {editProduct && (
          <ProductForm
            values={editForm}
            onChange={setEditForm}
            onSubmit={() => updateMutation.mutate({ id: editProduct.id, ...editForm })}
            submitLabel="Save Changes"
            loading={updateMutation.isPending}
            showTypeSelector
          />
        )}
      </Modal>

      {/* Import Modal */}
      <Modal opened={importOpened} onClose={() => setImportOpened(false)} title="Import Products">
        <Stack>
          <Text size="sm" c="dimmed">Upload an Excel file with columns: SKU, Name, Description, Unit Price, Cost Price, Unit of Measure</Text>
          <FileInput label="Excel File (.xlsx)" placeholder="Select file" value={importFile}
            onChange={setImportFile} accept=".xlsx,.xls" />
          <Button fullWidth onClick={() => importFile && importMutation.mutate(importFile)}
            loading={importMutation.isPending} disabled={!importFile}>
            Import
          </Button>
        </Stack>
      </Modal>
    </Container>
  );
}
