# Lessons from Buenos Aires

- **The city's heights are mostly a count of floors.** In Tejido Urbano, 89% of the heights are a multiple of 2.8 m. Compared with 783 buildings that also have a height on OpenStreetMap, 3.05 m a floor fits better, so `buenos-aires.mjs` counts them that way and marks them as typical.
- **It has typing mistakes.** One home in Barracas is 830 m tall and another is 280 m. Anything above 240 m is left out.
- **Check names from the map.** On December 28, 2026, OpenStreetMap had a joke as the name of La Bombonera. `place.json` and `facts.json` carry the real one.
- **Puente de la Mujer opened in 2001,** and its designer's rights last. It stays a plain shape. Please don't add its detail back.
- **Draw the landmarks after every build,** because `npm run new` writes over them: `node --max-old-space-size=4096 site/scripts/art/buenos-aires.mjs places/ar/buenos-aires`.
