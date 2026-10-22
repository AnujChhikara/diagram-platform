export const WRAP_WIDTH = 960;
export const ROW_GAP = 44;
const BALANCE_STEP = 8;

export function wrapRows(widths: readonly number[], gap: number, limit: number = WRAP_WIDTH): number[][] {
  const fill = (max: number): number[][] => {
    const rows: number[][] = [];
    let used = 0;
    widths.forEach((width, index) => {
      const row = rows.at(-1);
      if (row === undefined || used + gap + width > max) {
        rows.push([index]);
        used = width;
      } else {
        row.push(index);
        used += gap + width;
      }
    });
    return rows;
  };
  const loose = fill(limit);
  if (loose.length <= 1) return loose;
  const total = widths.reduce((sum, width) => sum + width, 0) + gap * (widths.length - 1);
  for (let target = Math.max(...widths, total / loose.length); target < limit; target += BALANCE_STEP) {
    const balanced = fill(target);
    if (balanced.length <= loose.length) return balanced;
  }
  return loose;
}
