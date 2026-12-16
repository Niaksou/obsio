import { describe, expect, it } from 'vitest';
import { businessDeadline, frenchHolidays, isBusinessDay, supportDueAt } from './businessDays.js';

describe('jours ouvrés', () => {
  it('connaît les jours fériés, Pâques compris', () => {
    const holidays = frenchHolidays(2027);
    // Pâques 2027 : 28 mars.
    expect(holidays.has('2027-03-29')).toBe(true); // lundi de Pâques
    expect(holidays.has('2027-05-06')).toBe(true); // Ascension
    expect(holidays.has('2027-05-17')).toBe(true); // lundi de Pentecôte
    expect(holidays.has('2027-07-14')).toBe(true);
    expect(isBusinessDay('2027-03-29')).toBe(false);
    expect(isBusinessDay('2027-03-27')).toBe(false); // samedi
    expect(isBusinessDay('2027-03-30')).toBe(true);
  });

  it('échéance à la fin du 2e jour ouvré, à l’heure de Paris', () => {
    // Mercredi 16 décembre 2026, 10 h à Paris (hiver, UTC+1) : due le vendredi 18 au soir.
    expect(supportDueAt('2026-12-16T09:00:00Z').toISOString()).toBe('2026-12-18T22:59:59.999Z');
    // Vendredi après-midi : due le mardi soir.
    expect(supportDueAt('2026-12-18T14:00:00Z').toISOString()).toBe('2026-12-22T22:59:59.999Z');
    // Mercredi 23 décembre : le 25 est férié, due le lundi 28.
    expect(supportDueAt('2026-12-23T09:00:00Z').toISOString()).toBe('2026-12-28T22:59:59.999Z');
  });

  it('compte le jour à Paris, pas en UTC', () => {
    // Lundi 23 h 30 à Paris en été (UTC+2) = lundi 21 h 30 UTC ; mardi 0 h 30 à Paris = lundi
    // 22 h 30 UTC, déjà mardi à Paris.
    expect(supportDueAt('2027-06-07T21:30:00Z').toISOString()).toBe('2027-06-09T21:59:59.999Z');
    expect(supportDueAt('2027-06-07T22:30:00Z').toISOString()).toBe('2027-06-10T21:59:59.999Z');
  });

  it('enjambe un pont de l’Ascension', () => {
    // Mercredi 5 mai 2027 : jeudi 6 férié, vendredi 7 puis lundi 10.
    expect(businessDeadline(new Date('2027-05-05T08:00:00Z'), 2).toISOString()).toBe(
      '2027-05-10T21:59:59.999Z',
    );
  });
});
