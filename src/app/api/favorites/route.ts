import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { buildFavoriteAddedEmailHtml, sendEmailTo } from "@/lib/email";

const FAVORITES_PATH = path.join(process.cwd(), "data", "favorites.json");
const GITHUB_REPO = process.env.GITHUB_REPO || "SHostCZ/a2338-parts-radar";

export interface StoredFavoriteItem {
  id: string;
  source: string;
  sourceLabel: string;
  title: string;
  url: string;
  priceRaw: string;
  priceCzk: number | null;
  imageUrl?: string | null;
  description?: string;
  note?: string;
  isActive: boolean;
  addedAt: string;
  removedAt?: string | null;
}

export interface FavoritesFile {
  byEmail: Record<string, StoredFavoriteItem[]>;
}

async function readFavoritesFromGitHub(): Promise<{
  data: FavoritesFile;
  sha?: string;
} | null> {
  const token = process.env.GITHUB_TOKEN?.trim();
  if (!token) return null;

  const res = await fetch(
    `https://api.github.com/repos/${GITHUB_REPO}/contents/data/favorites.json`,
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
  return { data: JSON.parse(decoded) as FavoritesFile, sha: json.sha };
}

async function readLocalFavorites(): Promise<FavoritesFile> {
  try {
    const raw = await readFile(FAVORITES_PATH, "utf-8");
    const parsed = JSON.parse(raw) as FavoritesFile;
    if (parsed && typeof parsed.byEmail === "object") return parsed;
  } catch {
    // ignore
  }
  return { byEmail: {} };
}

async function persistFavorites(
  fileData: FavoritesFile,
  sha?: string,
  commitMsg = "chore: aktualizace oblíbených nabídek"
): Promise<boolean> {
  const serialized = JSON.stringify(fileData, null, 2) + "\n";
  const token = process.env.GITHUB_TOKEN?.trim();

  if (token) {
    const putRes = await fetch(
      `https://api.github.com/repos/${GITHUB_REPO}/contents/data/favorites.json`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: commitMsg,
          content: Buffer.from(serialized, "utf-8").toString("base64"),
          sha,
        }),
      }
    );
    return putRes.ok;
  }

  try {
    await writeFile(FAVORITES_PATH, serialized, "utf-8");
    return true;
  } catch {
    return false;
  }
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const email = searchParams.get("email")?.trim().toLowerCase();

  const gh = await readFavoritesFromGitHub().catch(() => null);
  const fileData = gh?.data ?? (await readLocalFavorites());

  if (!email) {
    return NextResponse.json(
      { byEmail: fileData.byEmail, cloudSyncEnabled: Boolean(process.env.GITHUB_TOKEN?.trim()) },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    {
      email,
      favorites: fileData.byEmail[email] ?? [],
      cloudSyncEnabled: Boolean(process.env.GITHUB_TOKEN?.trim()),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      email?: string;
      action?: "add" | "remove" | "note";
      item?: Partial<StoredFavoriteItem>;
    };

    const email = body.email?.trim().toLowerCase();
    if (!email || !email.includes("@")) {
      return NextResponse.json(
        { error: "Zadej platný e-mail." },
        { status: 400 }
      );
    }

    const action = body.action ?? "add";
    const item = body.item;
    if (!item?.id) {
      return NextResponse.json(
        { error: "Chybí ID nabídky." },
        { status: 400 }
      );
    }

    const gh = await readFavoritesFromGitHub().catch(() => null);
    const fileData = gh?.data ?? (await readLocalFavorites());
    const current = fileData.byEmail[email] ?? [];

    let addedItem: StoredFavoriteItem | null = null;

    if (action === "remove") {
      fileData.byEmail[email] = current.filter((f) => f.id !== item.id);
    } else if (action === "note") {
      fileData.byEmail[email] = current.map((f) =>
        f.id === item.id ? { ...f, note: item.note ?? "" } : f
      );
    } else {
      const entry: StoredFavoriteItem = {
        id: item.id,
        source: item.source ?? "bazos",
        sourceLabel: item.sourceLabel ?? "Bazar",
        title: item.title ?? "Nabídka A2338",
        url: item.url ?? "",
        priceRaw: item.priceRaw ?? "Dohodou",
        priceCzk: item.priceCzk ?? null,
        imageUrl: item.imageUrl ?? null,
        description: item.description ?? "",
        note: item.note ?? "",
        isActive: true,
        addedAt: new Date().toISOString(),
        removedAt: null,
      };
      addedItem = entry;
      const filtered = current.filter((f) => f.id !== entry.id);
      fileData.byEmail[email] = [entry, ...filtered];
    }

    const syncedToCloud = await persistFavorites(
      fileData,
      gh?.sha,
      `chore: oblíbené (${action}) pro ${email}`
    );

    let emailSent = false;
    if (action === "add" && addedItem) {
      try {
        const html = buildFavoriteAddedEmailHtml(
          addedItem,
          fileData.byEmail[email],
          process.env.APP_URL?.trim()
        );
        const res = await sendEmailTo({
          to: email,
          subject: `[A2338 M2 Radar] Přidáno do oblíbených: ${addedItem.title.slice(0, 55)}`,
          html,
        });
        emailSent = res.sent;
      } catch {
        emailSent = false;
      }
    }

    return NextResponse.json({
      saved: true,
      syncedToCloud,
      emailSent,
      favorites: fileData.byEmail[email],
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Chyba při ukládání oblíbených.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
