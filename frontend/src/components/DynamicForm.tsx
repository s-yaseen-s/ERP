// frontend/src/components/DynamicForm.tsx
import { useState } from 'react';
import { TextInput, NumberInput, Select, Textarea, Button, Stack } from '@mantine/core';

interface FieldMetadata {
  name: string;
  label: string;
  type: 'text' | 'number' | 'select' | 'textarea';
  required?: boolean;
  options?: { value: string; label: string }[];
}

interface DynamicFormProps {
  fields: FieldMetadata[];
  initialValues?: Record<string, any>;
  onSubmit: (values: Record<string, any>) => void;
  submitLabel?: string;
}

export default function DynamicForm({
  fields,
  initialValues = {},
  onSubmit,
  submitLabel = 'Submit',
}: DynamicFormProps) {
  const [values, setValues] = useState<Record<string, any>>(
    fields.reduce((acc, field) => {
      acc[field.name] = initialValues[field.name] || '';
      return acc;
    }, {} as Record<string, any>)
  );

  const handleChange = (name: string, value: any) => {
    setValues({ ...values, [name]: value });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit(values);
  };

  const renderField = (field: FieldMetadata) => {
    const commonProps = {
      key: field.name,
      label: field.label,
      required: field.required,
      value: values[field.name],
    };

    switch (field.type) {
      case 'number':
        return (
          <NumberInput
            {...commonProps}
            onChange={(value) => handleChange(field.name, value)}
          />
        );
      case 'select':
        return (
          <Select
            {...commonProps}
            data={field.options || []}
            onChange={(value) => handleChange(field.name, value)}
          />
        );
      case 'textarea':
        return (
          <Textarea
            {...commonProps}
            onChange={(e) => handleChange(field.name, e.target.value)}
          />
        );
      default:
        return (
          <TextInput
            {...commonProps}
            onChange={(e) => handleChange(field.name, e.target.value)}
          />
        );
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      <Stack>
        {fields.map(renderField)}
        <Button type="submit">{submitLabel}</Button>
      </Stack>
    </form>
  );
}