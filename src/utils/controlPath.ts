// The keys of a yup path: `address.city` gives ['address', 'city'], `items[0]["a.b"]` gives ['items', '0', 'a.b']
export function getPathKeys(path: string) {
  return (path.match(/"[^"]+"|[^.[\]"]+/g) || []).map(key => key.replace(/"/g, ''));
}

// The yup path of nested keys. One key is the name of a control, so it stays as it is.
export function getPath(keys: string[]) {
  if (keys.length === 1) return keys[0];
  return keys.map((key, i) => (/[.[\]"]/.test(key) ? `["${key}"]` : `${i ? '.' : ''}${key}`)).join('');
}

function copy(target: any, key: string): any {
  if (Array.isArray(target)) return [...target];
  if (target && typeof target === 'object') return { ...target };
  return /^\d+$/.test(key) ? [] : {};
}

// A copy of `target` with `value` at `keys`. The lists and objects on the way are copied, or made when they are missing.
export function setValueAtPath(target: any, [key, ...rest]: string[], value: unknown): any {
  const result = copy(target, key);
  result[key] = rest.length ? setValueAtPath(result[key], rest, value) : value;
  return result;
}
