import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import type { SubscriberSettings, SubscribersFile } from "@/lib/types";

const SUBSCRIBERS_PATH = path.join(process.cwd(), "data", "subscribers.json");
const GITHUB_REPO = process.env.GITHUB_REPO || "SHostCZ/a2338-parts-radar";

function defaultSettings(email: string): SubscriberSettings {
  return {
    email,
    welcomed: false,
    notifyNew: true,
    notifyRemoved: true,
    notifyDaily: true,
    onlyBrokenAndBoards: false,
    includeM1: false,
    maxPriceCzk: null,
  };
}

async function readSubscribersFromGitHub(): Promise<{
  data: SubscribersFile;
  sha?: string;
} | null> {
  const token = process.env.GITHUB_TOKEN?.trim();
  if (!token) return null;

  const res = await fetch(
    `https://api.github.com/repos/${GITHUB_REPO}/contents/data/subscribers.json`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
      },
      cache: "no-store",
    }
  );
  if (!res.ok) return null;
  const json = (await res.json()) as { content?: string; sha?: string };
  if (!json.content) return null;
  const decoded = Buffer.from(json.content, "base64").toString("utf-8");
  return { data: JSON.parse(decoded) as SubscribersFile, sha: json.sha };
}

async function readLocalSubscribers(): Promise<SubscribersFile> {
  try {
    const raw = await readFile(SUBSCRIBERS_PATH, "utf-8");
    const parsed = JSON.parse(raw) as SubscribersFile;
    if (Array.isArray(parsed.emails)) return parsed;
  } catch {
    // ignore
  }
  return { emails: [], lastDailyDigestDate: "" };
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const emailParam = searchParams.get("email")?.trim().toLowerCase();

  const gh = await readSubscribersFromGitHub().catch(() => null);
  const fileData = gh?.data ?? (await readLocalSubscribers());

  if (!emailParam) {
    return NextResponse.json(
      {
        emails: fileData.emails.map((e) => e.email),
        subscribers: fileData.emails,
        cloudSyncEnabled: Boolean(process.env.GITHUB_TOKEN?.trim()),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const found = fileData.emails.find(
    (s) => s.email.toLowerCase() === emailParam
  );

  return NextResponse.json(
    {
      exists: Boolean(found),
      subscriber: found ?? defaultSettings(emailParam),
      cloudSyncEnabled: Boolean(process.env.GITHUB_TOKEN?.trim()),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as Partial<SubscriberSettings>;
    const email = body.email?.trim().toLowerCase();
    if (!email || !email.includes("@")) {
      return NextResponse.json(
        { error: "Zadej platnou e-mailovou adresu." },
        { status: 400 }
      );
    }

    const gh = await readSubscribersFromGitHub().catch(() => null);
    const fileData = gh?.data ?? (await readLocalSubscribers());
    const idx = fileData.emails.findIndex(
      (s) => s.email.toLowerCase() === email
    );

    const existing = idx >= 0 ? fileData.emails[idx] : defaultSettings(email);
    const updated: SubscriberSettings = {
      email,
      welcomed: existing.welcomed,
      notifyNew:
        typeof body.notifyNew === "boolean" ? body.notifyNew : existing.notifyNew,
      notifyRemoved:
        typeof body.notifyRemoved === "boolean"
          ? body.notifyRemoved
          : existing.notifyRemoved,
      notifyDaily:
        typeof body.notifyDaily === "boolean"
          ? body.notifyDaily
          : existing.notifyDaily,
      onlyBrokenAndBoards:
        typeof body.onlyBrokenAndBoards === "boolean"
          ? body.onlyBrokenAndBoards
          : existing.onlyBrokenAndBoards,
      includeM1:
        typeof body.includeM1 === "boolean" ? body.includeM1 : existing.includeM1,
      maxPriceCzk:
        body.maxPriceCzk === null
          ? null
          : typeof body.maxPriceCzk === "number" &&
              Number.isFinite(body.maxPriceCzk) &&
              body.maxPriceCzk > 0
            ? Math.round(body.maxPriceCzk)
            : existing.maxPriceCzk ?? null,
    };

    if (idx >= 0) fileData.emails[idx] = updated;
    else fileData.emails.push(updated);

    const serialized = JSON.stringify(fileData, null, 2) + "\n";

    // Persist directly to GitHub repo if GITHUB_TOKEN is configured on Vercel
    const token = process.env.GITHUB_TOKEN?.trim();
    if (token) {
      const putRes = await fetch(
        `https://api.github.com/repos/${GITHUB_REPO}/contents/data/subscribers.json`,
        {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/vnd.github+json",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            message: `chore: aktualizace nastavení e-mailu ${email}`,
            content: Buffer.from(serialized, "utf-8").toString("base64"),
            sha: gh?.sha,
          }),
        }
      );

      if (!putRes.ok) {
        const errText = await putRes.text();
        return NextResponse.json(
          { error: `Nepodařilo se uložit na GitHub: ${errText}` },
          { status: 502 }
        );
      }

      return NextResponse.json({
        saved: true,
        syncedToCloud: true,
        subscriber: updated,
      });
    }

    // Local dev fallback: write directly to disk if writable
    try {
      await writeFile(SUBSCRIBERS_PATH, serialized, "utf-8");
      return NextResponse.json({
        saved: true,
        syncedToCloud: true,
        subscriber: updated,
      });
    } catch {
      return NextResponse.json({
        saved: true,
        syncedToCloud: false,
        subscriber: updated,
        message:
          "Uloženo lokálně v prohlížeči. Pro synchronizaci s GitHub Actions přidej na Vercel proměnnou GITHUB_TOKEN (nebo mi napiš do chatu).",
      });
    }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Chyba při ukládání nastavení.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
