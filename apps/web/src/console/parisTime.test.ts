import { describe, expect, it } from 'vitest';
import { fromParisInput, parisInput } from './parisTime.js';

describe('heure de Paris des champs de la console', () => {
  it('convertit dans les deux sens, en hiver comme en été', () => {
    expect(fromParisInput('2027-01-08T07:00')).toBe('2027-01-08T06:00:00.000Z');
    expect(fromParisInput('2027-07-08T07:00')).toBe('2027-07-08T05:00:00.000Z');
    expect(parisInput(new Date('2027-01-08T06:00:00Z'))).toBe('2027-01-08T07:00');
    expect(parisInput(new Date('2027-07-08T05:00:00Z'))).toBe('2027-07-08T07:00');
  });

  it('tient le jour du changement d’heure', () => {
    // 28 mars 2027 : on passe de 2 h à 3 h du matin.
    expect(fromParisInput('2027-03-28T12:00')).toBe('2027-03-28T10:00:00.000Z');
    expect(fromParisInput('2027-03-28T01:00')).toBe('2027-03-28T00:00:00.000Z');
  });
});
