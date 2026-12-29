import { NextResponse } from "next/server";
import { buildFavoriteAddedEmailHtml, sendEmailTo } from "@/lib/email";

interface FavoriteNotifyItem {
  title: string;
  url: string;
  sourceLabel: string;
  priceRaw: string;
  priceCzk: number | null;
  imageUrl?: string | null;
  description?: string;
  note?: string;
}

interface FavoriteNotifyPayload {
  toEmail?: string;
  addedItem?: FavoriteNotifyItem;
  allFavorites?: FavoriteNotifyItem[];
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as FavoriteNotifyPayload;
    if (!body.addedItem || !body.addedItem.title) {
      return NextResponse.json(
        { sent: false, reason: "Chybí položka přidaná do oblíbených." },
        { status: 400 }
      );
    }

    const toEmail = (
      body.toEmail ||
      process.env.NOTIFY_EMAIL_TO ||
      "sima.jirousek@gmail.com"
    ).trim();

    const allFavorites =
      Array.isArray(body.allFavorites) && body.allFavorites.length > 0
        ? body.allFavorites
        : [body.addedItem];

    const html = buildFavoriteAddedEmailHtml(
      body.addedItem,
      allFavorites,
      process.env.APP_URL?.trim()
    );

    const result = await sendEmailTo({
      to: toEmail,
      subject: `[A2338 M2 Radar] Přidáno do oblíbených: ${body.addedItem.title.slice(0, 55)}`,
      html,
    });

    return NextResponse.json(result);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Chyba při odesílání e-mailu.";
    return NextResponse.json({ sent: false, reason: message }, { status: 500 });
  }
}
