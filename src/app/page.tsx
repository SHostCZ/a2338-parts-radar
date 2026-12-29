import RadarApp from "@/components/RadarApp";
import { readCachedSnapshot } from "@/lib/snapshot";

export default async function HomePage() {
  const snapshot = await readCachedSnapshot();
  return <RadarApp initialSnapshot={snapshot} />;
}
