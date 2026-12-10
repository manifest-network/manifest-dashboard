<script lang="ts">
  import {formatBinaryUnit, formatLargeNumber, formatRoundNumber} from "#lib/utils/format.ts";
  import Card from "#lib/components/Card.svelte";
  import Metric from "#lib/components/Metric.svelte";

  interface DecentralizedNetworkData {
    totalUniqueCountries: string;
    totalNodeCount: string;
    totalCpuCores: string;
    totalSystemMemory: string;
    totalDiskSpace: string;
    totalProcess: string;
    usedDiskSpace: string;
    usedSystemMemory: string;
  }

  const {data}: {data: DecentralizedNetworkData} = $props();
</script>

<Card title="Decentralized Network" href="/decentralized-network-details?interval=1 year">
  <div class="grid grid-cols-2 gap-x-4 gap-y-2">
    <Metric value={formatRoundNumber(data.totalUniqueCountries)} label="Countries" />
    <Metric value={formatRoundNumber(data.totalNodeCount)} label="Nodes" />
    <Metric value={formatRoundNumber(data.totalCpuCores)} label="Total CPU Cores" />
    <Metric value={formatLargeNumber(data.totalProcess)} label="Total Processes" />
    <Metric value={formatBinaryUnit(data.totalSystemMemory, "MB")} label="Total System Memory" />
    <Metric value={formatBinaryUnit(data.usedSystemMemory, "MB")} label="Used System Memory" />
    <Metric value={formatBinaryUnit(data.totalDiskSpace, "GB")} label="Total Disk Space" />
    <Metric value={formatBinaryUnit(data.usedDiskSpace, "GB")} label="Used Disk Space" />
  </div>
</Card>
