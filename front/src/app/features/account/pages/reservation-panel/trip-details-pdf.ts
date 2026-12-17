import { jsPDF } from 'jspdf';
import { sanitizeRichText } from '../../../../shared/utils/rich-text';
import type { TripItem } from '../../../trips/models/trip.model';

function plainText(value: string): string {
  const html = sanitizeRichText(value);
  if (!html) return '';
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const text = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const element = node as Element;
    if (element.tagName === 'BR') return '\n';
    const children = Array.from(element.childNodes, text).join('');
    if (element.tagName === 'LI') return `\n- ${children.trim()}\n`;
    return ['P', 'DIV', 'BLOCKQUOTE', 'UL', 'OL'].includes(element.tagName)
      ? `\n${children}\n`
      : children;
  };
  return Array.from(parsed.body.childNodes, text)
    .join('')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function createTripPdf(trip: TripItem): jsPDF {
  const pdf = new jsPDF();
  const margin = 18;
  const width = pdf.internal.pageSize.getWidth() - margin * 2;
  const bottom = pdf.internal.pageSize.getHeight() - margin;
  let y = margin;

  const write = (value: string, size = 10, bold = false): void => {
    pdf.setFont('helvetica', bold ? 'bold' : 'normal');
    pdf.setFontSize(size);
    const lineHeight = size * 0.45;
    for (const paragraph of value.split('\n')) {
      const lines: string[] = paragraph ? pdf.splitTextToSize(paragraph, width) : [''];
      for (const line of lines) {
        if (y + lineHeight > bottom) {
          pdf.addPage();
          y = margin;
        }
        pdf.text(line, margin, y);
        y += lineHeight;
      }
    }
    y += 2;
  };
  const section = (title: string, value: string): void => {
    if (!value.trim()) return;
    if (y + 16 > bottom) {
      pdf.addPage();
      y = margin;
    }
    y += 3;
    write(title, 13, true);
    write(value);
  };
  const price = (amount: number): string =>
    new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(amount);
  const date = (value: string): string => new Date(value).toLocaleDateString('es-ES');

  write(trip.title, 20, true);
  write(`${trip.destination} | ${date(trip.startsAt)} - ${date(trip.endsAt)} | ${trip.days} días`);
  write(`Precio por persona: ${price(trip.price)}`, 11, true);
  section('Descripción del viaje', plainText(trip.description));
  section(
    'Itinerario',
    trip.itinerary
      .map((day, index) => [day.title || `Día ${index + 1}`, plainText(day.description)].filter(Boolean).join('\n'))
      .join('\n\n'),
  );
  section(
    'Alojamiento',
    [trip.hotel.name, trip.hotel.location, trip.hotel.website, plainText(trip.hotel.description)]
      .filter(Boolean)
      .join('\n'),
  );
  section('Ofertas', plainText(trip.moreInfo.offers));
  section('Incluye', plainText(trip.moreInfo.includes));
  section('No incluye', plainText(trip.moreInfo.excludes));
  if (trip.insurances.length) {
    section(
      'Seguros opcionales',
      trip.insurances
        .map((insurance) =>
          [`${insurance.name}: ${price(insurance.price)}`, ...insurance.coverage.map(plainText)]
            .filter(Boolean)
            .join('\n'),
        )
        .join('\n\n'),
    );
  }
  if (trip.bus.enabled) {
    section(
      'Transporte en autobús',
      trip.bus.stops.length
        ? trip.bus.stops
            .map((stop) => `${stop.location}, ${stop.locality} (${stop.province}): ${price(stop.price)}`)
            .join('\n')
        : 'Disponible.',
    );
  }
  section('Condiciones de cancelación', plainText(trip.cancellationPolicy));
  return pdf;
}
