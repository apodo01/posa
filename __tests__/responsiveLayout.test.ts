import { historyColumns, navigationLayout } from '../utils/responsiveLayout';

describe('responsive screen layouts', () => {
  // Available widths include narrow phones, landscape screens and tablets.
  it.each([280, 320, 360, 390, 480, 568, 640, 768, 900, 1024, 1440])(
    'keeps cards within an available width of %i',
    width => {
      const { columns, cardWidth } = navigationLayout(width);
      const occupied = columns * cardWidth + (columns - 1) * 12;
      expect(occupied).toBeLessThanOrEqual(Math.min(width - 32, 1018) + 0.001);
      expect(historyColumns(width)).toBeGreaterThanOrEqual(1);
      expect(historyColumns(width)).toBeLessThanOrEqual(4);
    },
  );

  it('uses more history columns when space permits', () => {
    expect(historyColumns(360)).toBe(1);
    expect(historyColumns(640)).toBe(2);
    expect(historyColumns(960)).toBe(3);
  });
});
