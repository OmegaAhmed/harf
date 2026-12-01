import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { getApiOrigin } from '../lib/api.js';

const FALLBACK_REFRESH_INTERVAL = 15_000;

export default function useAppointmentUpdates(onUpdate, enabled = true) {
  const onUpdateRef = useRef(onUpdate);
  onUpdateRef.current = onUpdate;

  useEffect(() => {
    if (!enabled) return undefined;

    const socket = io(getApiOrigin(), {
      path: '/socket.io',
      withCredentials: true
    });
    const refresh = () => onUpdateRef.current();
    const fallbackTimer = window.setInterval(() => {
      if (!socket.connected) refresh();
    }, FALLBACK_REFRESH_INTERVAL);

    socket.on('appointment:changed', refresh);
    socket.on('connect', refresh);
    return () => {
      window.clearInterval(fallbackTimer);
      socket.disconnect();
    };
  }, [enabled]);
}
