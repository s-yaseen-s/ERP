// frontend/src/components/RecycleBin.tsx
import { Container, Title, Select, Button, Group } from '@mantine/core';
import { DataTable } from 'mantine-datatable';
import { useState } from 'react';

export default function RecycleBin() {
  const [entityType, setEntityType] = useState('products');

  return (
    <Container size="xl">
      <Group justify="space-between" mb="lg">
        <Title>Recycle Bin</Title>
        <Select
          value={entityType}
          onChange={(value) => setEntityType(value || 'products')}
          data={[
            { value: 'products', label: 'Products' },
            { value: 'orders', label: 'Orders' },
            { value: 'users', label: 'Users' },
          ]}
        />
      </Group>

      <DataTable
        records={[]}
        columns={[
          { accessor: 'id', title: 'ID' },
          { accessor: 'name', title: 'Name' },
          { accessor: 'deleted_at', title: 'Deleted At' },
          {
            accessor: 'actions',
            title: 'Actions',
            render: () => (
              <Group gap="xs">
                <Button size="xs" variant="light">Restore</Button>
                <Button size="xs" color="red" variant="light">Delete Permanently</Button>
              </Group>
            ),
          },
        ]}
      />
    </Container>
  );
}