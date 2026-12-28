# Sources for Buenos Aires

These parts of the map are under other terms than the rest of the city data. See [DATA-LICENSE.md](../../../DATA-LICENSE.md).

- **Building volumes.** [Tejido Urbano](https://data.buenosaires.gob.ar/dataset/tejido-urbano) (January 2021) by the Gobierno de la Ciudad de Buenos Aires, [CC BY 2.5 AR](https://creativecommons.org/licenses/by/2.5/ar/). Changed by OpenCities: heights that are a number of floors times 2.8 m were counted again at 3.05 m a floor, heights below 2 m and above 240 m were left out, outlines were simplified, and houses that OpenStreetMap lacks were joined into blocks.
- **Trees.** [Arbolado público lineal](https://data.buenosaires.gob.ar/dataset/arbolado-publico-lineal) (2017-2018) and [Arbolado en espacios verdes](https://data.buenosaires.gob.ar/dataset/arbolado-espacios-verdes) by the Gobierno de la Ciudad de Buenos Aires, [CC BY 2.5 AR](https://creativecommons.org/licenses/by/2.5/ar/). Changed by OpenCities: a share of the trees was chosen, species became simple shapes, and heights that can't be right became 8 m.
- **Ground.** [GEDTM30 v1.2](https://zenodo.org/records/18887460) by OpenGeoHub, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). OpenCities resampled the heights and smoothed false hills.
- **Landmarks.** Drawn by gonzalolebron in [buenos-aires.mjs](../../../site/scripts/art/buenos-aires.mjs), [MIT](../../../LICENSE). The files in [buildings](buildings) and [models](models) name the source of each height.

The city government doesn't endorse this map.
