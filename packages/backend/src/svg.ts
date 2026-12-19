/**
 * LLM が描いた SVG を、お客様のブラウザに配信しても安全な形に作り直す。
 * 許可リスト方式: 許可した要素・属性だけで SVG を組み立て直し、テキストや外部参照は捨てる。
 */

const ELEMENTS = new Map(
  [
    "svg", "g", "path", "circle", "ellipse", "rect", "line", "polyline", "polygon",
    "defs", "linearGradient", "radialGradient", "stop", "clipPath",
  ].map((n) => [n.toLowerCase(), n]),
);

const ATTRS = new Map(
  [
    "viewBox", "d", "cx", "cy", "r", "rx", "ry", "x", "y", "x1", "y1", "x2", "y2", "fx", "fy",
    "width", "height", "points", "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin",
    "stroke-dasharray", "stroke-miterlimit", "opacity", "fill-opacity", "stroke-opacity", "fill-rule",
    "clip-rule", "transform", "id", "offset", "stop-color", "stop-opacity", "gradientUnits",
    "gradientTransform", "clip-path",
  ].map((n) => [n.toLowerCase(), n]),
);

const BAD_VALUE = /javascript:|data:|expression\(|@import|url\(\s*(?!#)/i;

function escapeAttr(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function sanitizeSvg(input: string): string {
  const start = input.search(/<svg[\s>]/i);
  if (start < 0) throw new Error("SVGが生成されませんでした");
  const src = input.slice(start).replace(/<!--[\s\S]*?-->/g, "");

  const out: string[] = [];
  const stack: string[] = [];
  let sawRoot = false;
  const tagRe = /<(\/?)([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;

  for (const m of src.matchAll(tagRe)) {
    const closing = m[1] === "/";
    const name = ELEMENTS.get(m[2]!.toLowerCase());
    if (!name) continue; // 許可外の要素（script, image, text など）は丸ごと無視
    if (closing) {
      if (stack[stack.length - 1] === name) {
        stack.pop();
        out.push(`</${name}>`);
        if (name === "svg") break;
      }
      continue;
    }
    if (name === "svg" && sawRoot) continue;
    if (name !== "svg" && !sawRoot) continue;

    const attrs: string[] = [];
    for (const a of m[3]!.matchAll(/([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
      const attr = ATTRS.get(a[1]!.toLowerCase());
      const value = (a[2] ?? a[3] ?? "").trim();
      if (!attr || BAD_VALUE.test(value)) continue;
      if (name === "svg" && (attr === "width" || attr === "height")) continue;
      attrs.push(`${attr}="${escapeAttr(value)}"`);
    }
    if (name === "svg") {
      sawRoot = true;
      if (!attrs.some((x) => x.startsWith("viewBox="))) attrs.push('viewBox="0 0 400 400"');
      attrs.unshift('xmlns="http://www.w3.org/2000/svg"');
    }
    const selfClosing = /\/\s*$/.test(m[3]!);
    out.push(`<${name}${attrs.length ? " " + attrs.join(" ") : ""}${selfClosing ? "/" : ""}>`);
    if (!selfClosing) stack.push(name);
  }

  if (!sawRoot) throw new Error("SVGが生成されませんでした");
  while (stack.length) out.push(`</${stack.pop()}>`);
  const svg = out.join("");
  if (svg.length < 200 || !/<(path|circle|ellipse|rect|polygon|polyline|line)[\s/>]/.test(svg)) {
    throw new Error("イラストを描けませんでした。もう一度お試しください");
  }
  return svg;
}
