// frontend/src/components/SessionExpiryBanner.tsx
import { useEffect, useState } from 'react';
import { Notification, Button, Group } from '@mantine/core';
import { IconClock } from '@tabler/icons-react';
import axios from 'axios';
import { useAuthStore } from '../store/authStore';

function getTokenExpiry(token: string): number | null {
  try {
    const payload = JSON.parse(atob(token.split('.')[1]));
    return typeof payload.exp === 'number' ? payload.exp : null;
  } catch {
    return null;
  }
}

export default function SessionExpiryBanner() {
  const { token, refreshToken, setToken } = useAuthStore();
  const [minutesLeft, setMinutesLeft] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    setDismissed(false);
  }, [token]);

  useEffect(() => {
    if (!token) { setMinutesLeft(null); return; }

    const check = async () => {
      const exp = getTokenExpiry(token);
      if (!exp) { setMinutesLeft(null); return; }
      const nowSec = Math.floor(Date.now() / 1000);
      const remaining = Math.floor((exp - nowSec) / 60);
      setMinutesLeft(remaining);

      if (remaining <= 2 && remaining > 0 && refreshToken && !refreshing) {
        await handleRefresh();
      }
    };

    check();
    const id = setInterval(check, 30_000);
    return () => clearInterval(id);
  }, [token, refreshToken]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleRefresh = async () => {
    if (!refreshToken || refreshing) return;
    setRefreshing(true);
    try {
      const API_URL = (window as any).API_URL || 'http://localhost:8000';
      const { data } = await axios.post(`${API_URL}/api/auth/refresh`, { refresh_token: refreshToken });
      setToken(data.access_token, data.refresh_token);
      setDismissed(false);
    } catch {
      // Interceptor handles 401 → logout on next real request
    } finally {
      setRefreshing(false);
    }
  };

  if (dismissed || minutesLeft === null || minutesLeft > 10) return null;

  const isUrgent = minutesLeft <= 2;

  return (
    <div style={{ position: 'fixed', bottom: 20, right: 20, zIndex: 9999, maxWidth: 360 }}>
      <Notification
        icon={<IconClock size={18} />}
        color={isUrgent ? 'red' : 'yellow'}
        title={minutesLeft <= 0 ? 'Session expired' : `Session expires in ${minutesLeft} min`}
        onClose={() => setDismissed(true)}
        withCloseButton
      >
        <Group mt={6}>
          <Button size="xs" variant="filled" color={isUrgent ? 'red' : 'yellow'} onClick={handleRefresh} loading={refreshing}>
            Stay Logged In
          </Button>
        </Group>
      </Notification>
    </div>
  );
}
