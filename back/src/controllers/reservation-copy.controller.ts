import { brandedEmail } from '../services/email-template.js';
import PDFDocument from 'pdfkit';
import { isObjectIdOrHexString } from 'mongoose';
import type { Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js';
import { TripBooking } from '../models/trip-booking.model.js';
import { Trip } from '../models/trip.model.js';
import { User } from '../models/user.model.js';
import { accountRecipient, createMailer, readSmtpConfig } from '../services/smtp.js';

const euros = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const date = new Intl.DateTimeFormat('es-ES', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Madrid',
});
const yes = (value?: boolean | null) => value ? 'Sí' : 'No';
const money = (amount: number) => euros.format(amount);
type Section = { title: string; rows: { label: string; value: string }[] };
function section(title: string, fields: Record<string, string | undefined | null>): Section {
  return { title, rows: Object.entries(fields).map(([label, value]) => ({ label, value: value || 'Sin indicar' })) };
}

async function reservation(req: AuthenticatedRequest) {
  const id = req.params['id'];
  if (!isObjectIdOrHexString(id)) return null;
  const booking = await TripBooking.findOne({
    _id: id, user: req.auth!.userId, status: { $in: ['active', 'pre_reserved'] },
  }).select('+introductionOptIn +firstTimeGuide').lean();
  if (!booking) return null;
  const trip = await Trip.findById(booking.trip)
    .select('title destination origin startsAt endsAt days hotel.name hotel.location coordinator +coordinatorContact cancellationPolicy').lean();
  if (!trip) return null;
  const { personalData: p, busStop: bus, room, insurances, paymentMethod } = booking;
  const contact = trip.coordinator && trip.coordinatorContact;
  const sections = [
    section('Reserva', {
      Referencia: String(booking._id),
      Estado: booking.status === 'active' ? 'Confirmada' : 'Prerreserva',
      'Fecha de reserva': date.format(booking.createdAt),
      Destino: trip.destination, Origen: trip.origin,
      Salida: date.format(trip.startsAt), Regreso: date.format(trip.endsAt),
      Duración: trip.days + (trip.days === 1 ? ' día' : ' días'),
      Coordinación: contact ? [contact.name, contact.phone, contact.email].filter(Boolean).join(' · ') : undefined,
    }),
    section('Datos del viajero', {
      Nombre: p.fullName, Documento: p.documentId,
      Nacimiento: p.birthDate.toLocaleDateString('es-ES', { timeZone: 'UTC' }),
      Correo: p.email, Teléfono: p.phone, Dirección: p.address, Ciudad: p.city, 'Código postal': p.postalCode,
      'Contacto de emergencia': p.emergencyContactName, 'Teléfono de emergencia': p.emergencyContactPhone,
      Observaciones: p.notes,
    }),
    section('Alojamiento y servicios', {
      Hotel: [trip.hotel?.name, trip.hotel?.location].filter(Boolean).join(' · '),
      Habitación: room ? (room.type === 'single' ? 'Individual' : 'Compartida') : 'Sin selección',
      Preferencia: room?.preference,
      Parada: bus ? [bus.location, bus.locality, bus.province].join(', ') : 'Sin autobús',
      Seguros: insurances.map(i => i.name + ' (' + money(i.price) + ')').join(', ') || 'Sin seguros adicionales',
      'Chat del viaje': yes(booking.chatOptIn), 'Guía de bienvenida': yes(booking.firstTimeGuide),
      Presentación: yes(booking.introductionOptIn), 'Condiciones aceptadas': yes(booking.acceptedTerms),
      'Bonos y documentos': booking.documents.map(d => d.name).join(', ') || 'Sin documentos',
    }),
    section('Importes y pago', {
      'Precio base': money(booking.basePrice), Seguros: money(booking.insuranceTotal),
      Autobús: money(booking.busTotal), 'Suplemento de habitación': money(booking.roomTotal ?? 0),
      Método: { form: 'Formulario', simulated_card: 'Tarjeta simulada', simulated_bizum: 'Bizum simulado' }[paymentMethod],
      Pago: booking.paidAt || paymentMethod !== 'form' ? 'Pagado' : 'Pendiente',
      'Fecha de pago': booking.paidAt ? date.format(booking.paidAt) : 'Sin registrar',
      Total: money(booking.totalPrice),
    }),
  ];
  if (trip.cancellationPolicy) sections.push(section('Cancelación', {
    Condiciones: trip.cancellationPolicy.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').trim(),
  }));
  return { title: trip.title, sections };
}

function renderPdf(data: { title: string; sections: Section[] }) {
  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 44, info: { Title: 'Reserva · ' + data.title } });
    const chunks: Buffer[] = [];
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.font('Helvetica-Bold').fillColor('#057456').fontSize(13).text('PLANDEANDO   /   MI RESERVA');
    doc.moveDown(0.5).fontSize(20).fillColor('#112e2a').text(data.title);
    doc.font('Helvetica').fontSize(9).text('Horas de Madrid · Documento personal y confidencial');
    for (const group of data.sections) {
      if (doc.y > doc.page.height - 110) doc.addPage();
      doc.moveDown().font('Helvetica-Bold').fontSize(13).fillColor('#057456').text(group.title);
      doc.moveDown(0.35);
      for (const row of group.rows) {
        doc.font('Helvetica-Bold').fontSize(10).fillColor('#112e2a').text(row.label + ': ', { continued: true })
          .font('Helvetica').text(row.value, { paragraphGap: 4 });
      }
    }
    doc.end();
  });
}

export function reservationCopy(format: 'details' | 'pdf' | 'email') {
  return async (req: AuthenticatedRequest, res: Response) => {
    const data = await reservation(req);
    if (!data) return res.status(404).json({ message: 'No se encontró la reserva.' });
    if (format === 'details') return res.json(data);
    const pdf = await renderPdf(data);
    if (format === 'pdf') return res.attachment('reserva-plandeando.pdf').send(pdf);
    const smtp = readSmtpConfig();
    const owner = await User.findOne({ _id: req.auth!.userId, deactivatedAt: null }).select('email').lean();
    if (!owner || !smtp) return res.status(503).json({ message: 'Correo no disponible.' });
    try {
      const text = 'Adjuntamos la reserva solicitada desde tu cuenta. Contiene datos personales. Guarda el PDF en un lugar seguro.';
      const email = brandedEmail({ category: 'Viajes', title: 'Tu reserva', message: text });
      await createMailer(smtp).sendMail({
        from: smtp.from, to: accountRecipient(smtp, owner.email), subject: 'Tu reserva de Plandeando',
        text, html: email.html,
        attachments: [...email.attachments, { filename: 'reserva-plandeando.pdf', content: pdf, contentType: 'application/pdf' }],
      });
      return res.sendStatus(204);
    } catch {
      return res.status(503).json({ message: 'No se pudo enviar la reserva.' });
    }
  };
}
