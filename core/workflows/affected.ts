// Which ops a change can break, from the relative imports of their code, and a fingerprint of the
// code an op runs, so verify can skip an op whose code has not changed since it last passed.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["'](\.{1,2}\/[^"']+)["']/g;

const resolve = (from: string, spec: string): string | undefined => {
  const base = join(dirname(from), spec);
  for (const candidate of [base, `${base}.ts`, join(base, "index.ts")]) {
    if (candidate.endsWith(".ts") && existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return undefined;
};

/** Every file `entry` reaches through relative imports, itself included, relative to `root`. */
export const closure = (root: string, entry: string): Set<string> => {
  const seen = new Set<string>();
  const queue = [join(root, entry)];
  while (queue.length) {
    const file = queue.pop()!;
    const rel = relative(root, file);
    if (seen.has(rel)) continue;
    seen.add(rel);
    for (const [, spec] of readFileSync(file, "utf8").matchAll(SPECIFIER)) {
      const next = resolve(file, spec!);
      if (next) queue.push(next);
    }
  }
  return seen;
};

const runsCode = (f: string): boolean => f.endsWith(".ts") && !f.endsWith(".test.ts");

/** The workflows and the agents' instructions: the CLI loads them for its request commands, but no op call runs them. */
const buildOnly = (f: string): boolean => f.startsWith("core/workflows/") || f.startsWith("core/instructions/");

export interface Affects {
  /** A change reaches every op: core's runner, or the domain code main.ts loads. */
  all: boolean;
  /** Otherwise, whether this op's own imports reach a changed file. */
  op: (folder: string) => boolean;
}

/**
 * What the changed files (relative to `root`) can break. An op whose op.ts can't be read counts as
 * affected, so a broken op is still verified and says so.
 */
export const affects = (root: string, domain: string, changed: string[]): Affects => {
  const code = changed.filter((f) => runsCode(f) && !buildOnly(f));
  const main = join(domain, "main.ts");
  const shared = existsSync(join(root, main)) ? closure(root, main) : new Set<string>();
  const all = code.some((f) => f.startsWith("core/") || shared.has(f));
  const domainCode = code.filter((f) => f.startsWith(`${domain}/`) && !f.startsWith(`${domain}/ops/`));
  return {
    all,
    op: (folder) => {
      if (all) return true;
      const entry = join(domain, "ops", folder, "op.ts");
      if (!existsSync(join(root, entry))) return domainCode.length > 0;
      try {
        const mine = closure(root, entry);
        return domainCode.some((f) => mine.has(f));
      } catch {
        return true;
      }
    },
  };
};

/**
 * The code an op runs and the examples verify feeds it, hashed; undefined when its op.ts is missing,
 * so it is never taken as unchanged.
 */
export const fingerprint = (root: string, domain: string, folder: string): string | undefined => {
  const entry = join(domain, "ops", folder, "op.ts");
  if (!existsSync(join(root, entry))) return undefined;
  try {
    const main = join(domain, "main.ts");
    const files = new Set(
      [...closure(root, entry), ...(existsSync(join(root, main)) ? closure(root, main) : [])].filter((f) => !buildOnly(f)),
    );
    const examples = join(domain, "ops", folder, "examples.json");
    if (existsSync(join(root, examples))) files.add(examples);
    const hash = createHash("sha256");
    for (const f of [...files].sort())
      hash
        .update(f)
        .update("\0")
        .update(readFileSync(join(root, f)))
        .update("\0");
    return hash.digest("hex");
  } catch {
    return undefined;
  }
};
