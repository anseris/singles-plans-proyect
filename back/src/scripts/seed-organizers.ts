import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { connectDatabase } from '../config/database.js';
import { Enrollment } from '../models/enrollment.model.js';
import { Event } from '../models/event.model.js';
import { Group } from '../models/group.model.js';
import { User } from '../models/user.model.js';

const EVENTS_PER_ORGANIZER = 10;
const SEED_MARKER = '<!-- singlesplans-organizer-seed:v1 -->';

type MeetingPoint = {
  name: string;
  address: string;
  latitude: number;
  longitude: number;
};

type OrganizerSeed = {
  username: string;
  groupName: string;
  description: string;
  city: string;
  ageRange: { min: number; max: number };
  interests: string[];
  meetingPoints: MeetingPoint[];
};

const ORGANIZERS: OrganizerSeed[] = [
  {
    username: 'super1',
    groupName: 'Planes al aire libre · Super1',
    description: 'Un espacio para descubrir rutas, naturaleza y actividades al aire libre en buena compañía.',
    city: 'Madrid',
    ageRange: { min: 25, max: 50 },
    interests: ['Senderismo', 'Fotografía', 'Deporte', 'Viajes', 'Mascotas'],
    meetingPoints: [
      { name: 'Parque del Retiro', address: 'Plaza de la Independencia, Madrid', latitude: 40.4153, longitude: -3.6845 },
      { name: 'Casa de Campo', address: 'Paseo de la Puerta del Ángel, Madrid', latitude: 40.4168, longitude: -3.7524 },
      { name: 'Templo de Debod', address: 'Calle de Ferraz, Madrid', latitude: 40.424, longitude: -3.7178 },
    ],
  },
  {
    username: 'super2',
    groupName: 'Cultura y sabores · Super2',
    description: 'Quedadas para compartir cultura, gastronomía y buenos momentos por Valencia.',
    city: 'Valencia',
    ageRange: { min: 30, max: 60 },
    interests: ['Gastronomía', 'Cine', 'Arte', 'Lectura', 'Cocina'],
    meetingPoints: [
      { name: 'Mercado Central', address: 'Plaça de la Ciutat de Bruges, Valencia', latitude: 39.4737, longitude: -0.3789 },
      { name: 'Jardín del Turia', address: 'Jardín del Turia, Valencia', latitude: 39.4753, longitude: -0.3671 },
      { name: 'Plaza de la Virgen', address: 'Plaça de la Mare de Déu, Valencia', latitude: 39.4761, longitude: -0.3756 },
    ],
  },
  {
    username: 'super3',
    groupName: 'Música y creatividad · Super3',
    description: 'Una comunidad para disfrutar de música, arte y planes creativos en Barcelona.',
    city: 'Barcelona',
    ageRange: { min: 22, max: 45 },
    interests: ['Música', 'Conciertos', 'Baile', 'Arte', 'Fotografía'],
    meetingPoints: [
      { name: 'Arc de Triomf', address: 'Passeig de Lluís Companys, Barcelona', latitude: 41.3911, longitude: 2.1806 },
      { name: 'Plaça del Sol', address: 'Plaça del Sol, Barcelona', latitude: 41.4024, longitude: 2.1569 },
      { name: 'Montjuïc', address: 'Avinguda de Miramar, Barcelona', latitude: 41.364, longitude: 2.155 },
    ],
  },
  {
    username: 'super4',
    groupName: 'Escapadas y sobremesa · Super4',
    description: 'Planes tranquilos, escapadas y encuentros gastronómicos para conocer gente en Sevilla.',
    city: 'Sevilla',
    ageRange: { min: 35, max: 65 },
    interests: ['Viajes', 'Gastronomía', 'Cocina', 'Lectura', 'Conciertos'],
    meetingPoints: [
      { name: 'Plaza de España', address: 'Av. Isabel la Católica, Sevilla', latitude: 37.3772, longitude: -5.9869 },
      { name: 'Las Setas', address: 'Plaza de la Encarnación, Sevilla', latitude: 37.3932, longitude: -5.9916 },
      { name: 'Parque de María Luisa', address: 'Paseo de las Delicias, Sevilla', latitude: 37.3729, longitude: -5.9876 },
    ],
  },
];

const EVENT_INTERESTS = [
  'Senderismo',
  'Conciertos',
  'Viajes',
  'Cine',
  'Música',
  'Gastronomía',
  'Fotografía',
  'Deporte',
  'Lectura',
  'Tecnología',
  'Mascotas',
  'Cocina',
  'Tardeo',
  'Arte',
  'Baile',
] as const;

function pick<T>(items: readonly T[]): T {
  const item = items[Math.floor(Math.random() * items.length)];
  if (item === undefined) throw new Error('No hay datos suficientes para generar contenido.');
  return item;
}

function randomInterests(preferred: readonly string[]): string[] {
  const candidates = [...new Set([...preferred, ...EVENT_INTERESTS])];
  const count = 1 + Math.floor(Math.random() * 3);
  const selected: string[] = [];
  while (selected.length < count) {
    const interest = pick(candidates);
    if (!selected.includes(interest)) selected.push(interest);
  }
  return selected;
}

function randomImageUrl(seed: string, width: number, height: number): string {
  return `https://picsum.photos/seed/${encodeURIComponent(seed)}/${width}/${height}`;
}

function eventDate(daysFromNow: number, hour: number): Date {
  const date = new Date();
  date.setDate(date.getDate() + daysFromNow);
  date.setHours(hour, 0, 0, 0);
  return date;
}

async function findOrganizer(username: string) {
  const escaped = username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const users = await User.find({
    $or: [
      { name: new RegExp(`^${escaped}$`, 'i') },
      { email: new RegExp(`^${escaped}@`, 'i') },
    ],
  })
    .select('_id name email superusuario')
    .lean();
  const uniqueUsers = [...new Map(users.map((user) => [String(user._id), user])).values()];
  if (uniqueUsers.length !== 1) {
    throw new Error(
      uniqueUsers.length === 0
        ? `No se encontró el usuario "${username}" por nombre o correo.`
        : `La búsqueda de "${username}" encontró varias cuentas; no se modificó ninguna.`,
    );
  }
  return uniqueUsers[0];
}

async function seedOrganizer(
  organizer: OrganizerSeed,
  user: NonNullable<Awaited<ReturnType<typeof findOrganizer>>>,
): Promise<void> {
  const existingName = await Group.findOne({ name: organizer.groupName }).select('_id createdBy').lean();
  if (existingName && String(existingName.createdBy) !== String(user._id)) {
    throw new Error(`El grupo "${organizer.groupName}" ya pertenece a otra cuenta.`);
  }

  await User.updateOne({ _id: user._id }, { $set: { superusuario: true } });
  let group = existingName ? await Group.findById(existingName._id) : null;
  if (!group) {
    group = await Group.create({
      name: organizer.groupName,
      description: organizer.description,
      city: organizer.city,
      ageRange: organizer.ageRange,
      interests: [...organizer.interests],
      imageUrl: randomImageUrl(`singlesplans-${organizer.username}-group-${randomUUID()}`, 1200, 800),
      createdBy: user._id,
      plan: 'standard',
      status: 'active',
    });
  }

  const priorEvents = await Event.find({
    group: group._id,
    description: { $regex: SEED_MARKER },
  })
    .select('_id')
    .lean();
  const priorEventIds = priorEvents.map((event) => event._id);
  if (priorEventIds.length) {
    await Enrollment.deleteMany({ event: { $in: priorEventIds } });
    await Event.deleteMany({ _id: { $in: priorEventIds } });
  }

  const now = new Date();
  const eventDocs = Array.from({ length: EVENTS_PER_ORGANIZER }, (_, index) => {
    const meetingPoint = pick(organizer.meetingPoints);
    const interests = randomInterests(organizer.interests);
    const startsAt = eventDate(3 + Math.floor(Math.random() * 55), 16 + Math.floor(Math.random() * 7));
    const endsAt = new Date(startsAt.getTime() + (2 + Math.floor(Math.random() * 4)) * 60 * 60_000);
    const titleOptions = [
      `${interests[0]} y nuevas amistades`,
      `Una tarde de ${interests[0]}`,
      `Plan de ${interests[0]} en ${organizer.city}`,
      `Encuentro SinglesPlans: ${interests[0]}`,
      `Descubriendo ${organizer.city} con ${interests[0]}`,
    ];
    const ageRange = Math.random() > 0.3 ? organizer.ageRange : null;
    const description =
      `<p>Un plan para compartir ${interests.join(', ').toLocaleLowerCase('es')} y conocer gente nueva.</p>` +
      `<p>Nos encontraremos en ${meetingPoint.name}, en ${organizer.city}. El grupo es reducido para que todo el mundo pueda participar.</p>` +
      `<p>Actividad organizada por ${user.name}.</p>${SEED_MARKER}`;

    return {
      title: pick(titleOptions),
      description,
      type: 'event' as const,
      location: organizer.city,
      meetingPoint: {
        name: meetingPoint.name,
        address: meetingPoint.address,
        placeId: `seed-${organizer.username}-${index + 1}`,
        latitude: meetingPoint.latitude,
        longitude: meetingPoint.longitude,
      },
      interests,
      ageRange,
      timeOfDay: startsAt.getHours() >= 20 ? 'night' as const : 'afternoon' as const,
      startsAt,
      endsAt,
      price: pick([0, 0, 5, 8, 10, 15, 20]),
      capacity: pick([8, 10, 12, 15, 18, 20]),
      enrolledCount: 1,
      imageUrl: randomImageUrl(`singlesplans-${organizer.username}-event-${randomUUID()}`, 1200, 800),
      featured: false,
      group: group._id,
      status: 'published' as const,
      createdBy: user._id,
      createdAt: now,
      updatedAt: now,
    };
  });

  const createdEvents = await Event.insertMany(eventDocs);
  await Enrollment.insertMany(
    createdEvents.map((event) => ({ event: event._id, user: user._id, status: 'active' as const })),
  );
  console.log(
    `${user.name} (${user.email}): grupo "${group.name}" y ${createdEvents.length} eventos generados.`,
  );
}

async function main(): Promise<void> {
  await connectDatabase();

  const resolved = await Promise.all(
    ORGANIZERS.map(async (organizer) => ({ organizer, user: await findOrganizer(organizer.username) })),
  );
  for (const { organizer, user } of resolved) {
    const existingName = await Group.findOne({ name: organizer.groupName }).select('createdBy').lean();
    if (existingName && String(existingName.createdBy) !== String(user._id)) {
      throw new Error(`El grupo "${organizer.groupName}" ya pertenece a otra cuenta.`);
    }
  }

  for (const { organizer, user } of resolved) {
    await seedOrganizer(organizer, user);
  }
  console.log(`Seed completado: ${resolved.length} organizadores, ${resolved.length * EVENTS_PER_ORGANIZER} eventos.`);
}

main()
  .catch((error: unknown) => {
    console.error('No se pudo completar el seed de organizadores:', error);
    process.exitCode = 1;
  })
  .finally(async () => mongoose.disconnect());
