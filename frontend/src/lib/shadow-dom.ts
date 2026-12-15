const HOST_PROPERTY_STYLE_ID = 'netdash-tw-properties';

/**
 * Tailwind CSS v4 relies on `@property` at-rules for custom-property initial values
 * (shadows, rings, gradients, transforms). Browsers ignore `@property` inside a ShadowRoot,
 * so we extract those blocks and inject them once into the host document `<head>`, where
 * custom property registrations inherit cleanly across the shadow boundary.
 */
export function extractAtPropertyRules(cssText: string): { propertiesCss: string; shadowCss: string } {
  const propBlocks: string[] = [];
  let out = '';
  let i = 0;
  const len = cssText.length;

  while (i < len) {
    const idx = cssText.indexOf('@property', i);
    if (idx < 0) {
      out += cssText.slice(i);
      break;
    }
    out += cssText.slice(i, idx);
    const braceStart = cssText.indexOf('{', idx);
    if (braceStart < 0) {
      out += cssText.slice(idx);
      break;
    }
    let depth = 1;
    let j = braceStart + 1;
    while (j < len && depth > 0) {
      const ch = cssText[j];
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      j++;
    }
    propBlocks.push(cssText.slice(idx, j));
    i = j;
  }

  return {
    propertiesCss: propBlocks.join('\n'),
    shadowCss: out
  };
}

export function injectShadowStyles(shadowRoot: ShadowRoot, rawCss: string): void {
  const { propertiesCss, shadowCss } = extractAtPropertyRules(rawCss);

  if (propertiesCss && typeof document !== 'undefined' && document.head) {
    let hostStyle = document.getElementById(HOST_PROPERTY_STYLE_ID) as HTMLStyleElement | null;
    if (!hostStyle) {
      hostStyle = document.createElement('style');
      hostStyle.id = HOST_PROPERTY_STYLE_ID;
      document.head.appendChild(hostStyle);
    }
    if (hostStyle.textContent !== propertiesCss) {
      hostStyle.textContent = propertiesCss;
    }
  }

  // Also rewrite any `:root` selectors inside the shadow stylesheet to `:host` so
  // Tailwind CSS v4 theme variables and custom tokens bind properly inside Shadow DOM.
  const adaptedCss = shadowCss.replace(/:root\b/g, ':host');

  const canUseAdopted =
    typeof CSSStyleSheet !== 'undefined' &&
    typeof CSSStyleSheet.prototype.replaceSync === 'function' &&
    'adoptedStyleSheets' in shadowRoot;

  if (canUseAdopted) {
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(adaptedCss);
      shadowRoot.adoptedStyleSheets = [sheet];
      return;
    } catch {
      // Fallback to inline <style> tag below
    }
  }

  const styleEl = document.createElement('style');
  styleEl.textContent = adaptedCss;
  shadowRoot.appendChild(styleEl);
}

export function detectHostDarkMode(): boolean {
  if (typeof document === 'undefined') return false;
  const html = document.documentElement;
  const dm = html.getAttribute('data-darkmode');
  if (dm === 'true') return true;
  if (dm === 'false') return false;
  if (document.body?.classList.contains('dark') || html.classList.contains('dark')) {
    return true;
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  return false;
}

export function observeHostDarkMode(onChange: (isDark: boolean) => void): () => void {
  let current = detectHostDarkMode();
  onChange(current);

  const notify = () => {
    const next = detectHostDarkMode();
    if (next !== current) {
      current = next;
      onChange(next);
    }
  };

  const observers: MutationObserver[] = [];
  if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
    const htmlObs = new MutationObserver(notify);
    htmlObs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-darkmode', 'class']
    });
    observers.push(htmlObs);

    if (document.body) {
      const bodyObs = new MutationObserver(notify);
      bodyObs.observe(document.body, {
        attributes: true,
        attributeFilter: ['class', 'data-darkmode']
      });
      observers.push(bodyObs);
    }
  }

  let mq: MediaQueryList | null = null;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', notify);
    }
  }

  return () => {
    observers.forEach((o) => o.disconnect());
    if (mq && typeof mq.removeEventListener === 'function') {
      mq.removeEventListener('change', notify);
    }
  };
}

/**
 * Detects the bottom offset (in px) of any visible top-pinned host chrome
 * (such as OpenWrt LuCI Bootstrap's fixed dark navbar) so NetDash's sticky
 * header docks flush beneath it without overlapping or leaving a gap.
 */
export function detectHostTopOffset(shadowHost?: HTMLElement | null): number {
  if (typeof document === 'undefined' || typeof window === 'undefined') return 0;

  const vw = window.innerWidth || document.documentElement.clientWidth || 0;
  const minBarWidth = Math.max(240, vw * 0.5);
  const candidates = document.querySelectorAll<HTMLElement>(
    'body > header, body > nav, header, .navbar, .topbar, [role="banner"]'
  );

  let maxBottom = 0;
  candidates.forEach((el) => {
    if (shadowHost && (shadowHost === el || shadowHost.contains(el) || el.contains(shadowHost))) {
      return;
    }
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return;
    if (Number.parseFloat(style.opacity || '1') <= 0) return;
    if (style.position !== 'fixed' && style.position !== 'sticky') return;

    const rect = el.getBoundingClientRect();
    if (rect.height < 20 || rect.height > 140) return;
    if (rect.top > 6 || rect.bottom <= 0) return;
    if (vw > 0 && rect.width < minBarWidth) return;

    maxBottom = Math.max(maxBottom, Math.ceil(rect.bottom));
  });

  return Math.max(0, Math.min(140, maxBottom));
}

export function observeHostTopOffset(
  shadowHost: HTMLElement | null,
  onChange: (offsetPx: number) => void
): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    onChange(0);
    return () => {};
  }

  let current = detectHostTopOffset(shadowHost);
  onChange(current);

  const measure = () => {
    const next = detectHostTopOffset(shadowHost);
    if (next !== current) {
      current = next;
      onChange(next);
    }
  };

  window.addEventListener('resize', measure, { passive: true });
  const rafId = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(measure) : 0;

  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(measure);
    document
      .querySelectorAll<HTMLElement>('body > header, header, .navbar, .topbar, [role="banner"]')
      .forEach((el) => {
        if (!shadowHost || (!shadowHost.contains(el) && !el.contains(shadowHost))) {
          resizeObserver?.observe(el);
        }
      });
  }

  return () => {
    window.removeEventListener('resize', measure);
    if (rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
    }
    resizeObserver?.disconnect();
  };
}
