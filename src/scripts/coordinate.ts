import {
  DEFAULT_POINT,
  allSystems,
  coordSystems,
  distanceMeters,
  formatCoord,
  isValidLngLat,
  outOfChina,
  parseCoordInput,
  samplePoints,
  type CoordSystem,
  type LngLat
} from '../lib/coordinate';

/**
 * Map coordinate conversion workspace.
 *
 * Pure arithmetic, so everything recomputes on each edit. The distance to the
 * primary coordinate is shown on each card because the offset between systems is
 * the whole point of this tool — seeing "554 m" explains why a pin lands in the
 * wrong place far better than three columns of numbers do.
 */

const root = document.querySelector<HTMLElement>('[data-coordinate]');

if (root) {
  const zh = root.dataset.locale === 'zh';
  const text = (en: string, cn: string) => (zh ? cn : en);

  const fromSelect = root.querySelector<HTMLSelectElement>('[data-coord-from]');
  const paste = root.querySelector<HTMLInputElement>('[data-coord-paste]');
  const lngInput = root.querySelector<HTMLInputElement>('[data-coord-lng]');
  const latInput = root.querySelector<HTMLInputElement>('[data-coord-lat]');
  const errorBox = root.querySelector<HTMLElement>('[data-coord-error]');
  const note = root.querySelector<HTMLElement>('[data-coord-note]');
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-coord-sample]'));

  const outputs = new Map<CoordSystem, { lng: HTMLElement | null; lat: HTMLElement | null; shift: HTMLElement | null }>();
  for (const system of coordSystems) {
    outputs.set(system.id, {
      lng: root.querySelector<HTMLElement>(`[data-coord-out-lng="${system.id}"]`),
      lat: root.querySelector<HTMLElement>(`[data-coord-out-lat="${system.id}"]`),
      shift: root.querySelector<HTMLElement>(`[data-coord-shift="${system.id}"]`)
    });
  }

  const setError = (message: string) => {
    if (!errorBox) return;
    errorBox.textContent = message;
    errorBox.hidden = message === '';
  };

  const distanceLabel = (meters: number): string => {
    if (meters < 1) return text('same place', '同一位置');
    if (meters < 1000) return text(`${meters.toFixed(0)} m away`, `相差 ${meters.toFixed(0)} 米`);
    return text(`${(meters / 1000).toFixed(2)} km away`, `相差 ${(meters / 1000).toFixed(2)} 公里`);
  };

  const render = () => {
    const from = (fromSelect?.value as CoordSystem) ?? 'wgs84';
    const point: LngLat = { lng: Number(lngInput?.value ?? 0), lat: Number(latInput?.value ?? 0) };

    if (!isValidLngLat(point)) {
      setError(text('Enter a longitude between -180 and 180 and a latitude between -90 and 90.', '经度需在 -180 到 180 之间，纬度需在 -90 到 90 之间。'));
      for (const { lng, lat, shift } of outputs.values()) {
        if (lng) lng.textContent = '—';
        if (lat) lat.textContent = '—';
        if (shift) shift.textContent = '';
      }
      if (note) note.textContent = '';
      return;
    }

    setError('');
    const systems = allSystems(point, from);

    for (const system of coordSystems) {
      const value = systems[system.id];
      const target = outputs.get(system.id);
      if (!target) continue;
      if (target.lng) target.lng.textContent = formatCoord(value.lng);
      if (target.lat) target.lat.textContent = formatCoord(value.lat);
      if (target.shift) {
        // The card for the input system is the reference, so it shows no offset.
        target.shift.textContent =
          system.id === from ? text('input', '输入值') : distanceLabel(distanceMeters(point, value));
      }
    }

    const shifted = outOfChina(point.lng, point.lat);
    if (note) {
      note.textContent = shifted
        ? text(
            'This point is outside the rough China bounding box, so GCJ-02 is left identical to WGS84. BD-09 still applies its own formula.',
            '该点不在中国境内的粗略范围内，因此 GCJ-02 与 WGS84 相同；BD-09 仍按自身公式换算。'
          )
        : text(
            `The GCJ-02 offset here is ${distanceMeters(point, systems.gcj02).toFixed(0)} m, and BD-09 sits ${distanceMeters(point, systems.bd09).toFixed(0)} m from WGS84.`,
            `此处的 GCJ-02 偏移为 ${distanceMeters(point, systems.gcj02).toFixed(0)} 米，BD-09 距 WGS84 约 ${distanceMeters(point, systems.bd09).toFixed(0)} 米。`
          );
    }
  };

  const applyPoint = (point: LngLat) => {
    if (lngInput) lngInput.value = String(point.lng);
    if (latInput) latInput.value = String(point.lat);
    render();
  };

  // Pasting "39.9 116.39" is common; parseCoordInput swaps it when the ranges make
  // the intended order unambiguous, and tells us when it did.
  paste?.addEventListener('input', () => {
    if (!paste.value.trim()) return;
    const parsed = parseCoordInput(paste.value);
    if (!parsed) {
      setError(text('Could not read two numbers from that.', '没能从这段内容里读出两个数字。'));
      return;
    }
    applyPoint(parsed.point);
    if (parsed.swapped) {
      setError(text('Detected latitude first and swapped them.', '检测到纬度在前，已自动调换顺序。'));
    }
  });

  for (const button of buttons) {
    button.addEventListener('click', () => {
      const sample = samplePoints.find((entry) => entry.id === button.dataset.coordSample);
      if (!sample) return;
      if (fromSelect) fromSelect.value = 'wgs84';
      if (paste) paste.value = '';
      applyPoint(sample.point);
    });
  }

  for (const control of [fromSelect, lngInput, latInput]) {
    control?.addEventListener('input', render);
    control?.addEventListener('change', render);
  }

  root.addEventListener('click', async (event) => {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[data-coord-copy]');
    if (!button) return;
    const id = button.dataset.coordCopy as CoordSystem | undefined;
    if (!id) return;
    const from = (fromSelect?.value as CoordSystem) ?? 'wgs84';
    const point: LngLat = { lng: Number(lngInput?.value ?? 0), lat: Number(latInput?.value ?? 0) };
    if (!isValidLngLat(point)) return;
    const value = allSystems(point, from)[id];
    const original = button.textContent;
    try {
      await navigator.clipboard.writeText(`${formatCoord(value.lng)},${formatCoord(value.lat)}`);
      button.textContent = text('Copied', '已复制');
    } catch {
      setError(text('Could not write to the clipboard.', '无法写入剪贴板。'));
    }
    window.setTimeout(() => {
      button.textContent = original;
    }, 1400);
  });

  applyPoint(DEFAULT_POINT);
}
