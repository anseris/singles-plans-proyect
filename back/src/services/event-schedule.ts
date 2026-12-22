interface Schedule {
  status: string;
  startsAt: Date;
  endsAt: Date;
  location: string;
  meetingPoint?: unknown;
}

function point(value: unknown) {
  const data = value as Record<string, unknown> | null;
  return JSON.stringify(['name', 'address', 'latitude', 'longitude'].map(key => {
    const field = data?.[key];
    return typeof field === 'string' ? field.trim() : field;
  }));
}

// Se guarda en la misma escritura del evento. Las ediciones de texto o aforo no generan avisos.
export function markScheduleChange(event: Schedule, update: Record<string, unknown>) {
  if (event.status !== 'published' || (update.status && update.status !== 'published')) return;
  if (['startsAt', 'endsAt'].some(key => {
    const date = update[key];
    return date !== undefined && +(date instanceof Date ? date : new Date(String(date))) !==
      +event[key as 'startsAt' | 'endsAt'];
  }) || (update.location !== undefined && String(update.location).trim() !== event.location) ||
      (update.meetingPoint !== undefined && point(update.meetingPoint) !== point(event.meetingPoint))) {
    update.scheduleChangedAt = new Date();
  }
}
