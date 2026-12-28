import { GEDTM, townGround } from "../gedtm.mjs";
import { overturePieces } from "../overture.mjs";
import { unmapped } from "../rio.mjs";

// Tiruvalla, a temple and church town between the Manimala River's flat rice fields in the west and low laterite hills in the east.
// OpenStreetMap lacks many of its homes among the trees, so Overture Maps fills them in.
/** The yards of the two temples, as [west, south, east, north]. Their halls stand there as 3D models, so the satellite's outlines would show through. */
const YARDS = [[76.56164, 9.37291, 76.56321, 9.37447], [76.61034, 9.39612, 76.61124, 9.39666]];
const inYard = ({ ring }) => { const [x, y] = [0, 1].map((j) => ring.reduce((t, c) => t + c[j], 0) / ring.length); return YARDS.some(([w, s, e, n]) => x > w && x < e && y > s && y < n); };

export default {
  box: [9.32, 76.51, 9.45, 76.64],
  ground: townGround,
  groundSource: { ...GEDTM, used: "Bare ground" },
  hilly: true,
  calm: true,
  outlines: async (...all) => (await overturePieces(...all)).filter((p) => !inYard(p)),
  houses: unmapped,
  joins: true,
  square: true,
  // Coconut palms stand in most gardens. The share is a guess, because no open survey counts them here.
  palms: () => 0.45,
  source: {
    name: "Overture Maps Foundation, from Microsoft Global ML Building Footprints and Google Open Buildings",
    license: "ODbL-1.0 (Microsoft); CC BY 4.0, also offered under ODbL-1.0 (Google)",
    url: "https://docs.overturemaps.org/attribution/",
    used: "Houses that OpenStreetMap doesn't have",
  },
  // January 17, 2025 was free of clouds over tile 43PFL, which covers the whole map.
  greenery: {
    day: "S2B_MSIL2A_20250117T051039_R019_T43PFL_20250117T093134",
    cover: "ESA_WorldCover_10m_2021_v200_N09E075",
    source: {
      name: "Contains modified Copernicus Sentinel data 2025; ESA WorldCover project 2021, contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium",
      license: "CC BY 4.0",
      url: "https://esa-worldcover.org/en/data-access",
      used: "Where the ground is green and trees stand, and where there is farmland",
    },
  },
};
