# Fonts

All are under the SIL Open Font License 1.1, whose texts are beside this file.

- **Zain ExtraBold** (`zain-800-latin.woff2`, `zain-800-arabic.woff2`), © 2024 The Zain Project Authors: headlines. The Arabic one is as it is in `@fontsource/zain` 6.0.0.
- **Onest** (`onest-latin*.woff2`), © 2021 The Onest Project Authors: only in the window of the app, whose font it is. As they are in `@fontsource-variable/onest` 5.3.2. The second file has the letters for Arabic words in Latin script, and is loaded only when one is shown (`styles/app.css`).
- **Noto Sans Arabic** (`noto-sans-arabic.woff2`), © 2022 The Noto Project Authors: the Arabic beside Onest, as in the app. Loaded only when some is shown.
- **Literata** (`literata-400*-latin.woff2`), © 2017 The Literata Project Authors: everything else. Cut from `@fontsource-variable/literata` 5.3.1 with [fonttools](https://github.com/fonttools/fonttools) to the one weight the site uses and to optical sizes from 14 to 30, which leaves 32 of 110 KB:

  ```sh
  fonttools varLib.instancer literata-latin-opsz-normal.woff2 wght=400 opsz=14:30 -o literata.ttf
  fonttools ttLib.woff2 compress literata.ttf
  ```

- **Noto Naskh Arabic** (`noto-naskh-400-arabic.woff2`), © 2022 The Noto Project Authors: the Arabic beside Literata, as in the app.

The two Noto fonts are cut from `@fontsource-variable/noto-naskh-arabic` and `noto-sans-arabic` 5.3.1 to the weights and letters the site uses, which leaves 25 of 94 KB and 36 of 166 KB:

```sh
fonttools varLib.instancer noto-naskh-arabic-arabic-wght-normal.woff2 wght=400 -o naskh.ttf
fonttools varLib.instancer noto-sans-arabic-arabic-wght-normal.woff2 wght=400:600 -o sans.ttf
pyftsubset naskh.ttf --unicodes=U+0600-06FF --layout-features='*' --flavor=woff2
pyftsubset sans.ttf --unicodes=U+0600-06FF --layout-features='*' --flavor=woff2
```

At the same size Arabic looks smaller than Latin, so the app draws both a tenth larger, with `size-adjust: 110%`. For the sans that stands in `styles/app.css`. Astro has no such setting for the fonts in `astro.config.ts`, so for the Naskh it is in the file: before the last step its `unitsPerEm` went from 1000 to 909.
