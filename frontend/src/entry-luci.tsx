import { StrictMode, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import globalsCss from './styles/globals.css?inline';
import { NetdashApp } from './components/NetdashApp';
import {
  detectHostDarkMode,
  injectShadowStyles,
  observeHostDarkMode
} from './lib/shadow-dom';
import type { NetdashApi } from './types/api';

function ShadowAppHost({ api, shadowRoot }: { api: NetdashApi; shadowRoot: ShadowRoot }) {
  const [isDark, setIsDark] = useState<boolean>(() => detectHostDarkMode());

  useEffect(() => {
    const syncHostAttr = (dark: boolean) => {
      setIsDark(dark);
      const hostEl = shadowRoot.host as HTMLElement | undefined;
      if (hostEl) {
        hostEl.classList.toggle('dark', dark);
        hostEl.dataset.dark = dark ? 'true' : 'false';
      }
    };
    return observeHostDarkMode(syncHostAttr);
  }, [shadowRoot]);

  return <NetdashApp api={api} isDark={isDark} />;
}

export interface MountedNetdashHandle {
  destroy: () => void;
}

export function mount(rootEl: HTMLElement, api: NetdashApi): MountedNetdashHandle {
  rootEl.textContent = '';

  const shadowHost = document.createElement('div');
  shadowHost.id = 'netdash-shadow-host';
  shadowHost.style.display = 'block';
  shadowHost.style.width = '100%';
  rootEl.appendChild(shadowHost);

  const shadowRoot = shadowHost.attachShadow({ mode: 'open' });
  injectShadowStyles(shadowRoot, globalsCss);

  const appContainer = document.createElement('div');
  shadowRoot.appendChild(appContainer);

  let reactRoot: Root | null = createRoot(appContainer);
  let destroyed = false;

  reactRoot.render(
    <StrictMode>
      <ShadowAppHost api={api} shadowRoot={shadowRoot} />
    </StrictMode>
  );

  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    if (reactRoot) {
      reactRoot.unmount();
      reactRoot = null;
    }
    shadowHost.remove();
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', destroy, { once: true });
  }

  return { destroy };
}

export default { mount };
