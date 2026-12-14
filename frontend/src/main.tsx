import { mount } from './entry-luci';
import { createMockApi } from './lib/mock-api';

const rootEl = document.getElementById('netdash-root');
if (rootEl) {
  mount(rootEl, createMockApi());
}
