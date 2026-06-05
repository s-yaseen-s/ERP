// frontend/src/pages/projects/Projects.tsx
import { useState } from 'react';
import {
  Title, Button, Table, Badge, Group, Modal, TextInput, Textarea, Select,
  Tabs, NumberInput, ActionIcon, Text, Stack, Paper, Divider, Collapse,
  Grid, Card, Tooltip, Loader, Alert, Progress,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  IconPlus, IconTrash, IconEye, IconChevronDown, IconChevronRight,
  IconBriefcase, IconUser, IconPrinter, IconClipboardList, IconTruck, IconReceipt,
} from '@tabler/icons-react';
import { printWorkOrder } from '../../utils/printOrder';
import { modals } from '@mantine/modals';
import { projectsApi, inventoryApi, boqApi, Client, Project, WorkOrder } from '../../api/endpoints';
import { useAuthStore, isTO, isAccountant } from '../../store/authStore';
import { Link } from 'react-router-dom';

const STATUS_COLORS: Record<string, string> = {
  active: 'green', completed: 'blue', cancelled: 'red',
  draft: 'gray', confirmed: 'blue', in_progress: 'orange',
};

function autoProjectNumber() {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `PRJ-${ymd}-${Math.floor(Math.random() * 9000 + 1000)}`;
}
function autoWONumber() {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `WO-${ymd}-${Math.floor(Math.random() * 9000 + 1000)}`;
}
function clientLabel(c: Client) {
  const id = String(c.id).padStart(4, '0');
  return `CLT-${id} — ${c.name}`;
}

export default function Projects() {
  const { user } = useAuthStore();
  const to = isTO(user);
  const acct = isAccountant(user);
  const qc = useQueryClient();

  const { data: clients = [] } = useQuery({ queryKey: ['clients'], queryFn: projectsApi.getClients });
  const { data: projects = [] } = useQuery({ queryKey: ['projects'], queryFn: projectsApi.getProjects });
  const { data: workOrders = [] } = useQuery({ queryKey: ['work-orders'], queryFn: projectsApi.getWorkOrders });
  const { data: products = [] } = useQuery({ queryKey: ['products'], queryFn: () => inventoryApi.getProducts() });

  // Work orders only deliver finished products — exclude components/raw materials
  const finishedProducts = (products as any[]).filter(p => p.product_type !== 'component');

  const [expandedProject, setExpandedProject] = useState<number | null>(null);

  // ── Client CRUD ────────────────────────────────────────────────────────────
  const [clientModal, { open: openClient, close: closeClient }] = useDisclosure(false);
  const [clientForm, setClientForm] = useState({ name: '', contact_person: '', email: '', phone: '', address: '' });

  const createClient = useMutation({
    mutationFn: projectsApi.createClient,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['clients'] }); closeClient(); setClientForm({ name: '', contact_person: '', email: '', phone: '', address: '' }); notifications.show({ message: 'Client created', color: 'green' }); },
    onError: (e: any) => notifications.show({ message: e?.response?.data?.detail || 'Failed', color: 'red' }),
  });

  const deleteClient = useMutation({
    mutationFn: projectsApi.deleteClient,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['clients'] }),
  });

  // ── Project CRUD ────────────────────────────────────────────────────────────
  const [projModal, { open: openProj, close: closeProj }] = useDisclosure(false);
  const [projForm, setProjForm] = useState({ project_number: '', name: '', client_id: '', status: 'active', start_date: '', end_date: '', notes: '' });

  const createProject = useMutation({
    mutationFn: projectsApi.createProject,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['projects'] }); closeProj(); notifications.show({ message: 'Project created', color: 'green' }); },
    onError: (e: any) => notifications.show({ message: e?.response?.data?.detail || 'Failed', color: 'red' }),
  });

  const updateProjectStatus = useMutation({
    mutationFn: ({ id, status }: { id: number; status: string }) => projectsApi.updateProject({ id, status }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['projects'] }),
  });

  const deleteProject = useMutation({
    mutationFn: projectsApi.deleteProject,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['projects'] }),
    onError: () => notifications.show({ message: 'Delete failed', color: 'red' }),
  });

  // ── Work Order CRUD ────────────────────────────────────────────────────────
  const [woModal, { open: openWO, close: closeWO }] = useDisclosure(false);
  const [woDetailModal, { open: openWODetail, close: closeWODetail }] = useDisclosure(false);
  const [selectedWO, setSelectedWO] = useState<WorkOrder | null>(null);
  const [woForm, setWoForm] = useState({ work_order_number: '', project_id: '', overhead_cost: 0, notes: '' });
  const [woLines, setWoLines] = useState<{ product_id: string; quantity_requested: number; unit_price: number }[]>([]);

  const openWOWithProject = (projectId?: number) => {
    setWoForm({ work_order_number: autoWONumber(), project_id: projectId ? String(projectId) : '', overhead_cost: 0, notes: '' });
    setWoLines([]);
    openWO();
  };

  const createWorkOrder = useMutation({
    mutationFn: projectsApi.createWorkOrder,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['work-orders'] }); closeWO(); notifications.show({ message: 'Work order created', color: 'green' }); },
    onError: (e: any) => notifications.show({ message: e?.response?.data?.detail || 'Failed', color: 'red' }),
  });

  const updateWOStatus = useMutation({
    mutationFn: ({ id, status }: { id: number; status: string }) =>
      projectsApi.updateWorkOrder({ id, status }),
    onSuccess: (updated: WorkOrder) => {
      qc.invalidateQueries({ queryKey: ['work-orders'] });
      setSelectedWO(updated);
    },
    onError: (e: any) => notifications.show({ message: e?.response?.data?.detail || 'Failed', color: 'red' }),
  });

  const WO_NEXT: Record<string, { label: string; status: string; color: string }[]> = {
    draft:       [{ label: 'Start', status: 'in_progress', color: 'blue' }, { label: 'Cancel', status: 'cancelled', color: 'red' }],
    in_progress: [{ label: 'Complete', status: 'completed', color: 'green' }, { label: 'Cancel', status: 'cancelled', color: 'red' }],
    completed:   [],
    cancelled:   [],
  };

  const deleteWorkOrder = useMutation({
    mutationFn: projectsApi.deleteWorkOrder,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['work-orders'] }),
  });

  const submitWO = () => {
    const lines = woLines.filter(l => l.product_id).map(l => ({
      product_id: Number(l.product_id),
      quantity_requested: l.quantity_requested,
      unit_price: l.unit_price,
    }));
    createWorkOrder.mutate({
      work_order_number: woForm.work_order_number,
      project_id: woForm.project_id ? Number(woForm.project_id) : undefined,
      overhead_cost: woForm.overhead_cost,
      notes: woForm.notes,
      lines,
    });
  };

  const showPrices = to || acct;
  const fmt = (v: number | null | undefined) => v != null ? `$${Number(v).toFixed(2)}` : '—';
  const woTotal = (wo: WorkOrder) =>
    wo.lines.reduce((s, l) => s + l.quantity_requested * (l.unit_price ?? 0), 0) + Number(wo.overhead_cost ?? 0);

  const woForProject = (pid: number) => workOrders.filter(w => w.project_id === pid);

  // ── BOQ ────────────────────────────────────────────────────────────────────
  const [boqProjectId, setBoqProjectId] = useState<string | null>(null);
  const { data: boqData, isFetching: boqLoading } = useQuery({
    queryKey: ['boq', boqProjectId],
    queryFn: () => boqApi.get(Number(boqProjectId)),
    enabled: !!boqProjectId,
  });

  const confirmDeleteProject = (p: Project) => modals.openConfirmModal({
    title: 'Delete project',
    children: `Delete project "${p.name}"? This cannot be undone.`,
    labels: { confirm: 'Delete', cancel: 'Cancel' },
    confirmProps: { color: 'red' },
    onConfirm: () => deleteProject.mutate(p.id),
  });

  return (
    <div>
      <Title order={2} mb="lg">Projects & Work Orders</Title>

      <Tabs defaultValue="projects">
        <Tabs.List mb="md">
          <Tabs.Tab value="projects" leftSection={<IconBriefcase size={16} />}>Projects</Tabs.Tab>
          <Tabs.Tab value="clients" leftSection={<IconUser size={16} />}>Clients</Tabs.Tab>
          <Tabs.Tab value="boq" leftSection={<IconClipboardList size={16} />}>BOQ</Tabs.Tab>
        </Tabs.List>

        {/* ── Projects tab ── */}
        <Tabs.Panel value="projects">
          {to && (
            <Button leftSection={<IconPlus size={16} />} onClick={() => { setProjForm({ project_number: autoProjectNumber(), name: '', client_id: '', status: 'active', start_date: '', end_date: '', notes: '' }); openProj(); }} mb="md">
              New Project
            </Button>
          )}

          <Stack gap="sm">
            {projects.length === 0 && <Text c="dimmed" ta="center" py="xl">No projects yet</Text>}
            {projects.map(p => {
              const projectWOs = woForProject(p.id);
              const expanded = expandedProject === p.id;
              return (
                <Card key={p.id} withBorder padding="md" radius="md">
                  <Group justify="space-between" wrap="nowrap">
                    <Group gap="sm" style={{ flex: 1, minWidth: 0 }}>
                      <ActionIcon variant="subtle" onClick={() => setExpandedProject(expanded ? null : p.id)}>
                        {expanded ? <IconChevronDown size={16} /> : <IconChevronRight size={16} />}
                      </ActionIcon>
                      <div style={{ minWidth: 0 }}>
                        <Group gap="xs" mb={2}>
                          <Text fw={700}>{p.project_number}</Text>
                          <Badge color={STATUS_COLORS[p.status] || 'gray'} size="sm">{p.status}</Badge>
                          {p.client_name && (
                            <Badge variant="outline" size="sm" color="blue">
                              CLT-{String(p.client_id).padStart(4, '0')} · {p.client_name}
                            </Badge>
                          )}
                        </Group>
                        <Text size="sm">{p.name}</Text>
                        {(p.start_date || p.end_date) && (
                          <Text size="xs" c="dimmed">{p.start_date || '—'} → {p.end_date || '—'}</Text>
                        )}
                      </div>
                    </Group>
                    <Group gap="xs" wrap="nowrap">
                      <Badge variant="light" color="blue">{projectWOs.length} WO{projectWOs.length !== 1 ? 's' : ''}</Badge>
                      {to && (
                        <>
                          <Select
                            size="xs"
                            value={p.status}
                            data={['active', 'completed', 'cancelled'].map(s => ({ value: s, label: s }))}
                            onChange={v => v && updateProjectStatus.mutate({ id: p.id, status: v })}
                            w={110}
                          />
                          <Tooltip label="Add Work Order">
                            <ActionIcon variant="light" color="blue" onClick={() => openWOWithProject(p.id)}>
                              <IconPlus size={16} />
                            </ActionIcon>
                          </Tooltip>
                          <ActionIcon color="red" variant="subtle" onClick={() => confirmDeleteProject(p)}>
                            <IconTrash size={16} />
                          </ActionIcon>
                        </>
                      )}
                    </Group>
                  </Group>

                  <Collapse in={expanded}>
                    <Divider my="sm" />
                    {projectWOs.length === 0 ? (
                      <Text size="sm" c="dimmed" pl="xl">No work orders in this project yet.{to && ' Click + to add one.'}</Text>
                    ) : (
                      <Table striped>
                        <Table.Thead>
                          <Table.Tr>
                            <Table.Th>WO Number</Table.Th>
                            <Table.Th>Status</Table.Th>
                            <Table.Th>Products</Table.Th>
                            <Table.Th>Overhead</Table.Th>
                            <Table.Th>Total</Table.Th>
                            <Table.Th>Delivery</Table.Th>
                            <Table.Th></Table.Th>
                          </Table.Tr>
                        </Table.Thead>
                        <Table.Tbody>
                          {projectWOs.map(wo => {
                            const allDelivered = wo.lines.every(l => l.quantity_delivered >= l.quantity_requested);
                            const anyDelivered = wo.lines.some(l => l.quantity_delivered > 0);
                            return (
                              <Table.Tr key={wo.id}>
                                <Table.Td fw={600}>{wo.work_order_number}</Table.Td>
                                <Table.Td><Badge color={STATUS_COLORS[wo.status] || 'gray'} size="sm">{wo.status}</Badge></Table.Td>
                                <Table.Td>{wo.lines.length}</Table.Td>
                                <Table.Td>{fmt(wo.overhead_cost)}</Table.Td>
                                <Table.Td>{showPrices ? `$${woTotal(wo).toFixed(2)}` : '—'}</Table.Td>
                                <Table.Td>
                                  <Badge color={allDelivered ? 'green' : anyDelivered ? 'yellow' : 'gray'} size="sm" variant="light">
                                    {allDelivered ? 'Complete' : anyDelivered ? 'Partial' : 'Pending'}
                                  </Badge>
                                </Table.Td>
                                <Table.Td>
                                  <Group gap="xs">
                                    <ActionIcon variant="subtle" size="sm" onClick={() => { setSelectedWO(wo); openWODetail(); }}>
                                      <IconEye size={14} />
                                    </ActionIcon>
                                    {to && (
                                      <ActionIcon color="red" variant="subtle" size="sm" onClick={() => deleteWorkOrder.mutate(wo.id)}>
                                        <IconTrash size={14} />
                                      </ActionIcon>
                                    )}
                                  </Group>
                                </Table.Td>
                              </Table.Tr>
                            );
                          })}
                        </Table.Tbody>
                      </Table>
                    )}
                  </Collapse>
                </Card>
              );
            })}
          </Stack>

          {/* Standalone WOs (no project) */}
          {to && (
            <Group mt="md">
              <Button variant="light" leftSection={<IconPlus size={16} />} onClick={() => openWOWithProject(undefined)}>
                New Standalone Work Order
              </Button>
              <Button variant="light" color="teal" leftSection={<IconTruck size={16} />} component={Link} to="/delivery-notes">
                Delivery Notes
              </Button>
            </Group>
          )}

          {workOrders.filter(w => !w.project_id).length > 0 && (
            <Paper withBorder mt="sm" p="md">
              <Text fw={600} mb="sm" c="dimmed">Unassigned Work Orders</Text>
              <Table striped>
                <Table.Thead>
                  <Table.Tr><Table.Th>WO Number</Table.Th><Table.Th>Status</Table.Th><Table.Th>Total</Table.Th><Table.Th></Table.Th></Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {workOrders.filter(w => !w.project_id).map(wo => (
                    <Table.Tr key={wo.id}>
                      <Table.Td fw={600}>{wo.work_order_number}</Table.Td>
                      <Table.Td><Badge color={STATUS_COLORS[wo.status] || 'gray'} size="sm">{wo.status}</Badge></Table.Td>
                      <Table.Td>${woTotal(wo).toFixed(2)}</Table.Td>
                      <Table.Td>
                        <ActionIcon variant="subtle" size="sm" onClick={() => { setSelectedWO(wo); openWODetail(); }}>
                          <IconEye size={14} />
                        </ActionIcon>
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Paper>
          )}
        </Tabs.Panel>

        {/* ── BOQ tab ── */}
        <Tabs.Panel value="boq">
          <Stack>
            <Group>
              <Select
                label="Select Project"
                placeholder="Choose a project…"
                data={projects.map(p => ({ value: String(p.id), label: `${p.project_number} — ${p.name}` }))}
                value={boqProjectId}
                onChange={setBoqProjectId}
                searchable
                clearable
                w={380}
              />
              {boqLoading && <Loader size="sm" mt="xl" />}
            </Group>

            {boqData && (
              <>
                <Group justify="space-between">
                  <Text fw={600}>{boqData.project_name} — Bill of Quantities</Text>
                  <Badge variant="light" color="blue">{boqData.total_items} item{boqData.total_items !== 1 ? 's' : ''}</Badge>
                </Group>
                {boqData.lines.length === 0 ? (
                  <Alert color="gray">No work orders with product lines found for this project.</Alert>
                ) : (
                  <Table striped highlightOnHover withTableBorder>
                    <Table.Thead>
                      <Table.Tr>
                        <Table.Th>SKU</Table.Th>
                        <Table.Th>Product / Component</Table.Th>
                        <Table.Th>Total Quantity</Table.Th>
                        <Table.Th>Unit</Table.Th>
                      </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                      {boqData.lines.map((line, i) => (
                        <Table.Tr key={i}>
                          <Table.Td ff="monospace">{line.sku || '—'}</Table.Td>
                          <Table.Td fw={500}>{line.name}</Table.Td>
                          <Table.Td fw={700} c="blue">{line.total_quantity}</Table.Td>
                          <Table.Td c="dimmed">{line.unit_of_measure}</Table.Td>
                        </Table.Tr>
                      ))}
                    </Table.Tbody>
                  </Table>
                )}
              </>
            )}

            {!boqProjectId && (
              <Text c="dimmed" ta="center" py="xl">Select a project above to view its Bill of Quantities.</Text>
            )}
          </Stack>
        </Tabs.Panel>

        {/* ── Clients tab ── */}
        <Tabs.Panel value="clients">
          {to && (
            <Button leftSection={<IconPlus size={16} />} onClick={openClient} mb="md">
              New Client
            </Button>
          )}
          <Table striped highlightOnHover>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Client ID</Table.Th>
                <Table.Th>Name</Table.Th>
                <Table.Th>Contact</Table.Th>
                <Table.Th>Email</Table.Th>
                <Table.Th>Phone</Table.Th>
                <Table.Th>Projects</Table.Th>
                {to && <Table.Th></Table.Th>}
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {clients.map(c => (
                <Table.Tr key={c.id}>
                  <Table.Td>
                    <Badge variant="outline" ff="monospace">CLT-{String(c.id).padStart(4, '0')}</Badge>
                  </Table.Td>
                  <Table.Td fw={600}>{c.name}</Table.Td>
                  <Table.Td>{c.contact_person || '—'}</Table.Td>
                  <Table.Td>{c.email || '—'}</Table.Td>
                  <Table.Td>{c.phone || '—'}</Table.Td>
                  <Table.Td>{projects.filter(p => p.client_id === c.id).length}</Table.Td>
                  {to && (
                    <Table.Td>
                      <ActionIcon color="red" variant="subtle" onClick={() => modals.openConfirmModal({
                        title: 'Delete client',
                        children: `Delete "${c.name}"?`,
                        labels: { confirm: 'Delete', cancel: 'Cancel' },
                        confirmProps: { color: 'red' },
                        onConfirm: () => deleteClient.mutate(c.id),
                      })}>
                        <IconTrash size={16} />
                      </ActionIcon>
                    </Table.Td>
                  )}
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Tabs.Panel>
      </Tabs>

      {/* ── Create Client Modal ── */}
      <Modal opened={clientModal} onClose={closeClient} title="New Client">
        <Stack>
          <TextInput label="Company Name" required value={clientForm.name} onChange={e => setClientForm(f => ({ ...f, name: e.target.value }))} />
          <TextInput label="Contact Person" value={clientForm.contact_person} onChange={e => setClientForm(f => ({ ...f, contact_person: e.target.value }))} />
          <TextInput label="Email" value={clientForm.email} onChange={e => setClientForm(f => ({ ...f, email: e.target.value }))} />
          <TextInput label="Phone" value={clientForm.phone} onChange={e => setClientForm(f => ({ ...f, phone: e.target.value }))} />
          <Textarea label="Address" value={clientForm.address} onChange={e => setClientForm(f => ({ ...f, address: e.target.value }))} autosize minRows={2} />
          <Paper withBorder p="xs" bg="blue.0">
            <Text size="xs" c="dimmed">A unique Client ID (CLT-XXXX) will be automatically assigned after creation.</Text>
          </Paper>
          <Button onClick={() => createClient.mutate(clientForm)} loading={createClient.isPending}>Create Client</Button>
        </Stack>
      </Modal>

      {/* ── Create Project Modal ── */}
      <Modal opened={projModal} onClose={closeProj} title="New Project">
        <Stack>
          <TextInput label="Project Number" required value={projForm.project_number} onChange={e => setProjForm(f => ({ ...f, project_number: e.target.value }))} />
          <TextInput label="Project Name" required value={projForm.name} onChange={e => setProjForm(f => ({ ...f, name: e.target.value }))} />
          <Select
            label="Client"
            description="Select a client to link this project"
            data={clients.map(c => ({ value: String(c.id), label: clientLabel(c) }))}
            value={projForm.client_id}
            onChange={v => setProjForm(f => ({ ...f, client_id: v || '' }))}
            clearable searchable
          />
          <Grid>
            <Grid.Col span={6}>
              <TextInput label="Start Date" placeholder="YYYY-MM-DD" value={projForm.start_date} onChange={e => setProjForm(f => ({ ...f, start_date: e.target.value }))} />
            </Grid.Col>
            <Grid.Col span={6}>
              <TextInput label="End Date" placeholder="YYYY-MM-DD" value={projForm.end_date} onChange={e => setProjForm(f => ({ ...f, end_date: e.target.value }))} />
            </Grid.Col>
          </Grid>
          <Textarea label="Notes" value={projForm.notes} onChange={e => setProjForm(f => ({ ...f, notes: e.target.value }))} autosize minRows={2} />
          <Button
            onClick={() => createProject.mutate({
              project_number: projForm.project_number,
              name: projForm.name,
              client_id: projForm.client_id ? Number(projForm.client_id) : undefined,
              start_date: projForm.start_date || undefined,
              end_date: projForm.end_date || undefined,
              notes: projForm.notes || undefined,
            })}
            loading={createProject.isPending}
          >
            Create Project
          </Button>
        </Stack>
      </Modal>

      {/* ── Create Work Order Modal ── */}
      <Modal opened={woModal} onClose={closeWO} title="New Work Order" size="xl">
        <Stack>
          <Grid>
            <Grid.Col span={6}>
              <TextInput label="WO Number" required value={woForm.work_order_number}
                onChange={e => setWoForm(f => ({ ...f, work_order_number: e.target.value }))} />
            </Grid.Col>
            <Grid.Col span={6}>
              <NumberInput label="Overhead / Manufacturing Cost ($)" value={woForm.overhead_cost} min={0}
                onChange={v => setWoForm(f => ({ ...f, overhead_cost: Number(v) || 0 }))} />
            </Grid.Col>
          </Grid>
          <Select
            label="Project"
            data={projects.map(p => ({ value: String(p.id), label: `${p.project_number} — ${p.name}${p.client_name ? ` (${p.client_name})` : ''}` }))}
            value={woForm.project_id}
            onChange={v => setWoForm(f => ({ ...f, project_id: v || '' }))}
            clearable searchable
          />
          <Textarea label="Notes" value={woForm.notes} onChange={e => setWoForm(f => ({ ...f, notes: e.target.value }))} autosize minRows={2} />

          <Divider label="Products Requested" labelPosition="center" />
          {woLines.map((line, i) => (
            <Paper key={i} withBorder p="xs">
              <Group align="flex-end" wrap="nowrap">
                <Select
                  label="Product"
                  data={finishedProducts.map((p: any) => ({ value: String(p.id), label: `${p.sku} — ${p.name}` }))}
                  value={line.product_id}
                  onChange={v => {
                    const prod = products.find(p => String(p.id) === v);
                    setWoLines(prev => prev.map((l, idx) => idx !== i ? l : {
                      ...l, product_id: v || '',
                      unit_price: prod ? Number(prod.unit_price) : 0,
                    }));
                  }}
                  style={{ flex: 2 }} searchable
                />
                <NumberInput label="Qty" value={line.quantity_requested} min={1} allowDecimal={false}
                  onChange={v => setWoLines(prev => prev.map((l, idx) => idx === i ? { ...l, quantity_requested: Number(v) || 1 } : l))}
                  style={{ flex: 1 }} />
                <NumberInput label="Unit Price ($)" value={line.unit_price} min={0} decimalScale={2}
                  onChange={v => setWoLines(prev => prev.map((l, idx) => idx === i ? { ...l, unit_price: Number(v) || 0 } : l))}
                  style={{ flex: 1 }} />
                <Text fw={600} style={{ flex: 1, paddingBottom: 4 }}>
                  = ${(line.quantity_requested * line.unit_price).toFixed(2)}
                </Text>
                <ActionIcon color="red" variant="subtle" onClick={() => setWoLines(prev => prev.filter((_, idx) => idx !== i))} mb={4}>
                  <IconTrash size={16} />
                </ActionIcon>
              </Group>
            </Paper>
          ))}
          <Button variant="light" leftSection={<IconPlus size={14} />} onClick={() => setWoLines(prev => [...prev, { product_id: '', quantity_requested: 1, unit_price: 0 }])}>
            Add Product
          </Button>

          <Paper withBorder p="sm" bg="gray.0">
            <Group justify="space-between">
              <Text size="sm" c="dimmed">Products Subtotal</Text>
              <Text size="sm">${woLines.reduce((s, l) => s + l.quantity_requested * l.unit_price, 0).toFixed(2)}</Text>
            </Group>
            <Group justify="space-between" mt={2}>
              <Text size="sm" c="dimmed">Overhead</Text>
              <Text size="sm">${woForm.overhead_cost.toFixed(2)}</Text>
            </Group>
            <Divider my="xs" />
            <Group justify="space-between">
              <Text fw={700}>Grand Total (to client)</Text>
              <Text fw={700} c="blue" size="lg">
                ${(woLines.reduce((s, l) => s + l.quantity_requested * l.unit_price, 0) + woForm.overhead_cost).toFixed(2)}
              </Text>
            </Group>
          </Paper>

          <Button onClick={submitWO} loading={createWorkOrder.isPending} size="md">
            Create Work Order
          </Button>
        </Stack>
      </Modal>

      {/* ── Work Order Detail Modal ── */}
      <Modal opened={woDetailModal} onClose={closeWODetail} title={`Work Order — ${selectedWO?.work_order_number}`} size="lg">
        {selectedWO && (
          <Stack>
            <Grid>
              <Grid.Col span={6}>
                <Text size="sm"><b>Project:</b> {selectedWO.project_name || '—'}</Text>
                <Text size="sm"><b>Client:</b> {selectedWO.client_name ? `CLT-${String(selectedWO.client_id).padStart(4, '0')} — ${selectedWO.client_name}` : '—'}</Text>
              </Grid.Col>
              <Grid.Col span={6}>
                <Group gap="xs" wrap="wrap">
                  <Badge color={STATUS_COLORS[selectedWO.status] || 'gray'}>{selectedWO.status}</Badge>
                  {to && (WO_NEXT[selectedWO.status] || []).map(t => (
                    <Button
                      key={t.status}
                      size="xs"
                      color={t.color}
                      variant="light"
                      loading={updateWOStatus.isPending}
                      onClick={() => updateWOStatus.mutate({ id: selectedWO.id, status: t.status })}
                    >
                      {t.label}
                    </Button>
                  ))}
                  <ActionIcon variant="light" color="gray" title="Print work order" onClick={() => printWorkOrder(selectedWO)}>
                    <IconPrinter size={15} />
                  </ActionIcon>
                </Group>
              </Grid.Col>
            </Grid>
            {selectedWO.notes && <Text c="dimmed" size="sm">{selectedWO.notes}</Text>}

            {/* Invoice status */}
            {selectedWO.invoice_number && (
              <Paper withBorder p="xs" radius="sm">
                <Group justify="space-between">
                  <Group gap="xs">
                    <IconReceipt size={16} />
                    <Text size="sm" fw={600}>{selectedWO.invoice_number}</Text>
                    <Badge size="sm" color={
                      selectedWO.invoice_status === 'paid' ? 'green' :
                      selectedWO.invoice_status === 'approved' ? 'blue' :
                      selectedWO.invoice_status === 'pending_review' ? 'yellow' : 'gray'
                    }>{selectedWO.invoice_status}</Badge>
                  </Group>
                  {showPrices && selectedWO.invoice_total != null && (
                    <Text size="sm" fw={700}>${Number(selectedWO.invoice_total).toFixed(2)}</Text>
                  )}
                </Group>
              </Paper>
            )}
            {!selectedWO.invoice_number && (
              <Alert color="yellow" variant="light" py="xs">
                <Text size="xs">No invoice created for this work order yet.</Text>
              </Alert>
            )}

            <Divider label="Products" />
            <Table>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Product</Table.Th>
                  <Table.Th>Requested</Table.Th>
                  <Table.Th>Delivered</Table.Th>
                  {showPrices && <Table.Th>Unit Price</Table.Th>}
                  {showPrices && <Table.Th>Line Total</Table.Th>}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {selectedWO.lines.map(l => {
                  const pct = l.quantity_requested > 0 ? Math.min(100, (l.quantity_delivered / l.quantity_requested) * 100) : 0;
                  return (
                    <Table.Tr key={l.id}>
                      <Table.Td>
                        {l.product_name}
                        <Text span size="xs" c="dimmed"> ({l.product_sku})</Text>
                      </Table.Td>
                      <Table.Td>{l.quantity_requested}</Table.Td>
                      <Table.Td style={{ minWidth: 140 }}>
                        <Text size="xs" c={pct >= 100 ? 'green' : pct > 0 ? 'orange' : 'dimmed'} fw={600} mb={2}>
                          {l.quantity_delivered} / {l.quantity_requested}
                        </Text>
                        <Progress value={pct} color={pct >= 100 ? 'green' : 'orange'} size="xs" />
                      </Table.Td>
                      {showPrices && <Table.Td>{fmt(l.unit_price)}</Table.Td>}
                      {showPrices && <Table.Td>{l.unit_price != null ? `$${(l.quantity_requested * l.unit_price).toFixed(2)}` : '—'}</Table.Td>}
                    </Table.Tr>
                  );
                })}
              </Table.Tbody>
            </Table>
            {showPrices && (
              <Paper withBorder p="sm">
                <Group justify="space-between">
                  <Text><b>Lines Total:</b> ${selectedWO.lines.reduce((s, l) => s + l.quantity_requested * (l.unit_price ?? 0), 0).toFixed(2)}</Text>
                  <Text><b>Overhead:</b> {fmt(selectedWO.overhead_cost)}</Text>
                  <Text fw={700} size="lg">
                    Total: ${woTotal(selectedWO).toFixed(2)}
                  </Text>
                </Group>
              </Paper>
            )}
          </Stack>
        )}
      </Modal>
    </div>
  );
}
