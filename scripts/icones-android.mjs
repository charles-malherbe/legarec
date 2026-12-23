// Writes the emblem of the Android application (apps/mobile) from the paths of `packages/ui/src/marque/embleme.ts`, in the
// colours of `scripts/icones-embleme.mjs`: a vector drawable for its icon and its start screen, and the night blue behind it.
// Usage: node scripts/icones-android.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const RES = new URL('../apps/mobile/android/app/src/main/res/', import.meta.url);
const source = readFileSync(new URL('../packages/ui/src/marque/embleme.ts', import.meta.url), 'utf8');
const path = (name) => new RegExp(`export const ${name} =\\s*'([^']+)'`, 'u').exec(source)[1];
// The box of the emblem's ink, outline included, as in Logo.tsx.
const [X, Y, W, H] = [86, 83, 434, 500];
// An adaptive icon: 108 units, of which a circle of 66 is always shown. The emblem fits in it.
const SIDE = 108;
const HEIGHT = 48;
const k = HEIGHT / H;
const round = (value) => Number(value.toFixed(4));
const left = round((SIDE - W * k) / 2 - X * k);
const top = round((SIDE - HEIGHT) / 2 - Y * k);
const shape = (name, color, indent) => `${indent}<path android:fillColor="${color}" android:fillType="evenOdd" android:pathData="${path(name)}" />`;

writeFileSync(
  new URL('drawable/emblem.xml', RES),
  `<?xml version="1.0" encoding="utf-8"?>
<!-- Written by scripts/icones-android.mjs: never by hand. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="${SIDE}dp" android:height="${SIDE}dp" android:viewportWidth="${SIDE}" android:viewportHeight="${SIDE}">
    <group android:scaleX="${round(k)}" android:scaleY="${round(k)}" android:translateX="${left}" android:translateY="${top}">
        <group android:translateX="-15" android:translateY="-15">
${shape('OUTLINE', '#FFFFFF', '            ')}
        </group>
${shape('SHIELD', '#002B74', '        ')}
${shape('ARROWS', '#FCBE03', '        ')}
    </group>
</vector>
`,
);
writeFileSync(
  new URL('values/colors.xml', RES),
  `<?xml version="1.0" encoding="utf-8"?>
<!-- Written by scripts/icones-android.mjs: never by hand. -->
<resources>
    <color name="night">#001B4D</color>
</resources>
`,
);
