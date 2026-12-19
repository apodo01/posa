// Widths are measured inside the screen, after navigation and safe-area insets.
export function navigationLayout(availableWidth: number) {
  const contentWidth = Math.max(0, Math.min(availableWidth - 32, 1018));
  const columns = contentWidth >= 660 ? 3 : contentWidth >= 420 ? 2 : 1;
  return { columns, cardWidth: Math.max(0, (contentWidth - (columns - 1) * 12) / columns) };
}

export function historyColumns(availableWidth: number): number {
  const contentWidth = Math.max(0, Math.min(availableWidth, 960) - 32);
  return Math.max(1, Math.min(4, Math.floor(contentWidth / 280)));
}
