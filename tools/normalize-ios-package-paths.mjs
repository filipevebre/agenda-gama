import { readFile, writeFile } from "node:fs/promises";

const packagePath = new URL("../ios/App/CapApp-SPM/Package.swift", import.meta.url);
const packageContents = await readFile(packagePath, "utf8");
const normalizedContents = packageContents.replaceAll("\\", "/");

if (normalizedContents !== packageContents) {
  await writeFile(packagePath, normalizedContents, "utf8");
}

console.log("Caminhos do CapApp-SPM normalizados para macOS.");
