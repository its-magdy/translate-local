export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export type Leaf = {
  path: (string | number)[];
  value: string;
};

export function isMap(v: JsonValue | undefined): v is { [k: string]: JsonValue } {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

const MAX_DEPTH = 64;

export function* walkLeaves(root: JsonValue): Generator<Leaf> {
  const stack: { node: JsonValue; path: (string | number)[] }[] = [{ node: root, path: [] }];

  while (stack.length > 0) {
    const { node, path } = stack.pop()!;

    if (path.length > MAX_DEPTH) {
      throw new Error(`File-translate: nesting exceeds maximum depth ${MAX_DEPTH} at path ${path.join(".")}`);
    }

    if (typeof node === "string" && path.length > 0) {
      yield { path, value: node };
      continue;
    }

    if (node === null || typeof node !== "object") continue;

    // Push children in reverse so pop visits them in source order.
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) stack.push({ node: node[i], path: [...path, i] });
    } else {
      for (const key of Object.keys(node).reverse()) stack.push({ node: node[key], path: [...path, key] });
    }
  }
}

export function getAtPath(root: JsonValue, path: (string | number)[]): JsonValue | undefined {
  let cur: JsonValue = root;
  for (const seg of path) {
    if (cur === null || typeof cur !== "object") return undefined;
    if (Array.isArray(cur)) {
      if (typeof seg !== "number") return undefined;
      cur = cur[seg];
    } else {
      if (typeof seg !== "string") return undefined;
      cur = (cur as { [k: string]: JsonValue })[seg];
    }
    if (cur === undefined) return undefined;
  }
  return cur;
}
