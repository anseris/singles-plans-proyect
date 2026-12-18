export const MAX_INTERESTS = 10;

export const dayOptions = [
  ['any-day', 'Cualquier día'],
  ['weekends', 'Solo fines de semana'],
] as const;

const days = [
  ['mon', 'Lunes'],
  ['tue', 'Martes'],
  ['wed', 'Miércoles'],
  ['thu', 'Jueves'],
  ['fri', 'Viernes'],
  ['sat', 'Sábado'],
  ['sun', 'Domingo'],
] as const;
export const periods = [
  ['morning', 'Mañana'],
  ['afternoon', 'Tarde'],
  ['evening', 'Noche'],
] as const;

export function availabilitySummary(slots: string[]) {
  const selected = [...dayOptions, ...periods]
    .filter(([key]) => slots.includes(key))
    .map(([, label]) => label);
  if (selected.length) return [selected.join(' · ')];
  return days.flatMap(([day, label]) => {
    const times = periods.filter(([period]) => slots.includes(day + '-' + period));
    return times.length ? [label + ' · ' + times.map(([, time]) => time).join(', ')] : [];
  });
}

export function interestOptions(catalog: string[], selected: string[]) {
  const names = new Map<string, string>();
  for (const name of [...catalog, ...selected]) {
    const key = name.toLocaleLowerCase('es');
    if (!names.has(key) || selected.includes(name)) names.set(key, name);
  }
  return [...names.values()];
}
