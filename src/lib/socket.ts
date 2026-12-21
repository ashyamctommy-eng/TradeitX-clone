'use client';
import { io, type Socket } from 'socket.io-client';

let socket: Socket | null = null;

export function getSocket(): Socket {
  if (!socket) {
    // Production (Heroku/Oracle) serves the UI, API and Socket.io from the
    // same origin. Local `next dev` runs on :3000 while the API stays on :4000.
    const isLocalDevWeb =
      process.env.NODE_ENV === 'development' && window.location.port === '3000';
    const url =
      process.env.NEXT_PUBLIC_SOCKET_URL ||
      (isLocalDevWeb
        ? `${window.location.protocol}//${window.location.hostname}:4000`
        : window.location.origin);
    socket = io(url, { withCredentials: true, transports: ['websocket', 'polling'] });
  }
  return socket;
}
