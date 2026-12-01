import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { createServer } from 'node:http';
import { afterEach, test } from 'node:test';
import { io as createSocket } from 'socket.io-client';
import { attachRealtimeServer } from '../src/realtimeServer.js';

const origin = 'http://localhost:5173';
const config = { clientOrigins: [origin], isProduction: false };
let activeServer;
let activeRealtimeServer;
let activeClients = [];

afterEach(async () => {
  for (const client of activeClients) client.disconnect();
  activeClients = [];
  if (!activeRealtimeServer) return;
  const serverClosed = once(activeServer, 'close');
  activeRealtimeServer.close();
  await serverClosed;
  activeRealtimeServer = null;
  activeServer = null;
});

function connect(url, token, connectionOrigin = origin) {
  const socket = createSocket(url, {
    transports: ['websocket'],
    reconnection: false,
    extraHeaders: {
      Cookie: token ? `harf.sid=${token}` : '',
      Origin: connectionOrigin
    }
  });
  activeClients.push(socket);
  return socket;
}

test('appointment events require an approved session and are scoped to the intended users', async () => {
  const appointmentEvents = new EventEmitter();
  const server = createServer();
  activeServer = server;
  activeRealtimeServer = attachRealtimeServer(server, {
    config,
    appointmentEvents,
    authService: {
      async authenticate(token) {
        if (token !== 'parent-session' && token !== 'specialist-session') return null;
        const role = token === 'parent-session' ? 'parent' : 'specialist';
        return {
          user: {
            _id: role,
            role,
            emailVerifiedAt: new Date(),
            approvalStatus: 'approved',
            accountStatus: 'active'
          }
        };
      }
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}`;

  const parent = connect(url, 'parent-session');
  const parentConnected = new Promise((resolve, reject) => {
    parent.once('connect', resolve);
    parent.once('connect_error', reject);
  });
  const specialist = connect(url, 'specialist-session');
  const specialistConnected = new Promise((resolve, reject) => {
    specialist.once('connect', resolve);
    specialist.once('connect_error', reject);
  });
  await Promise.all([parentConnected, specialistConnected]);

  const parentUpdate = once(parent, 'appointment:changed');
  const unexpectedSpecialistUpdate = Promise.race([
    once(specialist, 'appointment:changed').then(() => true),
    new Promise((resolve) => setTimeout(() => resolve(false), 50))
  ]);
  appointmentEvents.emit('appointment:changed', {
    appointmentId: 'appointment-1',
    userIds: ['parent']
  });
  assert.deepEqual(await parentUpdate, [{ appointmentId: 'appointment-1' }]);
  assert.equal(await unexpectedSpecialistUpdate, false);

  const unauthenticated = connect(url, null);
  const rejected = new Promise((resolve) => unauthenticated.once('connect_error', resolve));
  assert.match((await rejected).message, /Authentication required/);
});
