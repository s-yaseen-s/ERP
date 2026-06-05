// frontend/src/pages/inventory/StockMonitor.tsx
import { useState } from 'react';
import {
  Title, Table, Badge, Group, Modal, Select, NumberInput, Textarea,
  Button, Text, Stack, Progress, Tabs, Alert, ActionIcon, Paper, SimpleGrid,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  IconPlus, IconAlertTriangle, IconRefresh, IconPackage,
  IconBuildingFactory2, IconCheck, IconX, IconPlayerPlay, IconClipboardList,
} from '@tabler/icons-react';
import { inventoryApi, StockSummaryItem, AdjustmentRequest } from '../../api/endpoints';
import { useAuthStore, isTO, isInventory, isProduction, isAccountant } from '../../store/authStore';

export default function StockMonitor() {
  const { user } = useAuthStore();
  const to = isTO(user);
  const inv = isInventory(user);
  const prod = isProduction(user);
  const acct = isAccountant(user);
  const canManage = to || inv;
  const showFinancials = to || acct;
  const qc = useQueryClient();

  const { data: stock = [], isLoading, refetch } = useQuery({
    queryKey: ['stock-summary'],
    queryFn: inventoryApi.getStockSummary,
    refetchInterval: 30000,
  });

  const { data: adjustmentRequests = [] } = useQuery({
    queryKey: ['adjustment-requests'],
    queryFn: inventoryApi.getAdjustmentRequests,
    enabled: canManage,
    refetchInterval: 30000,
  });

  const finishedProducts = stock.filter(s => s.product_type !== 'component');

  // ── Adjustment request modal ──────────────────────────────────────────────────
  const [adjModal, { open: openAdj, close: closeAdj }] = useDisclosure(false);
  const [adjForm, setAdjForm] = useState({
    product_id: '',
    movement_type: 'receipt',
    quantity: 0,
    reason: '',
  });

  const adjust = useMutation({
    mutationFn: inventoryApi.createAdjustmentRequest,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['adjustment-requests'] });
      closeAdj();
      notifications.show({ message: 'Adjustment request submitted — awaiting TO approval', color: 'blue' });
    },
    onError: (e: any) => notifications.show({ message: e?.response?.data?.detail || 'Failed', color: 'red' }),
  });

  // ── Adjustment request review / execute ───────────────────────────────────────
  const reviewRequest = useMutation({
    mutationFn: ({ id, decision, notes }: { id: number; decision: string; notes?: string }) =>
      inventoryApi.reviewAdjustmentRequest(id, { decision, review_notes: notes }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['adjustment-requests'] });
      notifications.show({ message: 'Request reviewed', color: 'green' });
    },
    onError: (e: any) => notifications.show({ message: e?.response?.data?.detail || 'Failed', color: 'red' }),
  });

  const executeRequest = useMutation({
    mutationFn: inventoryApi.executeAdjustmentRequest,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['adjustment-requests'] });
      qc.invalidateQueries({ queryKey: ['stock-summary'] });
      notifications.show({ message: 'Adjustment executed — stock updated', color: 'green' });
    },
    onError: (e: any) => notifications.show({ message: e?.response?.data?.detail || 'Failed', color: 'red' }),
  });

  const lowStockItems = stock.filter(s => s.is_low);
  const overStockItems = stock.filter(s => s.is_over);

  const getStockColor = (item: StockSummaryItem) => {
    if (item.is_low) return 'red';
    if (item.is_over) return 'orange';
    return 'green';
  };

  const stockPercent = (item: StockSummaryItem) => {
    if (item.max_stock_level === 0) return null;
    return Math.min(100, (Number(item.on_hand) / item.max_stock_level) * 100);
  };

  // Adjustment requests are for components only — no role can request adjustments for finished goods
  const adjStock = stock.filter(s => s.product_type === 'component');
  const allProducts = adjStock.map(s => ({ value: String(s.product_id), label: `${s.sku} — ${s.name}` }));

  const pendingRequests = adjustmentRequests.filter(r => r.status === 'pending');
  const approvedRequests = adjustmentRequests.filter(r => r.status === 'approved');
  const activeRequests = [...pendingRequests, ...approvedRequests];

  // ── Shared stock table ────────────────────────────────────────────────────────
  const StockTable = ({ rows }: { rows: StockSummaryItem[] }) => (
    <Table striped highlightOnHover>
      <Table.Thead>
        <Table.Tr>
          <Table.Th>SKU</Table.Th>
          <Table.Th>Product</Table.Th>
          <Table.Th>On Hand</Table.Th>
          <Table.Th>Produced (Total)</Table.Th>
          <Table.Th>Min</Table.Th>
          <Table.Th>Max</Table.Th>
          <Table.Th>Unit</Table.Th>
          {showFinancials && <Table.Th>Cost/Unit</Table.Th>}
          {showFinancials && <Table.Th>Stock Value</Table.Th>}
          <Table.Th>Level</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {isLoading ? (
          <Table.Tr><Table.Td colSpan={showFinancials ? 10 : 8}><Text ta="center" c="dimmed">Loading…</Text></Table.Td></Table.Tr>
        ) : rows.length === 0 ? (
          <Table.Tr><Table.Td colSpan={showFinancials ? 10 : 8}><Text ta="center" c="dimmed">No products</Text></Table.Td></Table.Tr>
        ) : rows.map(item => {
          const pct = stockPercent(item);
          return (
            <Table.Tr key={item.product_id}>
              <Table.Td><Text size="sm" ff="monospace">{item.sku}</Text></Table.Td>
              <Table.Td>{item.name}</Table.Td>
              <Table.Td>
                <Badge color={getStockColor(item)} variant={item.is_low || item.is_over ? 'filled' : 'light'}>
                  {Number(item.on_hand).toFixed(2)} {item.unit_of_measure}
                </Badge>
              </Table.Td>
              <Table.Td>
                {Number(item.produced_quantity) > 0 ? (
                  <Text size="sm" c="teal" fw={600}>{Number(item.produced_quantity).toFixed(2)}</Text>
                ) : (
                  <Text size="sm" c="dimmed">—</Text>
                )}
              </Table.Td>
              <Table.Td>{item.min_stock_level || '—'}</Table.Td>
              <Table.Td>{item.max_stock_level || '—'}</Table.Td>
              <Table.Td>{item.unit_of_measure}</Table.Td>
              {showFinancials && <Table.Td>${Number(item.cost_price).toFixed(2)}</Table.Td>}
              {showFinancials && <Table.Td>${(Number(item.on_hand) * Number(item.cost_price)).toFixed(2)}</Table.Td>}
              <Table.Td w={120}>
                {pct !== null ? (
                  <Progress value={pct} color={item.is_low ? 'red' : item.is_over ? 'orange' : 'green'} size="sm" />
                ) : (
                  <Text size="xs" c="dimmed">No max set</Text>
                )}
              </Table.Td>
            </Table.Tr>
          );
        })}
      </Table.Tbody>
    </Table>
  );

  // ── Adjustment requests table ─────────────────────────────────────────────────
  const statusColor = (s: string) =>
    s === 'pending' ? 'yellow' : s === 'approved' ? 'blue' : s === 'executed' ? 'green' : 'red';

  return (
    <div>
      <Group justify="space-between" mb="lg">
        <Title order={2}>Stock Monitor</Title>
        <Group>
          <ActionIcon variant="light" onClick={() => refetch()} title="Refresh"><IconRefresh size={18} /></ActionIcon>
          {canManage && (
            <Button leftSection={<IconPlus size={16} />} variant="light" onClick={openAdj}>
              Request Adjustment
            </Button>
          )}
        </Group>
      </Group>

      {/* Summary cards — TO and Inventory only */}
      {canManage && (
        <SimpleGrid cols={showFinancials ? 3 : 2} mb="md">
          <Paper withBorder p="md" ta="center">
            <Text size="xs" c="dimmed" tt="uppercase">Total Products</Text>
            <Text fw={700} size="xl">{stock.length}</Text>
          </Paper>
          <Paper withBorder p="md" ta="center">
            <Text size="xs" c="dimmed" tt="uppercase">Finished Goods</Text>
            <Text fw={700} size="xl" c="teal">{finishedProducts.length}</Text>
          </Paper>
          {showFinancials && (
            <Paper withBorder p="md" ta="center">
              <Text size="xs" c="dimmed" tt="uppercase">Total Stock Value</Text>
              <Text fw={700} size="xl" c="blue">
                ${stock.reduce((s, i) => s + Number(i.on_hand) * Number(i.cost_price), 0).toFixed(2)}
              </Text>
            </Paper>
          )}
        </SimpleGrid>
      )}

      {canManage && lowStockItems.length > 0 && (
        <Alert icon={<IconAlertTriangle size={16} />} color="red" mb="md">
          <b>{lowStockItems.length} product(s) below minimum stock level:</b>{' '}
          {lowStockItems.map(i => i.name).join(', ')}
        </Alert>
      )}
      {canManage && overStockItems.length > 0 && (
        <Alert icon={<IconAlertTriangle size={16} />} color="orange" mb="md">
          <b>{overStockItems.length} product(s) above maximum stock level:</b>{' '}
          {overStockItems.map(i => i.name).join(', ')}
        </Alert>
      )}

      <Tabs defaultValue={canManage ? 'all' : 'finished'}>
        <Tabs.List mb="md">
          {canManage && (
            <Tabs.Tab value="all" leftSection={<IconPackage size={16} />}>
              All Stock ({stock.length})
            </Tabs.Tab>
          )}
          <Tabs.Tab value="finished" leftSection={<IconBuildingFactory2 size={16} />}>
            Finished Products ({finishedProducts.length})
          </Tabs.Tab>
          {(canManage || prod) && (
            <Tabs.Tab value="components" leftSection={<IconPackage size={16} />}>
              Components ({adjStock.length})
            </Tabs.Tab>
          )}
          {canManage && (
            <Tabs.Tab
              value="requests"
              leftSection={<IconClipboardList size={16} />}
              color={activeRequests.length > 0 ? 'orange' : undefined}
            >
              Adj. Requests{activeRequests.length > 0 ? ` (${activeRequests.length})` : ''}
            </Tabs.Tab>
          )}
        </Tabs.List>

        {canManage && (
          <Tabs.Panel value="all">
            <StockTable rows={stock} />
          </Tabs.Panel>
        )}

        <Tabs.Panel value="finished">
          {finishedProducts.length === 0 ? (
            <Text ta="center" c="dimmed" py="xl">
              No finished products yet. Once Production executes production orders, finished goods will appear here.
            </Text>
          ) : (
            <>
              {prod && !canManage && (
                <SimpleGrid cols={2} mb="md">
                  <Paper withBorder p="md" ta="center">
                    <Text size="xs" c="dimmed" tt="uppercase">Finished Product Types</Text>
                    <Text fw={700} size="xl" c="teal">{finishedProducts.length}</Text>
                  </Paper>
                  <Paper withBorder p="md" ta="center">
                    <Text size="xs" c="dimmed" tt="uppercase">Total Units Produced</Text>
                    <Text fw={700} size="xl" c="blue">
                      {finishedProducts.reduce((s, i) => s + Number(i.produced_quantity), 0).toFixed(2)}
                    </Text>
                  </Paper>
                </SimpleGrid>
              )}
              <StockTable rows={finishedProducts} />
            </>
          )}
        </Tabs.Panel>

        {(canManage || prod) && (
          <Tabs.Panel value="components">
            {adjStock.length === 0 ? (
              <Text ta="center" c="dimmed" py="xl">No components in stock.</Text>
            ) : (
              <StockTable rows={adjStock} />
            )}
          </Tabs.Panel>
        )}

        {canManage && (
          <Tabs.Panel value="requests">
            {adjustmentRequests.length === 0 ? (
              <Text ta="center" c="dimmed" py="xl">No adjustment requests yet.</Text>
            ) : (
              <>
                {pendingRequests.length > 0 && to && (
                  <Alert icon={<IconAlertTriangle size={16} />} color="yellow" mb="md">
                    <b>{pendingRequests.length} pending request(s)</b> awaiting your review.
                  </Alert>
                )}
                {approvedRequests.length > 0 && (
                  <Alert icon={<IconAlertTriangle size={16} />} color="blue" mb="md">
                    <b>{approvedRequests.length} approved request(s)</b> ready to execute.
                  </Alert>
                )}
                <Table striped highlightOnHover>
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>Product</Table.Th>
                      <Table.Th>SKU</Table.Th>
                      <Table.Th>Type</Table.Th>
                      <Table.Th>Qty</Table.Th>
                      <Table.Th>Reason</Table.Th>
                      <Table.Th>Status</Table.Th>
                      <Table.Th>Requested By</Table.Th>
                      <Table.Th>Actions</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {adjustmentRequests.map((req: AdjustmentRequest) => (
                      <Table.Tr key={req.id}>
                        <Table.Td>{req.product_name}</Table.Td>
                        <Table.Td><Text size="sm" ff="monospace">{req.product_sku}</Text></Table.Td>
                        <Table.Td>
                          <Badge variant="light" color={req.movement_type === 'receipt' ? 'green' : req.movement_type === 'issue' ? 'red' : 'gray'}>
                            {req.movement_type}
                          </Badge>
                        </Table.Td>
                        <Table.Td>{Number(req.quantity).toFixed(2)}</Table.Td>
                        <Table.Td>
                          <Text size="sm" c="dimmed" maw={200} truncate>{req.reason || '—'}</Text>
                        </Table.Td>
                        <Table.Td>
                          <Badge color={statusColor(req.status)}>{req.status}</Badge>
                        </Table.Td>
                        <Table.Td>{req.requested_by_name || '—'}</Table.Td>
                        <Table.Td>
                          <Group gap="xs">
                            {req.status === 'pending' && to && (
                              <>
                                <Button
                                  size="xs"
                                  color="green"
                                  variant="light"
                                  leftSection={<IconCheck size={12} />}
                                  loading={reviewRequest.isPending}
                                  onClick={() => reviewRequest.mutate({ id: req.id, decision: 'approved' })}
                                >
                                  Approve
                                </Button>
                                <Button
                                  size="xs"
                                  color="red"
                                  variant="light"
                                  leftSection={<IconX size={12} />}
                                  loading={reviewRequest.isPending}
                                  onClick={() => reviewRequest.mutate({ id: req.id, decision: 'denied' })}
                                >
                                  Deny
                                </Button>
                              </>
                            )}
                            {req.status === 'approved' && (to || inv) && (
                              <Button
                                size="xs"
                                color="teal"
                                variant="filled"
                                leftSection={<IconPlayerPlay size={12} />}
                                loading={executeRequest.isPending}
                                onClick={() => executeRequest.mutate(req.id)}
                              >
                                Execute
                              </Button>
                            )}
                          </Group>
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </>
            )}
          </Tabs.Panel>
        )}
      </Tabs>

      {/* ── Request Stock Adjustment Modal ── */}
      <Modal opened={adjModal} onClose={closeAdj} title="Request Stock Adjustment">
        <Stack>
          <Alert icon={<IconAlertTriangle size={14} />} color="yellow" p="xs">
            This request will be sent to the Technical Officer for review before stock is updated.
          </Alert>
          <Select
            label="Component / Raw Material"
            data={allProducts}
            value={adjForm.product_id}
            onChange={v => setAdjForm(f => ({ ...f, product_id: v || '' }))}
            searchable
            required
          />
          <Select
            label="Adjustment Type"
            data={[
              { value: 'receipt', label: 'Receipt (add stock)' },
              { value: 'issue', label: 'Issue (remove stock)' },
              { value: 'adjustment', label: 'Correction (positive = add, negative = remove)' },
            ]}
            value={adjForm.movement_type}
            onChange={v => setAdjForm(f => ({ ...f, movement_type: v || 'receipt' }))}
          />
          <NumberInput
            label="Quantity"
            description={adjForm.movement_type === 'issue' ? 'Positive — will be deducted from stock' : 'Units to add/remove'}
            value={adjForm.quantity}
            allowDecimal={false}
            onChange={v => setAdjForm(f => ({ ...f, quantity: Number(v) || 0 }))}
          />
          <Textarea
            label="Reason"
            description="Explain why this adjustment is needed"
            value={adjForm.reason}
            onChange={e => setAdjForm(f => ({ ...f, reason: e.target.value }))}
          />
          <Button
            onClick={() => adjust.mutate({
              product_id: Number(adjForm.product_id),
              movement_type: adjForm.movement_type,
              quantity: adjForm.movement_type === 'issue' ? -Math.abs(adjForm.quantity) : adjForm.quantity,
              reason: adjForm.reason || undefined,
            })}
            loading={adjust.isPending}
            disabled={!adjForm.product_id}
          >
            Submit Request
          </Button>
        </Stack>
      </Modal>

    </div>
  );
}
