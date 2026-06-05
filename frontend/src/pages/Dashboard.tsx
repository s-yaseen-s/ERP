// frontend/src/pages/Dashboard.tsx
import { Title, Group, Paper, Text, ThemeIcon, Skeleton, Table, Badge, Progress, SimpleGrid, Stack, Divider, Alert } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import {
  IconPackage, IconCurrencyDollar, IconFileInvoice,
  IconBriefcase, IconTool, IconAlertTriangle, IconTrendingUp,
  IconCoin, IconAlertCircle,
} from '@tabler/icons-react';
import { statsApi, inventoryApi, productionApi, notificationApi } from '../api/endpoints';
import { useAuthStore, isTO, isInventory, isProduction, isAccountant } from '../store/authStore';

interface StatCardProps {
  title: string;
  value: string | number;
  icon: React.ReactNode;
  color: string;
  sub?: string;
  loading?: boolean;
}

function StatCard({ title, value, icon, color, sub, loading }: StatCardProps) {
  return (
    <Paper withBorder p="md" radius="md">
      <Group justify="space-between">
        <div>
          <Text size="xs" c="dimmed" tt="uppercase" fw={700}>{title}</Text>
          {loading ? <Skeleton height={32} mt={4} width={80} /> : (
            <Text fw={700} size="xl" mt={4}>{value}</Text>
          )}
          {sub && !loading && <Text size="xs" c="dimmed" mt={2}>{sub}</Text>}
        </div>
        <ThemeIcon color={color} size={48} radius="md" variant="light">
          {icon}
        </ThemeIcon>
      </Group>
    </Paper>
  );
}

// ── TO Dashboard ──────────────────────────────────────────────────────────────
function TODashboard() {
  const { user } = useAuthStore();
  const { data: stats, isLoading } = useQuery({ queryKey: ['stats'], queryFn: statsApi.get });
  const { data: stock = [] } = useQuery({ queryKey: ['stock-summary'], queryFn: inventoryApi.getStockSummary });
  const { data: notifCounts } = useQuery({ queryKey: ['notification-counts'], queryFn: notificationApi.getCounts });

  const lowStock = stock.filter(s => s.is_low);
  const totalStockValue = stock.reduce((s, i) => s + Number(i.on_hand) * Number(i.cost_price), 0);

  const profit = stats?.profit ?? 0;
  const revenue = stats?.total_revenue ?? 0;
  const materialCost = stats?.total_material_cost ?? 0;
  const overhead = stats?.total_overhead ?? 0;
  const profitMargin = revenue > 0 ? (profit / revenue) * 100 : 0;

  return (
    <Stack>
      <Title order={2}>{isAccountant(user) ? 'Accountant Dashboard' : 'Technical Officer Dashboard'}</Title>

      {(isTO(user) || isAccountant(user)) && (notifCounts?.uninvoiced_completed ?? 0) > 0 && (
        <Alert icon={<IconAlertCircle size={16} />} color="orange" mb="md">
          {notifCounts!.uninvoiced_completed} completed delivery note(s) or sales order(s) have no associated paid invoice. Create and mark invoices as paid to reflect revenue.
        </Alert>
      )}

      <SimpleGrid cols={{ base: 2, sm: 3, lg: 4 }} spacing="md">
        <StatCard title="Total Products" value={stats?.total_products ?? 0} icon={<IconPackage size={24} />} color="blue" loading={isLoading} />
        <StatCard title="Active Work Orders" value={stats?.active_work_orders ?? 0} icon={<IconBriefcase size={24} />} color="orange" loading={isLoading} />
        <StatCard title="Pending Production" value={stats?.pending_production ?? 0} icon={<IconTool size={24} />} color="yellow" sub="Awaiting your approval" loading={isLoading} />
        <StatCard title="BOMs Defined" value={stats?.total_boms ?? 0} icon={<IconFileInvoice size={24} />} color="violet" loading={isLoading} />
        <StatCard title="Gross Sales" value={`$${revenue.toFixed(2)}`} icon={<IconCurrencyDollar size={24} />} color="blue" loading={isLoading} />
        <StatCard title="Material Costs (COGS)" value={`$${materialCost.toFixed(2)}`} icon={<IconCoin size={24} />} color="red" loading={isLoading} />
        <StatCard title="Overhead Costs" value={`$${overhead.toFixed(2)}`} icon={<IconBriefcase size={24} />} color="orange" loading={isLoading} />
        <StatCard title="Net Profit" value={`$${profit.toFixed(2)}`} icon={<IconTrendingUp size={24} />} color={profit >= 0 ? 'teal' : 'red'} sub={`${profitMargin.toFixed(1)}% margin`} loading={isLoading} />
      </SimpleGrid>

      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
        <Paper withBorder p="md">
          <Text fw={700} mb="md">Profit Breakdown</Text>
          {isLoading ? <Skeleton height={120} /> : (
            <>
              <Group justify="space-between" mb={4}>
                <Text size="sm" fw={600}>Gross Sales</Text>
                <Text size="sm" c="blue" fw={700}>${revenue.toFixed(2)}</Text>
              </Group>
              <Divider my="xs" />
              <Group justify="space-between" mb={4}>
                <Text size="sm">− Material Costs (COGS)</Text>
                <Text size="sm" c="red" fw={600}>${materialCost.toFixed(2)}</Text>
              </Group>
              <Progress value={revenue > 0 ? (materialCost / revenue) * 100 : 0} color="red" size="sm" mb="sm" />
              <Group justify="space-between" mb={4}>
                <Text size="sm">− Overhead Costs</Text>
                <Text size="sm" c="orange" fw={600}>${overhead.toFixed(2)}</Text>
              </Group>
              <Progress value={revenue > 0 ? (overhead / revenue) * 100 : 0} color="orange" size="sm" mb="sm" />
              <Divider my="xs" />
              <Group justify="space-between">
                <Text fw={700} size="md">= Net Profit</Text>
                <Text fw={700} size="lg" c={profit >= 0 ? 'teal' : 'red'}>
                  ${profit.toFixed(2)} <Text span size="xs" c="dimmed">({profitMargin.toFixed(1)}%)</Text>
                </Text>
              </Group>
            </>
          )}
        </Paper>

        <Paper withBorder p="md">
          <Text fw={700} mb="md">Products Delivered</Text>
          <Text size="xs" c="dimmed" mb="sm">Physical units delivered to date — revenue reflected via paid invoices</Text>
          {isLoading ? <Skeleton height={120} /> : (
            !stats?.products_delivered?.length ? (
              <Text c="dimmed" size="sm">No deliveries yet</Text>
            ) : (
              <Table>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Product</Table.Th>
                    <Table.Th ta="right">Qty Delivered</Table.Th>
                    <Table.Th ta="right">COGS</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {stats.products_delivered.map(p => (
                    <Table.Tr key={p.product_id}>
                      <Table.Td>{p.name} <Text span size="xs" c="dimmed">({p.sku})</Text></Table.Td>
                      <Table.Td ta="right">{p.quantity_delivered.toFixed(2)}</Table.Td>
                      <Table.Td ta="right" c="red">${(p.revenue - p.profit).toFixed(2)}</Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            )
          )}
        </Paper>
      </SimpleGrid>

      {lowStock.length > 0 && (
        <Paper withBorder p="md">
          <Group mb="md">
            <IconAlertTriangle size={20} color="red" />
            <Text fw={700} c="red">Low Stock Alert ({lowStock.length} item{lowStock.length > 1 ? 's' : ''})</Text>
          </Group>
          <Table>
            <Table.Thead>
              <Table.Tr><Table.Th>SKU</Table.Th><Table.Th>Product</Table.Th><Table.Th>On Hand</Table.Th><Table.Th>Minimum</Table.Th></Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {lowStock.map(s => (
                <Table.Tr key={s.product_id}>
                  <Table.Td><Text ff="monospace" size="sm">{s.sku}</Text></Table.Td>
                  <Table.Td>{s.name}</Table.Td>
                  <Table.Td><Badge color="red">{Number(s.on_hand).toFixed(2)} {s.unit_of_measure}</Badge></Table.Td>
                  <Table.Td>{s.min_stock_level}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Paper>
      )}

      <Paper withBorder p="md">
        <Group justify="space-between">
          <div>
            <Text fw={700} mb={4}>Inventory Overview</Text>
            <Text size="sm" c="dimmed">{stock.length} products tracked</Text>
          </div>
          <div style={{ textAlign: 'right' }}>
            <Text size="xs" c="dimmed">Total Stock Value</Text>
            <Text fw={700} size="xl">${totalStockValue.toFixed(2)}</Text>
          </div>
        </Group>
      </Paper>
    </Stack>
  );
}

// ── Inventory Dashboard ────────────────────────────────────────────────────────
function InventoryDashboard() {
  const { data: stock = [], isLoading } = useQuery({
    queryKey: ['stock-summary'],
    queryFn: inventoryApi.getStockSummary,
    refetchInterval: 30000,
  });
  const { data: stats } = useQuery({ queryKey: ['stats'], queryFn: statsApi.get });

  const lowStock = stock.filter(s => s.is_low);

  return (
    <Stack>
      <Title order={2}>Inventory Dashboard</Title>

      <SimpleGrid cols={{ base: 2, sm: 3 }} spacing="md">
        <StatCard title="Total Products" value={stock.length} icon={<IconPackage size={24} />} color="blue" loading={isLoading} />
        <StatCard title="Low Stock Items" value={lowStock.length} icon={<IconAlertTriangle size={24} />} color="red" sub="Need restocking" loading={isLoading} />
        <StatCard title="Active Work Orders" value={stats?.active_work_orders ?? 0} icon={<IconBriefcase size={24} />} color="orange" sub="Pending delivery" loading={isLoading} />
      </SimpleGrid>

      {lowStock.length > 0 && (
        <Paper withBorder p="md">
          <Group mb="md">
            <IconAlertTriangle size={20} color="red" />
            <Text fw={700} c="red">Items Below Minimum Stock</Text>
          </Group>
          <Table>
            <Table.Thead>
              <Table.Tr><Table.Th>SKU</Table.Th><Table.Th>Product</Table.Th><Table.Th>On Hand</Table.Th><Table.Th>Min</Table.Th></Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {lowStock.map(s => (
                <Table.Tr key={s.product_id}>
                  <Table.Td><Text ff="monospace" size="sm">{s.sku}</Text></Table.Td>
                  <Table.Td>{s.name}</Table.Td>
                  <Table.Td><Badge color="red">{Number(s.on_hand).toFixed(2)}</Badge></Table.Td>
                  <Table.Td>{s.min_stock_level}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Paper>
      )}

      <Paper withBorder p="md">
        <Text fw={700} mb="md">All Stock Levels</Text>
        <Table striped>
          <Table.Thead>
            <Table.Tr><Table.Th>Product</Table.Th><Table.Th>On Hand</Table.Th><Table.Th>Min</Table.Th><Table.Th>Max</Table.Th><Table.Th>Status</Table.Th></Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {stock.slice(0, 20).map(s => (
              <Table.Tr key={s.product_id}>
                <Table.Td>{s.name} <Text span size="xs" c="dimmed">({s.sku})</Text></Table.Td>
                <Table.Td fw={600}>{Number(s.on_hand).toFixed(2)} {s.unit_of_measure}</Table.Td>
                <Table.Td>{s.min_stock_level || '—'}</Table.Td>
                <Table.Td>{s.max_stock_level || '—'}</Table.Td>
                <Table.Td>
                  <Badge color={s.is_low ? 'red' : s.is_over ? 'orange' : 'green'} variant="light">
                    {s.is_low ? 'Low' : s.is_over ? 'Over' : 'OK'}
                  </Badge>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Paper>
    </Stack>
  );
}

// ── Production Dashboard ──────────────────────────────────────────────────────
function ProductionDashboard() {
  const { data: orders = [], isLoading } = useQuery({
    queryKey: ['production-orders'],
    queryFn: () => productionApi.getOrders(),
  });

  const pending = orders.filter(o => o.status === 'pending');
  const approved = orders.filter(o => ['approved', 'partial_approved'].includes(o.status));
  const completed = orders.filter(o => o.status === 'completed');

  return (
    <Stack>
      <Title order={2}>Production Dashboard</Title>

      <SimpleGrid cols={{ base: 2, sm: 3 }} spacing="md">
        <StatCard title="Pending Approval" value={pending.length} icon={<IconTool size={24} />} color="yellow" sub="Awaiting TO decision" loading={isLoading} />
        <StatCard title="Ready to Execute" value={approved.length} icon={<IconTool size={24} />} color="green" sub="Approved orders" loading={isLoading} />
        <StatCard title="Completed" value={completed.length} icon={<IconPackage size={24} />} color="blue" sub="This period" loading={isLoading} />
      </SimpleGrid>

      {approved.length > 0 && (
        <Paper withBorder p="md">
          <Text fw={700} mb="md" c="green">Ready to Execute</Text>
          <Table>
            <Table.Thead>
              <Table.Tr><Table.Th>Order #</Table.Th><Table.Th>Product</Table.Th><Table.Th>Qty Approved</Table.Th><Table.Th>Work Order</Table.Th></Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {approved.map(o => (
                <Table.Tr key={o.id}>
                  <Table.Td fw={600}>{o.order_number}</Table.Td>
                  <Table.Td>{o.product_name} <Text span size="xs" c="dimmed">({o.product_sku})</Text></Table.Td>
                  <Table.Td><Badge color="green">{Number(o.quantity_approved)}</Badge></Table.Td>
                  <Table.Td>{o.work_order_number || '—'}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Paper>
      )}

      <Paper withBorder p="md">
        <Text fw={700} mb="md">Recent Orders</Text>
        <Table striped>
          <Table.Thead>
            <Table.Tr><Table.Th>Order #</Table.Th><Table.Th>Product</Table.Th><Table.Th>Qty</Table.Th><Table.Th>Status</Table.Th></Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {orders.slice(0, 10).map(o => (
              <Table.Tr key={o.id}>
                <Table.Td>{o.order_number}</Table.Td>
                <Table.Td>{o.product_name}</Table.Td>
                <Table.Td>{Number(o.quantity_requested)}</Table.Td>
                <Table.Td>
                  <Badge color={
                    o.status === 'pending' ? 'yellow' :
                    o.status === 'approved' || o.status === 'partial_approved' ? 'green' :
                    o.status === 'denied' ? 'red' :
                    o.status === 'completed' ? 'gray' : 'blue'
                  }>{o.status}</Badge>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Paper>
    </Stack>
  );
}

// ── Main export ───────────────────────────────────────────────────────────────
export default function Dashboard() {
  const { user } = useAuthStore();
  if (isTO(user)) return <TODashboard />;
  if (isAccountant(user)) return <TODashboard />;
  if (isProduction(user)) return <ProductionDashboard />;
  if (isInventory(user)) return <InventoryDashboard />;
  return <InventoryDashboard />;
}
