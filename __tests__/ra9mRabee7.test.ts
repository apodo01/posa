import {
  createEmptyMonthlyAgenda,
  isValidRa9mRabee7Number,
} from '../models/Ra9mRabee7';

describe('Ra9mRabee7 Model', () => {
  it('validates 3-digit winning numbers', () => {
    expect(isValidRa9mRabee7Number('123')).toBe(true);
    expect(isValidRa9mRabee7Number('000')).toBe(true);
    expect(isValidRa9mRabee7Number('999')).toBe(true);

    expect(isValidRa9mRabee7Number('12')).toBe(false);
    expect(isValidRa9mRabee7Number('1234')).toBe(false);
    expect(isValidRa9mRabee7Number('abc')).toBe(false);
    expect(isValidRa9mRabee7Number('')).toBe(false);
  });

  it('creates an empty monthly agenda', () => {
    const agenda = createEmptyMonthlyAgenda(11, 2026);
    expect(agenda.month).toBe(11);
    expect(agenda.year).toBe(2026);
    expect(agenda.numbers).toEqual([]);
  });
});
