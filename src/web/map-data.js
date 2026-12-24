// The one copy of the star map that the Map page and the Map tiles share.
import { api } from "./core.js";
import { MapData } from "./map-logic.js";

export const mapData = new MapData(() => api("/api/map"));
