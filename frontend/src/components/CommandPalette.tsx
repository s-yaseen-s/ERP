// frontend/src/components/CommandPalette.tsx
import { useState } from 'react';
import { Modal, TextInput, Stack, Text } from '@mantine/core';
import { useHotkeys } from '@mantine/hooks';
import { IconSearch } from '@tabler/icons-react';

export default function CommandPalette() {
  const [opened, setOpened] = useState(false);
  const [query, setQuery] = useState('');

  useHotkeys([['mod+K', () => setOpened(true)]]);

  return (
    <Modal
      opened={opened}
      onClose={() => setOpened(false)}
      title="Command Palette"
      size="lg"
    >
      <Stack>
        <TextInput
          placeholder="Search..."
          leftSection={<IconSearch size={16} />}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoFocus
        />
        <Text size="sm" c="dimmed">
          Search results will appear here
        </Text>
      </Stack>
    </Modal>
  );
}