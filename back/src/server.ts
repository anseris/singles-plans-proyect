import { restoreCoorganizerSeats } from './services/coorganizers.js';
import { processWaitlists } from './services/plan-availability.js';
import 'dotenv/config';
import app from './app.js';
import { sendNotificationDigests } from './services/notification-digest.js';
import { sendReviewReminders } from './services/review-reminders.js';
import { connectDatabase } from './config/database.js';
import { ensureAvatarCatalog } from './services/avatar-catalog.js';
import { processDueSubscriptionCancellations } from './services/subscriptions.js';

async function startServer(): Promise<void> {
  const secret = process.env['JWT_SECRET'];
  if (!secret || secret.length < 32) {
    throw new Error('Configura JWT_SECRET con al menos 32 caracteres antes de iniciar.');
  }
  await connectDatabase();
  await ensureAvatarCatalog();
  await restoreCoorganizerSeats();

  async function checkWaitlists() {
    try {
      await processWaitlists();
    } catch {
      console.error('No se pudieron revisar las listas de espera.');
    } finally {
      setTimeout(checkWaitlists, 30000).unref();
    }
  }
  void checkWaitlists();

  async function scheduleDigests() {
    try {
      await sendNotificationDigests();
    } catch {
      console.error('No se pudieron procesar los resúmenes de avisos.');
    } finally {
      setTimeout(scheduleDigests, 60_000).unref();
    }
  }
  void scheduleDigests();

  const cleanupTimer = setInterval(() => {
    processDueSubscriptionCancellations().catch((error: unknown) => {
      console.error('No se pudieron procesar las bajas de suscripción:', error);
    });
  }, 60 * 60 * 1000);
  cleanupTimer.unref();

  async function scheduleReminders() {
    try {
      await sendReviewReminders();
    } catch {
      console.error('No se pudieron procesar los recordatorios de valoración.');
    } finally {
      setTimeout(scheduleReminders, 15 * 60 * 1000).unref();
    }
  }
  setTimeout(scheduleReminders, 15 * 60 * 1000).unref();

  const port = Number(process.env['PORT'] ?? 3000);
  app.listen(port, '0.0.0.0', () => console.log(`Singles Plans API listening on port ${port}.`));
}

startServer().catch((error: unknown) => {
  console.error('No se pudo iniciar la API:', error);
  process.exit(1);
});
