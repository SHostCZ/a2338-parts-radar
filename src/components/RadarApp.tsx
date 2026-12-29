"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  Cloud,
  Cpu,
  ExternalLink,
  EyeOff,
  Heart,
  Mail,
  MapPin,
  RefreshCw,
  Search,
  StickyNote,
  User as UserIcon,
  X,
} from "lucide-react";
import AuthModal from "@/components/AuthModal";
import EmailSettingsModal from "@/components/EmailSettingsModal";
import { EXTERNAL_PORTALS } from "@/lib/portals";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import type {
  Listing,
  ListingCategory,
  PositiveFlag,
  SavedFavoriteRecord,
  ScanSnapshot,
  SourceId,
  UserPreferences,
  WarningFlag,
} from "@/lib/types";

interface RadarAppProps {
  initialSnapshot: ScanSnapshot | null;
}

type CategoryTab = "all" | "logic_board" | "broken_macbook" | "other_part" | "favorites";
type SortMode = "relevance" | "newest" | "price_asc" | "price_desc";

const STORAGE_KEYS = {
  favorites: "a2338_radar_favorites_v1",
  notes: "a2338_radar_notes_v1",
  hidden: "a2338_radar_hidden_v1",
  lastVisit: "a2338_radar_last_visit_v1",
};

const CATEGORY_LABELS: Record<ListingCategory, string> = {
  logic_board: "Základní deska",
  broken_macbook: "Nefunkční / na díly",
  donor_parts: "Díly A2338",
  working_macbook: "Funkční MacBook",
  other_part: "Ostatní díl",
};

const WARNING_TEXT: Record<WarningFlag, { label: string; severe: boolean }> = {
  icloud_lock: { label: "iCloud lock", severe: true },
  mdm_lock: { label: "MDM profil", severe: true },
  m1_mismatch: { label: "M1 (nekompatibilní)", severe: true },
  no_touch_id: { label: "Bez Touch ID", severe: false },
  liquid_damage: { label: "Polité / oxidace", severe: false },
};

const POSITIVE_TEXT: Record<PositiveFlag, string> = {
  m2_confirmed: "M2 potvrzeno",
  with_touch_id: "Včetně Touch ID",
  tested_working: "Otestovaná",
  unlocked: "Bez iCloudu",
};

function formatDateTime(iso?: string): string {
  if (!iso) return "zatím neskenováno";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("cs-CZ", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

function formatPriceCzk(priceCzk: number | null, fallback: string): string {
  if (priceCzk !== null) {
    return `${priceCzk.toLocaleString("cs-CZ")} Kč`;
  }
  return fallback || "Dohodou";
}

export default function RadarApp({ initialSnapshot }: RadarAppProps) {
  const [snapshot, setSnapshot] = useState<ScanSnapshot | null>(initialSnapshot);
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  // Supabase Auth & cloud sync state
  const [user, setUser] = useState<User | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);
  const [savedFavRecords, setSavedFavRecords] = useState<Record<string, SavedFavoriteRecord>>({});
  const [showAuthModal, setShowAuthModal] = useState(false);

  // Filters
  const [activeTab, setActiveTab] = useState<CategoryTab>("all");
  const [selectedSource, setSelectedSource] = useState<SourceId | "all">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [sortMode, setSortMode] = useState<SortMode>("relevance");
  const [hideM1, setHideM1] = useState(true);
  const [hideLocked, setHideLocked] = useState(false);
  const [onlyNew, setOnlyNew] = useState(false);

  // Client state (synced with Supabase when signed in, or localStorage when signed out)
  const [favorites, setFavorites] = useState<string[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [hiddenIds, setHiddenIds] = useState<string[]>([]);
  const [lastVisitIso, setLastVisitIso] = useState<string | null>(null);

  // UI state
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showHiddenBanner, setShowHiddenBanner] = useState(false);
  const [activeEmail, setActiveEmail] = useState<string>("");
  const [knownEmails, setKnownEmails] = useState<string[]>([]);
  const [pendingFavItem, setPendingFavItem] = useState<Listing | null>(null);
  const [favEmailInput, setFavEmailInput] = useState("");
  const didAutoScanRef = useRef(false);
  const noteTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  // Load localStorage state after mount (keeps SSR hydration clean)
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        const savedFavs = localStorage.getItem(STORAGE_KEYS.favorites);
        if (savedFavs) setFavorites(JSON.parse(savedFavs));

        const savedNotes = localStorage.getItem(STORAGE_KEYS.notes);
        if (savedNotes) setNotes(JSON.parse(savedNotes));

        const savedHidden = localStorage.getItem(STORAGE_KEYS.hidden);
        if (savedHidden) setHiddenIds(JSON.parse(savedHidden));

        const savedEmail = localStorage.getItem("a2338_radar_active_email_v1");
        if (savedEmail) setActiveEmail(savedEmail);

        const prevVisit = localStorage.getItem(STORAGE_KEYS.lastVisit);
        setLastVisitIso(prevVisit);
        localStorage.setItem(STORAGE_KEYS.lastVisit, new Date().toISOString());
      } catch {
        // Ignore storage errors in private mode
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Load known subscriber emails and cloud-stored favorites for activeEmail
  useEffect(() => {
    let active = true;
    void fetch("/api/subscribers", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { emails?: string[] }) => {
        if (active && Array.isArray(d.emails)) setKnownEmails(d.emails);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const targetEmail = (user?.email || activeEmail).trim().toLowerCase();
    if (!targetEmail || !targetEmail.includes("@")) return;
    let active = true;
    void fetch(`/api/favorites?email=${encodeURIComponent(targetEmail)}`, {
      cache: "no-store",
    })
      .then((r) => r.json())
      .then(
        (d: {
          favorites?: Array<{ id: string; note?: string }>;
        }) => {
          if (!active || !Array.isArray(d.favorites) || d.favorites.length === 0) return;
          const serverIds = d.favorites.map((f) => f.id);
          setFavorites((prev) => Array.from(new Set([...serverIds, ...prev])));
          const serverNotes: Record<string, string> = {};
          for (const f of d.favorites) {
            if (f.note) serverNotes[f.id] = f.note;
          }
          if (Object.keys(serverNotes).length > 0) {
            setNotes((prev) => ({ ...prev, ...serverNotes }));
          }
        }
      )
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user?.email, activeEmail]);

  // Load user cloud data from Supabase
  const loadCloudData = useCallback(async (signedInUser: User) => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;

    const [prefsRes, favsRes, hiddenRes] = await Promise.all([
      supabase
        .from("radar_preferences")
        .select("*")
        .eq("user_id", signedInUser.id)
        .maybeSingle(),
      supabase
        .from("radar_favorites")
        .select("*")
        .eq("user_id", signedInUser.id),
      supabase
        .from("radar_hidden_listings")
        .select("listing_id")
        .eq("user_id", signedInUser.id),
    ]);

    if (prefsRes.data) {
      setPreferences(prefsRes.data as UserPreferences);
    } else if (signedInUser.email) {
      const defaultPrefs: UserPreferences = {
        user_id: signedInUser.id,
        email: signedInUser.email,
        notify_new_listings: true,
        notify_removed_favorites: true,
        notify_include_m1: false,
        notify_max_price_czk: null,
      };
      await supabase
        .from("radar_preferences")
        .upsert(defaultPrefs, { onConflict: "user_id" });
      setPreferences(defaultPrefs);
    }

    if (favsRes.data) {
      const records = favsRes.data as SavedFavoriteRecord[];
      const recordMap: Record<string, SavedFavoriteRecord> = {};
      const favIds: string[] = [];
      const cloudNotes: Record<string, string> = {};

      for (const rec of records) {
        recordMap[rec.listing_id] = rec;
        favIds.push(rec.listing_id);
        if (rec.note) cloudNotes[rec.listing_id] = rec.note;
      }

      setSavedFavRecords(recordMap);
      setFavorites(favIds);
      setNotes((prev) => ({ ...prev, ...cloudNotes }));
    }

    if (hiddenRes.data) {
      setHiddenIds(
        (hiddenRes.data as Array<{ listing_id: string }>).map((r) => r.listing_id)
      );
    }
  }, []);

  // Subscribe to Supabase Auth session
  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;

    void supabase.auth.getSession().then(({ data }) => {
      const activeUser = data.session?.user ?? null;
      setUser(activeUser);
      if (activeUser) void loadCloudData(activeUser);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      const activeUser = session?.user ?? null;
      setUser(activeUser);
      if (activeUser) {
        void loadCloudData(activeUser);
      } else {
        setPreferences(null);
        setSavedFavRecords({});
      }
    });

    return () => {
      listener.subscription.unsubscribe();
    };
  }, [loadCloudData]);

  const triggerLiveScan = useCallback(async () => {
    setIsScanning(true);
    setScanError(null);
    try {
      const res = await fetch("/api/scan", { cache: "no-store" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      const data = (await res.json()) as ScanSnapshot;
      setSnapshot(data);
    } catch (err) {
      setScanError(
        err instanceof Error ? err.message : "Nepodařilo se načíst živé nabídky."
      );
    } finally {
      setIsScanning(false);
    }
  }, []);

  // Auto-scan once on mount if cached snapshot has no listings yet
  useEffect(() => {
    if (didAutoScanRef.current) return;
    if (!initialSnapshot || initialSnapshot.listings.length === 0) {
      didAutoScanRef.current = true;
      let cancelled = false;
      queueMicrotask(() => {
        if (!cancelled) {
          void triggerLiveScan();
        }
      });
      return () => {
        cancelled = true;
      };
    }
  }, [initialSnapshot, triggerLiveScan]);

  const commitFavoriteToggle = (item: Listing, targetEmail: string) => {
    const alreadyFav = favorites.includes(item.id);
    const next = alreadyFav
      ? favorites.filter((x) => x !== item.id)
      : [...favorites, item.id];

    setFavorites(next);
    try {
      localStorage.setItem(STORAGE_KEYS.favorites, JSON.stringify(next));
    } catch {}

    const supabase = getSupabaseBrowserClient();
    if (supabase && user) {
      if (alreadyFav) {
        setSavedFavRecords((prev) => {
          const copy = { ...prev };
          delete copy[item.id];
          return copy;
        });
        void supabase
          .from("radar_favorites")
          .delete()
          .eq("user_id", user.id)
          .eq("listing_id", item.id);
      } else {
        const rec: SavedFavoriteRecord = {
          user_id: user.id,
          listing_id: item.id,
          source: item.source,
          source_label: item.sourceLabel,
          title: item.title,
          url: item.url,
          price_raw: item.priceRaw,
          price_czk: item.priceCzk,
          image_url: item.imageUrl ?? null,
          note: notes[item.id] ?? "",
          is_active: true,
          missing_count: 0,
          last_seen_at: new Date().toISOString(),
          removed_at: null,
          removed_notified_at: null,
        };
        setSavedFavRecords((prev) => ({ ...prev, [item.id]: rec }));
        void supabase
          .from("radar_favorites")
          .upsert(rec, { onConflict: "user_id,listing_id" });
      }
    }

    // Persist favorite per email in data/favorites.json (via /api/favorites) and send confirmation email on add
    if (targetEmail && targetEmail.includes("@")) {
      void fetch("/api/favorites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: targetEmail,
          action: alreadyFav ? "remove" : "add",
          item: {
            id: item.id,
            source: item.source,
            sourceLabel: item.sourceLabel,
            title: item.title,
            url: item.url,
            priceRaw: item.priceRaw,
            priceCzk: item.priceCzk,
            imageUrl: item.imageUrl ?? null,
            description: item.description,
            note: notes[item.id] ?? "",
          },
        }),
      }).catch(() => {});
    }
  };

  const toggleFavorite = (item: Listing) => {
    const alreadyFav = favorites.includes(item.id);
    const resolvedEmail = (user?.email || activeEmail).trim().toLowerCase();

    if (!alreadyFav && !resolvedEmail) {
      setPendingFavItem(item);
      setFavEmailInput("");
      return;
    }

    commitFavoriteToggle(item, resolvedEmail);
  };

  const updateNote = (item: Listing, text: string) => {
    setNotes((prev) => {
      const next = { ...prev };
      if (text.trim()) next[item.id] = text;
      else delete next[item.id];
      try {
        localStorage.setItem(STORAGE_KEYS.notes, JSON.stringify(next));
      } catch {}
      return next;
    });

    const supabase = getSupabaseBrowserClient();
    if (supabase && user) {
      if (noteTimersRef.current[item.id]) {
        clearTimeout(noteTimersRef.current[item.id]);
      }
      noteTimersRef.current[item.id] = setTimeout(() => {
        // Ensure listing is stored in radar_favorites when saving a cloud note
        if (!favorites.includes(item.id) && text.trim()) {
          setFavorites((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
        }
        void supabase.from("radar_favorites").upsert(
          {
            user_id: user.id,
            listing_id: item.id,
            source: item.source,
            source_label: item.sourceLabel,
            title: item.title,
            url: item.url,
            price_raw: item.priceRaw,
            price_czk: item.priceCzk,
            image_url: item.imageUrl ?? null,
            note: text,
            is_active: savedFavRecords[item.id]?.is_active ?? true,
            last_seen_at: new Date().toISOString(),
          },
          { onConflict: "user_id,listing_id" }
        );
      }, 450);
    }
  };

  const hideListing = (id: string) => {
    setHiddenIds((prev) => {
      const next = prev.includes(id) ? prev : [...prev, id];
      try {
        localStorage.setItem(STORAGE_KEYS.hidden, JSON.stringify(next));
      } catch {}
      return next;
    });

    const supabase = getSupabaseBrowserClient();
    if (supabase && user) {
      void supabase
        .from("radar_hidden_listings")
        .upsert({ user_id: user.id, listing_id: id }, { onConflict: "user_id,listing_id" });
    }
  };

  const restoreAllHidden = () => {
    setHiddenIds([]);
    setShowHiddenBanner(false);
    try {
      localStorage.removeItem(STORAGE_KEYS.hidden);
    } catch {}

    const supabase = getSupabaseBrowserClient();
    if (supabase && user) {
      void supabase.from("radar_hidden_listings").delete().eq("user_id", user.id);
    }
  };

  const isListingNew = useCallback(
    (item: Listing): boolean => {
      const seenMs = new Date(item.firstSeenAt).getTime();
      if (Number.isNaN(seenMs)) return false;
      if (lastVisitIso) {
        const visitMs = new Date(lastVisitIso).getTime();
        if (!Number.isNaN(visitMs) && seenMs > visitMs) return true;
      }
      return Date.now() - seenMs < 24 * 60 * 60 * 1000;
    },
    [lastVisitIso]
  );

  // Merge active listings with any archived/removed favorites from Supabase so user sees removed favorites!
  const allListings = useMemo(() => {
    const active = snapshot?.listings ?? [];
    const activeIds = new Set(active.map((l) => l.id));
    const archivedFavs: Listing[] = [];

    for (const rec of Object.values(savedFavRecords)) {
      if (!activeIds.has(rec.listing_id)) {
        archivedFavs.push({
          id: rec.listing_id,
          source: (rec.source as SourceId) || "bazos",
          sourceLabel: rec.source_label,
          sourceType: "bazar",
          externalId: rec.listing_id.split(":")[1] ?? rec.listing_id,
          title: rec.title,
          description: rec.is_active
            ? "Uložená oblíbená nabídka (momentálně mimo aktuální stránku výsledků)."
            : "Tato oblíbená nabídka zmizela nebo byla prodána.",
          url: rec.url,
          imageUrl: rec.image_url ?? undefined,
          priceRaw: rec.price_raw,
          priceCzk: rec.price_czk,
          currency: rec.price_czk ? "CZK" : null,
          chip: "A2338_UNKNOWN",
          category: "broken_macbook",
          warnings: [],
          positives: [],
          specs: {},
          relevanceScore: 50,
          firstSeenAt: rec.last_seen_at,
          lastSeenAt: rec.last_seen_at,
        });
      }
    }

    return [...active, ...archivedFavs];
  }, [snapshot, savedFavRecords]);

  const activeIdSet = useMemo(
    () => new Set((snapshot?.listings ?? []).map((l) => l.id)),
    [snapshot]
  );

  const visibleBase = useMemo(
    () =>
      showHiddenBanner
        ? allListings
        : allListings.filter((item) => !hiddenIds.includes(item.id)),
    [allListings, hiddenIds, showHiddenBanner]
  );

  const tabCounts = useMemo(() => {
    const activeVisible = visibleBase.filter(
      (item) => activeIdSet.has(item.id) && !(hideM1 && item.chip === "M1")
    );
    return {
      all: activeVisible.length,
      logic_board: activeVisible.filter((i) => i.category === "logic_board").length,
      broken_macbook: activeVisible.filter(
        (i) => i.category === "broken_macbook" || i.category === "donor_parts"
      ).length,
      other_part: activeVisible.filter(
        (i) => i.category === "other_part" || i.category === "working_macbook"
      ).length,
      favorites: visibleBase.filter((i) => favorites.includes(i.id)).length,
    };
  }, [visibleBase, activeIdSet, hideM1, favorites]);

  const filteredListings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const maxPriceNum = maxPrice.trim() ? Number(maxPrice.replace(/\s+/g, "")) : null;

    const list = visibleBase.filter((item) => {
      if (activeTab === "favorites") {
        if (!favorites.includes(item.id)) return false;
      } else {
        if (!activeIdSet.has(item.id)) return false;
        if (hideM1 && item.chip === "M1") return false;
        if (activeTab === "logic_board" && item.category !== "logic_board") return false;
        if (
          activeTab === "broken_macbook" &&
          item.category !== "broken_macbook" &&
          item.category !== "donor_parts"
        ) {
          return false;
        }
        if (
          activeTab === "other_part" &&
          item.category !== "other_part" &&
          item.category !== "working_macbook"
        ) {
          return false;
        }
      }

      if (selectedSource !== "all" && item.source !== selectedSource) return false;

      if (
        hideLocked &&
        (item.warnings.includes("icloud_lock") || item.warnings.includes("mdm_lock"))
      ) {
        return false;
      }

      if (onlyNew && !isListingNew(item)) return false;

      if (maxPriceNum && Number.isFinite(maxPriceNum) && maxPriceNum > 0) {
        if (item.priceCzk !== null && item.priceCzk > maxPriceNum) return false;
      }

      if (q) {
        const hay = [
          item.title,
          item.description,
          item.location ?? "",
          item.sourceLabel,
          item.specs.boardCode ?? "",
          item.specs.ram ?? "",
          item.specs.ssd ?? "",
          notes[item.id] ?? "",
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    const sorted = [...list];
    if (sortMode === "relevance") {
      sorted.sort((a, b) => b.relevanceScore - a.relevanceScore);
    } else if (sortMode === "newest") {
      sorted.sort(
        (a, b) =>
          new Date(b.firstSeenAt).getTime() - new Date(a.firstSeenAt).getTime()
      );
    } else if (sortMode === "price_asc") {
      sorted.sort(
        (a, b) =>
          (a.priceCzk ?? Number.MAX_SAFE_INTEGER) -
          (b.priceCzk ?? Number.MAX_SAFE_INTEGER)
      );
    } else if (sortMode === "price_desc") {
      sorted.sort((a, b) => (b.priceCzk ?? -1) - (a.priceCzk ?? -1));
    }

    return sorted;
  }, [
    visibleBase,
    activeIdSet,
    activeTab,
    favorites,
    hideM1,
    selectedSource,
    hideLocked,
    onlyNew,
    isListingNew,
    maxPrice,
    searchQuery,
    notes,
    sortMode,
  ]);

  const exportUserData = () => {
    const payload = JSON.stringify({ favorites, notes, hiddenIds }, null, 2);
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "a2338-radar-backup.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const importUserData = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (Array.isArray(parsed.favorites)) {
          setFavorites(parsed.favorites);
          localStorage.setItem(STORAGE_KEYS.favorites, JSON.stringify(parsed.favorites));
        }
        if (parsed.notes && typeof parsed.notes === "object") {
          setNotes(parsed.notes);
          localStorage.setItem(STORAGE_KEYS.notes, JSON.stringify(parsed.notes));
        }
        if (Array.isArray(parsed.hiddenIds)) {
          setHiddenIds(parsed.hiddenIds);
          localStorage.setItem(STORAGE_KEYS.hidden, JSON.stringify(parsed.hiddenIds));
        }
      } catch {
        alert("Neplatný JSON soubor pro import.");
      }
    };
    reader.readAsText(file);
  };

  const okSourceCount = (snapshot?.sources ?? []).filter((s) => s.ok).length;
  const totalSourceCount = snapshot?.sources.length ?? 0;

  return (
    <div className="app-shell">
      <header className="site-header">
        <div className="container header-inner">
          <div className="brand-group">
            <div className="brand-mark" aria-hidden="true">
              <Cpu size={20} />
            </div>
            <div>
              <h1 className="brand-title">A2338 M2 Parts Radar</h1>
              <p className="brand-subtitle">
                Základní deska <span className="mono">820-02773</span>, nefunkční MacBooky Pro 13&quot; M2 a díly
              </p>
            </div>
          </div>

          <div className="header-actions">
            <span className="scan-meta">
              Aktualizováno:{" "}
              <strong className="mono">{formatDateTime(snapshot?.updatedAt)}</strong>
            </span>

            <button
              id="btn-account-auth"
              type="button"
              className="btn"
              onClick={() => setShowAuthModal(true)}
            >
              {user ? (
                <>
                  <Cloud size={15} color="#059669" />
                  {user.email}
                </>
              ) : (
                <>
                  <UserIcon size={15} />
                  Přihlásit se
                </>
              )}
            </button>

            <button
              id="btn-email-settings"
              type="button"
              className="btn"
              onClick={() => setShowSettingsModal(true)}
            >
              <Bell size={15} />
              Nastavení e-mailu
            </button>

            <button
              id="btn-live-scan"
              type="button"
              className="btn btn-primary"
              onClick={() => void triggerLiveScan()}
              disabled={isScanning}
            >
              <RefreshCw size={15} className={isScanning ? "spin" : ""} />
              {isScanning ? "Prohledávám 11 zdrojů..." : "Aktualizovat živě"}
            </button>
          </div>
        </div>
      </header>

      <main className="main-content">
        <div className="container">
          {/* Source Health Strip */}
          {snapshot && snapshot.sources.length > 0 && (
            <div className="sources-strip" aria-label="Stav prohledávaných zdrojů">
              <button
                type="button"
                className={`source-pill ${selectedSource === "all" ? "active" : ""}`}
                onClick={() => setSelectedSource("all")}
              >
                Všechny zdroje ({okSourceCount}/{totalSourceCount})
                <span className="source-count">{snapshot.listings.length}</span>
              </button>

              {snapshot.sources.map((src) => (
                <button
                  key={src.source}
                  type="button"
                  className={`source-pill ${selectedSource === src.source ? "active" : ""}`}
                  onClick={() =>
                    setSelectedSource((prev) => (prev === src.source ? "all" : src.source))
                  }
                  title={
                    src.ok
                      ? `${src.label}: ${src.count} nabídek (${src.durationMs} ms)`
                      : `${src.label}: nedostupné (${src.error ?? "chyba"})`
                  }
                >
                  <span className={`status-dot ${src.ok ? "ok" : "err"}`} />
                  {src.label}
                  <span className="source-count">{src.ok ? src.count : "!"}</span>
                </button>
              ))}
            </div>
          )}

          {/* Filter Panel */}
          <section className="filter-panel" aria-label="Filtry nabídek">
            <div className="filter-top-row">
              <div className="category-tabs" role="tablist">
                {(
                  [
                    ["all", "Vše relevantní", tabCounts.all],
                    ["logic_board", "Základní desky", tabCounts.logic_board],
                    ["broken_macbook", "Nefunkční na díly", tabCounts.broken_macbook],
                    ["other_part", "Ostatní díly & kusy", tabCounts.other_part],
                    ["favorites", "Oblíbené", tabCounts.favorites],
                  ] as const
                ).map(([key, label, count]) => (
                  <button
                    key={key}
                    id={`tab-${key}`}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === key}
                    className={`tab-btn ${activeTab === key ? "active" : ""}`}
                    onClick={() => setActiveTab(key)}
                  >
                    {key === "favorites" && <Heart size={14} />}
                    {label}
                    <span className="tab-badge">{count}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="filter-controls-row">
              <div className="input-wrap">
                <Search size={15} className="input-icon" />
                <input
                  id="input-search"
                  type="search"
                  className="text-input with-icon"
                  placeholder="Hledat (např. 820-02773, 16GB, Touch ID, displej, Praha)..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              <input
                id="input-max-price"
                type="number"
                min={0}
                step={500}
                className="text-input"
                placeholder="Max. cena (Kč)"
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
              />

              <select
                id="select-sort"
                className="select-input"
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                aria-label="Řazení nabídek"
              >
                <option value="relevance">Nejlepší shoda pro M2</option>
                <option value="newest">Nejnovější objevené</option>
                <option value="price_asc">Od nejlevnější</option>
                <option value="price_desc">Od nejdražší</option>
              </select>
            </div>

            <div className="toggles-row">
              <div className="toggle-group">
                <button
                  id="toggle-hide-m1"
                  type="button"
                  className={`toggle-chip ${hideM1 ? "checked" : ""}`}
                  onClick={() => setHideM1((v) => !v)}
                >
                  {hideM1 && <Check size={13} />}
                  Skrýt M1 (nekompatibilní deska)
                </button>

                <button
                  id="toggle-hide-locked"
                  type="button"
                  className={`toggle-chip ${hideLocked ? "checked" : ""}`}
                  onClick={() => setHideLocked((v) => !v)}
                >
                  {hideLocked && <Check size={13} />}
                  Skrýt iCloud / MDM
                </button>

                <button
                  id="toggle-only-new"
                  type="button"
                  className={`toggle-chip ${onlyNew ? "checked" : ""}`}
                  onClick={() => setOnlyNew((v) => !v)}
                >
                  {onlyNew && <Check size={13} />}
                  Jen nové (24 h)
                </button>
              </div>

              <div className="results-summary">
                Zobrazeno <strong>{filteredListings.length}</strong> nabídek
                {hiddenIds.length > 0 && (
                  <>
                    {" · "}
                    <button
                      type="button"
                      onClick={restoreAllHidden}
                      style={{
                        border: "none",
                        background: "none",
                        color: "var(--accent-primary)",
                        cursor: "pointer",
                        padding: 0,
                        fontWeight: 600,
                      }}
                    >
                      Obnovit skryté ({hiddenIds.length})
                    </button>
                  </>
                )}
              </div>
            </div>
          </section>

          {scanError && (
            <div className="notice-banner warn" role="alert">
              <div>
                <strong>Chyba při živém skenování:</strong> {scanError}
              </div>
              <button
                type="button"
                className="btn"
                onClick={() => void triggerLiveScan()}
              >
                Zkusit znovu
              </button>
            </div>
          )}

          {/* Listings Grid */}
          {filteredListings.length === 0 ? (
            <div className="empty-state">
              <Cpu size={32} color="#94a3b8" />
              <h3>
                {isScanning
                  ? "Prohledávám české bazary, eBay (DE/UK/COM), Kleinanzeigen a Apple e-shopy..."
                  : "Žádné nabídky neodpovídají aktuálnímu filtru"}
              </h3>
              <p>
                {isScanning
                  ? "Během pár sekund se zobrazí aktivní inzeráty pro MacBook Pro 13\" M2 A2338."
                  : "Zkus upravit filtr ceny, vypnout filtr M1 / Jen nové, kliknout na Aktualizovat živě nebo zkontrolovat přímé odkazy níže."}
              </p>
              {!isScanning && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void triggerLiveScan()}
                >
                  <RefreshCw size={15} />
                  Spustit živý sken
                </button>
              )}
            </div>
          ) : (
            <section className="listings-grid" aria-label="Nalezené nabídky">
              {filteredListings.map((item) => {
                const isFav = favorites.includes(item.id);
                const favRecord = savedFavRecords[item.id];
                const isRemoved = Boolean(favRecord && !favRecord.is_active);
                const noteText = notes[item.id] ?? "";
                const isEditingNote = editingNoteId === item.id;
                const isFresh = !isRemoved && isListingNew(item);
                const showImg = Boolean(item.imageUrl) && !failedImages[item.id];

                return (
                  <article
                    key={item.id}
                    className={`listing-card ${item.chip === "M1" ? "is-m1" : ""} ${
                      isRemoved ? "is-removed" : ""
                    }`}
                  >
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="card-media"
                    >
                      {showImg ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.imageUrl}
                          alt={item.title}
                          loading="lazy"
                          onError={() =>
                            setFailedImages((prev) => ({ ...prev, [item.id]: true }))
                          }
                        />
                      ) : (
                        <div className="card-media-fallback">
                          <Cpu size={28} strokeWidth={1.6} />
                          <span className="mono">{item.specs.boardCode ?? "A2338"}</span>
                        </div>
                      )}

                      <div className="card-media-badges">
                        <div className="badge-row-left">
                          <span className="pill pill-source">{item.sourceLabel}</span>
                          {isRemoved && (
                            <span className="pill pill-removed">PRODÁNO / ZMIZELO</span>
                          )}
                          {isFresh && <span className="pill pill-new">NOVÉ</span>}
                        </div>

                        {item.chip === "M2" && (
                          <span className="pill pill-m2">
                            <CheckCircle2 size={12} /> M2
                          </span>
                        )}
                        {item.chip === "M1" && (
                          <span className="pill pill-m1">
                            <AlertTriangle size={12} /> M1
                          </span>
                        )}
                        {item.chip === "A2338_UNKNOWN" && !isRemoved && (
                          <span className="pill pill-unknown">A2338 ?</span>
                        )}
                      </div>
                    </a>

                    <div className="card-body">
                      <div className="card-meta-top">
                        <span className="card-category">
                          {CATEGORY_LABELS[item.category]}
                        </span>
                        <span className="mono">
                          {isRemoved ? "Neaktivní" : `Shoda ${item.relevanceScore}%`}
                        </span>
                      </div>

                      <h2 className="card-title">
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {item.title}
                        </a>
                      </h2>

                      <div className="card-price-row">
                        <span className="price-main mono">
                          {formatPriceCzk(item.priceCzk, item.priceRaw)}
                        </span>
                        {item.currency && item.currency !== "CZK" && (
                          <span className="price-orig mono">({item.priceRaw})</span>
                        )}
                      </div>

                      <div className="signals-wrap">
                        {item.specs.boardCode && (
                          <span className="pill signal-spec mono">
                            {item.specs.boardCode}
                          </span>
                        )}
                        {item.specs.ram && (
                          <span className="pill signal-spec mono">
                            RAM {item.specs.ram}
                          </span>
                        )}
                        {item.specs.ssd && (
                          <span className="pill signal-spec mono">
                            SSD {item.specs.ssd}
                          </span>
                        )}
                        {item.positives
                          .filter((p) => p !== "m2_confirmed")
                          .map((p) => (
                            <span key={p} className="pill signal-ok">
                              ✓ {POSITIVE_TEXT[p]}
                            </span>
                          ))}
                        {item.warnings.map((w) => {
                          const info = WARNING_TEXT[w];
                          return (
                            <span
                              key={w}
                              className={`pill ${info.severe ? "signal-danger" : "signal-warn"}`}
                            >
                              ⚠ {info.label}
                            </span>
                          );
                        })}
                      </div>

                      {item.description && (
                        <p className="card-desc">{item.description}</p>
                      )}

                      {(item.location || item.postedAt) && (
                        <div className="card-location">
                          <MapPin size={13} />
                          <span>
                            {[item.location, item.postedAt].filter(Boolean).join(" · ")}
                          </span>
                        </div>
                      )}

                      {!isEditingNote && noteText && (
                        <div className="note-preview">
                          <strong>Poznámka:</strong> {noteText}
                        </div>
                      )}

                      {isEditingNote && (
                        <div className="note-box">
                          <textarea
                            className="note-textarea"
                            placeholder="Vlastní poznámka (např. psal jsem prodejci, zeptat se na Touch ID)..."
                            value={noteText}
                            onChange={(e) => updateNote(item, e.target.value)}
                            autoFocus
                          />
                        </div>
                      )}
                    </div>

                    <div className="card-footer">
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-primary"
                        style={{ padding: "7px 12px", fontSize: "0.82rem" }}
                      >
                        Otevřít nabídku
                        <ExternalLink size={13} />
                      </a>

                      <div className="card-actions">
                        <button
                          type="button"
                          className={`btn btn-icon ${isFav ? "active-fav" : ""}`}
                          onClick={() => toggleFavorite(item)}
                          title={isFav ? "Odebrat z oblíbených" : "Přidat do oblíbených"}
                          aria-label="Oblíbené"
                        >
                          <Heart size={15} fill={isFav ? "currentColor" : "none"} />
                        </button>

                        <button
                          type="button"
                          className={`btn btn-icon ${noteText || isEditingNote ? "active-note" : ""}`}
                          onClick={() =>
                            setEditingNoteId((prev) => (prev === item.id ? null : item.id))
                          }
                          title="Poznámka k nabídce"
                          aria-label="Poznámka"
                        >
                          <StickyNote size={15} />
                        </button>

                        <button
                          type="button"
                          className="btn btn-icon"
                          onClick={() => hideListing(item.id)}
                          title="Skrýt tuto nabídku"
                          aria-label="Skrýt nabídku"
                        >
                          <EyeOff size={15} />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </section>
          )}

          {/* External Portals Quick Links */}
          <section className="section-block" aria-label="Další portály a e-shopy">
            <div className="section-header">
              <h2 className="section-title">Rychlé odkazy na další portály a e-shopy</h2>
              <p className="section-sub">
                Předvyplněné vyhledávání pro weby s přihlášením nebo přísnou ochranou proti botům
              </p>
            </div>

            <div className="portals-grid">
              {EXTERNAL_PORTALS.map((portal) => (
                <a
                  key={portal.id}
                  href={portal.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="portal-card"
                >
                  <div className="portal-top">
                    <span>{portal.name}</span>
                    <span className="portal-region">{portal.region}</span>
                  </div>
                  <p className="portal-desc">{portal.description}</p>
                </a>
              ))}
            </div>
          </section>

          {/* Technical Reference Cheat Sheet */}
          <section className="cheatsheet" aria-label="Technický tahák pro A2338 M2">
            <h2 className="section-title">
              Tahák při nákupu základní desky pro MacBook Pro 13&quot; M2
            </h2>
            <div className="cheatsheet-grid">
              <div>
                <div className="cheat-item-label">Kód základní desky (M2)</div>
                <div className="cheat-item-value mono">820-02773 · EMC 8162</div>
              </div>
              <div>
                <div className="cheat-item-label">Pozor na záměnu s M1</div>
                <div className="cheat-item-value">
                  M1 má taky označení <span className="mono">A2338</span>, ale jinou desku (
                  <span className="mono">820-02020</span>, EMC 3578).
                </div>
              </div>
              <div>
                <div className="cheat-item-label">Touch ID párování</div>
                <div className="cheat-item-value">
                  Tlačítko Touch ID je spárované s deskou – ideálně kupuj desku{" "}
                  <strong>včetně originálního Touch ID</strong>.
                </div>
              </div>
              <div>
                <div className="cheat-item-label">Modelová čísla M2 (2022)</div>
                <div className="cheat-item-value mono">MNEH3, MNEJ3, MNEP3, MNEQ3</div>
              </div>
            </div>
          </section>
        </div>
      </main>

      {/* Supabase Auth & Alert Preferences Modal */}
      {showAuthModal && (
        <AuthModal
          user={user}
          preferences={preferences}
          onClose={() => setShowAuthModal(false)}
          onPreferencesSaved={(prefs) => setPreferences(prefs)}
          onSignedOut={() => {
            setUser(null);
            setPreferences(null);
            setSavedFavRecords({});
          }}
        />
      )}

      {/* Per-Email Settings Modal */}
      {showSettingsModal && (
        <EmailSettingsModal
          initialEmail={user?.email || activeEmail || undefined}
          onClose={() => setShowSettingsModal(false)}
          onExportJson={exportUserData}
          onImportJson={importUserData}
          onActiveEmailChanged={(em) => setActiveEmail(em)}
        />
      )}

      {/* 1-Tap Email Picker Modal when adding a favorite */}
      {pendingFavItem && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="fav-email-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingFavItem(null);
          }}
        >
          <div className="modal-panel" style={{ maxWidth: 460 }}>
            <div className="modal-header">
              <h2 id="fav-email-modal-title">Uložit oblíbenou pro e-mail</h2>
              <button
                type="button"
                className="btn btn-icon"
                onClick={() => setPendingFavItem(null)}
                aria-label="Zavřít"
              >
                <X size={16} />
              </button>
            </div>

            <p style={{ marginTop: 0, fontSize: "0.85rem", color: "var(--ink-secondary)" }}>
              Vyber nebo zadej svůj e-mail — oblíbená nabídka se k němu uloží, přijde ti potvrzení se všemi oblíbenými a hlídač tě upozorní, kdyby zmizela.
            </p>

            {knownEmails.length > 0 && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 14 }}>
                {knownEmails.map((em) => (
                  <button
                    key={em}
                    type="button"
                    className="btn"
                    onClick={() => {
                      setActiveEmail(em);
                      try {
                        localStorage.setItem("a2338_radar_active_email_v1", em);
                      } catch {}
                      commitFavoriteToggle(pendingFavItem, em);
                      setPendingFavItem(null);
                    }}
                  >
                    <Mail size={14} />
                    {em}
                  </button>
                ))}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const clean = favEmailInput.trim().toLowerCase();
                if (!clean || !clean.includes("@")) return;
                setActiveEmail(clean);
                try {
                  localStorage.setItem("a2338_radar_active_email_v1", clean);
                } catch {}
                commitFavoriteToggle(pendingFavItem, clean);
                setPendingFavItem(null);
              }}
            >
              <div className="form-field">
                <label htmlFor="fav-email-input">Nebo zadej jiný e-mail</label>
                <div style={{ display: "flex", gap: 8 }}>
                  <input
                    id="fav-email-input"
                    type="email"
                    required
                    className="text-input"
                    placeholder="tvuj@email.cz"
                    value={favEmailInput}
                    onChange={(e) => setFavEmailInput(e.target.value)}
                  />
                  <button type="submit" className="btn btn-primary">
                    Uložit
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
