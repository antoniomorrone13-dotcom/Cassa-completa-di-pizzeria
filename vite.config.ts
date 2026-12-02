import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function oklchToSrgbCss(
  lRaw: string,
  cRaw: string,
  hRaw: string,
  alphaRaw?: string
): string {
  const L = lRaw.endsWith('%') ? parseFloat(lRaw) / 100 : parseFloat(lRaw);
  const C = parseFloat(cRaw);
  const Hdeg = hRaw.toLowerCase() === 'none' ? 0 : parseFloat(hRaw);
  const hRad = (Hdeg * Math.PI) / 180;
  const a = C * Math.cos(hRad);
  const b = C * Math.sin(hRad);

  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const rLin = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const gLin = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bLin = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

  const toSrgb = (x: number): number => {
    const clamped = Math.max(0, Math.min(1, x));
    return clamped <= 0.0031308
      ? 12.92 * clamped
      : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  };

  const r = clampByte(toSrgb(rLin) * 255);
  const g = clampByte(toSrgb(gLin) * 255);
  const bl = clampByte(toSrgb(bLin) * 255);

  if (alphaRaw !== undefined && alphaRaw.trim() !== '') {
    const alphaNum = alphaRaw.trim().endsWith('%')
      ? parseFloat(alphaRaw) / 100
      : parseFloat(alphaRaw);
    const alpha = Math.max(0, Math.min(1, Number.isFinite(alphaNum) ? alphaNum : 1));
    return `rgba(${r}, ${g}, ${bl}, ${alpha})`;
  }
  return `rgb(${r}, ${g}, ${bl})`;
}

function parseColorToRgbTuple(raw: string | undefined): [number, number, number] | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const hexMatch = trimmed.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hexMatch) {
    let h = hexMatch[1];
    if (h.length === 3) {
      h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    }
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16),
    ];
  }
  const rgbMatch = trimmed.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i);
  if (rgbMatch) {
    return [+rgbMatch[1], +rgbMatch[2], +rgbMatch[3]];
  }
  return null;
}

function findMatchingBrace(css: string, openIndex: number): number {
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inComment = false;

  for (let i = openIndex; i < css.length; i++) {
    const ch = css[i];
    const next = css[i + 1];

    if (inComment) {
      if (ch === '*' && next === '/') {
        inComment = false;
        i++;
      }
      continue;
    }
    if (inSingle) {
      if (ch === '\\') {
        i++;
      } else if (ch === "'") {
        inSingle = false;
      }
      continue;
    }
    if (inDouble) {
      if (ch === '\\') {
        i++;
      } else if (ch === '"') {
        inDouble = false;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      inComment = true;
      i++;
    } else if (ch === "'") {
      inSingle = true;
    } else if (ch === '"') {
      inDouble = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function unwrapCompatAtRules(css: string): string {
  let out = '';
  let i = 0;

  while (i < css.length) {
    const ch = css[i];
    if (ch !== '@') {
      out += ch;
      i++;
      continue;
    }

    const rest = css.slice(i);
    const propertyMatch = rest.match(/^@property\s+[^{]+\{/);
    if (propertyMatch) {
      const openIdx = i + propertyMatch[0].length - 1;
      const closeIdx = findMatchingBrace(css, openIdx);
      if (closeIdx !== -1) {
        i = closeIdx + 1;
        continue;
      }
    }

    const layerEmptyMatch = rest.match(/^@layer\s+[^{;]+;/);
    if (layerEmptyMatch) {
      i += layerEmptyMatch[0].length;
      continue;
    }

    const layerBlockMatch = rest.match(/^@layer(?:\s+[^{]+)?\s*\{/);
    if (layerBlockMatch) {
      const openIdx = i + layerBlockMatch[0].length - 1;
      const closeIdx = findMatchingBrace(css, openIdx);
      if (closeIdx !== -1) {
        const inner = css.slice(openIdx + 1, closeIdx);
        out += unwrapCompatAtRules(inner);
        i = closeIdx + 1;
        continue;
      }
    }

    const supportsBlockMatch = rest.match(/^@supports\s*\([^)]*(?:color-mix|-webkit-hyphens)[^{]*\{/);
    if (supportsBlockMatch) {
      const openIdx = i + supportsBlockMatch[0].length - 1;
      const closeIdx = findMatchingBrace(css, openIdx);
      if (closeIdx !== -1) {
        const inner = css.slice(openIdx + 1, closeIdx);
        out += unwrapCompatAtRules(inner);
        i = closeIdx + 1;
        continue;
      }
    }

    // Check nested at-rules like @media { @layer ... }
    const genericAtBlock = rest.match(/^@[a-zA-Z-]+[^{;]*\{/);
    if (genericAtBlock) {
      const openIdx = i + genericAtBlock[0].length - 1;
      const closeIdx = findMatchingBrace(css, openIdx);
      if (closeIdx !== -1) {
        const prelude = css.slice(i, openIdx + 1);
        const inner = css.slice(openIdx + 1, closeIdx);
        out += prelude + unwrapCompatAtRules(inner) + '}';
        i = closeIdx + 1;
        continue;
      }
    }

    out += ch;
    i++;
  }

  return out;
}

function lowerCssForCustomMonitors(rawCss: string): string {
  // 1. Convert any remaining oklch(...) to sRGB rgb()/rgba()
  let css = rawCss.replace(
    /oklch\(\s*([^\s/)]+)\s+([^\s/)]+)\s+([^\s/)]+)(?:\s*\/\s*([^)]+))?\s*\)/gi,
    (_m, l, c, h, alpha) => oklchToSrgbCss(l, c, h, alpha)
  );

  // 2. Unwrap @layer, @property, and Tailwind v4 @supports guards
  css = unwrapCompatAtRules(css);

  // 3. Collect all --color-* variable definitions from the lowered CSS
  const colorVars = new Map<string, [number, number, number]>();
  const varRegex = /(--color-[a-z0-9-]+)\s*:\s*([^;}\n]+)/gi;
  let match: RegExpExecArray | null;
  while ((match = varRegex.exec(css)) !== null) {
    const tuple = parseColorToRgbTuple(match[2]);
    if (tuple) {
      colorVars.set(match[1], tuple);
    }
  }

  // 4. Resolve color-mix(in ..., var(--color-...) PCT%, transparent) and currentcolor
  css = css.replace(
    /color-mix\(\s*in\s+(?:oklab|oklch|srgb|lab)\s*,\s*(var\((--color-[a-z0-9-]+)\)|currentcolor)\s+(\d+(?:\.\d+)?)%\s*,\s*transparent\s*\)/gi,
    (full, colorExpr, varName, pctStr) => {
      const alpha = Math.max(0, Math.min(1, parseFloat(pctStr) / 100));
      if (String(colorExpr).toLowerCase() === 'currentcolor') {
        return `rgba(113, 113, 122, ${alpha})`;
      }
      const rgb = colorVars.get(varName);
      if (!rgb) return full;
      return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
    }
  );

  // 5. Provide overflow-x: hidden fallback before overflow-x: clip for Chrome < 90
  css = css.replace(/overflow-x:\s*clip/gi, 'overflow-x:hidden;overflow-x:clip');

  return css;
}

function legacyCompatCssPlugin(): Plugin {
  return {
    name: 'legacy-compat-css',
    enforce: 'post',
    transform(code, id) {
      if (!/\.css(?:\?.*)?$/i.test(id)) return null;
      return {
        code: lowerCssForCustomMonitors(code),
        map: null,
      };
    },
    generateBundle(_options, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type === 'asset' && chunk.fileName.endsWith('.css')) {
          const text =
            typeof chunk.source === 'string'
              ? chunk.source
              : Buffer.from(chunk.source).toString('utf8');
          chunk.source = lowerCssForCustomMonitors(text);
        }
      }
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      legacyCompatCssPlugin(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    build: {
      target: 'chrome80',
      cssTarget: 'chrome80',
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
