function isPlainObject(value: any) {
  if (typeof value !== 'object' || value === null) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isEqual(a: any, b: any): boolean {
  if (a === b) return true;
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, i) => isEqual(item, b[i]));
  // eslint-disable-next-line no-use-before-define
  return isPlainObject(a) && isPlainObject(b) && !Object.keys(getDifferenceObject(a, b)).length;
}

// Returns the parts of `after` that differ from `before`.
// Only plain objects are compared key by key. A changed list, date or file is returned whole.
export default function getDifferenceObject(before: Record<string, any>, after: Record<string, any>) {
  const difference: Record<string, any> = {};
  new Set([...Object.keys(before), ...Object.keys(after)]).forEach(key => {
    if (isPlainObject(before[key]) && isPlainObject(after[key])) {
      const nested = getDifferenceObject(before[key], after[key]);
      if (Object.keys(nested).length) difference[key] = nested;
    } else if (!isEqual(before[key], after[key])) {
      difference[key] = after[key];
    }
  });
  return difference;
}
