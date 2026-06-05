// frontend/src/components/ErrorBoundary.tsx
import { Component, ReactNode, ErrorInfo } from 'react';
import { Container, Title, Text, Button, Stack } from '@mantine/core';

interface Props { children: ReactNode; }
interface State { hasError: boolean; error?: Error; }

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Uncaught error:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <Container mt="xl">
          <Stack align="center" gap="md">
            <Title order={2} c="red">Something went wrong</Title>
            <Text c="dimmed" size="sm">{this.state.error?.message ?? 'An unexpected error occurred.'}</Text>
            <Button onClick={() => this.setState({ hasError: false })}>Try again</Button>
          </Stack>
        </Container>
      );
    }
    return this.props.children;
  }
}
