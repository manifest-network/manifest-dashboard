import {GeoRecordArraySchema} from "#lib/schemas/geo.ts";
import {createSingleLoader} from "#lib/loaders/createDataLoader.ts";

export function loadWorldMapData() {
  return createSingleLoader('/rpc/get_latest_geo_coordinates', GeoRecordArraySchema);
}
