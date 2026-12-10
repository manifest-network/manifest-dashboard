<script lang="ts">
  import {formatLargeNumber, formatNumber} from "#lib/utils/format.ts";
  import Card from "#lib/components/Card.svelte";
  import Metric from "#lib/components/Metric.svelte";

  const {totalWebsites, totalRequests}: {
    totalWebsites: string
    totalRequests: string
  } = $props();
</script>

<Card title="Ghostcloud Deployments" href="/decentralized-website-details?interval=1 year">
  <div class="grid grid-cols-2 gap-x-4 gap-y-2">
    <Metric value={formatNumber(totalWebsites)} label="Total Deployments" />
    <Metric value={formatLargeNumber(totalRequests)} label="Total Deployment Requests" />
  </div>
</Card>
