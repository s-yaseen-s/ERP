// frontend/src/pages/admin/UsersRoles.tsx
import { useState } from 'react';
import {
  Container, Title, Tabs, Button, Group, Modal, Stack,
  TextInput, PasswordInput, Switch, MultiSelect, ActionIcon,
  Badge, Textarea,
} from '@mantine/core';
import { DataTable } from 'mantine-datatable';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { IconPlus, IconTrash, IconLockOpen } from '@tabler/icons-react';
import { adminApi, authApi, UserWithRoles, Role } from '../../api/endpoints';
import { useAuthStore, isTO } from '../../store/authStore';

// ── Create User form ─────────────────────────────────────────────────────────
const defaultCreateForm = { username: '', email: '', full_name: '', password: '' };

// ── Edit User form ────────────────────────────────────────────────────────────
interface EditForm { full_name: string; email: string; is_active: boolean; password: string; role_ids: number[] }

function isLocked(user: UserWithRoles): boolean {
  if (!user.locked_until) return false;
  return new Date(user.locked_until) > new Date();
}

export default function UsersRoles() {
  const { user: currentUser } = useAuthStore();
  const to = isTO(currentUser);
  const qc = useQueryClient();

  // ── Users state ───────────────────────────────────────────────────────────
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [editUser, setEditUser] = useState<UserWithRoles | null>(null);
  const [createForm, setCreateForm] = useState(defaultCreateForm);
  const [editForm, setEditForm] = useState<EditForm>({ full_name: '', email: '', is_active: true, password: '', role_ids: [] });

  // ── Roles state ───────────────────────────────────────────────────────────
  const [createRoleOpen, setCreateRoleOpen] = useState(false);
  const [roleForm, setRoleForm] = useState({ name: '', description: '' });

  // ── Queries ───────────────────────────────────────────────────────────────
  const { data: users = [], isLoading: loadingUsers } = useQuery({
    queryKey: ['users'],
    queryFn: adminApi.getUsers,
  });

  const { data: roles = [], isLoading: loadingRoles } = useQuery({
    queryKey: ['roles'],
    queryFn: adminApi.getRoles,
  });

  // ── User mutations ────────────────────────────────────────────────────────
  const createUserMutation = useMutation({
    mutationFn: adminApi.createUser,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['users'] });
      setCreateUserOpen(false);
      setCreateForm(defaultCreateForm);
      notifications.show({ message: 'User created', color: 'green' });
    },
    onError: (e: any) => notifications.show({ message: e.response?.data?.detail || 'Failed to create user', color: 'red' }),
  });

  const updateUserMutation = useMutation({
    mutationFn: adminApi.updateUser,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['users'] });
      notifications.show({ message: 'User updated', color: 'green' });
    },
  });

  const deleteUserMutation = useMutation({
    mutationFn: adminApi.deleteUser,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['users'] });
      notifications.show({ message: 'User deleted', color: 'red' });
    },
  });

  const assignRolesMutation = useMutation({
    mutationFn: ({ userId, roleIds }: { userId: number; roleIds: number[] }) =>
      adminApi.assignRoles(userId, roleIds),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['users'] }),
  });

  const unlockMutation = useMutation({
    mutationFn: (userId: number) => authApi.unlockUser(userId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['users'] });
      notifications.show({ message: 'Account unlocked', color: 'green' });
    },
    onError: (e: any) => notifications.show({ message: e.response?.data?.detail || 'Failed to unlock', color: 'red' }),
  });

  // ── Role mutations ────────────────────────────────────────────────────────
  const createRoleMutation = useMutation({
    mutationFn: adminApi.createRole,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['roles'] });
      setCreateRoleOpen(false);
      setRoleForm({ name: '', description: '' });
      notifications.show({ message: 'Role created', color: 'green' });
    },
  });

  const deleteRoleMutation = useMutation({
    mutationFn: adminApi.deleteRole,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['roles'] });
      notifications.show({ message: 'Role deleted', color: 'red' });
    },
  });

  // ── Handlers ──────────────────────────────────────────────────────────────
  const openEdit = (user: UserWithRoles) => {
    setEditForm({
      full_name: user.full_name ?? '',
      email: user.email,
      is_active: user.is_active,
      password: '',
      role_ids: user.roles.map((r) => r.id),
    });
    setEditUser(user);
  };

  const handleSaveUser = async () => {
    if (!editUser) return;
    const { role_ids, password, ...profile } = editForm;
    const updates: Record<string, any> = { ...profile };
    if (password) updates.password = password;
    await updateUserMutation.mutateAsync({ id: editUser.id, ...updates });
    await assignRolesMutation.mutateAsync({ userId: editUser.id, roleIds: role_ids });
    setEditUser(null);
  };

  const confirmDeleteUser = (user: UserWithRoles) =>
    modals.openConfirmModal({
      title: 'Delete user',
      children: `Delete "${user.username}"? This cannot be undone.`,
      labels: { confirm: 'Delete', cancel: 'Cancel' },
      confirmProps: { color: 'red' },
      onConfirm: () => deleteUserMutation.mutate(user.id),
    });

  const confirmDeleteRole = (role: Role) =>
    modals.openConfirmModal({
      title: 'Delete role',
      children: `Delete role "${role.name}"?`,
      labels: { confirm: 'Delete', cancel: 'Cancel' },
      confirmProps: { color: 'red' },
      onConfirm: () => deleteRoleMutation.mutate(role.id),
    });

  const roleOptions = roles.map((r) => ({ value: String(r.id), label: r.name }));

  return (
    <Container size="xl">
      <Title mb="lg">Users &amp; Roles</Title>

      <Tabs defaultValue="users">
        <Tabs.List mb="md">
          <Tabs.Tab value="users">Users</Tabs.Tab>
          <Tabs.Tab value="roles">Roles</Tabs.Tab>
        </Tabs.List>

        {/* ── Users tab ── */}
        <Tabs.Panel value="users">
          <Group justify="flex-end" mb="sm">
            <Button leftSection={<IconPlus size={16} />} onClick={() => setCreateUserOpen(true)}>
              Add User
            </Button>
          </Group>
          <DataTable
            records={users}
            fetching={loadingUsers}
            onRowClick={({ record }) => openEdit(record)}
            highlightOnHover
            style={{ cursor: 'pointer' }}
            columns={[
              { accessor: 'username', title: 'Username' },
              { accessor: 'full_name', title: 'Full Name' },
              { accessor: 'email', title: 'Email' },
              {
                accessor: 'is_active',
                title: 'Status',
                render: (u) => (
                  <Group gap={4}>
                    <Badge color={u.is_active ? 'green' : 'gray'}>
                      {u.is_active ? 'Active' : 'Inactive'}
                    </Badge>
                    {isLocked(u) && (
                      <Badge color="red" variant="filled">Locked</Badge>
                    )}
                  </Group>
                ),
              },
              {
                accessor: 'roles',
                title: 'Roles',
                render: (u) => (
                  <Group gap={4}>
                    {u.roles.map((r) => (
                      <Badge key={r.id} variant="light">{r.name}</Badge>
                    ))}
                  </Group>
                ),
              },
              {
                accessor: 'actions',
                title: '',
                textAlign: 'right',
                render: (u) => (
                  <Group gap="xs" justify="flex-end">
                    {to && isLocked(u) && (
                      <ActionIcon
                        color="yellow"
                        variant="subtle"
                        title="Unlock account"
                        loading={unlockMutation.isPending}
                        onClick={(e) => { e.stopPropagation(); unlockMutation.mutate(u.id); }}
                      >
                        <IconLockOpen size={16} />
                      </ActionIcon>
                    )}
                    <ActionIcon color="red" variant="subtle" onClick={(e) => { e.stopPropagation(); confirmDeleteUser(u); }}>
                      <IconTrash size={16} />
                    </ActionIcon>
                  </Group>
                ),
              },
            ]}
          />
        </Tabs.Panel>

        {/* ── Roles tab ── */}
        <Tabs.Panel value="roles">
          <Group justify="flex-end" mb="sm">
            <Button leftSection={<IconPlus size={16} />} onClick={() => setCreateRoleOpen(true)}>
              Add Role
            </Button>
          </Group>
          <DataTable
            records={roles}
            fetching={loadingRoles}
            columns={[
              { accessor: 'name', title: 'Name' },
              { accessor: 'description', title: 'Description' },
              {
                accessor: 'actions',
                title: '',
                textAlign: 'right',
                render: (r) => (
                  <ActionIcon color="red" variant="subtle" onClick={() => confirmDeleteRole(r)}>
                    <IconTrash size={16} />
                  </ActionIcon>
                ),
              },
            ]}
          />
        </Tabs.Panel>
      </Tabs>

      {/* ── Create User Modal ── */}
      <Modal opened={createUserOpen} onClose={() => setCreateUserOpen(false)} title="Add User">
        <Stack>
          <TextInput label="Username" required value={createForm.username}
            onChange={(e) => setCreateForm({ ...createForm, username: e.target.value })} />
          <TextInput label="Full Name" value={createForm.full_name}
            onChange={(e) => setCreateForm({ ...createForm, full_name: e.target.value })} />
          <TextInput label="Email" required value={createForm.email}
            onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })} />
          <PasswordInput label="Password" required value={createForm.password}
            onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })} />
          <Button
            loading={createUserMutation.isPending}
            onClick={() => createUserMutation.mutate(createForm)}
          >
            Create
          </Button>
        </Stack>
      </Modal>

      {/* ── Edit User Modal ── */}
      <Modal opened={!!editUser} onClose={() => setEditUser(null)} title={`Edit: ${editUser?.username ?? ''}`}>
        <Stack>
          <TextInput label="Full Name" value={editForm.full_name}
            onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })} />
          <TextInput label="Email" value={editForm.email}
            onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} />
          <PasswordInput label="New Password" placeholder="Leave blank to keep current"
            value={editForm.password}
            onChange={(e) => setEditForm({ ...editForm, password: e.target.value })} />
          <Switch label="Active" checked={editForm.is_active}
            onChange={(e) => setEditForm({ ...editForm, is_active: e.currentTarget.checked })} />
          <MultiSelect
            label="Roles"
            data={roleOptions}
            value={editForm.role_ids.map(String)}
            onChange={(vals) => setEditForm({ ...editForm, role_ids: vals.map(Number) })}
          />
          <Button loading={updateUserMutation.isPending || assignRolesMutation.isPending} onClick={handleSaveUser}>
            Save
          </Button>
        </Stack>
      </Modal>

      {/* ── Create Role Modal ── */}
      <Modal opened={createRoleOpen} onClose={() => setCreateRoleOpen(false)} title="Add Role">
        <Stack>
          <TextInput label="Name" required value={roleForm.name}
            onChange={(e) => setRoleForm({ ...roleForm, name: e.target.value })} />
          <Textarea label="Description" value={roleForm.description}
            onChange={(e) => setRoleForm({ ...roleForm, description: e.target.value })} />
          <Button loading={createRoleMutation.isPending} onClick={() => createRoleMutation.mutate(roleForm)}>
            Create
          </Button>
        </Stack>
      </Modal>
    </Container>
  );
}
