// Champs datetime-local de la console : saisis et affichés à l'heure de Paris, quel que soit
// le fuseau du poste.

/** Date et heure de Paris pour un champ datetime-local, à partir d'un instant. */
export function parisInput(date: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('fr-FR', {
      timeZone: 'Europe/Paris',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/** Instant correspondant à une date et heure saisies à l'heure de Paris. */
export function fromParisInput(value: string) {
  const asUtc = Date.parse(`${value}:00Z`);
  // Décalage de Paris (une heure l'hiver, deux l'été), pris à l'instant visé et non à
  // l'heure saisie lue comme UTC : les deux diffèrent la nuit du changement d'heure.
  const offsetAt = (instant: number) =>
    Date.parse(`${parisInput(new Date(instant))}:00Z`) - instant;
  const guess = asUtc - offsetAt(asUtc);
  return new Date(asUtc - offsetAt(guess)).toISOString();
}
