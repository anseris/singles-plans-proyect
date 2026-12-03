export interface SelectOption {
  value: string;
  label: string;
}

export const GENDERS: SelectOption[] = [
  { value: '', label: 'Selecciona una opción' },
  { value: 'mujer', label: 'Mujer' },
  { value: 'hombre', label: 'Hombre' },
  { value: 'no-binario', label: 'No binario' },
  { value: 'otro', label: 'Otro' },
  { value: 'prefiero-no-decirlo', label: 'Prefiero no decirlo' },
];

export const MARITAL_STATUSES: SelectOption[] = [
  { value: '', label: 'Selecciona una opción' },
  { value: 'soltero', label: 'Soltero/a' },
  { value: 'en-pareja', label: 'En pareja' },
  { value: 'casado', label: 'Casado/a' },
  { value: 'divorciado', label: 'Divorciado/a' },
  { value: 'viudo', label: 'Viudo/a' },
  { value: 'prefiero-no-decirlo', label: 'Prefiero no decirlo' },
];

export const OCCUPATIONS: SelectOption[] = [
  { value: '', label: 'Selecciona una opción' },
  { value: 'tecnologia', label: 'Tecnología' },
  { value: 'sanidad', label: 'Sanidad' },
  { value: 'educacion', label: 'Educación' },
  { value: 'marketing', label: 'Marketing' },
  { value: 'finanzas', label: 'Finanzas' },
  { value: 'hosteleria', label: 'Hostelería' },
  { value: 'arte-diseno', label: 'Arte y diseño' },
  { value: 'deporte', label: 'Deporte' },
  { value: 'estudiante', label: 'Estudiante' },
  { value: 'jubilado', label: 'Jubilado/a' },
  { value: 'otro', label: 'Otro' },
  { value: 'prefiero-no-decirlo', label: 'Prefiero no decirlo' },
];

export const LANGUAGES: SelectOption[] = [
  { value: 'es', label: 'Español' },
  { value: 'ca', label: 'Catalán' },
  { value: 'gl', label: 'Gallego' },
  { value: 'eu', label: 'Euskera' },
  { value: 'en', label: 'Inglés' },
  { value: 'fr', label: 'Francés' },
  { value: 'de', label: 'Alemán' },
  { value: 'pt', label: 'Portugués' },
  { value: 'it', label: 'Italiano' },
];

export const TIMEZONES: SelectOption[] = [
  { value: 'Europe/Madrid', label: 'Europa/Madrid (España peninsular)' },
  { value: 'Atlantic/Canary', label: 'Atlántico/Canarias' },
  { value: 'Europe/Lisbon', label: 'Europa/Lisboa' },
  { value: 'Europe/London', label: 'Europa/Londres' },
  { value: 'Europe/Paris', label: 'Europa/París' },
  { value: 'Europe/Berlin', label: 'Europa/Berlín' },
  { value: 'Europe/Rome', label: 'Europa/Roma' },
  { value: 'America/New_York', label: 'América/Nueva York' },
  { value: 'America/Chicago', label: 'América/Chicago' },
  { value: 'America/Denver', label: 'América/Denver' },
  { value: 'America/Los_Angeles', label: 'América/Los Ángeles' },
  { value: 'America/Mexico_City', label: 'América/Ciudad de México' },
  { value: 'America/Bogota', label: 'América/Bogotá' },
  { value: 'America/Lima', label: 'América/Lima' },
  { value: 'America/Santiago', label: 'América/Santiago' },
  { value: 'America/Argentina/Buenos_Aires', label: 'América/Buenos Aires' },
  { value: 'America/Sao_Paulo', label: 'América/São Paulo' },
  { value: 'Asia/Tokyo', label: 'Asia/Tokio' },
  { value: 'Australia/Sydney', label: 'Australia/Sídney' },
  { value: 'UTC', label: 'UTC' },
];

export function optionLabel(options: SelectOption[], value: string | undefined): string {
  return options.find((option) => option.value === value)?.label ?? value ?? '';
}
