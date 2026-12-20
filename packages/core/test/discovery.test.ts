import { test, expect } from "bun:test";
import { basename, delimiter, dirname, parse, join } from "node:path";
import { which } from "../src/harness/cli";

test("find the current runtime in the second PATH entry", async () => {
  const exe = process.execPath;
  const name = process.platform === "win32" ? parse(exe).name : basename(exe);
  const path = [join(dirname(exe), "does-not-exist"), dirname(exe)].join(delimiter);
  expect(await which(name, { PATH: path })).toBe(exe);
});

test("ignore directories and empty search paths", async () => {
  const folder = dirname(process.execPath);
  expect(await which(basename(folder), { PATH: dirname(folder) })).toBeNull();
  expect(await which("codex", { PATH: "" })).toBeNull();
});
