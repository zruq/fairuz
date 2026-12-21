/** From here to there in the first list stands what is from `start` to `end` in the second. */
export interface Difference {
  from: number;
  to: number;
  start: number;
  end: number;
}

/** Beyond this it takes too long, and all between the first and the last difference is one. */
const MOST_COMPARED = 4_000_000;

/** What has to change in one list for it to be the other, with as much as possible left as it is. */
export function differences<A, B>(
  a: readonly A[],
  b: readonly B[],
  isSame: (a: A, b: B) => boolean,
): Difference[] {
  let first = 0;
  while (first < a.length && first < b.length && isSame(a[first]!, b[first]!)) first++;
  let [endA, endB] = [a.length, b.length];
  while (endA > first && endB > first && isSame(a[endA - 1]!, b[endB - 1]!)) {
    endA--;
    endB--;
  }
  const [rows, columns] = [endA - first, endB - first];
  if (rows === 0 && columns === 0) return [];
  if (rows === 0 || columns === 0 || rows * columns > MOST_COMPARED) {
    return [{ from: first, to: endA, start: first, end: endB }];
  }

  const same = new Uint8Array(rows * columns);
  /** The most that the rest of both has in common, from each pair of places on. */
  const longest = new Uint32Array((rows + 1) * (columns + 1));
  const at = (i: number, j: number) => i * (columns + 1) + j;
  for (let i = rows - 1; i >= 0; i--) {
    for (let j = columns - 1; j >= 0; j--) {
      const isIt = isSame(a[first + i]!, b[first + j]!);
      if (isIt) same[i * columns + j] = 1;
      longest[at(i, j)] = isIt
        ? longest[at(i + 1, j + 1)]! + 1
        : Math.max(longest[at(i + 1, j)]!, longest[at(i, j + 1)]!);
    }
  }

  const found: Difference[] = [];
  let [i, j, from, start] = [0, 0, 0, 0];
  const close = () => {
    if (i > from || j > start) {
      found.push({ from: first + from, to: first + i, start: first + start, end: first + j });
    }
  };
  while (i < rows && j < columns) {
    if (same[i * columns + j]) {
      close();
      [i, j] = [i + 1, j + 1];
      [from, start] = [i, j];
    } else if (longest[at(i + 1, j)]! >= longest[at(i, j + 1)]!) i++;
    else j++;
  }
  [i, j] = [rows, columns];
  close();
  return found;
}
