import html2canvas from "html2canvas";
import jsPDF from "jspdf";
import { downloadOrSharePdfBlob } from "../../../services/platform/nativeDocumentService";

const DESKTOP_CAPTURE_WIDTH = 1320;
const DESKTOP_VIEWPORT_WIDTH = 1440;
const MAX_CANVAS_PIXELS = 12_000_000;
const IMAGE_SETTLE_TIMEOUT_MS = 8_000;
const MIN_PAGE_FILL_RATIO = 0.55;

type ModernColorFunction = "oklch" | "oklab";

function stripCssComments(input: string): string | null {
  let output = "";
  let quote = "";
  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];
    if (quote) {
      output += character;
      if (character === "\\") {
        if (index + 1 < input.length) output += input[++index];
      } else if (character === quote) {
        quote = "";
      }
      continue;
    }
    if (character === "\"" || character === "'") {
      quote = character;
      output += character;
      continue;
    }
    if (character === "/" && input[index + 1] === "*") {
      const commentEnd = input.indexOf("*/", index + 2);
      if (commentEnd === -1) return null;
      // A comment between CSS tokens behaves as a separator. Preserve that
      // boundary so e.g. `50%/**/0.2` cannot merge into one numeric token.
      output += " ";
      index = commentEnd + 1;
      continue;
    }
    output += character;
  }
  return quote ? null : output;
}

function splitColorArguments(input: string): { values: string[]; alpha?: string } | null {
  const normalized = stripCssComments(input);
  if (normalized === null) return null;
  const slashIndex = normalized.indexOf("/");
  if (slashIndex !== -1 && normalized.indexOf("/", slashIndex + 1) !== -1) return null;
  const main = (slashIndex === -1 ? normalized : normalized.slice(0, slashIndex)).trim();
  const values = main.includes(",")
    ? main.split(",").map(part => part.trim())
    : main.split(/\s+/).filter(Boolean);
  let alpha = slashIndex === -1 ? undefined : normalized.slice(slashIndex + 1).trim();
  if (values.length === 4 && alpha === undefined) alpha = values.pop();
  if (values.length !== 3 || (alpha !== undefined && !alpha)) return null;
  return { values, alpha };
}

function parseNumericToken(token: string, kind: "lightness" | "axis" | "hue" | "alpha"): number | null {
  const value = token.trim().toLowerCase();
  // CSS Color 4 treats a missing alpha component as opaque when a concrete
  // color is serialized; missing lightness/chroma/hue components map to zero.
  if (value === "none") return kind === "alpha" ? 1 : 0;
  const match = value.match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%|deg|rad|grad|turn)?$/i);
  if (!match) return null;
  const number = Number(match[1]);
  if (!Number.isFinite(number)) return null;
  const unit = (match[2] || "").toLowerCase();
  if (kind === "alpha") return unit === "%" ? number / 100 : unit === "" ? number : null;
  if (kind === "lightness") return unit === "%" ? number / 100 : unit === "" ? number : null;
  if (kind === "axis") return unit === "%" ? number * 0.004 : unit === "" ? number : null;
  if (kind === "hue") {
    if (unit === "turn") return number * 2 * Math.PI;
    if (unit === "rad") return number;
    if (unit === "grad") return number * Math.PI / 200;
    if (unit === "" || unit === "deg") return number * Math.PI / 180;
  }
  return null;
}

function linearToSrgb(value: number): number {
  const channel = value <= 0.0031308
    ? 12.92 * value
    : 1.055 * Math.pow(Math.max(0, value), 1 / 2.4) - 0.055;
  return Math.min(1, Math.max(0, channel));
}

function formatAlpha(value: number): string {
  return String(Math.min(1, Math.max(0, value)));
}

function oklabToRgba(L: number, a: number, b: number, alpha: number): string {
  const l = L + 0.3963377774 * a + 0.2158037573 * b;
  const m = L - 0.1055613458 * a - 0.0638541728 * b;
  const s = L - 0.0894841775 * a - 1.2914855480 * b;
  const l3 = l * l * l;
  const m3 = m * m * m;
  const s3 = s * s * s;
  const red = linearToSrgb(4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3);
  const green = linearToSrgb(-1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3);
  const blue = linearToSrgb(-0.0041960863 * l3 - 0.7034186147 * m3 + 1.7076147010 * s3);
  return `rgba(${Math.round(red * 255)}, ${Math.round(green * 255)}, ${Math.round(blue * 255)}, ${formatAlpha(alpha)})`;
}

function convertModernColorFunction(name: ModernColorFunction, body: string): string | null {
  const parsed = splitColorArguments(body);
  if (!parsed) return null;
  const [first, second, third] = parsed.values;
  const L = parseNumericToken(first, "lightness");
  const alpha = parsed.alpha === undefined ? 1 : parseNumericToken(parsed.alpha, "alpha");
  if (L === null || alpha === null) return null;

  if (name === "oklab") {
    const a = parseNumericToken(second, "axis");
    const b = parseNumericToken(third, "axis");
    if (a === null || b === null) return null;
    return oklabToRgba(L, a, b, alpha);
  }

  const chroma = parseNumericToken(second, "axis");
  const hue = parseNumericToken(third, "hue");
  if (chroma === null || hue === null) return null;
  return oklabToRgba(L, chroma * Math.cos(hue), chroma * Math.sin(hue), alpha);
}

function findCssFunctionEnd(value: string, openIndex: number): number {
  let depth = 1;
  let quote = "";
  for (let index = openIndex + 1; index < value.length; index += 1) {
    const character = value[index];
    if (quote) {
      if (character === "\\") index += 1;
      else if (character === quote) quote = "";
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === "/" && value[index + 1] === "*") {
      const commentEnd = value.indexOf("*/", index + 2);
      if (commentEnd === -1) return -1;
      index = commentEnd + 1;
      continue;
    }
    if (character === "(") depth += 1;
    else if (character === ")" && --depth === 0) return index + 1;
  }
  return -1;
}

/**
 * Converts only actual CSS color-function tokens. Quoted content strings and
 * comments are copied verbatim so text that merely resembles a color function
 * is never rewritten. Nested CSS functions remain balanced during scanning.
 */
function convertModernCssColors(value: string): { value: string; unsupported: boolean } {
  let result = "";
  let cursor = 0;
  let index = 0;
  let quote = "";
  let unsupported = false;
  while (index < value.length) {
    const character = value[index];
    if (quote) {
      if (character === "\\") index += 2;
      else {
        if (character === quote) quote = "";
        index += 1;
      }
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      index += 1;
      continue;
    }
    if (character === "/" && value[index + 1] === "*") {
      const commentEnd = value.indexOf("*/", index + 2);
      if (commentEnd === -1) break;
      index = commentEnd + 2;
      continue;
    }
    const previousCharacter = index > 0 ? value[index - 1] : "";
    const hasIdentifierPrefix = /[\w-]/.test(previousCharacter);
    const match = hasIdentifierPrefix ? null : value.slice(index).match(/^(oklch|oklab)\s*\(/i);
    if (!match) {
      index += 1;
      continue;
    }
    const openIndex = index + match[0].lastIndexOf("(");
    const endIndex = findCssFunctionEnd(value, openIndex);
    if (endIndex === -1) {
      unsupported = true;
      index += match[0].length;
      continue;
    }
    const body = value.slice(openIndex + 1, endIndex - 1);
    const converted = convertModernColorFunction(match[1].toLowerCase() as ModernColorFunction, body);
    if (converted === null) {
      unsupported = true;
      index = endIndex;
      continue;
    }
    result += value.slice(cursor, index) + converted;
    cursor = endIndex;
    index = endIndex;
  }
  if (cursor === 0) return { value, unsupported };
  return { value: result + value.slice(cursor), unsupported };
}

function inlineModernComputedColors(source: HTMLElement, clone: HTMLElement): string {
  const sourceElements = [source, ...Array.from(source.querySelectorAll<HTMLElement>("*"))];
  const cloneElements = [clone, ...Array.from(clone.querySelectorAll<HTMLElement>("*"))];
  const count = Math.min(sourceElements.length, cloneElements.length);
  const pseudoRules: string[] = [];

  for (let index = 0; index < count; index += 1) {
    const originalStyle = window.getComputedStyle(sourceElements[index]);
    const target = cloneElements[index];
    for (let propertyIndex = 0; propertyIndex < originalStyle.length; propertyIndex += 1) {
      const property = originalStyle.item(propertyIndex);
      const value = originalStyle.getPropertyValue(property);
      if (/\bokl(?:ch|ab)\s*\(/i.test(value)) {
        const converted = convertModernCssColors(value);
        if (converted.unsupported) throw new Error(`Unable to safely convert a CSS Color 4 value in ${property}.`);
        if (converted.value !== value) target.style.setProperty(property, converted.value, originalStyle.getPropertyPriority(property));
      }
    }

    // Copy converted custom properties onto the clone so var() references
    // resolve to the same sRGB color during html2canvas parsing.
    for (let propertyIndex = 0; propertyIndex < originalStyle.length; propertyIndex += 1) {
      const property = originalStyle.item(propertyIndex);
      if (!property.startsWith("--")) continue;
      const value = originalStyle.getPropertyValue(property);
      if (/\bokl(?:ch|ab)\s*\(/i.test(value)) {
        const converted = convertModernCssColors(value);
        if (converted.unsupported) throw new Error(`Unable to safely convert a CSS Color 4 custom property (${property}).`);
        if (converted.value !== value) target.style.setProperty(property, converted.value);
      }
    }

    // Cross-origin stylesheets cannot be inspected through CSSOM. Their
    // pseudo-element computed styles are still readable, so override only
    // modern-color declarations on the corresponding cloned pseudo-element.
    for (const pseudo of ["::before", "::after"] as const) {
      let pseudoStyle: CSSStyleDeclaration;
      try {
        pseudoStyle = window.getComputedStyle(sourceElements[index], pseudo);
      } catch {
        continue;
      }
      const declarations: string[] = [];
      for (let propertyIndex = 0; propertyIndex < pseudoStyle.length; propertyIndex += 1) {
        const property = pseudoStyle.item(propertyIndex);
        const value = pseudoStyle.getPropertyValue(property);
        if (!/\bokl(?:ch|ab)\s*\(/i.test(value)) continue;
        const converted = convertModernCssColors(value);
        if (converted.unsupported) throw new Error(`Unable to safely convert a CSS Color 4 pseudo-element value in ${property}.`);
        if (converted.value !== value) declarations.push(`${property}:${converted.value} !important`);
      }
      if (declarations.length) {
        const marker = String(index);
        target.setAttribute("data-admission-pdf-pseudo", marker);
        pseudoRules.push(`[data-admission-pdf-pseudo="${marker}"]${pseudo}{${declarations.join(";")}}`);
      }
    }
  }
  return pseudoRules.join("\n");
}

function makeDesktopReportClone(source: HTMLElement): { host: HTMLDivElement; report: HTMLDivElement } {
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.position = "fixed";
  host.style.left = "0";
  host.style.top = "0";
  host.style.width = `${DESKTOP_CAPTURE_WIDTH}px`;
  host.style.minWidth = `${DESKTOP_CAPTURE_WIDTH}px`;
  host.style.maxWidth = "none";
  host.style.height = `${(DESKTOP_CAPTURE_WIDTH * 297) / 210}px`;
  host.style.overflow = "hidden";
  host.style.boxSizing = "border-box";
  host.style.pointerEvents = "none";
  host.style.zIndex = "-1";
  host.style.background = "#FFFFFF";
  host.style.color = "#07142D";

  const report = source.cloneNode(true) as HTMLDivElement;
  // Apply compatibility overrides while source and clone trees still have
  // identical node order. All overrides are confined to this detached clone.
  const pseudoCompatibilityCss = inlineModernComputedColors(source, report);
  report.classList.add("admission-report-pdf-desktop-root");
  report.style.display = "block";
  // The fixed-height host is a one-page clipping viewport. Moving this clone
  // through that viewport lets html2canvas render bounded A4 slices instead of
  // allocating one canvas for the complete (potentially enormous) report.
  report.style.position = "absolute";
  report.style.top = "0";
  report.style.left = "0";
  report.style.transform = "translate3d(0, 0, 0)";
  report.style.flex = "none";
  report.style.width = `${DESKTOP_CAPTURE_WIDTH}px`;
  report.style.minWidth = `${DESKTOP_CAPTURE_WIDTH}px`;
  report.style.maxWidth = "none";
  report.style.height = "auto";
  report.style.minHeight = "0";
  report.style.maxHeight = "none";
  report.style.overflow = "visible";
  report.style.boxSizing = "border-box";
  report.style.padding = "24px";
  report.style.background = "#FFFFFF";

  report.querySelectorAll<HTMLElement>("[role='dialog'], [aria-modal='true']").forEach(element => {
    const presentationLayer = element.closest<HTMLElement>("[role='presentation']");
    (presentationLayer ?? element).remove();
  });
  report.querySelectorAll<HTMLButtonElement>("button").forEach(button => {
    if (!button.getAttribute("aria-label")?.startsWith("View explanation for ")) {
      button.remove();
      return;
    }
    const replacement = document.createElement("div");
    Array.from(button.attributes).forEach(attribute => {
      if (attribute.name !== "type" && attribute.name !== "disabled") {
        replacement.setAttribute(attribute.name, attribute.value);
      }
    });
    replacement.style.cssText = button.style.cssText;
    button.childNodes.forEach(node => replacement.appendChild(node.cloneNode(true)));
    button.replaceWith(replacement);
  });
  // html2canvas can clip the upper edge of the six DNA score names when it
  // rasterizes the Tailwind `truncate` line box inside the converted button.
  // Normalize only those six title nodes in the temporary PDF clone. The live
  // ApplicantDNAReport UI and its responsive styles remain untouched.
  report.querySelectorAll<HTMLElement>('[aria-label^="View explanation for "] p.truncate').forEach(title => {
    title.style.overflow = "visible";
    title.style.textOverflow = "clip";
    title.style.whiteSpace = "normal";
    title.style.display = "block";
    title.style.height = "auto";
    title.style.minHeight = "1.4em";
    title.style.lineHeight = "1.4";
    title.style.paddingTop = "2px";
  });

  report.querySelectorAll<HTMLElement>(".admission-report-modal-content").forEach(element => {
    element.style.overflow = "visible";
    element.style.height = "auto";
    element.style.maxHeight = "none";
  });

  if (pseudoCompatibilityCss) {
    const compatibilityStyle = document.createElement("style");
    compatibilityStyle.setAttribute("data-admission-report-pdf-color-compat", "true");
    compatibilityStyle.textContent = pseudoCompatibilityCss;
    host.appendChild(compatibilityStyle);
  }
  // Keep report cards together when a page boundary can be moved safely.
  // html2canvas does not implement print pagination, so the exporter also
  // calculates explicit DOM boundaries before capturing each page.
  report.querySelectorAll<HTMLElement>([
    ".admission-report-section-card",
    ".admission-score-card",
    ".acw-report-item",
    ".acw-report-pillar",
    ".acw-report-graph-card",
    "[data-pdf-keep-together='true']",
  ].join(",")).forEach(element => {
    element.style.breakInside = "avoid";
    (element.style as CSSStyleDeclaration & { pageBreakInside?: string }).pageBreakInside = "avoid";
  });

  host.appendChild(report);
  document.body.appendChild(host);
  return { host, report };
}


/**
 * Creates an export-only clone at the source element's current rendered width.
 * This mode is intentionally opt-in: existing admission-report callers retain
 * the historical fixed desktop capture and A4 pagination behaviour.
 */
function makeSourceElementClone(source: HTMLElement): { host: HTMLDivElement; report: HTMLDivElement; width: number; viewportWidth: number; viewportHeight: number } {
  const rect = source.getBoundingClientRect();
  const width = Math.ceil(rect.width);
  if (!Number.isFinite(width) || width < 1) {
    throw new Error("The card is not visible at a measurable width. Please reopen the card and try downloading again.");
  }

  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.position = "fixed";
  host.style.left = "0";
  host.style.top = "0";
  host.style.width = `${width}px`;
  host.style.minWidth = `${width}px`;
  host.style.maxWidth = `${width}px`;
  host.style.height = "1px";
  host.style.overflow = "hidden";
  host.style.boxSizing = "border-box";
  host.style.pointerEvents = "none";
  host.style.zIndex = "-1";
  host.style.background = "#FFFFFF";

  const report = source.cloneNode(true) as HTMLDivElement;
  const pseudoCompatibilityCss = inlineModernComputedColors(source, report);
  report.classList.add("admission-report-pdf-source-root");
  report.style.display = "block";
  report.style.position = "absolute";
  report.style.top = "0";
  report.style.left = "0";
  report.style.transform = "none";
  report.style.flex = "none";
  report.style.width = `${width}px`;
  report.style.minWidth = `${width}px`;
  report.style.maxWidth = `${width}px`;
  report.style.height = "auto";
  report.style.minHeight = "0";
  report.style.maxHeight = "none";
  report.style.margin = "0";
  report.style.boxSizing = "border-box";
  report.style.overflow = "visible";
  // The source card may inherit typography from a portal-specific wrapper.
  // Preserve those root inherited values because the export clone is mounted
  // under document.body rather than under that live wrapper.
  const sourceComputedStyle = window.getComputedStyle(source);
  report.style.fontFamily = sourceComputedStyle.fontFamily;
  report.style.fontSize = sourceComputedStyle.fontSize;
  report.style.fontWeight = sourceComputedStyle.fontWeight;
  report.style.lineHeight = sourceComputedStyle.lineHeight;
  report.style.letterSpacing = sourceComputedStyle.letterSpacing;
  report.style.color = sourceComputedStyle.color;
  report.style.direction = sourceComputedStyle.direction;

  if (pseudoCompatibilityCss) {
    const compatibilityStyle = document.createElement("style");
    compatibilityStyle.setAttribute("data-admission-report-pdf-color-compat", "true");
    compatibilityStyle.textContent = pseudoCompatibilityCss;
    host.appendChild(compatibilityStyle);
  }

  host.appendChild(report);
  document.body.appendChild(host);
  return {
    host,
    report,
    width,
    viewportWidth: Math.max(1, Math.ceil(window.innerWidth || width)),
    viewportHeight: Math.max(1, Math.ceil(window.innerHeight || 1)),
  };
}

function waitForCurrentReportSections(root: HTMLElement, timeoutMs = 45_000): Promise<void> {
  const pendingLabels = [
    "Checking coupon status…",
    "Loading saved fee reports…",
    "Loading scholarship fee reports…",
  ];
  const isPending = () => {
    const text = root.innerText || "";
    return pendingLabels.some(label => text.includes(label)) ||
      root.querySelector('[data-report-pdf-pending="true"]') !== null;
  };
  if (!isPending()) return Promise.resolve();

  return new Promise((resolve, reject) => {
    let settled = false;
    let observer: MutationObserver;
    let checkInterval: number;
    let timeout: number;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      observer.disconnect();
      window.clearInterval(checkInterval);
      window.clearTimeout(timeout);
      if (error) reject(error);
      else resolve();
    };
    const check = () => { if (!isPending()) finish(); };
    observer = new MutationObserver(check);
    observer.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["data-report-pdf-pending"] });
    checkInterval = window.setInterval(check, 250);
    timeout = window.setTimeout(
      () => finish(new Error("The report is still loading. Please wait for the coupon and fee sections to finish, then try downloading again.")),
      timeoutMs,
    );
    check();
  });
}

function waitForOneImage(image: HTMLImageElement): Promise<void> {
  // A cloned lazy image may never begin loading while it sits outside the
  // visible viewport. Force eager loading on the clone only, then wait for a
  // bounded interval. A broken, blocked or offline image must not freeze PDF
  // export; html2canvas receives its own bounded image timeout as a fallback.
  image.loading = "eager";
  if (image.complete || (!image.currentSrc && !image.src)) return Promise.resolve();

  return new Promise(resolve => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      image.removeEventListener("load", finish);
      image.removeEventListener("error", finish);
      resolve();
    };
    const timeout = window.setTimeout(finish, IMAGE_SETTLE_TIMEOUT_MS);
    image.addEventListener("load", finish, { once: true });
    image.addEventListener("error", finish, { once: true });
    // Setting loading=eager normally starts the request. Re-check complete
    // after listeners are installed to close the load-between-check-and-listen
    // race.
    if (image.complete) finish();
  });
}

async function waitForImages(root: HTMLElement): Promise<void> {
  const images = Array.from(root.querySelectorAll<HTMLImageElement>("img"));
  await Promise.all(images.map(waitForOneImage));
}

type CaptureSlice = { sourceY: number; height: number };

function calculatePaginationAwareSlices(report: HTMLElement, reportHeight: number, pageHeight: number): CaptureSlice[] {
  const reportTop = report.getBoundingClientRect().top;
  const protectedElements = Array.from(report.querySelectorAll<HTMLElement>([
    // Explicit PDF classes used by the challenge and report components.
    ".admission-report-section-card",
    ".admission-score-card",
    ".acw-report-item",
    ".acw-report-pillar",
    ".acw-report-graph-card",
    ".acw-report-hero",
    ".scholarship-saved-report",
    ".scholarship-coupon-report",
    // ApplicantDNAReport uses semantic section/article elements and Tailwind
    // utility classes rather than admission-report-* classes. Its six score
    // buttons are converted to inert divs but retain their accessible labels.
    "article",
    "section[class*='rounded-']",
    "[aria-label^='View explanation for ']",
    "[data-pdf-keep-together='true']",
  ].join(","))).filter(element => {
    // The 15-section DNA group is itself a large section containing many
    // individual article cards. Protect the leaf cards, not that whole group,
    // otherwise every inner card boundary would be rejected as nested.
    if ((element.tagName === "SECTION" || element.tagName === "ARTICLE") && element.querySelector("article")) return false;
    return true;
  });
  const measuredRanges = protectedElements.map(element => {
    const rect = element.getBoundingClientRect();
    return { top: rect.top - reportTop, bottom: rect.bottom - reportTop };
  }).filter(range => Number.isFinite(range.top) && Number.isFinite(range.bottom) && range.bottom > range.top)
    .map(range => ({
      top: Math.max(0, Math.min(reportHeight, range.top)),
      bottom: Math.max(0, Math.min(reportHeight, range.bottom)),
    }))
    .filter(range => range.bottom > range.top)
    .sort((a, b) => a.top - b.top || b.bottom - a.bottom);

  // Treat intersecting protected elements as one keep-together group. Without
  // this normalization, moving a cut to the start of the later card can still
  // cut an earlier card whose bottom overlaps that start. This also handles
  // nested semantic blocks and multiple report cards that overlap in layout.
  const protectedRanges: Array<{ top: number; bottom: number }> = [];
  for (const range of measuredRanges) {
    const previous = protectedRanges[protectedRanges.length - 1];
    if (previous && range.top < previous.bottom) {
      previous.bottom = Math.max(previous.bottom, range.bottom);
    } else {
      protectedRanges.push({ ...range });
    }
  }

  // Candidate cuts are normalized keep-together group edges. A cut is
  // rejected if any protected group would cross it. If a group is taller than
  // one page, it is impossible to keep whole; it is split at the bounded page
  // limit rather than producing an infinite loop or an oversized canvas.
  const boundaries = Array.from(new Set([
    0,
    reportHeight,
    ...protectedRanges.flatMap(range => [range.top, range.bottom]),
  ].map(value => Math.max(0, Math.min(reportHeight, Math.round(value)))))).sort((a, b) => a - b);

  const slices: CaptureSlice[] = [];
  let sourceY = 0;
  while (sourceY < reportHeight) {
    const idealEnd = Math.min(reportHeight, sourceY + pageHeight);
    if (idealEnd >= reportHeight) {
      slices.push({ sourceY, height: reportHeight - sourceY });
      break;
    }

    const earliestPreferredEnd = sourceY + pageHeight * MIN_PAGE_FILL_RATIO;
    const safeCandidates = boundaries.filter(boundary =>
      boundary >= earliestPreferredEnd &&
      boundary <= idealEnd &&
      boundary > sourceY &&
      !protectedRanges.some(range => range.top < boundary - 1 && range.bottom > boundary + 1)
    );

    let end = safeCandidates.length ? safeCandidates[safeCandidates.length - 1] : idealEnd;
    if (!safeCandidates.length) {
      // Keep-together takes priority over the preferred page-fill ratio. Use
      // normalized overlap groups rather than individual element starts, so
      // moving the cut cannot split an earlier intersecting card. If the full
      // group fits on one page, begin it on the next page even when that makes
      // the current page shorter. Oversized groups retain the bounded split.
      const crossingGroup = protectedRanges.find(range =>
        range.top > sourceY && range.top < idealEnd && range.bottom > idealEnd
      );
      if (crossingGroup && crossingGroup.bottom - crossingGroup.top <= pageHeight) {
        end = Math.floor(crossingGroup.top);
      }
    }

    // Defensive progress guard for malformed/zero-height layout measurements.
    if (!(end > sourceY)) end = idealEnd;
    slices.push({ sourceY, height: end - sourceY });
    sourceY = end;
  }
  return slices;
}

function safeFilePart(value: string): string {
  return value.normalize("NFKC").replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 90) || "Applicant";
}

/**
 * Exports a report using the historical fixed desktop/A4 capture by default.
 * Callers may explicitly opt into source-element capture for compact cards that
 * must retain their currently rendered responsive dimensions. Modern CSS colors
 * are converted only on the temporary clone; live DOM and stylesheets are never
 * mutated, and cleanup removes only temporary export DOM.
 */
export type AdmissionReportPdfOptions = { captureMode?: "desktop-report" | "source-element" };

export async function downloadAdmissionReportPdf(
  source: HTMLElement,
  studentName: string,
  options: AdmissionReportPdfOptions = {},
): Promise<void> {
  await waitForCurrentReportSections(source);
  if (document.fonts?.ready) await document.fonts.ready;

  let host: HTMLDivElement | null = null;
  let report: HTMLDivElement | null = null;
  let canvas: HTMLCanvasElement | null = null;
  try {
    const sourceElementMode = options.captureMode === "source-element";
    const sourceClone = sourceElementMode ? makeSourceElementClone(source) : null;
    const clone = sourceClone ?? makeDesktopReportClone(source);
    host = clone.host;
    report = clone.report;
    await waitForImages(report);

    const width = sourceClone?.width ?? DESKTOP_CAPTURE_WIDTH;
    const reportHeight = Math.max(1, Math.ceil(report.scrollHeight));
    // Source-element mode preserves the currently rendered card aspect ratio
    // and fits the complete card on one page. The default report mode remains
    // the historical A4 multi-page export for all existing callers.
    const sourceAspectRatio = width / reportHeight;
    const pageWidth = sourceElementMode ? Math.min(210, 297 * sourceAspectRatio) : 210;
    const pageHeight = sourceElementMode ? pageWidth / sourceAspectRatio : 297;
    const pageCaptureHeight = sourceElementMode ? reportHeight : (width * pageHeight) / pageWidth;
    const slices = sourceElementMode
      ? [{ sourceY: 0, height: reportHeight }]
      : calculatePaginationAwareSlices(report, reportHeight, pageCaptureHeight);
    const preferredScale = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    const pdf = sourceElementMode
      ? new jsPDF({ orientation: pageWidth >= pageHeight ? "landscape" : "portrait", unit: "mm", format: [pageWidth, pageHeight], compress: true })
      : new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
    let pageIndex = 0;

    for (const slice of slices) {
      const { sourceY, height: sliceHeight } = slice;
      host.style.height = `${sliceHeight}px`;
      report.style.transform = `translate3d(0, -${sourceY}px, 0)`;
      const areaLimitedScale = Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, width * sliceHeight));
      const scale = Math.min(preferredScale, areaLimitedScale);

      canvas = await html2canvas(host, {
        backgroundColor: "#FFFFFF",
        scale,
        useCORS: true,
        logging: false,
        width,
        height: sliceHeight,
        windowWidth: sourceClone?.viewportWidth ?? DESKTOP_VIEWPORT_WIDTH,
        windowHeight: sourceClone?.viewportHeight ?? Math.max(900, Math.ceil(sliceHeight)),
        scrollX: 0,
        scrollY: 0,
        imageTimeout: IMAGE_SETTLE_TIMEOUT_MS,
      });
      if (!canvas.width || !canvas.height) throw new Error("The report could not be rendered into a PDF page.");

      const jpegBlob = await new Promise<Blob>((resolve, reject) => {
        canvas!.toBlob(blob => blob ? resolve(blob) : reject(new Error("Unable to encode a PDF page.")), "image/jpeg", 0.94);
      });
      const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
      if (pageIndex > 0) pdf.addPage("a4", "portrait");
      const renderedHeight = sourceElementMode ? pageHeight : Math.min(pageHeight, (canvas.height * pageWidth) / canvas.width);
      pdf.addImage(jpegBytes, "JPEG", 0, 0, pageWidth, renderedHeight, undefined, "FAST");

      // Release each page canvas before allocating the next one. The report
      // clone remains mounted and is shifted to the next vertical slice.
      canvas.width = 1;
      canvas.height = 1;
      canvas = null;
      pageIndex += 1;
    }

    const blob = pdf.output("blob");
    await downloadOrSharePdfBlob(blob, `${safeFilePart(studentName)}-Talent-Passport-Report.pdf`, `Talent Passport Report — ${studentName}`);
  } finally {
    if (canvas) {
      canvas.width = 1;
      canvas.height = 1;
    }
    // Only the temporary clone and its scoped pseudo-element override sheet
    // are removed. The original report DOM and application stylesheets were
    // never mutated, so cleanup is exact on success and on every failure.
    host?.remove();
  }
}
