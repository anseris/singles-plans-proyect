import { refreshPlan, reservePlace, SeatConflict } from '../services/plan-availability.js';
import { notifyFollowers } from '../services/follows.js';
import type { NextFunction, Response } from 'express';
import mongoose from 'mongoose';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { TripBooking } from '../models/trip-booking.model.js';
import { published } from '../services/trip-departures.js';
import { Trip } from '../models/trip.model.js';
import { User } from '../models/user.model.js';
import { sendUserNotificationEmailSafe } from '../services/user-notification-email.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^[+()\d\s.-]{6,30}$/;

interface PersonalDataInput {
  fullName: string;
  email: string;
  phone: string;
  documentId: string;
  birthDate: Date;
  address: string;
  city: string;
  postalCode: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  notes: string;
}

function readText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 11000
  );
}

function parsePersonalData(
  rawValue: unknown,
): { valid: true; data: PersonalDataInput } | { valid: false; message: string } {
  const raw =
    typeof rawValue === 'object' && rawValue !== null
      ? (rawValue as Record<string, unknown>)
      : {};

  const fullName = readText(raw['fullName']);
  if (fullName.length < 2 || fullName.length > 120) {
    return { valid: false, message: 'Indica tu nombre completo.' };
  }

  const email = readText(raw['email']).toLowerCase();
  if (!EMAIL_PATTERN.test(email) || email.length > 160) {
    return { valid: false, message: 'Introduce un correo electrónico válido.' };
  }

  const phone = readText(raw['phone']);
  if (!PHONE_PATTERN.test(phone)) {
    return { valid: false, message: 'Introduce un teléfono válido.' };
  }

  const documentId = readText(raw['documentId']);
  if (!documentId || documentId.length > 40) {
    return { valid: false, message: 'Indica tu documento de identidad.' };
  }

  const birthDateValue = readText(raw['birthDate']);
  const birthDate = new Date(birthDateValue);
  if (!birthDateValue || !Number.isFinite(birthDate.getTime())) {
    return { valid: false, message: 'Indica una fecha de nacimiento válida.' };
  }
  if (birthDate.getTime() > Date.now()) {
    return { valid: false, message: 'La fecha de nacimiento no puede estar en el futuro.' };
  }
  const today = new Date();
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDelta = today.getMonth() - birthDate.getMonth();
  if (monthDelta < 0 || (monthDelta === 0 && today.getDate() < birthDate.getDate())) {
    age -= 1;
  }
  if (age < 18) {
    return { valid: false, message: 'Debes tener al menos 18 años para inscribirte.' };
  }
  if (age > 120) {
    return { valid: false, message: 'Revisa tu fecha de nacimiento.' };
  }

  const address = readText(raw['address']);
  if (address.length > 200) {
    return { valid: false, message: 'La dirección es demasiado larga.' };
  }

  const city = readText(raw['city']);
  if (city.length > 120) {
    return { valid: false, message: 'La ciudad es demasiado larga.' };
  }

  const postalCode = readText(raw['postalCode']);
  if (postalCode.length > 20) {
    return { valid: false, message: 'El código postal es demasiado largo.' };
  }

  const emergencyContactName = readText(raw['emergencyContactName']);
  if (emergencyContactName.length > 120) {
    return { valid: false, message: 'El nombre del contacto de emergencia es demasiado largo.' };
  }

  const emergencyContactPhone = readText(raw['emergencyContactPhone']);
  if (emergencyContactPhone && !PHONE_PATTERN.test(emergencyContactPhone)) {
    return { valid: false, message: 'El teléfono de emergencia no es válido.' };
  }

  const notes = readText(raw['notes']);
  if (notes.length > 1000) {
    return { valid: false, message: 'Las notas son demasiado largas.' };
  }

  return {
    valid: true,
    data: {
      fullName,
      email,
      phone,
      documentId,
      birthDate,
      address,
      city,
      postalCode,
      emergencyContactName,
      emergencyContactPhone,
      notes,
    },
  };
}

export async function createTripBooking(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = req.params['id'];
    if (!mongoose.isValidObjectId(id)) {
      res.status(404).json({ message: 'No se encontró el viaje.' });
      return;
    }

    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ message: 'Inicia sesión para continuar.' });
      return;
    }

    const trip = await Trip.findOne({ _id: id, ...published });
    if (!trip) {
      res.status(404).json({ message: 'No se encontró el viaje.' });
      return;
    }
    if (trip.operation === 'cancelled' || trip.operation === 'closed') {
      res.status(409).json({ message: 'Esta salida no admite nuevas reservas.' });
      return;
    }
    if (trip.startsAt.getTime() <= Date.now()) {
      res.status(409).json({ message: 'Este viaje ya ha comenzado y no admite inscripciones.' });
      return;
    }

    const input =
      typeof req.body === 'object' && req.body !== null
        ? (req.body as Record<string, unknown>)
        : {};

    const personalData = parsePersonalData(input['personalData']);
    if (!personalData.valid) {
      res.status(400).json({ message: personalData.message });
      return;
    }

    if (input['acceptedTerms'] !== true) {
      res.status(400).json({ message: 'Debes aceptar las condiciones de la reserva.' });
      return;
    }

    const paymentMethod = input['paymentMethod'];
    if (paymentMethod !== 'form' && paymentMethod !== 'simulated_card' && paymentMethod !== 'simulated_bizum') {
      res.status(400).json({ message: 'Selecciona una forma de pago válida.' });
      return;
    }
    const preReserve = paymentMethod === 'form';

    const rawInsuranceIds = Array.isArray(input['insuranceIds']) ? input['insuranceIds'] : [];
    if (rawInsuranceIds.length > 50) {
      res.status(400).json({ message: 'Has seleccionado demasiados seguros.' });
      return;
    }
    const insuranceIds = [
      ...new Set(rawInsuranceIds.map((value) => readText(value)).filter((value) => value)),
    ];
    const availableInsurances = new Map(
      (trip.insurances ?? []).map((insurance) => [insurance.id, insurance]),
    );
    const selectedInsurances: { id: string; name: string; price: number }[] = [];
    for (const insuranceId of insuranceIds) {
      const insurance = availableInsurances.get(insuranceId);
      if (!insurance) {
        res.status(400).json({ message: 'Alguno de los seguros seleccionados ya no está disponible.' });
        return;
      }
      selectedInsurances.push({
        id: insurance.id,
        name: insurance.name,
        price: Number(insurance.price) || 0,
      });
    }

    let selectedBusStop: {
      province: string;
      locality: string;
      location: string;
      price: number;
    } | null = null;
    const rawBusStopIndex = input['busStopIndex'];
    if (rawBusStopIndex !== null && rawBusStopIndex !== undefined && rawBusStopIndex !== '') {
      if (!trip.bus?.enabled || !trip.bus.stops.length) {
        res.status(400).json({ message: 'Este viaje no tiene plazas de autobús disponibles.' });
        return;
      }
      if (typeof rawBusStopIndex !== 'number' && typeof rawBusStopIndex !== 'string') {
        res.status(400).json({ message: 'La parada de autobús seleccionada no es válida.' });
        return;
      }
      const stopIndex = Number(rawBusStopIndex);
      const stop = Number.isInteger(stopIndex) ? trip.bus.stops[stopIndex] : undefined;
      if (!stop) {
        res.status(400).json({ message: 'La parada de autobús seleccionada no es válida.' });
        return;
      }
      selectedBusStop = {
        province: stop.province,
        locality: stop.locality,
        location: stop.location,
        price: Number(stop.price) || 0,
      };
    }

    const roomingEnabled = trip.rooming?.enabled === true;
    let selectedRoom: { type: 'single' | 'shared'; preference: string; supplement: number } | null = null;
    if (roomingEnabled) {
      const roomType = readText(input['roomType']);
      if (roomType !== 'single' && roomType !== 'shared') {
        res.status(400).json({ message: 'Selecciona el tipo de habitación.' });
        return;
      }
      const option = roomType === 'single' ? trip.rooming?.single : trip.rooming?.shared;
      const available = Number(option?.available) || 0;
      if (available <= 0) {
        res.status(409).json({ message: 'El tipo de habitación seleccionado no está disponible.' });
        return;
      }
      const roomPreference = readText(input['roomPreference']);
      if (roomPreference.length > 500) {
        res.status(400).json({ message: 'La preferencia de habitación es demasiado larga.' });
        return;
      }
      selectedRoom = {
        type: roomType,
        preference: roomPreference,
        supplement: Number(option?.supplement) || 0,
      };
    } else {
      const rawRoomType = readText(input['roomType']);
      const rawRoomPreference = readText(input['roomPreference']);
      if (rawRoomType || rawRoomPreference) {
        res.status(400).json({ message: 'Este viaje no admite selección de habitación.' });
        return;
      }
    }

    const basePrice = Number(trip.price) || 0;
    const insuranceTotal = selectedInsurances.reduce(
      (total, insurance) => total + insurance.price,
      0,
    );
    const busTotal = selectedBusStop?.price ?? 0;
    const roomTotal = selectedRoom?.supplement ?? 0;
    const totalPrice = Math.round((basePrice + insuranceTotal + busTotal + roomTotal) * 100) / 100;

    const { booking, updated } = await reservePlace('trips', String(trip._id), userId, input['offerId'], async () => {
      const existing = await TripBooking.findOne({ trip: trip._id, user: userId })
        .select('status room.type')
        .lean();

      if (selectedRoom) {
        const option = selectedRoom.type === 'single' ? trip.rooming?.single : trip.rooming?.shared;
        const available = Number(option?.available) || 0;
        const taken = await TripBooking.countDocuments({
          trip: trip._id,
          user: { $ne: userId },
          status: { $in: ['active', 'pre_reserved'] },
          'room.type': selectedRoom.type,
        });
        if (taken >= available) {
          throw new SeatConflict('No quedan plazas disponibles para el tipo de habitación seleccionado.');
        }
      }

      let booking;
      try {
        booking = await TripBooking.findOneAndUpdate(
          {
            trip: trip._id,
            user: userId,
            ...(!existing || existing.status === 'cancelled'
              ? { status: 'cancelled' as const }
              : preReserve ? { status: { $ne: 'active' as const } } : {}),
          },
          {
            $unset: {
              ...(existing?.status !== 'active' && { firstTimeGuide: 1, introductionOptIn: 1 }),
              ...(existing?.status === 'cancelled' && { completedTasks: 1, taskReads: 1 }),
              departureNoticeId: 1, paymentCancelled: 1, paymentChecked: 1, paymentArchived: 1,
              receiptId: 1, receiptRecipient: 1, receiptRead: 1,
            },
            $set: {
              ...((!existing || existing.status === 'cancelled') && { activeSince: new Date() }),
              status: preReserve ? 'pre_reserved' : 'active',
              paidAt: preReserve ? null : new Date(),
              adminPending: true,
              paymentMethod,
              personalData: personalData.data,
              insurances: selectedInsurances,
              busStop: selectedBusStop,
              room: selectedRoom,
              basePrice,
              insuranceTotal,
              busTotal,
              roomTotal,
              totalPrice,
              chatOptIn: input['chatOptIn'] === true,
              acceptedTerms: true,
            },
          },
          { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
        );
      } catch (error) {
        if (isDuplicateKeyError(error)) {
          throw new SeatConflict('Ya existe una inscripción para este viaje.');
        }
        throw error;
      }

      if (!booking) {
        throw new Error('No se pudo guardar la inscripción. Inténtalo de nuevo.');
      }

      const updated = existing && existing.status !== 'cancelled';
      return { booking, updated };
    });
    if (!updated) await notifyFollowers(userId, 'trip', String(trip._id), trip.title);
    res.status(updated ? 200 : 201).json({
      message: preReserve ? 'Tu plaza está prerreservada' : '¡Tu plaza está reservada!',
      booking: {
        paymentMethod: booking.paymentMethod,
        _id: String(booking._id),
        status: booking.status,
        totalPrice: booking.totalPrice,
      },
    });
  } catch (error) {
    if (error instanceof SeatConflict) {
      res.status(409).json({ message: error.message });
      return;
    }
    next(error);
  }
}

export async function contactOrganizer(req: AuthenticatedRequest, res: Response) {
  const trip = req.params['id'];
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!message || message.length > 2000) {
    return res.status(400).json({ message: 'Escribe entre 1 y 2000 caracteres.' });
  }
  if (!mongoose.isObjectIdOrHexString(trip)) return res.sendStatus(404);
  const user = req.auth!.userId;
  const booking = await TripBooking.findOne({ trip, user, status: { $in: ['active', 'pre_reserved'] } })
    .select('_id').lean();
  if (!booking) return res.sendStatus(404);
  const [plan, sender] = await Promise.all([
    Trip.findById(trip).select('title startsAt').lean(),
    User.findOne({ _id: user, deactivatedAt: null }).select('name email').lean(),
  ]);
  if (!plan || !sender) return res.sendStatus(404);
  const to = process.env['ADMIN_EMAIL']?.trim() || (await User.findOne({ role: 'admin', deactivatedAt: null })
    .sort({ createdAt: 1, _id: 1 }).select('email').lean())?.email;
  const unavailable = { message: 'No se pudo enviar el correo. Inténtalo más tarde.' };
  if (!to) return res.status(503).json(unavailable);
  const now = new Date();
  const lock = await TripBooking.updateOne({
    _id: booking._id, status: { $in: ['active', 'pre_reserved'] },
    $or: [{ organizerContactAt: null }, { organizerContactAt: { $lte: new Date(+now - 60000) } }],
  }, { $set: { organizerContactAt: now } }, { timestamps: false });
  if (!lock.matchedCount) return res.status(429).json({ message: 'Espera un minuto antes de enviar otra consulta.' });
  const sent = await sendUserNotificationEmailSafe({
    to,
    subject: 'Consulta sobre ' + plan.title,
    title: 'Consulta de un viajero',
    message: [
      plan.title + ' · ' + plan.startsAt.toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid' }),
      'Reserva: ' + booking._id,
      'Contacto: ' + sender.name + ' (' + sender.email + ')',
      '', message,
    ].join('\n'),
    actionPath: '/administracion/viajes/reservas',
    actionLabel: 'Ver reservas',
  });
  if (!sent) {
    await TripBooking.updateOne({ _id: booking._id, organizerContactAt: now },
      { $unset: { organizerContactAt: 1 } }, { timestamps: false });
    return res.status(503).json(unavailable);
  }
  return res.json({ ok: true });
}

export async function myBookings(req: AuthenticatedRequest, res: Response): Promise<void> {
  const bookings = await TripBooking.find({
    user: req.auth!.userId, status: { $in: ['active', 'pre_reserved'] },
  }).select('trip status totalPrice updatedAt chatOptIn').lean();
  res.json(bookings);
}

export async function cancelMyBooking(req: AuthenticatedRequest, res: Response): Promise<void> {
  const id = req.params['id'];
  const version = req.body?.updatedAt;
  if (typeof id !== 'string' || !mongoose.isObjectIdOrHexString(id) ||
      typeof version !== 'string' || !Number.isFinite(Date.parse(version))) {
    res.status(400).json({ message: 'Reserva no válida.' });
    return;
  }
  const result = await TripBooking.updateOne({
    trip: id, user: req.auth!.userId, updatedAt: new Date(version),
    status: { $in: ['active', 'pre_reserved'] },
  }, { $set: { status: 'cancelled', adminPending: true } });
  if (!result.matchedCount) {
    res.status(409).json({ message: 'La reserva ha cambiado. Revisa su estado.' });
    return;
  }
  await refreshPlan('trips', id);
  res.json({ ok: true });
}
