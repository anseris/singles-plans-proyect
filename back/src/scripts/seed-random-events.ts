import 'dotenv/config';
import mongoose from 'mongoose';
import { connectDatabase } from '../config/database.js';
import { Event } from '../models/event.model.js';
import { Group } from '../models/group.model.js';
import { User } from '../models/user.model.js';

/** Eventos de prueba para desarrollar los filtros del listado de eventos. */
const EVENT_TITLE_PREFIX = '[Filtros] ';
const EVENTS_PER_GROUP = 25;
const TIMEZONE = 'Europe/Madrid';

const TARGETS = [
  { email: 'super@prueba.com', groupName: 'Grupo 1' },
  { email: 'super1@prueba.com', groupName: 'Grupo 3' }
] as const;

const INTERESTS = [
  'Senderismo',
  'Conciertos',
  'Viajes',
  'Cine',
  'Música',
  'Grastonomía',
  'Fotografía',
  'Deporte',
  'Lectura',
  'Tecnología',
  'Máscotas',
  'Cocina',
  'Tardeo',
  'Arte',
  'Baile'
] as const;

type MeetingPoint = {
  name: string;
  address: string;
  city: string;
  latitude: number;
  longitude: number;
};

const MEETING_POINTS: readonly MeetingPoint[] = [
  { name: 'Plaza del Rey', address: 'Plaza del Rey, 1, 28931 Móstoles', city: 'Móstoles', latitude: 40.3229, longitude: -3.8642 },
  { name: 'Parque del Soto', address: 'Paseo de las Artes, 28931 Móstoles', city: 'Móstoles', latitude: 40.3245, longitude: -3.861 },
  { name: 'Estación Móstoles Central', address: 'Plaza Ernest Lluch, 28931 Móstoles', city: 'Móstoles', latitude: 40.3198, longitude: -3.861 },
  { name: 'Parque de las Presillas', address: 'Calle de las Presillas, 28931 Móstoles', city: 'Móstoles', latitude: 40.3205, longitude: -3.858 },
  { name: 'Parque de El Retiro', address: 'Av. de Menéndez Pelayo, 28009 Madrid', city: 'Madrid', latitude: 40.4175, longitude: -3.684 },
  { name: 'Plaza Mayor', address: 'Plaza Mayor, 28013 Madrid', city: 'Madrid', latitude: 40.4155, longitude: -3.7074 },
  { name: 'Malasaña', address: 'Calle del Espíritu Santo, 28004 Madrid', city: 'Madrid', latitude: 40.4259, longitude: -3.7045 },
  { name: 'Casa de Campo', address: 'Paseo de la Farola, 28011 Madrid', city: 'Madrid', latitude: 40.406, longitude: -3.759 },
  { name: 'Museo del Prado', address: 'Calle de Ruiz de Alarcón, 23, 28014 Madrid', city: 'Madrid', latitude: 40.4138, longitude: -3.6922 },
  { name: 'Plaça de Catalunya', address: 'Plaça de Catalunya, 08002 Barcelona', city: 'Barcelona', latitude: 41.387, longitude: 2.1701 },
  { name: 'Parc de la Ciutadella', address: 'Passeig de Picasso, 08003 Barcelona', city: 'Barcelona', latitude: 41.3895, longitude: 2.1845 },
  { name: 'La Barceloneta', address: 'Passeig Marítim de la Barceloneta, 08003 Barcelona', city: 'Barcelona', latitude: 41.378, longitude: 2.192 },
  { name: 'Montjuïc', address: 'Avinguda de Miramar, 08004 Barcelona', city: 'Barcelona', latitude: 41.364, longitude: 2.155 },
  { name: 'Plaça del Sol', address: 'Plaça del Sol, 08012 Barcelona', city: 'Gràcia', latitude: 41.403, longitude: 2.156 },
  { name: 'Tibidabo', address: 'Plaça Doctor Andreu, 08035 Barcelona', city: 'Barcelona', latitude: 41.4225, longitude: 2.119 },
  { name: 'Port Vell', address: 'Moll de la Fusta, 08005 Barcelona', city: 'Barcelona', latitude: 41.3785, longitude: 2.183 },
  { name: 'Plaça de la Ciutat', address: 'Plaça de la Ciutat, 08901 L’Hospitalet de Llobregat', city: 'L’Hospitalet', latitude: 41.359, longitude: 2.133 },
  { name: 'Parc de la Serralada de Marina', address: 'Carrer de la Bd. de Sant Joan, Badalona', city: 'Badalona', latitude: 41.45, longitude: 2.18 }
];

const AGE_RANGES: ReadonlyArray<{ min: number; max: number } | null> = [
  null,
  { min: 18, max: 35 },
  { min: 21, max: 30 },
  { min: 25, max: 45 },
  { min: 30, max: 50 },
  { min: 35, max: 55 },
  { min: 40, max: 65 },
  { min: 18, max: 99 }
];

const PRICES = [0, 0, 5, 8, 10, 12, 15, 18, 20, 25, 30, 35, 40, 45, 50] as const;
const CAPACITIES = [8, 10, 12, 15, 20, 25, 30, 40, 50, 60] as const;
const TIME_SLOTS = {
  afternoon: { hours: [16, 17, 18], duration: [2, 3] },
  night: { hours: [20, 21, 22], duration: [2, 3] },
  'all-day': { hours: [9, 10], duration: [8, 9] }
} as const;

type EventTimeOfDay = keyof typeof TIME_SLOTS;

const TITLE_BUILDERS: ReadonlyArray<(interest: string, city: string) => string> = [
  (interest, city) => `${interest} al atardecer en ${city}`,
  (interest, city) => `Encuentro de ${interest} en ${city}`,
  (interest, city) => `Ruta de ${interest} por ${city}`,
  (interest, city) => `Tarde de ${interest} en ${city}`,
  (interest, city) => `Noche de ${interest} en ${city}`,
  (interest, city) => `Taller de ${interest} en ${city}`,
  (interest, city) => `Plan de ${interest} para conocer gente en ${city}`,
  (interest, city) => `Salida de ${interest} por ${city}`
];

function mulberry32(seed: number): () => number {
  let value = seed;
  return () => {
    value = (value + 0x6D2B79F5) | 0;
    let result = Math.imul(value ^ (value >>> 15), 1 | value);
    result = (result + Math.imul(result ^ (result >>> 7), 61 | result)) ^ result;
    return ((result ^ (result >>> 14)) >>> 0) / 4294967296;
  };
}

const random = mulberry32(20261201);

function pick<T>(items: readonly T[]): T {
  const item = items[Math.floor(random() * items.length)];
  if (item === undefined) throw new Error('No hay valores disponibles para generar el evento.');
  return item;
}

function offsetMinutes(date: Date): number {
  const formatter = new Intl.DateTimeFormat('en-US', { timeZone: TIMEZONE, timeZoneName: 'shortOffset' });
  const part = formatter.formatToParts(date).find((entry) => entry.type === 'timeZoneName')?.value ?? 'GMT+1';
  const match = /^GMT([+-])(\d{1,2})(?::(\d{2}))?$/.exec(part);
  if (!match) return 60;
  const sign = match[1] === '-' ? -1 : 1;
  return sign * (Number(match[2]) * 60 + Number(match[3] ?? '0'));
}

function localDate(year: number, month: number, day: number, hour: number, minute = 0): Date {
  const utcGuess = new Date(Date.UTC(year, month - 1, day, hour, minute));
  return new Date(utcGuess.getTime() - offsetMinutes(utcGuess) * 60_000);
}

function targetMonth(): { year: number; month: number } {
  const configured = process.env['SEED_MONTH']?.trim();
  if (configured) {
    const match = /^(\d{4})-(\d{2})$/.exec(configured);
    if (!match || Number(match[2]) < 1 || Number(match[2]) > 12) {
      throw new Error('SEED_MONTH debe tener el formato YYYY-MM (por ejemplo, 2026-12).');
    }
    return { year: Number(match[1]), month: Number(match[2]) };
  }
  const now = new Date();
  return now.getUTCMonth() === 11
    ? { year: now.getUTCFullYear() + 1, month: 1 }
    : { year: now.getUTCFullYear(), month: now.getUTCMonth() + 2 };
}

function regexForPrefix(prefix: string): RegExp {
  return new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function main(): Promise<void> {
  const { year, month } = targetMonth();
  const now = new Date();
  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  const nextMonthStart = new Date(Date.UTC(year, month, 1));
  if (nextMonthStart <= now) {
    throw new Error(`El mes ${year}-${String(month).padStart(2, '0')} ya ha terminado. Define SEED_MONTH con el mes actual o uno futuro.`);
  }
  const totalDays = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const firstDay = monthStart <= now && now < nextMonthStart ? now.getUTCDate() + 1 : 1;
  const availableDays = totalDays - firstDay + 1;
  if (availableDays < 2) {
    throw new Error('No quedan días suficientes en el mes indicado para repartir los eventos.');
  }

  await connectDatabase();

  const groupsToSeed: Array<{ groupId: mongoose.Types.ObjectId; userId: mongoose.Types.ObjectId; name: string }> = [];
  for (const target of TARGETS) {
    const user = await User.findOne({ email: target.email }).select('_id name').lean();
    if (!user) throw new Error(`No se encontró al usuario ${target.email}.`);
    const group = await Group.findOne({ createdBy: user._id, name: target.groupName }).select('_id').lean();
    if (!group) throw new Error(`No se encontró "${target.groupName}" creado por ${target.email}.`);
    groupsToSeed.push({ groupId: group._id, userId: user._id, name: target.groupName });
  }

  const groupIds = groupsToSeed.map((entry) => entry.groupId);
  const removed = await Event.deleteMany({
    group: { $in: groupIds },
    title: regexForPrefix(EVENT_TITLE_PREFIX)
  });
  console.log(`Eliminados ${removed.deletedCount} eventos de prueba anteriores.`);

  let placeCounter = 0;
  for (const [groupIndex, target] of groupsToSeed.entries()) {
    const docs = [];
    for (let index = 0; index < EVENTS_PER_GROUP; index += 1) {
      const meetingPoint = pick(MEETING_POINTS);
      const interests = [...new Set([pick(INTERESTS), pick(INTERESTS), ...(random() > 0.5 ? [pick(INTERESTS)] : [])])];
      const ageRange = pick(AGE_RANGES);
      const timeOfDay = pick(Object.keys(TIME_SLOTS) as EventTimeOfDay[]);
      const slot = TIME_SLOTS[timeOfDay];
      const day = firstDay + ((index * 13 + groupIndex * 7) % availableDays);
      const startsAt = localDate(year, month, day, pick(slot.hours), random() > 0.5 ? 0 : 30);
      const endsAt = new Date(startsAt.getTime() + pick(slot.duration) * 60 * 60_000);
      const price = pick(PRICES);
      const capacity = pick(CAPACITIES);
      const title = `${EVENT_TITLE_PREFIX}${pick(TITLE_BUILDERS)(interests[0] ?? 'Plan', meetingPoint.city)}`;
      const ageText = ageRange ? `${ageRange.min}–${ageRange.max} años` : 'cualquier edad a partir de 18 años';
      const priceText = price === 0 ? 'gratis' : `${price} €`;
      const description = `<p>Evento de prueba para desarrollar los filtros del listado. Puedes filtrar por intereses, ciudad, punto de encuentro, edad, precio, franja horaria y fecha.</p><p>Intereses: ${escapeHtml(interests.join(', '))}. Edad: ${ageText}. Precio: ${priceText}. Punto de encuentro: ${escapeHtml(meetingPoint.name)}.</p>`;

      placeCounter += 1;
      docs.push({
        title,
        description,
        type: 'event' as const,
        location: meetingPoint.city,
        meetingPoint: {
          name: meetingPoint.name,
          address: meetingPoint.address,
          placeId: `demo-place-${String(placeCounter).padStart(3, '0')}`,
          latitude: meetingPoint.latitude,
          longitude: meetingPoint.longitude
        },
        interests,
        ageRange: ageRange ? { min: ageRange.min, max: ageRange.max } : null,
        timeOfDay,
        startsAt,
        endsAt,
        price,
        capacity,
        enrolledCount: 0,
        imageUrl: '',
        featured: true,
        group: target.groupId,
        status: 'published' as const,
        createdBy: target.userId
      });
    }
    await Event.insertMany(docs);
    const prices = docs.map((doc) => doc.price);
    const dates = docs.map((doc) => doc.startsAt.toISOString().slice(0, 10)).sort();
    console.log(
      `${target.name}: ${docs.length} eventos publicados, ` +
      `${dates[0]} – ${dates[dates.length - 1]}, ` +
      `${new Set(docs.map((doc) => doc.location)).size} localizaciones, ` +
      `${new Set(docs.flatMap((doc) => doc.interests)).size} intereses, ` +
      `precios ${Math.min(...prices)}–${Math.max(...prices)} €.`
    );
  }

  console.log(`Total: ${await Event.countDocuments({ group: { $in: groupIds }, status: 'published', startsAt: { $gte: now } })} eventos publicados y futuros en los grupos indicados.`);
}

main()
  .catch((error: unknown) => {
    console.error('No se pudieron crear los eventos de prueba:', error);
    process.exitCode = 1;
  })
  .finally(async () => mongoose.disconnect());
