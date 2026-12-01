import { Server } from 'socket.io';
import { getSessionCookieName } from './config/cookies.js';
import { safeError } from './lib/logger.js';
import { readCookie } from './routes/auth.js';

function isApprovedAppointmentUser(user) {
  return Boolean(user
    && ['parent', 'specialist'].includes(user.role)
    && user.emailVerifiedAt
    && user.accountStatus === 'active'
    && user.approvalStatus === 'approved');
}

export function attachRealtimeServer(httpServer, { config, authService, appointmentEvents, logger }) {
  const io = new Server(httpServer, {
    path: '/socket.io',
    cors: {
      origin: config.clientOrigins,
      credentials: true
    },
    allowRequest(request, callback) {
      callback(null, config.clientOrigins.includes(request.headers.origin));
    }
  });

  io.use(async (socket, next) => {
    try {
      const token = readCookie(
        { headers: socket.handshake.headers },
        getSessionCookieName(config.isProduction)
      );
      const authenticated = token ? await authService.authenticate(token) : null;
      if (!authenticated || !isApprovedAppointmentUser(authenticated.user)) {
        next(new Error('Authentication required.'));
        return;
      }
      socket.data.userId = String(authenticated.user._id);
      next();
    } catch (error) {
      logger?.error({ error: safeError(error) }, 'Socket.IO session authentication failed.');
      next(new Error('Authentication failed.'));
    }
  });

  io.on('connection', (socket) => {
    socket.join(`user:${socket.data.userId}`);
  });

  const publishAppointmentChange = ({ appointmentId, userIds }) => {
    for (const userId of userIds) {
      io.to(`user:${userId}`).emit('appointment:changed', { appointmentId });
    }
  };
  appointmentEvents.on('appointment:changed', publishAppointmentChange);

  return {
    close(callback) {
      appointmentEvents.off('appointment:changed', publishAppointmentChange);
      io.close(callback);
    }
  };
}
