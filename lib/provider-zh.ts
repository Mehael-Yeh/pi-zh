import { readFileSync } from "node:fs";

// pi-provider 0.5.x uses its own row, input, checkbox and test controls.
// Only decorate display strings; labels are also used as return values by loopSelect.
const entries: Record<string, string> = JSON.parse(readFileSync(new URL("../dict/provider.json", import.meta.url), "utf8"));
const templates = Object.keys(entries).filter(key => key.includes("@"))
  .sort((a, b) => b.length - a.length).map(key => {
    const parts = key.split("@").map(s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    return { re: new RegExp("^" + parts.join("(.+?)") + "$"), zh: entries[key] };
  });

function lookup(body: string, nested = false): string | undefined {
  if (Object.hasOwn(entries, body)) return entries[body];
  if (body.length > 1200) return;
  for (const { re, zh } of templates) {
    const match = re.exec(body);
    if (!match) continue;
    let i = 0;
    return zh.replace(/@/g, () => {
      const value = match[++i];
      if (!nested && /skipped|queued|press c|Compat row/.test(re.source)) {
        return value.replace(/^(− )?(.+)$/, (_, sign, label) => (sign ?? "") + (lookup(label, true) ?? label));
      }
      return value;
    });
  }
}

export function providerText(text: string): string {
  return text.split("\n").map(line => {
    const body = line.trim();
    if (!body || body.includes("\x1b") || /[\u3400-\u9fff].* · /.test(body)) return line;
    const prefix = body.match(/^(?:✗ |— |· |↳ |⚠ )/)?.[0] ?? "";
    const main = body.slice(prefix.length);
    let zh = lookup(body);
    if (!zh && prefix) {
      const translated = lookup(main);
      if (translated) zh = prefix + translated;
    }
    if (!zh && main.includes(" · ")) {
      const parts = main.split(" · ").map(piece => lookup(piece) ?? piece);
      if (parts.join(" · ") !== main) zh = prefix + parts.join(" · ");
    }
    if (!zh || zh === body) return line;
    const indent = line.slice(0, line.length - line.trimStart().length);
    // Shortcut bars have to fit on one line. Keep the key itself intact.
    if (indent === " " && /^[a-z/ ()0-9]+$/i.test(body)) return indent + zh;
    return indent + zh + " · " + body;
  }).join("\n");
}

const original = Symbol.for("pi.uiZh.providerOriginal");
const providerCall = () => /[\\/]pi-provider[\\/](?:lib[\\/]|flows[\\/]|index\.)/.test(new Error().stack ?? "");
// A cached Pi theme can survive /reload while the extension module is re-evaluated.
const stateKey = Symbol.for("pi.uiZh.providerPaint");
const paint = (globalThis as any)[stateKey] ??= { active: false, ids: undefined, checkbox: false };
export function renderingProvider() { return paint.active; }

export function providerPaintText(text: string, color?: string) {
  if (text === text.trimStart() && (paint.ids?.has(text.trimEnd()) ||
      (paint.checkbox && color === "accent"))) return text;
  return providerText(text);
}

// Scope theme hooks to synchronous painting. Never keep translation enabled across an await.
function scoped(fn: Function, ids?: Set<string>, checkbox = false) {
  return function (this: unknown, ...args: any[]) {
    const previous = { ...paint };
    Object.assign(paint, { active: true, ids, checkbox });
    try { return fn.apply(this, args); } finally { Object.assign(paint, previous); }
  };
}

export function installProviderZh(ui: any) {
  if (typeof ui?.custom !== "function") return;
  const base = ui[original] ??= { custom: ui.custom, notify: ui.notify };
  ui.custom = function (factory: Function, ...args: any[]) {
    if (!providerCall()) return base.custom.call(this, factory, ...args);
    return base.custom.call(this, (...params: any[]) => {
      const view = scoped(factory)(...params);
      // Loader timers repaint after the synchronous factory scope has ended.
      if (typeof view?.loader?.message === "string" && typeof view.loader.setMessage === "function") {
        view.loader.setMessage(providerText(view.loader.message));
      }
      // The JSON editor builds its title once. Don't translate its user-editable contents.
      if (view && !view.editor) {
        const ids = new Set<string>();
        const options = view.options;
        if (Array.isArray(options?.entries)) {
          for (const row of options.entries) {
            if (row.label && (row.id === row.label || row.id?.startsWith("provider:"))) ids.add(row.label);
            if (row.id === "id" && row.value) ids.add(row.value);
            if (row.id === "baseUrl" && options.title !== "Review new provider" && !options.title.startsWith("Route ")) ids.add(options.title);
          }
        }
        const checkbox = view.capturesViewportInput && !view.children;
        for (const name of ["render", "handleInput", "refresh", "invalidate"]) {
          if (typeof view[name] === "function") view[name] = scoped(view[name], ids, checkbox);
        }
        // RowMenu creates and caches its first rows in the constructor.
        if (ids.size && typeof view.buildList === "function") view.invalidate();
      }
      return view;
    }, ...args);
  };
  if (typeof base.notify === "function") ui.notify = function (message: string, ...args: any[]) {
    return base.notify.call(this, typeof message === "string" && providerCall() ? providerText(message) : message, ...args);
  };
}
