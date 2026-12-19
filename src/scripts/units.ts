import {
  convertUnit,
  findUnit,
  formatUnitValue,
  parseUnitInput,
  unitCategories,
  unitCategoryOrder,
  type UnitCategoryId
} from '../lib/units';

/**
 * All eight unit families live on one page, so this script wires every panel and
 * then simply toggles which one is visible. Each panel keeps its own state, so
 * switching away and back does not lose what was typed.
 */

const root = document.querySelector<HTMLElement>('[data-units]');

if (root) {
  const tabs = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-units-tab]'));
  const panels = Array.from(root.querySelectorAll<HTMLElement>('[data-units-panel]'));
  const known = new Set<string>(unitCategoryOrder);

  /**
   * Recomputes every other unit from the edited one. The edited input keeps the
   * user's own text so typing is never reformatted under the cursor.
   */
  const wirePanel = (panel: HTMLElement) => {
    const id = panel.dataset.unitsPanel as UnitCategoryId | undefined;
    const category = id ? unitCategories[id] : undefined;
    if (!category) return;

    const inputs = Array.from(panel.querySelectorAll<HTMLInputElement>('[data-unit]'));

    const convertFrom = (sourceId: string, raw: string) => {
      const source = findUnit(category, sourceId);
      if (!source) return;
      const value = parseUnitInput(raw);
      for (const input of inputs) {
        const targetId = input.dataset.unit;
        if (!targetId || targetId === sourceId) continue;
        const target = findUnit(category, targetId);
        if (!target) continue;
        input.value = value === null ? '' : formatUnitValue(convertUnit(value, source, target));
      }
    };

    for (const input of inputs) {
      input.addEventListener('input', () => {
        const unitId = input.dataset.unit;
        if (unitId) convertFrom(unitId, input.value);
      });
    }

    panel.querySelector<HTMLButtonElement>('[data-units-clear]')?.addEventListener('click', () => {
      for (const input of inputs) input.value = '';
      inputs[0]?.focus();
    });

    // Seed the first unit with 1 so a panel shows a result the moment it is
    // switched to, instead of looking broken until something is typed.
    const firstInput = inputs[0];
    const firstId = firstInput?.dataset.unit;
    if (firstInput && firstId) {
      firstInput.value = '1';
      convertFrom(firstId, '1');
    }
  };

  for (const panel of panels) wirePanel(panel);

  const activate = (id: string, options: { focusTab?: boolean; syncHash?: boolean } = {}) => {
    if (!known.has(id)) return;
    root.dataset.category = id;

    for (const tab of tabs) {
      const on = tab.dataset.unitsTab === id;
      tab.classList.toggle('is-active', on);
      tab.setAttribute('aria-selected', String(on));
      // A tablist exposes a single tab stop; arrows move between the rest.
      tab.tabIndex = on ? 0 : -1;
      if (on && options.focusTab) tab.focus();
    }

    for (const panel of panels) panel.hidden = panel.dataset.unitsPanel !== id;
    if (options.syncHash) history.replaceState(null, '', `#${id}`);
  };

  for (const tab of tabs) {
    tab.addEventListener('click', () => activate(tab.dataset.unitsTab ?? '', { syncHash: true }));
  }

  root.querySelector('.units-tabs')?.addEventListener('keydown', (event) => {
    const key = (event as KeyboardEvent).key;
    if (key !== 'ArrowRight' && key !== 'ArrowLeft') return;
    // Arrow keys move relative to the focused tab per the tablist pattern; the
    // active one is only a fallback, since focus and activation can differ.
    const focused = tabs.findIndex((tab) => tab === document.activeElement);
    const current = focused !== -1 ? focused : tabs.findIndex((tab) => tab.dataset.unitsTab === root.dataset.category);
    if (current === -1) return;
    event.preventDefault();
    const step = key === 'ArrowRight' ? 1 : tabs.length - 1;
    const next = tabs[(current + step) % tabs.length];
    activate(next.dataset.unitsTab ?? '', { focusTab: true, syncHash: true });
  });

  // A hash makes a category linkable and keeps back/forward meaningful now that
  // switching is no longer a navigation.
  const fromHash = location.hash.replace('#', '');
  activate(known.has(fromHash) ? fromHash : root.dataset.category ?? unitCategoryOrder[0], {});

  window.addEventListener('hashchange', () => {
    const id = location.hash.replace('#', '');
    if (known.has(id)) activate(id, {});
  });
}
