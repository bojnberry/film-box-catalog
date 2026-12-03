import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { fsCache: false });
const { THEMES, THEME_STORAGE_KEY, themeBootstrap } = jiti("../src/lib/themes.ts");

test("theme bootstrap applies a valid saved palette before hydration", () => {
  function bootstrap(getItem) {
    const dataset = {};
    runInNewContext(themeBootstrap, {
      document: { documentElement: { dataset } },
      localStorage: { getItem },
    });
    return dataset.theme;
  }
  for (const theme of Object.keys(THEMES)) {
    assert.equal(bootstrap((key) => key === THEME_STORAGE_KEY ? theme : null), theme);
  }
  assert.equal(bootstrap(() => "constructor"), undefined);
  assert.equal(bootstrap(() => null), undefined);
  assert.equal(bootstrap(() => { throw new Error("Storage unavailable"); }), undefined);
});

function rgb(hex) {
  return hex.slice(1).match(/../g).map((channel) => Number.parseInt(channel, 16) / 255);
}

function mix(foreground, background, opacity) {
  return foreground.map((channel, i) => channel * opacity + background[i] * (1 - opacity));
}

function luminance(rgb) {
  const [r, g, b] = rgb.map((channel) => channel <= 0.04045
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(foreground, background) {
  const [dark, light] = [luminance(foreground), luminance(background)].sort((a, b) => a - b);
  return (light + 0.05) / (dark + 0.05);
}

test("all palettes meet contrast targets for text, actions, statuses and control boundaries", () => {
  const css = readFileSync(new URL("../src/styles/themes.css", import.meta.url), "utf8");
  const palettes = Object.fromEntries([...css.matchAll(/\[data-theme="([^"]+)"\]\s*\{([^}]+)\}/g)]
    .map(([, theme, rules]) => [theme, Object.fromEntries([...rules.matchAll(/--([\w-]+):\s*(#[\da-f]{6});/g)]
      .map(([, token, hex]) => [token, rgb(hex)]))]));
  assert.deepEqual(Object.keys(palettes), Object.keys(THEMES));
  for (const theme of Object.keys(THEMES)) {
    const p = { ...palettes.legacy, ...palettes[theme] };
    function check(fg, bg, minimum = 4.5) {
      const ratio = contrast(p[fg], Array.isArray(bg) ? bg : p[bg]);
      assert.ok(ratio >= minimum, `${theme}: ${fg} on ${bg} is ${ratio.toFixed(2)}:1`);
    }
    for (const surface of ["background", "card", "secondary", "shell-top", "shell-bottom"]) {
      check("foreground", surface);
      check("muted-foreground", surface);
      check("primary", surface);
    }
    for (const surface of ["background", "card"]) {
      check("input", surface, 3);
      check("muted-foreground", mix(p.primary, p[surface], 0.17));
      check("muted-foreground", mix(p.foreground, p[surface], 0.07));
    }
    check("primary-foreground", "primary");
    check("primary-foreground", mix(p.primary, p.background, 0.9));
    check("danger-foreground", "danger-button");
    check("danger-foreground", "danger-hover");
    check("destructive", "danger-surface");
    check("warning", mix(p.warning, p.card, 0.12));
    check("success", mix(p.success, p.card, 0.12));
  }
});
