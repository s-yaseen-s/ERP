// frontend/src/pages/inventory/ImportWizard.tsx
import { useState } from 'react';
import { Stepper, Button, Group, FileInput, Table, Select, Stack } from '@mantine/core';

interface ImportWizardProps {
  onComplete: (file: File, mapping: Record<string, string>) => void;
  onCancel: () => void;
}

export default function ImportWizard({ onComplete, onCancel }: ImportWizardProps) {
  const [active, setActive] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});

  const nextStep = () => setActive((current) => (current < 3 ? current + 1 : current));
  const prevStep = () => setActive((current) => (current > 0 ? current - 1 : current));

  const handleFileUpload = async (file: File | null) => {
    if (!file) return;
    setFile(file);
    // Preview would be generated here
    nextStep();
  };

  return (
    <Stack>
      <Stepper active={active} onStepClick={setActive}>
        <Stepper.Step label="Upload" description="Select file">
          <FileInput
            label="Excel File"
            placeholder="Select file"
            value={file}
            onChange={handleFileUpload}
            accept=".xlsx,.xls"
          />
        </Stepper.Step>

        <Stepper.Step label="Map Columns" description="Map Excel columns">
          <Table>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Excel Column</Table.Th>
                <Table.Th>Maps To</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {['SKU', 'Name', 'Price'].map((col) => (
                <Table.Tr key={col}>
                  <Table.Td>{col}</Table.Td>
                  <Table.Td>
                    <Select
                      data={['sku', 'name', 'unit_price', 'cost_price']}
                      value={mapping[col]}
                      onChange={(value) =>
                        setMapping({ ...mapping, [col]: value || '' })
                      }
                    />
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Stepper.Step>

        <Stepper.Step label="Validate" description="Check for errors">
          Validation results will appear here
        </Stepper.Step>

        <Stepper.Completed>
          Import completed!
        </Stepper.Completed>
      </Stepper>

      <Group justify="flex-end" mt="xl">
        {active > 0 && <Button variant="default" onClick={prevStep}>Back</Button>}
        {active < 3 && <Button onClick={nextStep}>Next</Button>}
        {active === 3 && (
          <Button onClick={() => file && onComplete(file, mapping)}>
            Import
          </Button>
        )}
        <Button variant="subtle" onClick={onCancel}>Cancel</Button>
      </Group>
    </Stack>
  );
}