import { deleteGroupChats, removeChatMember } from '../services/group-chat-lifecycle.js';
import { EventChatMessage } from '../models/event-chat-message.model.js';
import { accountTripWaitlists, refreshAccountTripWaitlists, releaseAccountSeats } from '../services/plan-availability.js';
import { removeFollows } from '../services/follows.js';
import { removeAccountPosts } from '../models/post.model.js';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Request, Response, NextFunction } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { avatarFileName } from '../middleware/upload.middleware.js';
import { AvatarOption } from '../models/avatar-option.model.js';
import { ChatConversation } from '../models/chat-conversation.model.js';
import { ChatMessage } from '../models/chat-message.model.js';
import { Enrollment } from '../models/enrollment.model.js';
import { Event } from '../models/event.model.js';
import { EventReview } from '../models/event-review.model.js';
import { Group } from '../models/group.model.js';
import { GroupMembership } from '../models/group-membership.model.js';
import { TripBooking } from '../models/trip-booking.model.js';
import { TripInterest } from '../models/trip-interest.model.js';
import { SpontaneousPlan } from '../models/spontaneous-plan.model.js';
import { SpontaneousPlanEnrollment } from '../models/spontaneous-plan-enrollment.model.js';
import { removeSupportData } from '../models/support-ticket.model.js';
import { User, availabilityOptions, availabilitySlots, type ContactPermission } from '../models/user.model.js';
import { createAppToken } from '../services/auth-token.js';
import {
  cancelOwnedPlansForDeactivation,
  notifyOwnedEventAttendeesBeforeDeletion,
  restoreOwnedPlansForReactivation,
} from '../services/account-lifecycle.js';
import {
  isPasswordResetEmailConfigured,
  sendPasswordResetEmail,
} from '../services/password-reset-email.js';
import { requireHumanVerification } from '../services/turnstile.js';

const ALLOWED_GENDERS = new Set([
  '',
  'mujer',
  'hombre',
  'no-binario',
  'otro',
  'prefiero-no-decirlo',
]);
const ALLOWED_MARITAL_STATUSES = new Set([
  '',
  'soltero',
  'en-pareja',
  'casado',
  'divorciado',
  'viudo',
  'prefiero-no-decirlo',
]);
const ALLOWED_OCCUPATIONS = new Set([
  '',
  'tecnologia',
  'sanidad',
  'educacion',
  'marketing',
  'finanzas',
  'hosteleria',
  'arte-diseno',
  'deporte',
  'estudiante',
  'jubilado',
  'otro',
  'prefiero-no-decirlo',
]);
const ALLOWED_CONTACT_PERMISSIONS: ReadonlySet<string> = new Set([
  'organizadores',
  'miembros-grupos',
  'cualquiera',
  'nadie',
]);

function isContactPermission(value: string): value is ContactPermission {
  return ALLOWED_CONTACT_PERMISSIONS.has(value);
}
const ALLOWED_INTERESTS = [
  'Viajes',
  'Cine',
  'Música',
  'Senderismo',
  'Gastronomía',
  'Fotografía',
  'Deporte',
  'Lectura',
  'Arte',
  'Tecnología',
  'Mascotas',
  'Cocina',
];
const ALLOWED_LANGUAGES: ReadonlySet<string> = new Set([
  'es',
  'ca',
  'gl',
  'eu',
  'en',
  'fr',
  'de',
  'pt',
  'it',
]);
const MAX_ABOUT_ME = 1000;
const MAX_INTERESTS = 10;
const MAX_SOCIAL_URL = 300;

function readString(body: Record<string, unknown>, key: string): string | undefined {
  const value = body[key];
  return typeof value === 'string' ? value.trim() : undefined;
}

function readBoolean(body: Record<string, unknown>, key: string): boolean | undefined {
  const value = body[key];
  if (value === true || value === 'true') return true;
  if (value === false || value === 'false') return false;
  return undefined;
}

function canonicalInterest(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 40) return null;
  return (
    ALLOWED_INTERESTS.find((interest) => interest.toLowerCase() === trimmed.toLowerCase()) ??
    trimmed
  );
}

function parseInterests(value: unknown): string[] | undefined {
  if (typeof value !== 'string') return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return undefined;
  }
  if (!Array.isArray(parsed)) return undefined;

  const interests: string[] = [];
  for (const item of parsed) {
    if (typeof item !== 'string') continue;
    const interest = canonicalInterest(item.trim());
    if (
      interest &&
      !interests.some((item) => item.toLocaleLowerCase('es') === interest.toLocaleLowerCase('es')) &&
      interests.length < MAX_INTERESTS
    ) {
      interests.push(interest);
    }
  }
  return interests;
}

function parseAvailability(value: unknown): string[] | undefined {
  if (typeof value !== 'string') return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return undefined;
  }
  if (!Array.isArray(parsed)) return undefined;
  const slots = parsed.filter((slot): slot is string => typeof slot === 'string');
  if (slots.length > availabilitySlots.length) return undefined;
  const unique = [...new Set(slots)];
  const allowed =
    unique.every((slot) => availabilityOptions.includes(slot)) ||
    unique.every((slot) => availabilitySlots.includes(slot));
  if (!allowed) return undefined;
  return unique;
}

function parseBirthDate(value: string): { valid: boolean; date: Date | null } {
  if (!value) return { valid: true, date: null };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return { valid: false, date: null };

  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    return { valid: false, date: null };
  }

  const adultLimit = new Date();
  adultLimit.setUTCFullYear(adultLimit.getUTCFullYear() - 18);
  if (date > adultLimit) return { valid: false, date: null };

  return { valid: true, date };
}

function formatBirthDate(value?: Date | string | null): string {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

interface PublicUserData {
  id: string;
  name: string;
  email: string;
  role: 'user' | 'admin';
  superusuario: boolean;
  location?: string;
  avatarUrl?: string;
  createdAt?: Date | string;
  aboutMe?: string;
  showGroups?: boolean;
  showMaritalStatus?: boolean;
  showSocialLinks?: boolean;
  phone?: string | null;
  showPhone?: boolean;
  showOccupation?: boolean;
  showInterests?: boolean;
  deactivatedAt?: Date | string | null;
  birthDate?: Date | string | null;
  gender?: string;
  interests?: string[];
  radiusKm?: number | null;
  availability?: string[] | null;
  welcomeDone?: boolean | null;
  maritalStatus?: string;
  occupation?: string;
  contactPermission?: string;
  language?: string;
  timezone?: string;
  facebookUrl?: string;
  instagramUrl?: string;
  twitterUrl?: string;
  linkedinUrl?: string;
}

function publicUser(user: PublicUserData) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    superusuario: user.superusuario,
    location: user.location ?? '',
    avatarUrl: user.avatarUrl ?? '',
    aboutMe: user.aboutMe ?? '',
    showGroups: user.showGroups ?? false,
    showMaritalStatus: user.showMaritalStatus ?? false,
    showSocialLinks: user.showSocialLinks ?? false,
    phone: user.phone ?? '',
    showPhone: !!user.phone && user.showPhone === true,
    showOccupation: user.showOccupation ?? false,
    showInterests: user.showInterests ?? true,
    deactivatedAt: user.deactivatedAt ? new Date(user.deactivatedAt).toISOString() : null,
    birthDate: formatBirthDate(user.birthDate),
    gender: user.gender ?? '',
    interests: user.interests ?? [],
    radiusKm: user.radiusKm ?? null,
    availability: user.availability ?? [],
    welcomePending: !user.welcomeDone,
    maritalStatus: user.maritalStatus ?? '',
    occupation: user.occupation ?? '',
    contactPermission: user.contactPermission ?? 'organizadores',
    language: user.language ?? 'es',
    timezone: user.timezone ?? 'Europe/Madrid',
    facebookUrl: user.facebookUrl ?? '',
    instagramUrl: user.instagramUrl ?? '',
    twitterUrl: user.twitterUrl ?? '',
    linkedinUrl: user.linkedinUrl ?? '',
    createdAt: user.createdAt ? new Date(user.createdAt).toISOString() : undefined
  };
}

function avatarDirectory(): string {
  return resolve(process.cwd(), 'uploads', 'avatars');
}

async function deleteStoredAvatar(url: string): Promise<void> {
  const prefix = '/uploads/avatars/';
  if (!url.startsWith(prefix)) return;
  const filename = url.slice(prefix.length);
  // Solo se eliminan los archivos que gestiona la subida de fotos. Los avatares
  // del catálogo viven en otro directorio y se conservan.
  if (!/^[A-Za-z0-9-]+\.[A-Za-z0-9]+$/.test(filename)) return;
  try {
    await unlink(join(avatarDirectory(), filename));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error('No se pudo eliminar el avatar anterior:', error);
    }
  }
}

const passwordRequirements = 'Usa de 8 a 72 caracteres, al menos una mayúscula y un número.';

function validNewPassword(password: string) {
  const length = Array.from(password).length;
  return length >= 8 && length <= 72 && /\p{Lu}/u.test(password) && /[0-9]/.test(password);
}

export async function register(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const name = typeof req.body['name'] === 'string' ? req.body['name'].trim() : '';
    const email = typeof req.body['email'] === 'string' ? req.body['email'].trim().toLowerCase() : '';
    const password = typeof req.body['password'] === 'string' ? req.body['password'] : '';
    const location = typeof req.body['location'] === 'string' ? req.body['location'].trim() : '';
    const adultConfirmed = req.body['adultConfirmed'] === true;
    if (!validNewPassword(password)) {
      res.status(400).json({ message: passwordRequirements });
      return;
    }
    if (
      !name ||
      name.length > 100 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      location.length < 2 ||
      location.length > 120 ||
      !adultConfirmed
    ) {
      res.status(400).json({
        message: 'Revisa tus datos y confirma que tienes 18 años o más.'
      });
      return;
    }
    if (!(await requireHumanVerification(String(req.body['captchaToken'] ?? ''), req.ip, res))) {
      return;
    }

    const existing = await User.exists({ email });
    if (existing) {
      res.status(409).json({ message: 'Ya existe una cuenta con ese email.' });
      return;
    }
    const user = await User.create({
      name,
      email,
      passwordHash: await bcrypt.hash(password, 12),
      location,
      adultConfirmed
    });
    res.status(201).json({
      token: createAppToken(user.id, user.role),
      user: publicUser(user)
    });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      res.status(409).json({ message: 'Ya existe una cuenta con ese email.' });
      return;
    }
    next(error);
  }
}

export async function login(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const email = typeof req.body['email'] === 'string' ? req.body['email'].trim().toLowerCase() : '';
    const password = typeof req.body['password'] === 'string' ? req.body['password'] : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password) {
      res.status(400).json({ message: 'Indica un email y una contraseña válidos.' });
      return;
    }
    const user = await User.findOne({ email }).select('+passwordHash +radiusKm +availability +welcomeDone +phone +showPhone');
    if (!user?.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
      res.status(401).json({ message: 'Email o contraseña incorrectos.' });
      return;
    }
    const rememberMe = req.body['rememberMe'] === true;
    res.json({
      token: createAppToken(user.id, user.role, rememberMe),
      rememberMe,
      user: publicUser(user)
    });
  } catch (error) {
    next(error);
  }
}

export async function requestPasswordReset(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const email = typeof req.body['email'] === 'string' ? req.body['email'].trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ message: 'Indica un email válido.' });
      return;
    }
    if (!(await requireHumanVerification(String(req.body['captchaToken'] ?? ''), req.ip, res))) {
      return;
    }

    if (!isPasswordResetEmailConfigured()) {
      res.status(503).json({ message: 'La recuperación por correo aún no está configurada.' });
      return;
    }

    const user = await User.findOne({ email });
    if (user) {
      const token = randomBytes(32).toString('base64url');
      const tokenHash = createHash('sha256').update(token).digest('hex');
      user.passwordResetTokenHash = tokenHash;
      user.passwordResetExpiresAt = new Date(Date.now() + 60 * 60 * 1000);
      await user.save();
      try {
        await sendPasswordResetEmail(email, token);
      } catch (error) {
        const smtp = error as { code?: string; responseCode?: number; command?: string };
        console.error('Error de envío de recuperación', {
          code: smtp?.code,
          responseCode: smtp?.responseCode,
          command: smtp?.command,
        });
        await User.updateOne(
          { _id: user._id, passwordResetTokenHash: tokenHash },
          { $unset: { passwordResetTokenHash: 1, passwordResetExpiresAt: 1 } },
        );
        res.status(503).json({
          message: 'No se ha podido enviar el correo de recuperación. Inténtalo más tarde.',
        });
        return;
      }
    }

    res.json({
      message: 'Si existe una cuenta con ese email, recibirás instrucciones para restablecer la contraseña.'
    });
  } catch (error) {
    next(error);
  }
}

export async function resetPassword(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const token = typeof req.body['token'] === 'string' ? req.body['token'] : '';
    const password = typeof req.body['password'] === 'string' ? req.body['password'] : '';
    if (!validNewPassword(password)) {
      res.status(400).json({ message: passwordRequirements });
      return;
    }
    if (!token) {
      res.status(400).json({ message: 'El enlace o la contraseña no son válidos.' });
      return;
    }
    if (!(await requireHumanVerification(String(req.body['captchaToken'] ?? ''), req.ip, res))) {
      return;
    }

    const user = await User.findOne({
      passwordResetTokenHash: createHash('sha256').update(token).digest('hex'),
      passwordResetExpiresAt: { $gt: new Date() }
    }).select('+passwordHash +passwordResetTokenHash +passwordResetExpiresAt +radiusKm +availability +welcomeDone +phone +showPhone');
    if (!user) {
      res.status(400).json({ message: 'El enlace ha caducado o ya se ha utilizado. Solicita uno nuevo.' });
      return;
    }

    user.passwordHash = await bcrypt.hash(password, 12);
    user.passwordResetTokenHash = undefined;
    user.passwordResetExpiresAt = undefined;
    await user.save();
    res.json({
      message: 'Tu contraseña se ha actualizado. Ya has iniciado sesión.',
      token: createAppToken(user.id, user.role),
      rememberMe: false,
      user: publicUser(user)
    });
  } catch (error) {
    next(error);
  }
}

export async function currentUser(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await User.findById(req.auth?.userId).select(
      'name email role superusuario location avatarUrl aboutMe showGroups showMaritalStatus showSocialLinks showOccupation showInterests birthDate gender interests maritalStatus occupation contactPermission language timezone facebookUrl instagramUrl twitterUrl linkedinUrl deactivatedAt createdAt radiusKm availability welcomeDone phone showPhone'
    );
    if (!user) {
      res.status(401).json({ message: 'La cuenta ya no existe.' });
      return;
    }
    res.json(publicUser(user));
  } catch (error) {
    next(error);
  }
}

// La bienvenida solo modifica los pasos confirmados. No requiere reenviar el perfil completo.
export async function updatePreferences(req: AuthenticatedRequest, res: Response): Promise<void> {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(key => !['location', 'radiusKm', 'interests', 'availability'].includes(key))) {
    res.status(400).json({ message: 'Preferencias no válidas.' });
    return;
  }
  const changes: Record<string, unknown> = { welcomeDone: true };
  if ('radiusKm' in body) {
    const radius = body.radiusKm;
    if (radius !== null && (!Number.isSafeInteger(radius) || radius < 1)) {
      res.status(400).json({ message: 'Introduce un radio en kilómetros enteros mayor que cero.' });
      return;
    }
    changes.radiusKm = radius;
  }
  if ('availability' in body) {
    const slots = body.availability;
    if (!Array.isArray(slots) || slots.length > availabilitySlots.length ||
        (!slots.every(slot => availabilitySlots.includes(slot)) &&
         !slots.every(slot => availabilityOptions.includes(slot)))) {
      res.status(400).json({ message: 'Selecciona días y franjas válidos.' });
      return;
    }
    changes.availability = [...new Set(slots)];
  }
  if ('location' in body) {
    const location = readString(body, 'location');
    if (location === undefined || location.length === 1 || location.length > 120) {
      res.status(400).json({ message: 'Introduce una ciudad de 2 a 120 caracteres.' });
      return;
    }
    changes.location = location;
  }
  if ('interests' in body) {
    const items = body.interests;
    if (!Array.isArray(items) || items.length > MAX_INTERESTS ||
        items.some(item => typeof item !== 'string' || !canonicalInterest(item))) {
      res.status(400).json({ message: 'Elige hasta 10 aficiones de 1 a 40 caracteres.' });
      return;
    }
    changes.interests = parseInterests(JSON.stringify(items));
  }
  const user = await User.findOneAndUpdate(
    { _id: req.auth!.userId, deactivatedAt: null },
    { $set: changes },
    { returnDocument: 'after', runValidators: true },
  ).select('+radiusKm +availability +welcomeDone +phone +showPhone');
  if (!user) {
    res.status(403).json({ message: 'Necesitas una cuenta activa para guardar tus preferencias.' });
    return;
  }
  res.json(publicUser(user));
}

export async function updateProfile(
  req: AuthenticatedRequest & { file?: Express.Multer.File },
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const user = await User.findById(req.auth?.userId).select('+radiusKm +availability +welcomeDone +phone +showPhone');
    if (!user) {
      res.status(401).json({ message: 'La cuenta ya no existe.' });
      return;
    }

    const name = readString(body, 'name') ?? '';
    const location = readString(body, 'location') ?? '';
    if (
      !name ||
      name.length > 100 ||
      location.length > 120 ||
      (location.length > 0 && location.length < 2)
    ) {
      res.status(400).json({ message: 'Revisa tu nombre y tu localización.' });
      return;
    }

    const aboutMe = readString(body, 'aboutMe');
    if (aboutMe !== undefined && aboutMe.length > MAX_ABOUT_ME) {
      res.status(400).json({ message: 'Sobre mí no puede superar los 1000 caracteres.' });
      return;
    }

    let parsedBirthDate: Date | null | undefined;
    const rawBirthDate = readString(body, 'birthDate');
    if (rawBirthDate !== undefined) {
      const parsed = parseBirthDate(rawBirthDate);
      if (!parsed.valid) {
        res.status(400).json({
          message: 'Indica una fecha de nacimiento válida y ser mayor de 18 años.',
        });
        return;
      }
      parsedBirthDate = parsed.date;
    }

    const gender = readString(body, 'gender');
    if (gender !== undefined && !ALLOWED_GENDERS.has(gender)) {
      res.status(400).json({ message: 'Revisa el género seleccionado.' });
      return;
    }

    const maritalStatus = readString(body, 'maritalStatus');
    if (maritalStatus !== undefined && !ALLOWED_MARITAL_STATUSES.has(maritalStatus)) {
      res.status(400).json({ message: 'Revisa el estado civil seleccionado.' });
      return;
    }

    const occupation = readString(body, 'occupation');
    if (occupation !== undefined && !ALLOWED_OCCUPATIONS.has(occupation)) {
      res.status(400).json({ message: 'Revisa la ocupación seleccionada.' });
      return;
    }

    const contactPermission = readString(body, 'contactPermission');
    if (contactPermission !== undefined && !isContactPermission(contactPermission)) {
      res.status(400).json({ message: 'Revisa quién puede contactar contigo.' });
      return;
    }

    const language = readString(body, 'language');
    if (language !== undefined && !ALLOWED_LANGUAGES.has(language)) {
      res.status(400).json({ message: 'Revisa el idioma seleccionado.' });
      return;
    }

    const timezone = readString(body, 'timezone');
    if (timezone !== undefined && (!timezone || timezone.length > 80)) {
      res.status(400).json({ message: 'Revisa la zona horaria seleccionada.' });
      return;
    }

    const facebookUrl = readString(body, 'facebookUrl');
    const instagramUrl = readString(body, 'instagramUrl');
    const twitterUrl = readString(body, 'twitterUrl');
    const linkedinUrl = readString(body, 'linkedinUrl');
    if (
      [facebookUrl, instagramUrl, twitterUrl, linkedinUrl].some(
        (url) => url !== undefined && url.length > MAX_SOCIAL_URL,
      )
    ) {
      res.status(400).json({ message: 'Los enlaces a redes sociales no pueden superar los 300 caracteres.' });
      return;
    }

    const interests = parseInterests(body['interests']);
    const availability = parseAvailability(body['availability']);
    if (body['availability'] !== undefined && availability === undefined) {
      res.status(400).json({ message: 'Revisa la disponibilidad seleccionada.' });
      return;
    }
    const rawRadiusKm = body['radiusKm'];
    let radiusKm: number | null | undefined;
    if (rawRadiusKm !== undefined) {
      if (rawRadiusKm === '' || rawRadiusKm === null || rawRadiusKm === 'null') {
        radiusKm = null;
      } else {
        const value = typeof rawRadiusKm === 'number' ? rawRadiusKm : Number(rawRadiusKm);
        if (!Number.isSafeInteger(value) || value < 1 || value > 500) {
          res.status(400).json({ message: 'Indica un radio en kilómetros entre 1 y 500.' });
          return;
        }
        radiusKm = value;
      }
    }
    const showGroups = readBoolean(body, 'showGroups');
    const showMaritalStatus = readBoolean(body, 'showMaritalStatus');
    const showSocialLinks = readBoolean(body, 'showSocialLinks');
    const phone = readString(body, 'phone');
    const showPhone = readBoolean(body, 'showPhone');
    if ((body['phone'] !== undefined && phone === undefined) ||
        (phone && (phone.length > 30 || !/^\+?[\d ().-]+$/.test(phone) ||
          !/^\d{7,15}$/.test(phone.replace(/\D/g, '')))) ||
        (body['showPhone'] !== undefined && showPhone === undefined)) {
      res.status(400).json({ message: 'Revisa el teléfono y su visibilidad.' });
      return;
    }
    const showOccupation = readBoolean(body, 'showOccupation');
    const showInterests = readBoolean(body, 'showInterests');
    const removeAvatar = body['removeAvatar'] === true || body['removeAvatar'] === 'true';

    const avatarOptionId = readString(body, 'avatarOptionId');
    let selectedAvatarUrl = '';
    if (avatarOptionId) {
      if (!mongoose.isValidObjectId(avatarOptionId)) {
        res.status(400).json({ message: 'El avatar seleccionado no es válido.' });
        return;
      }
      const option = await AvatarOption.findOne({ _id: avatarOptionId, active: true })
        .select('imageUrl')
        .lean();
      if (!option) {
        res.status(400).json({ message: 'El avatar seleccionado ya no está disponible.' });
        return;
      }
      selectedAvatarUrl = option.imageUrl;
    }

    const previousAvatarUrl = user.avatarUrl ?? '';
    if (req.file) {
      const directory = avatarDirectory();
      await mkdir(directory, { recursive: true });
      const filename = avatarFileName(req.file.mimetype);
      await writeFile(join(directory, filename), req.file.buffer);
      user.avatarUrl = `/uploads/avatars/${filename}`;
    } else if (selectedAvatarUrl) {
      user.avatarUrl = selectedAvatarUrl;
    } else if (removeAvatar) {
      user.avatarUrl = '';
    }

    user.name = name;
    user.location = location;
    if (aboutMe !== undefined) user.aboutMe = aboutMe;
    if (showGroups !== undefined) user.showGroups = showGroups;
    if (showMaritalStatus !== undefined) user.showMaritalStatus = showMaritalStatus;
    if (showSocialLinks !== undefined) user.showSocialLinks = showSocialLinks;
    if (phone !== undefined && phone !== user.phone) {
      user.phone = phone;
      user.showPhone = false;
    }
    if (showPhone !== undefined) user.showPhone = !!user.phone && showPhone;
    if (showOccupation !== undefined) user.showOccupation = showOccupation;
    if (showInterests !== undefined) user.showInterests = showInterests;
    if (parsedBirthDate !== undefined) user.birthDate = parsedBirthDate;
    if (gender !== undefined) user.gender = gender;
    if (interests !== undefined) user.interests = interests;
    if (availability !== undefined) user.availability = availability;
    if (radiusKm !== undefined) user.radiusKm = (radiusKm ?? undefined) as unknown as number;
    if (maritalStatus !== undefined) user.maritalStatus = maritalStatus;
    if (occupation !== undefined) user.occupation = occupation;
    if (contactPermission !== undefined) user.contactPermission = contactPermission;
    if (language !== undefined) user.language = language;
    if (timezone !== undefined) user.timezone = timezone;
    if (facebookUrl !== undefined) user.facebookUrl = facebookUrl;
    if (instagramUrl !== undefined) user.instagramUrl = instagramUrl;
    if (twitterUrl !== undefined) user.twitterUrl = twitterUrl;
    if (linkedinUrl !== undefined) user.linkedinUrl = linkedinUrl;

    await user.save();

    if (req.file || selectedAvatarUrl || removeAvatar) {
      await deleteStoredAvatar(previousAvatarUrl);
    }
    res.json(publicUser(user));
  } catch (error) {
    next(error);
  }
}

export async function changePassword(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const currentPassword = typeof req.body['currentPassword'] === 'string' ? req.body['currentPassword'] : '';
    const newPassword = typeof req.body['newPassword'] === 'string' ? req.body['newPassword'] : '';
    if (!currentPassword || newPassword.length < 8 || newPassword.length > 72) {
      res.status(400).json({
        message: 'Indica tu contraseña actual y una nueva de entre 8 y 72 caracteres.',
      });
      return;
    }

    const user = await User.findById(req.auth?.userId).select('+passwordHash');
    if (!user?.passwordHash) {
      res.status(401).json({ message: 'La cuenta ya no existe.' });
      return;
    }
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
      res.status(400).json({ message: 'La contraseña actual no es correcta.' });
      return;
    }
    if (await bcrypt.compare(newPassword, user.passwordHash)) {
      res.status(400).json({ message: 'La nueva contraseña debe ser distinta de la actual.' });
      return;
    }

    user.passwordHash = await bcrypt.hash(newPassword, 12);
    user.passwordResetTokenHash = undefined;
    user.passwordResetExpiresAt = undefined;
    await user.save();
    res.json({ message: 'Tu contraseña se ha actualizado correctamente.' });
  } catch (error) {
    next(error);
  }
}

export async function deactivateAccount(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ message: 'La cuenta ya no existe.' });
      return;
    }
    const user = await User.findOneAndUpdate(
      { _id: userId, deactivatedAt: null },
      { $set: { deactivatedAt: new Date() } },
      { returnDocument: 'after' },
    );
    if (!user) {
      const existing = await User.findById(userId).select('_id');
      if (!existing) {
        res.status(401).json({ message: 'La cuenta ya no existe.' });
        return;
      }
      res.json({ message: 'Tu cuenta ya estaba desactivada.' });
      return;
    }

    await cancelOwnedPlansForDeactivation(user.id);
    res.json({
      message: 'Tu cuenta se ha desactivado. Ya no será visible para el resto de usuarios.',
    });
  } catch (error) {
    next(error);
  }
}

export async function reactivateAccount(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ message: 'La cuenta ya no existe.' });
      return;
    }
    const user = await User.findOneAndUpdate(
      { _id: userId, deactivatedAt: { $ne: null } },
      { $set: { deactivatedAt: null } },
      { returnDocument: 'after' },
    ).select('+radiusKm +availability +welcomeDone +phone +showPhone');
    if (!user) {
      const existing = await User.findById(userId).select('+radiusKm +availability +welcomeDone +phone +showPhone');
      if (!existing) {
        res.status(401).json({ message: 'La cuenta ya no existe.' });
        return;
      }
      res.json({
        message: 'Tu cuenta ya estaba activa.',
        user: publicUser(existing),
      });
      return;
    }

    await restoreOwnedPlansForReactivation(user.id);
    res.json({
      message: 'Tu cuenta se ha activado de nuevo. Ya eres visible para el resto de usuarios.',
      user: publicUser(user),
    });
  } catch (error) {
    next(error);
  }
}

export async function deleteAccount(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const user = await User.findById(req.auth?.userId);
    if (!user) {
      res.status(401).json({ message: 'La cuenta ya no existe.' });
      return;
    }

    // Avisa a las personas apuntadas antes de borrar los eventos y la cuenta.
    await notifyOwnedEventAttendeesBeforeDeletion(user.id);

    const groups = await Group.find({ createdBy: user._id }).select('_id').lean();
    const groupIds = groups.map((group) => group._id);
    const eventFilter = groupIds.length
      ? { $or: [{ createdBy: user._id }, { group: { $in: groupIds } }] }
      : { createdBy: user._id };
    const events = await Event.find(eventFilter).select('_id').lean();
    const eventIds = events.map((event) => event._id);
    const conversations = await ChatConversation.find({ participants: user._id })
      .select('_id')
      .lean();
    const conversationIds = conversations.map((conversation) => conversation._id);

    // Se eliminan los mensajes normales, pero se conservan los avisos de
    // cancelación para que las personas apuntadas puedan seguir viéndolos.
    await ChatMessage.deleteMany({
      $and: [
        {
          $or: [
            { sender: user._id },
            { recipient: user._id },
            ...(conversationIds.length ? [{ conversation: { $in: conversationIds } }] : []),
          ],
        },
        { kind: { $nin: ['event-cancelled', 'event-reactivated', 'event-deleted', 'spontaneous-plan-cancelled'] } },
      ],
    });

    if (conversationIds.length) {
      const remaining = await ChatMessage.aggregate<{
        _id: mongoose.Types.ObjectId;
        messageId: mongoose.Types.ObjectId;
        lastMessageAt: Date;
      }>([
        { $match: { conversation: { $in: conversationIds } } },
        { $sort: { createdAt: -1, _id: -1 } },
        {
          $group: {
            _id: '$conversation',
            messageId: { $first: '$_id' },
            lastMessageAt: { $first: '$createdAt' },
          },
        },
      ]);
      const keptConversationIds = new Set(remaining.map((item) => String(item._id)));
      const emptyConversationIds = conversationIds.filter(
        (id) => !keptConversationIds.has(String(id)),
      );
      if (emptyConversationIds.length) {
        await ChatConversation.deleteMany({ _id: { $in: emptyConversationIds } });
      }
      await Promise.all(
        remaining.map((item) =>
          ChatConversation.updateOne(
            { _id: item._id },
            { $set: { lastMessage: item.messageId, lastMessageAt: item.lastMessageAt } },
          ),
        ),
      );
    }

    await releaseAccountSeats(user._id, eventIds);
    await EventChatMessage.deleteMany({ $or: [{ sender: user._id }, { event: { $in: eventIds } }] });
    await Enrollment.deleteMany({
      $or: [
        { user: user._id },
        ...(eventIds.length ? [{ event: { $in: eventIds } }] : []),
      ],
    });
    await EventReview.deleteMany({
      $or: [
        { user: user._id },
        ...(eventIds.length ? [{ event: { $in: eventIds } }] : []),
      ],
    });
    await GroupMembership.deleteMany({
      $or: [
        { user: user._id },
        ...(groupIds.length ? [{ group: { $in: groupIds } }] : []),
      ],
    });
    if (eventIds.length) await Event.deleteMany({ _id: { $in: eventIds } });
    await removeChatMember(user._id);
    await ChatMessage.updateMany({ 'reactions.user': user._id }, { $pull: { reactions: { user: user._id } } });
    await EventChatMessage.updateMany({ 'reactions.user': user._id }, { $pull: { reactions: { user: user._id } } });
    await deleteGroupChats(groupIds);
    if (groupIds.length) await Group.deleteMany({ _id: { $in: groupIds } });
    const tripWaitlists = await accountTripWaitlists(user._id);
    await TripBooking.deleteMany({ user: user._id });
    await TripInterest.deleteMany({ user: user._id });
    const ownedSpontaneousPlans = await SpontaneousPlan.find({ createdBy: user._id }).select('_id').lean();
    await SpontaneousPlanEnrollment.deleteMany({
      $or: [
        { user: user._id },
        ...(ownedSpontaneousPlans.length
          ? [{ plan: { $in: ownedSpontaneousPlans.map(plan => plan._id) } }]
          : []),
      ],
    });
    await SpontaneousPlan.deleteMany({ createdBy: user._id });
    await deleteStoredAvatar(user.avatarUrl ?? '');
    await removeFollows(String(user._id));
    await removeAccountPosts(user._id);
    await Event.updateMany({ 'coorganizers.user': user._id },
      { $pull: { coorganizers: { user: user._id } } }, { timestamps: false });
    await removeSupportData(user._id);
    await User.deleteOne({ _id: user._id });
    await refreshAccountTripWaitlists(tripWaitlists);

    res.status(204).end();
  } catch (error) {
    next(error);
  }
}
