// frontend/src/pages/admin/AuditLog.tsx
import { useState, useMemo } from 'react';
import { Container, Title, TextInput, Badge, Text, Group, Pagination, Select } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { DataTable } from 'mantine-datatable';
import { IconSearch } from '@tabler/icons-react';
import { authApi } from '../../api/endpoints';

const PAGE_SIZE = 25;

const ACTION_COLORS: Record<string, string> = {
  login: 'green', logout: 'gray', create: 'blue', update: 'yellow',
  delete: 'red', execute: 'orange', approve: 'teal', ship: 'violet',
  unlock: 'lime', change_password: 'pink', status_change: 'cyan',
};

export default function AuditLog() {
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const { data: logs = [], isLoading } = useQuery({
    queryKey: ['audit-logs'],
    queryFn: () => authApi.getAuditLogs(),
    refetchInterval: 30000,
  });

  const actionOptions = useMemo(() => {
    const actions = [...new Set(logs.map(l => l.action))].sort();
    return actions.map(a => ({ value: a, label: a }));
  }, [logs]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return logs.filter(l =>
      (!q ||
        (l.username ?? '').toLowerCase().includes(q) ||
        (l.summary ?? '').toLowerCase().includes(q) ||
        l.entity_type.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q)
      ) &&
      (!actionFilter || l.action === actionFilter)
    );
  }, [logs, search, actionFilter]);

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE);
  const paginated = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <Container size="xl">
      <Title mb="lg">Audit Log</Title>

      <Group mb="md">
        <TextInput
          placeholder="Search user, summary, entity…"
          leftSection={<IconSearch size={16} />}
          value={search}
          onChange={e => { setSearch(e.target.value); setPage(1); }}
          style={{ flex: 1 }}
        />
        <Select
          placeholder="All actions"
          data={actionOptions}
          value={actionFilter}
          onChange={v => { setActionFilter(v); setPage(1); }}
          clearable
          style={{ width: 180 }}
        />
      </Group>

      <DataTable
        records={paginated}
        fetching={isLoading}
        highlightOnHover
        columns={[
          {
            accessor: 'timestamp', title: 'Time', width: 160,
            render: l => (
              <Text size="xs" ff="monospace">
                {new Date(l.timestamp).toLocaleString()}
              </Text>
            ),
          },
          {
            accessor: 'username', title: 'User', width: 120,
            render: l => <Text ff="monospace" size="sm">{l.username ?? '—'}</Text>,
          },
          {
            accessor: 'action', title: 'Action', width: 130,
            render: l => (
              <Badge color={ACTION_COLORS[l.action] ?? 'gray'} variant="light">
                {l.action}
              </Badge>
            ),
          },
          {
            accessor: 'entity_type', title: 'Entity', width: 150,
            render: l => (
              <Text size="sm">
                {l.entity_type}{l.entity_id ? ` #${l.entity_id}` : ''}
              </Text>
            ),
          },
          {
            accessor: 'summary', title: 'Summary',
            render: l => (
              <Text size="sm" c={l.summary ? undefined : 'dimmed'}>
                {l.summary ?? '—'}
              </Text>
            ),
          },
          {
            accessor: 'ip_address', title: 'IP', width: 130,
            render: l => (
              <Text ff="monospace" size="xs" c="dimmed">{l.ip_address ?? '—'}</Text>
            ),
          },
        ]}
      />

      {totalPages > 1 && (
        <Group justify="center" mt="md">
          <Pagination value={page} onChange={setPage} total={totalPages} size="sm" />
        </Group>
      )}
    </Container>
  );
}
