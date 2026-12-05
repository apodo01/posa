describe('Auth User Code & PIN Validation', () => {
  const userCodeRegex = /^(00[2-9]|0[1-9][0-9])$/;

  it('correctly accepts valid user codes between 002 and 099', () => {
    expect(userCodeRegex.test('002')).toBe(true);
    expect(userCodeRegex.test('009')).toBe(true);
    expect(userCodeRegex.test('010')).toBe(true);
    expect(userCodeRegex.test('055')).toBe(true);
    expect(userCodeRegex.test('099')).toBe(true);
  });

  it('rejects admin code 001 and out-of-range or malformed codes', () => {
    expect(userCodeRegex.test('001')).toBe(false);
    expect(userCodeRegex.test('000')).toBe(false);
    expect(userCodeRegex.test('100')).toBe(false);
    expect(userCodeRegex.test('0021')).toBe(false);
    expect(userCodeRegex.test('002abc')).toBe(false);
    expect(userCodeRegex.test('abc055')).toBe(false);
    expect(userCodeRegex.test('55')).toBe(false);
    expect(userCodeRegex.test('')).toBe(false);
  });
});
