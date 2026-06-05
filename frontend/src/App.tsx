// frontend/src/App.tsx
import { useEffect, useState } from 'react';
import { Routes, Route, Navigate, Link, useLocation } from 'react-router-dom';
import { AppShell, Burger, Group, NavLink, Text, Button, Badge, ActionIcon, useMantineColorScheme, useComputedColorScheme } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import {
  IconHome, IconPackage, IconShoppingCart, IconFileInvoice, IconUsers,
  IconLogout, IconBriefcase, IconTool, IconBuildingWarehouse, IconReceipt,
  IconHistory, IconTruck, IconSun, IconMoon,
} from '@tabler/icons-react';
import { useAuthStore, isTO, isInventory, isProduction, isAccountant, getUserDept } from './store/authStore';
import { authApi, notificationApi } from './api/endpoints';
import { useQuery } from '@tanstack/react-query';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import ProductList from './pages/inventory/ProductList';
import BOMList from './pages/inventory/BOMList';
import StockMonitor from './pages/inventory/StockMonitor';
import UsersRoles from './pages/admin/UsersRoles';
import SalesOrders from './pages/sales/SalesOrders';
import Projects from './pages/projects/Projects';
import ProductionOrders from './pages/production/ProductionOrders';
import Invoices from './pages/billing/Invoices';
import DeliveryNotes from './pages/projects/DeliveryNotes';
import CommandPalette from './components/CommandPalette';
import SessionExpiryBanner from './components/SessionExpiryBanner';
import ErrorBoundary from './components/ErrorBoundary';
import AuditLog from './pages/admin/AuditLog';

function App() {
  const [opened, { toggle }] = useDisclosure();
  const { setColorScheme } = useMantineColorScheme();
  const computedColorScheme = useComputedColorScheme('light');
  const toggleColorScheme = () => setColorScheme(computedColorScheme === 'dark' ? 'light' : 'dark');
  const { token, user, _hasHydrated, setAuth, logout: storeLogout } = useAuthStore();

  const logout = async () => {
    try { await authApi.logout(); } catch { /* ignore */ }
    storeLogout();
  };
  const location = useLocation();
  const [tokenChecked, setTokenChecked] = useState(false);

  const to = isTO(user);
  const inv = isInventory(user);
  const prod = isProduction(user);
  const acct = isAccountant(user);
  const dept = getUserDept(user);

  // Feature 5: notification counts — poll every 30s
  const { data: notifCounts } = useQuery({
    queryKey: ['notification-counts'],
    queryFn: notificationApi.getCounts,
    enabled: !!token && !!user,
    refetchInterval: 30000,
  });

  useEffect(() => {
    if (!_hasHydrated) return;
    if (!token) { setTokenChecked(true); return; }
    authApi.me()
      .then((freshUser) => { setAuth(token, freshUser); setTokenChecked(true); })
      .catch(() => { authApi.logout().catch(() => {}); logout(); setTokenChecked(true); });
  }, [_hasHydrated]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!_hasHydrated || !tokenChecked) return null;
  if (!token || !user) return <Login />;

  const active = (path: string) => location.pathname === path || location.pathname.startsWith(path + '/');

  const deptColor = dept === 'to' ? 'blue' : dept === 'accountant' ? 'violet' : dept === 'inventory' ? 'teal' : dept === 'production' ? 'orange' : 'gray';
  const deptLabel = dept === 'to' ? 'Technical Officer' : dept === 'accountant' ? 'Accountant' : dept === 'inventory' ? 'Inventory' : dept === 'production' ? 'Production' : 'User';

  const pendingPO = notifCounts?.pending_production_orders ?? 0;
  const pendingAdj = notifCounts?.pending_adjustment_requests ?? 0;
  const pendingInv = notifCounts?.invoices_pending_review ?? 0;
  const acctPendingInv = notifCounts?.invoices_pending_review ?? 0;

  return (
    <>
      <CommandPalette />
      <SessionExpiryBanner />
      <AppShell
        header={{ height: 60 }}
        navbar={{ width: 250, breakpoint: 'sm', collapsed: { mobile: !opened } }}
        padding="md"
      >
        <AppShell.Header>
          <Group h="100%" px="md" justify="space-between">
            <Group>
              <Burger opened={opened} onClick={toggle} hiddenFrom="sm" size="sm" />
              <span style={{ fontSize: 20, fontWeight: 900, letterSpacing: 1, lineHeight: 1 }}>
                <span style={{ color: '#0033A0' }}>FRIGO</span><span style={{ color: '#CC2222' }}>ARABIA</span>
              </span>
            </Group>
            <Group>
              <Text size="sm" c="dimmed">{user.full_name || user.username}</Text>
              <Badge variant="light" color={deptColor}>{deptLabel}</Badge>
              <ActionIcon variant="subtle" color="gray" onClick={toggleColorScheme} title="Toggle light/dark mode">
                {computedColorScheme === 'dark' ? <IconSun size={18} /> : <IconMoon size={18} />}
              </ActionIcon>
              <Button variant="subtle" color="gray" size="sm" leftSection={<IconLogout size={16} />} onClick={logout}>
                Logout
              </Button>
            </Group>
          </Group>
        </AppShell.Header>

        <AppShell.Navbar p="md">
          <NavLink component={Link} to="/" label="Dashboard" leftSection={<IconHome size={20} />} active={location.pathname === '/'} />

          <NavLink component={Link} to="/inventory/products" label="Products" leftSection={<IconPackage size={20} />} active={active('/inventory/products')} />

          {(to || prod) && (
            <NavLink component={Link} to="/inventory/boms" label="BOMs" leftSection={<IconFileInvoice size={20} />} active={active('/inventory/boms')} />
          )}

          {(to || inv || prod) && (
            <NavLink component={Link} to="/inventory/stock" label="Stock Monitor"
              leftSection={<IconBuildingWarehouse size={20} />} active={active('/inventory/stock')}
              rightSection={pendingAdj > 0 ? <Badge size="xs" color="orange" variant="filled">{pendingAdj}</Badge> : undefined}
            />
          )}

          <NavLink component={Link} to="/projects" label="Projects & Work Orders"
            leftSection={<IconBriefcase size={20} />} active={active('/projects')} />

          <NavLink component={Link} to="/production/orders" label="Production Orders"
            leftSection={<IconTool size={20} />} active={active('/production/orders')}
            rightSection={(to || prod) && pendingPO > 0 ? <Badge size="xs" color="yellow" variant="filled">{pendingPO}</Badge> : undefined}
          />

          {(to || inv) && (
            <NavLink component={Link} to="/delivery-notes" label="Delivery Notes"
              leftSection={<IconTruck size={20} />} active={active('/delivery-notes')} />
          )}

          {(to || inv) && (
            <NavLink component={Link} to="/sales/orders" label="Sales Orders"
              leftSection={<IconShoppingCart size={20} />} active={active('/sales/orders')} />
          )}

          {(to || acct) && (
            <NavLink component={Link} to="/billing/invoices" label="Invoices & Billing"
              leftSection={<IconReceipt size={20} />} active={active('/billing/invoices')}
              rightSection={
                (to && pendingInv > 0) ? <Badge size="xs" color="red" variant="filled">{pendingInv}</Badge>
                : (acct && acctPendingInv > 0) ? <Badge size="xs" color="orange" variant="filled">{acctPendingInv}</Badge>
                : undefined
              }
            />
          )}

          {(user.is_superuser || to) && (
            <NavLink component={Link} to="/admin/users" label="Users & Roles" leftSection={<IconUsers size={20} />} active={active('/admin/users')} />
          )}
          {(user.is_superuser || to) && (
            <NavLink component={Link} to="/admin/audit-log" label="Audit Log" leftSection={<IconHistory size={20} />} active={active('/admin/audit-log')} />
          )}
        </AppShell.Navbar>

        <AppShell.Main>
          <ErrorBoundary>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/inventory/products" element={<ProductList />} />
              <Route path="/inventory/boms" element={<BOMList />} />
              <Route path="/inventory/stock" element={<StockMonitor />} />
              <Route path="/projects" element={<Projects />} />
              <Route path="/production/orders" element={<ProductionOrders />} />
              <Route path="/sales/orders" element={<SalesOrders />} />
              <Route path="/billing/invoices" element={<Invoices />} />
              <Route path="/delivery-notes" element={<DeliveryNotes />} />
              <Route path="/admin/users" element={<UsersRoles />} />
              <Route path="/admin/audit-log" element={<AuditLog />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </ErrorBoundary>
        </AppShell.Main>
      </AppShell>
    </>
  );
}

export default App;
