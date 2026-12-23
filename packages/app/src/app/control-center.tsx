import { useIsFocused } from "expo-router/react-navigation";
import { useAggregatedAgents } from "@/hooks/use-aggregated-agents";
import { HostRouteBootstrapBoundary } from "@/components/host-route-bootstrap-boundary";
import { ControlCenterScreen } from "@/screens/control-center-screen";

export default function ControlCenterRoute() {
  return (
    <HostRouteBootstrapBoundary>
      <Directory />
    </HostRouteBootstrapBoundary>
  );
}

function Directory() {
  const focused = useIsFocused();
  const directory = useAggregatedAgents({ demand: focused, includeNative: true });
  return <ControlCenterScreen {...directory} />;
}
