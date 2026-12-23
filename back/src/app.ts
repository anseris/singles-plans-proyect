import { resolve } from 'node:path';
import cors from 'cors';
import express from 'express';
import receiptRoutes from './routes/receipts.routes.js';
import { activeAccount, requireAuth } from './middleware/auth.middleware.js';
import { createTicket, listTickets } from './controllers/support.controller.js';
import adminRoutes from './routes/admin.routes.js';
import authRoutes from './routes/auth.routes.js';
import avatarsRoutes from './routes/avatars.routes.js';
import eventsRoutes from './routes/events.routes.js';
import groupsRoutes from './routes/groups.routes.js';
import interestsRoutes from './routes/interests.routes.js';
import messagesRoutes from './routes/messages.routes.js';
import firstTimeRoutes from './routes/first-time.routes.js';
import circlesRoutes from './routes/circles.routes.js';
import spontaneousPlansRoutes from './routes/spontaneous-plans.routes.js';
import subscriptionsRoutes from './routes/subscriptions.routes.js';
import tripsRoutes from './routes/trips.routes.js';
import usersRoutes from './routes/users.routes.js';
import postRoutes from './routes/posts.routes.js';
import searchRoutes from './routes/search.routes.js';

const app = express();

app.disable('etag');
app.use(cors({ origin: process.env['FRONTEND_ORIGIN'] ?? 'http://localhost:4200' }));
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});
app.use(express.json({ limit: '12mb' }));
app.use(express.urlencoded({ extended: false }));

app.use(
  '/uploads/avatars',
  express.static(resolve(process.cwd(), 'uploads', 'avatars'), { maxAge: '1h' }),
);
app.use(
  '/uploads/avatar-options',
  express.static(resolve(process.cwd(), 'uploads', 'avatar-options'), { maxAge: '1h' }),
);

app.get('/api/health', (_req, res) => res.json({ ok: true, message: 'Singles Plans API is running.' }));
app.use('/api/auth', authRoutes);
app.use('/api/avatars', avatarsRoutes);
app.use('/api/groups', groupsRoutes);
app.use('/api/interests', interestsRoutes);
app.use('/api/events', eventsRoutes);
app.use('/api/first-time', firstTimeRoutes);
app.use('/api/circles', circlesRoutes);
app.use('/api/spontaneous-plans', spontaneousPlansRoutes);
app.use('/api/trips', tripsRoutes);
app.use('/api/subscriptions', subscriptionsRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/posts', postRoutes);
app.use('/api/search', searchRoutes);
app.use('/api/messages', messagesRoutes);
app.use('/api/receipts', receiptRoutes);
app.get('/api/support', requireAuth, activeAccount, listTickets(false));
app.post('/api/support', requireAuth, activeAccount, createTicket);
app.use('/api/admin', adminRoutes);

app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('API error:', error);
  res.status(500).json({ message: 'Ha ocurrido un error interno. Inténtalo de nuevo más tarde.' });
});

export default app;
