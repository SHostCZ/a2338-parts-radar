import { readFile } from "node:fs/promises";
import path from "node:path";
import type { ScanSnapshot } from "./types";

const SNAPSHOT_PATH = path.join(process.cwd(), "data", "listings.json");

export async function readCachedSnapshot(): Promise<ScanSnapshot | null> {
  try {
    const content = await readFile(SNAPSHOT_PATH, "utf-8");
    const parsed = JSON.parse(content) as ScanSnapshot;
    if (!parsed || !Array.isArray(parsed.listings)) return null;
    return parsed;
  } catch {
    return null;
  }
}
