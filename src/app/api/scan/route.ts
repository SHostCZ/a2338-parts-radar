import { NextResponse } from "next/server";
import { runAllScrapers } from "@/lib/scrapers";
import { readCachedSnapshot } from "@/lib/snapshot";

export const maxDuration = 60;

export async function GET() {
  try {
    const previous = await readCachedSnapshot();
    const snapshot = await runAllScrapers(previous);
    return NextResponse.json(snapshot, {
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Chyba při prohledávání zdrojů";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
