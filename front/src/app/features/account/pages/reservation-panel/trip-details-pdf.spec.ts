import type { TripItem } from '../../../trips/models/trip.model';
import { createTripPdf } from './trip-details-pdf';

describe('PDF de detalles del viaje', () => {
  it('genera un PDF multipágina con la ficha y las condiciones sin etiquetas HTML', () => {
    const trip: TripItem = {
      _id: 't1',
      title: 'Viaje de prueba',
      description: '<p>Descripción de prueba</p>',
      category: 'Cultura',
      destination: 'Destino',
      startsAt: '2030-05-01T10:00:00Z',
      endsAt: '2030-05-03T10:00:00Z',
      days: 3,
      price: 250,
      capacity: 20,
      imageUrl: '',
      detailImageUrl: '',
      itinerary: [{ title: 'Primer día', description: '<p>Visita al museo</p>', imageUrl: '' }],
      moreInfo: { offers: '', includes: '<p>Desayuno</p>', excludes: '<p>Comidas</p>' },
      hotel: {
        name: 'Hotel Demo',
        description: '',
        imageUrl: '',
        location: 'Calle de prueba',
        latitude: null,
        longitude: null,
        website: 'https://hotel.example.test',
      },
      insurances: [],
      ageRange: null,
      cancellationPolicy: '<p>Condiciones:</p><ul><li>Antes de 30 días</li><li>Sin reembolso</li></ul>',
      bus: { enabled: false, stops: [] },
      coordinator: false,
      createdAt: '2030-01-01T00:00:00Z',
    };
    trip.itinerary[0].description += `<p>${'Texto del itinerario. '.repeat(500)}</p>`;

    const pdf = createTripPdf(trip);
    const content = pdf.output();

    expect(content.startsWith('%PDF-')).toBe(true);
    expect(pdf.getNumberOfPages()).toBeGreaterThan(1);
    expect(content).toContain('Visita al museo');
    expect(content).toContain('Hotel Demo');
    expect(content).toContain('Desayuno');
    expect(content).toContain('Sin reembolso');
    expect(content).not.toContain('<li>');
  });
});
