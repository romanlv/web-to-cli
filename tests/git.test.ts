import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { $ } from "bun";
import { checkoutOf } from "../core/checkout";
import type { RequestRecord } from "../core/requests";
import { realGit } from "../core/workflows/deps";
import { sandboxPaths, sandboxSpec } from "../core/workflows/sandbox";
import { tempHome } from "./helpers";

let t: ReturnType<typeof tempHome>;
let root: string;

beforeEach(async () => {
  t = tempHome();
  root = join(t.home, "repo");
  mkdirSync(join(root, "node_modules"), { recursive: true });
  writeFileSync(join(root, ".gitignore"), "node_modules\n");
  writeFileSync(join(root, "a.txt"), "a\n");
  await $`git init -q -b main && git add -A && git -c user.email=t@t -c user.name=t commit -qm init`.cwd(root).quiet();
});
afterEach(() => t.cleanup());

test("a request's branch is built in a worktree, squashed to one commit and fast-forwarded onto main", async () => {
  const wt = join(t.home, "worktrees", "R-0001");
  await realGit.ensureWorktree(root, wt, "req/R-0001");
  expect(existsSync(join(wt, "node_modules"))).toBe(true);
  await realGit.ensureWorktree(root, wt, "req/R-0001"); // a continue finds it there

  writeFileSync(join(wt, "b.txt"), "b\n");
  await $`git add -A && git -c user.email=t@t -c user.name=t commit -qm wip`.cwd(wt).quiet();
  writeFileSync(join(wt, "c.txt"), "c\n");
  // main moves on meanwhile.
  writeFileSync(join(root, "d.txt"), "d\n");
  await $`git add -A && git -c user.email=t@t -c user.name=t commit -qm other`.cwd(root).quiet();

  const env = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
  Object.assign(process.env, env);
  expect(await realGit.squash(wt, "R-0001 build x:y")).toMatch(/^[0-9a-f]{40}$/);
  expect(await realGit.rebase(wt)).toEqual({ ok: true });
  expect((await realGit.changed(wt)).sort()).toEqual(["b.txt", "c.txt"]);
  const head = await realGit.fastForward(root, "req/R-0001");
  expect((await $`git log --format=%s`.cwd(root).text()).trim().split("\n")).toEqual(["R-0001 build x:y", "other", "init"]);
  expect(head).toBe((await $`git rev-parse HEAD`.cwd(root).text()).trim());
  await realGit.removeWorktree(root, wt, "req/R-0001");
  expect(existsSync(wt)).toBe(false);
});

test("a conflicting rebase is aborted and named", async () => {
  const wt = join(t.home, "worktrees", "R-0002");
  await realGit.ensureWorktree(root, wt, "req/R-0002");
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
  writeFileSync(join(wt, "a.txt"), "mine\n");
  await realGit.squash(wt, "R-0002 change");
  writeFileSync(join(root, "a.txt"), "theirs\n");
  await $`git commit -qam theirs`.cwd(root).quiet();
  expect(await realGit.rebase(wt)).toEqual({ ok: false, conflict: "a.txt" });
  expect((await $`git status --porcelain`.cwd(wt).text()).trim()).toBe("");
});

test("a CLI in a folder of a larger repository builds there: the whole repository is checked out, only the folder committed", async () => {
  const repo = join(t.home, "big");
  const cli = join(repo, "web-cli", "x");
  mkdirSync(join(cli, "node_modules"), { recursive: true });
  writeFileSync(join(repo, ".gitignore"), "node_modules\n.state/\n");
  writeFileSync(join(repo, "outside.txt"), "o\n");
  writeFileSync(join(cli, "a.txt"), "a\n");
  await $`git init -q -b main && git add -A && git -c user.email=t@t -c user.name=t commit -qm init`.cwd(repo).quiet();
  Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
  expect(checkoutOf(cli)).toEqual({ repo, prefix: "web-cli/x", buildWorktree: false });

  const checkout = join(cli, ".state", "worktrees", "R-0001");
  const wt = join(checkout, "web-cli", "x");
  await realGit.ensureWorktree(cli, wt, "req/x/R-0001");
  expect(existsSync(join(checkout, "outside.txt"))).toBe(true);
  expect(existsSync(join(wt, "node_modules"))).toBe(true);
  expect(checkoutOf(wt)).toEqual({ repo: checkout, prefix: "web-cli/x", buildWorktree: true });
  // Sandboxed agents write the folder and read the whole checkout, whose .git the CLI and git look for.
  const request = { id: "R-0001", context: "acme", domain: { name: "x", root: cli, dir: join(cli, "site"), home: join(cli, ".state") } };
  const spec = sandboxSpec(request as RequestRecord, wt, sandboxPaths(request as RequestRecord));
  expect(spec.write).toContain(wt);
  expect(spec.read).toContain(checkout);

  writeFileSync(join(wt, "b.txt"), "b\n");
  // What the branch changes outside the folder, committed or not, never lands.
  writeFileSync(join(checkout, "outside.txt"), "changed\n");
  await $`git commit -qam wip`.cwd(checkout).quiet();
  writeFileSync(join(checkout, "stray.txt"), "s\n");
  expect((await realGit.changed(wt)).sort()).toEqual(["b.txt"]);
  // main brings a file of the same name as one the branch left untracked outside the folder.
  writeFileSync(join(repo, "stray.txt"), "main's\n");
  await $`git add -A && git commit -qm other`.cwd(repo).quiet();
  expect(await realGit.changedOnMain(wt, await realGit.base(wt))).toEqual([]);

  expect(await realGit.squash(wt, "R-0001 build x:y")).toMatch(/^[0-9a-f]{40}$/);
  expect(await realGit.rebase(wt)).toEqual({ ok: true });
  await realGit.fastForward(cli, "req/x/R-0001");
  expect((await $`git show --name-only --format= HEAD`.cwd(repo).text()).trim()).toBe("web-cli/x/b.txt");
  expect((await $`git show HEAD:outside.txt`.cwd(repo).text()).trim()).toBe("o");
  await realGit.removeWorktree(cli, wt, "req/x/R-0001");
  expect(existsSync(checkout)).toBe(false);
});

test("a build in a folder main doesn't have yet says so, and again on a retry", async () => {
  const repo = join(t.home, "big");
  mkdirSync(repo, { recursive: true });
  writeFileSync(join(repo, "outside.txt"), "o\n");
  await $`git init -q -b main && git add -A && git -c user.email=t@t -c user.name=t commit -qm init`.cwd(repo).quiet();
  const cli = join(repo, "web-cli", "x");
  mkdirSync(cli, { recursive: true });
  const wt = join(cli, ".state", "worktrees", "R-0001", "web-cli", "x");
  for (let i = 0; i < 2; i++) await expect(realGit.ensureWorktree(cli, wt, "req/x/R-0001")).rejects.toThrow("main has no web-cli/x");
});

test("a person's own worktree is a build's only for a CLI at its repository's root", async () => {
  const at = (path: string) => {
    mkdirSync(path, { recursive: true });
    writeFileSync(join(path, ".git"), "gitdir: /elsewhere/.git/worktrees/w\n");
    return path;
  };
  expect(checkoutOf(at(join(t.home, "mine"))).buildWorktree).toBe(true);
  const theirs = at(join(t.home, "airkit-feature"));
  mkdirSync(join(theirs, "web-cli", "x"), { recursive: true });
  expect(checkoutOf(join(theirs, "web-cli", "x")).buildWorktree).toBe(false);
});
