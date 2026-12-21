import { copyFileSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

// Build once per temporary test directory. The stub handles only argv recording.
export function windowsStub(dir: string, bin: string, output: "ok" | "stub-output" | "broken" | "echo" | "run", catalog?: string) {
  if (catalog !== undefined) writeFileSync(join(dir, "catalog.txt"), catalog);
  const exe = join(dir, "fixture.exe");
  if (!existsSync(exe)) {
    const source = join(dir, "fixture.cs");
    writeFileSync(source, String.raw`using System;
using System.IO;
class Stub {
  static void Main(string[] args) {
    var mode = "${output}";
    if (mode == "broken") Environment.Exit(3);
    if (args.Length > 0 && args[0] == "--version") {
      Console.WriteLine("stub-1.0");
      return;
    }
    var path = System.Reflection.Assembly.GetExecutingAssembly().Location;
    File.WriteAllText(Path.ChangeExtension(path, "argv"), string.Join("\n", args) + "\n");
    var dir = Path.GetDirectoryName(path);
    if (mode == "echo") Console.WriteLine("fake-aider got: " + args[1]);
    else if (mode == "run") {
      if (args.Length > 0 && args[0] == "models") {
        Console.Write(File.ReadAllText(Path.Combine(dir, "catalog.txt")));
        return;
      }
      File.WriteAllText(Path.Combine(dir, "..", "ran"), "yes");
      Console.WriteLine("ran:" + string.Join(" ", args));
    } else Console.WriteLine(mode);
  }
}`);
    execFileSync(join(process.env.SystemRoot!, "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe"),
      ["/nologo", "/out:" + exe, source]);
  }
  copyFileSync(exe, join(dir, bin + ".exe"));
}
