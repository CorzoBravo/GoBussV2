export function getNowInEcuador(now: Date = new Date()): { fecha: string; hora: string } {
  const timeZone = process.env.APP_TIMEZONE || 'America/Guayaquil';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }

  const hour = map.hour === '24' ? '00' : map.hour;
  return {
    fecha: `${map.year}-${map.month}-${map.day}`,
    hora: `${hour}:${map.minute}`,
  };
}

export function hasHorarioDeparted(fecha: string, horaSalida: string, now: Date = new Date()): boolean {
  const current = getNowInEcuador(now);
  if (fecha < current.fecha) return true;
  if (fecha > current.fecha) return false;
  return horaSalida.slice(0, 5) <= current.hora;
}

export function hoursUntilDeparture(fecha: string, horaSalida: string, now: Date = new Date()): number {
  const cleanHour = horaSalida.slice(0, 5);
  const departure = new Date(`${fecha}T${cleanHour}:00-05:00`);
  return (departure.getTime() - now.getTime()) / (1000 * 60 * 60);
}
