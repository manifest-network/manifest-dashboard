<script lang="ts">
  import { Chart, type ChartState, Layer, Tooltip } from "layerchart"
  import { GeoPath, GeoProjection, GeoCircle, GeoVisible } from "layerchart/geo"
  import {geoOrthographic} from "d3-geo"
  import Paused from 'carbon-icons-svelte/lib/Pause.svelte';
  import Play from 'carbon-icons-svelte/lib/Play.svelte';
  import { worldGeoJson as countries } from "#lib/utils/worldTopology.ts";
  import type {GeoRecordArray, GeoRecord} from "#lib/schemas/geo.ts";
  import {clusterGeoPoints} from "#lib/utils/clustering.ts";
  import { AnimationFrames } from "runed";

  const {data}: { data: GeoRecordArray } = $props();
  let context = $state<ChartState>();

  // Memoized values - computed once when data changes via $effect
  let clusters = $state<ReturnType<typeof clusterGeoPoints>>([]);
  let countriesWithData = $state<Set<string>>(new Set());
  let cityCount = $state<Record<string, number>>({});

  // Recompute memoized values only when data changes
  $effect(() => {
    // Compute countries set
    countriesWithData = new Set(data.map((item: GeoRecord) => item.country_name));

    // Compute city counts
    const counts: Record<string, number> = {};
    for (const d of data) {
      const key = `${d.city},${d.country_name}`;
      counts[key] = (counts[key] || 0) + 1;
    }
    cityCount = counts;
  });

  // Compute clusters when data changes (requires projection to be available)
  $effect(() => {
    if (context?.geo?.projection) {
      clusters = clusterGeoPoints(data, context.geo.projection, 8);
    }
  });

  const globeVelocity = 0.5;
  const globeFpsLimit = 60;

  const animation = new AnimationFrames(
    () => {
      if (!context) return;

      const curr = context.transform.translate;

      context.transform.translate = {
        x: (curr.x += globeVelocity),
        y: curr.y,
      };
    },
    { fpsLimit: globeFpsLimit }
  );

  // Cleanup animation on component unmount
  $effect(() => {
    return () => {
      animation.stop();
    };
  });

  const getCityCount = (city: string, country: string) => {
    const key = `${city},${country}`;
    return cityCount[key] || 1;
  };

  // A cluster holds one record per node, so a city hosting several nodes appears several
  // times. Keep one record per city for the tooltip; its count comes from `cityCount`.
  const uniqueCities = (points: readonly GeoRecord[]) => {
    const byCity = new Map<string, GeoRecord>();
    for (const p of points) {
      const key = `${p.city},${p.country_name}`;
      if (!byCity.has(key)) byCity.set(key, p);
    }
    return [...byCity.values()];
  };
</script>

<main>
  <div class="globe-root">
    <Chart
      geo={{
        projection: geoOrthographic,
        fitGeojson: countries,
      }}
      transform={{
        mode: "projection",
        // Dragging only spins the globe; it never zooms or pans it.
        apply: { rotation: true, scale: false, translate: false },
      }}
      ondragstart={animation.stop}
      bind:context
    >
      {#snippet children({ context })}
        {@const [yaw, pitch, roll] = context.geo.projection?.rotate() ?? [
          0, 0, 0,
        ]}
        <Layer type="svg">
          <!-- Back -->
          <GeoProjection
            projection={geoOrthographic}
            fitGeojson={countries}
            rotate={{ yaw: yaw + 180, pitch: -pitch, roll: -roll }}
            reflectX
          >
            {#each countries.features as country}
              <GeoPath
                geojson={country}
                class="stroke-surface-content/5 fill-surface-content/10"
              />
            {/each}
          </GeoProjection>

          <!-- Front -->
          {#each countries.features as country}
            <GeoPath
              geojson={country}
              class={countriesWithData.has(country.properties?.name)
                  ? "stroke-surface-100/30 fill-primary cursor-pointer"
                  : "stroke-surface-100/30 fill-primary-content cursor-pointer"}
              />
          {/each}

          <!-- City clusters -->
          {#each clusters as cluster}
            <GeoVisible lat={cluster.latitude} long={cluster.longitude}>
              <GeoCircle
                center={[cluster.longitude, cluster.latitude]}
                radius={0.7}
                class="fill-tertiary-500/100"
                onpointermove={(e) => context.tooltip.show(e, cluster)}
                onpointerleave={() => context.tooltip.hide()}
              />
            </GeoVisible>
          {/each}
        </Layer>

        <Tooltip.Root>
          {@const cities = uniqueCities(context.tooltip.data?.points ?? [])}
          <Tooltip.List>
            {#each cities as p (`${p.city},${p.country_name}`)}
              <Tooltip.Item label={p.city} value={getCityCount(p.city, p.country_name)} />
            {/each}
          </Tooltip.List>
        </Tooltip.Root>
      {/snippet}
    </Chart>

    <div class="absolute bottom-4 left-4 z-10 pointer-events-auto group">
      <button type="button"
              class="btn px-4 py-1 leading-[1.6] preset-outlined-primary-800-200"
              aria-label="Toggle globe rotation"
              title={animation.running ? "Pause rotation" : "Play rotation"}
              onclick={animation.toggle}>
        {#if animation.running}
          <Paused size={24} class="size-6"/>
        {:else}
          <Play size={24} class="size-6"/>
        {/if}
      </button>
    </div>
  </div>
</main>

<style>
  .globe-root {
      position: relative;
      width: 100%;
      height: 85vh;
      touch-action: none;
  }
</style>