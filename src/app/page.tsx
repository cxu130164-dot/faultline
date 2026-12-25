import { FaultLineApp } from "@/components/FaultLineApp";
import { getPublicScenarioCatalog } from "@/lib/scenarios/public-catalog";

export default function HomePage() {
  const publicScenarios = getPublicScenarioCatalog();
  return <FaultLineApp scenarios={publicScenarios} />;
}
