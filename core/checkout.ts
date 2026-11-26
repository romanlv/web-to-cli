// Where the CLI sits in its git repository: at the root, or in a folder of a larger one (airkit's
// web-cli/<name>), where a build's worktree checks out the whole repository and works in that folder.
import { existsSync, statSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";

export interface Checkout {
  /** The repository's root, or the CLI's own folder when no repository holds it. */
  repo: string;
  /** The CLI's folder from the repository's root: "" at the root, "web-cli/workday" in a larger one. */
  prefix: string;
  /**
   * Whether `repo` is a build's worktree, where the CLI files no requests: any worktree for a CLI at
   * its repository's root; in a larger one, only a build's (`<home>/worktrees/R-0001`), as people
   * keep worktrees of that repository for its other work.
   */
  buildWorktree: boolean;
}

export const checkoutOf = (root: string): Checkout => {
  for (let dir = root; ; dir = dirname(dir)) {
    const git = join(dir, ".git");
    if (existsSync(git)) {
      const prefix = relative(dir, root);
      const named = /^R-\d+$/.test(basename(dir)) && basename(dirname(dir)) === "worktrees";
      return { repo: dir, prefix, buildWorktree: statSync(git).isFile() && (!prefix || named) };
    }
    if (dirname(dir) === dir) return { repo: root, prefix: "", buildWorktree: false };
  }
};

/** The CLI's folder in a checkout of its repository at `checkout`. */
export const cliIn = (checkout: string, prefix: string): string => (prefix ? join(checkout, prefix) : checkout);

/** The checkout around the CLI's folder in it at `cli`: `cliIn` undone. */
export const checkoutAround = (cli: string, prefix: string): string => {
  if (!prefix) return cli;
  if (!cli.endsWith(`/${prefix}`)) throw new Error(`${cli} is not the folder ${prefix} of a checkout`);
  return cli.slice(0, -prefix.length - 1);
};
