type LabelBox = { left: number; top: number; width: number; height: number };

// Check only the labels in the same part of the screen, including on dense grids.
export class LabelSpace {
  private cells = new Map<number, LabelBox[]>();
  private columns: number;

  constructor(private width: number, private height: number, private gap = 3) {
    this.columns = Math.ceil(width / 64);
  }

  place(box: LabelBox): boolean {
    const padding = this.gap;
    const left = box.left - padding, right = box.left + box.width + padding;
    const top = box.top - padding, bottom = box.top + box.height + padding;
    if (left < 0 || top < 0 || right > this.width || bottom > this.height) return false;

    const cells: number[] = [];
    for (let row = Math.floor(top / 64); row <= Math.floor((bottom - 0.01) / 64); row++) {
      for (let column = Math.floor(left / 64); column <= Math.floor((right - 0.01) / 64); column++) {
        const key = row * this.columns + column;
        const occupants = this.cells.get(key);
        if (occupants?.some((other) => left < other.left + other.width && right > other.left
          && top < other.top + other.height && bottom > other.top)) return false;
        cells.push(key);
      }
    }
    for (const key of cells) {
      const occupants = this.cells.get(key);
      if (occupants) occupants.push(box);
      else this.cells.set(key, [box]);
    }
    return true;
  }
}
