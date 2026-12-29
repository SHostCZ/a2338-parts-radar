import { NextResponse } from "next/server";
import { readCachedSnapshot } from "@/lib/snapshot";

export async function GET() {
  const snapshot = await readCachedSnapshot();
  if (!snapshot) {
    return NextResponse.json({
      updatedAt: null,
      sources: [],
      listings: [],
      seenIds: [],
    });
  }

  return NextResponse.json(snapshot, {
    headers: {
      "Cache-Control": "no-store",
    },
  });
}
