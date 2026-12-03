// CamSpire NVR – Trainingsdaten: Bilder sammeln, Objekte einrahmen, als Datensatz exportieren
let H;
const LABEL_DE = {
  person: 'Person', car: 'Auto', truck: 'LKW', bus: 'Bus', motorcycle: 'Motorrad', bicycle: 'Fahrrad', dog: 'Hund', cat: 'Katze',
  bird: 'Vogel', horse: 'Pferd', package: 'Paket', license_plate: 'Kennzeichen', face: 'Gesicht',
};
const COLORS = ['#ffc850', '#3caaff', '#78e678', '#f472b6', '#a78bfa', '#fb923c', '#22d3ee', '#facc15', '#f87171', '#34d399', '#c084fc', '#60a5fa', '#e879f9'];
const ln = (l) => LABEL_DE[l] || l;

// ---------------------------------------------------------------- Übersicht (Einstellungs-Reiter)
export async function tabTraining(el, helpers) {
  H = helpers;
  const st = { state: 'open', camera: '' };
  const cams = H.state.cams || [];
  el.innerHTML = `
    <div class="card form"><h3>Trainingsdaten</h3>
      <p class="muted" style="margin-top:0">Hier sammelst du Bilder deiner Kameras und rahmst darauf alle Objekte richtig ein – auch Fehlalarme
      (z. B. Türknauf, Schatten). Mit den bestätigten Bildern lässt sich das Erkennungsmodell gezielt auf deine Kameras nachtrainieren.
      Bilder kommen aus Ereignissen (Knopf „Zum Training“ im Ereignis) oder direkt vom aktuellen Kamerabild.</p>
      <div class="tr-stats" id="tr-stats"></div>
      <div class="tr-bar">
        <select id="tr-cam"><option value="">Alle Kameras</option>${cams.map((c) => `<option value="${c.id}">${H.esc(c.name)}</option>`).join('')}</select>
        <div class="seg" id="tr-state"><button data-v="open" class="on">Offen</button><button data-v="done">Bestätigt</button><button data-v="all">Alle</button></div>
        <span class="spacer"></span>
        <select id="tr-add-cam"><option value="">+ Aktuelles Kamerabild …</option>${cams.map((c) => `<option value="${c.id}">${H.esc(c.name)}</option>`).join('')}</select>
        <a class="btn small" href="/api/training/export" id="tr-export">⬇ Datensatz (YOLO)</a>
      </div>
      <div class="tr-grid" id="tr-grid"></div>
    </div>`;
  const load = async () => {
    const r = await H.api(`/api/training?state=${st.state}${st.camera ? `&camera=${st.camera}` : ''}`);
    const s = r.stats;
    H.$('#tr-stats', el).innerHTML = `<span><b>${s.verified}</b> von ${s.images} Bildern bestätigt</span>`
      + Object.entries(s.labels).sort((a, b) => b[1] - a[1]).map(([l, n]) => `<span class="tr-pill">${H.esc(ln(l))} <b>${n}</b></span>`).join('')
      + (s.false_positives ? `<span class="tr-pill fp">Fehlalarme <b>${s.false_positives}</b></span>` : '');
    const grid = H.$('#tr-grid', el);
    grid.innerHTML = r.images.map((i) => `<button class="tr-item ${i.verified ? 'ok' : ''}" data-id="${i.id}">
      <img src="${i.url}" loading="lazy" alt=""><span class="tr-badge">${i.verified ? '✓' : `${i.boxes.length} Vorschl.`}</span></button>`).join('')
      || '<p class="muted">Noch keine Bilder in dieser Ansicht.</p>';
    H.$$('.tr-item', grid).forEach((b) => (b.onclick = () => openAnnotator(H, b.dataset.id, r.images.map((x) => x.id), load)));
  };
  H.$('#tr-cam', el).onchange = (e) => { st.camera = e.target.value; load(); };
  H.$$('#tr-state button', el).forEach((b) => (b.onclick = () => {
    st.state = b.dataset.v; H.$$('#tr-state button', el).forEach((x) => x.classList.toggle('on', x === b)); load();
  }));
  H.$('#tr-add-cam', el).onchange = async (e) => {
    const cid = e.target.value; e.target.value = '';
    if (!cid) return;
    try { const r = await H.api(`/api/training/from-camera/${cid}`, { method: 'POST' }); await load(); openAnnotator(H, r.id, [r.id], load); }
    catch (x) { H.toast(H.esc(x.message)); }
  };
  await load();
}

// Aus einem Ereignis übernehmen (Knopf im Ereignis-Fenster)
export async function addEventToTraining(helpers, eid) {
  H = helpers;
  const r = await H.api(`/api/training/from-event/${eid}`, { method: 'POST' });
  openAnnotator(H, r.id, [r.id], null);
}

// ---------------------------------------------------------------- Editor
export async function openAnnotator(helpers, id, order = [id], onDone = null) {
  H = helpers;
  const meta = await H.api('/api/training?state=all');
  const labels = meta.labels;
  let img = await H.api(`/api/training?state=all`).then((r) => r.images.find((x) => x.id === id));
  if (!img) { H.toast('Bild nicht gefunden'); return; }
  const card = H.openModal(`
    <div class="m-head"><h2>Objekte einrahmen</h2><span class="spacer"></span>
      <button class="btn icon" data-close title="Schließen (Esc)">✕</button></div>
    <div class="ann">
      <div class="ann-tools">
        <button class="btn small" id="an-add" title="Neuer Rahmen (W)">＋ Rahmen</button>
        <select id="an-label" title="Bezeichnung (S / Shift+S)"></select>
        <button class="btn small" id="an-fp" title="Fehlalarm: hier ist kein solches Objekt">Fehlalarm</button>
        <button class="btn small" id="an-diff" title="Schwer erkennbar (D)">Schwierig</button>
        <button class="btn small danger" id="an-del" title="Rahmen löschen (Entf)">Löschen</button>
        <span class="spacer"></span>
        <button class="btn small" id="an-help" title="Tastenkürzel (?)">?</button>
      </div>
      <div class="ann-stage" id="an-stage"><img id="an-img" alt="" draggable="false"><div class="ann-layer" id="an-layer"></div></div>
      <div class="ann-hint muted" id="an-hint"></div>
      <div class="ann-foot">
        <button class="btn small danger" id="an-remove" title="Bild aus den Trainingsdaten entfernen">Bild entfernen</button>
        <span class="spacer"></span>
        <button class="btn small" id="an-prev">◀</button><span class="muted" id="an-pos"></span><button class="btn small" id="an-next">▶</button>
        <button class="btn primary" id="an-save" title="Bestätigen und weiter (Leertaste)">✓ Bestätigen</button>
      </div>
    </div>`, true);
  card.classList.add('ann-card');
  const stage = H.$('#an-stage', card), layer = H.$('#an-layer', card), im = H.$('#an-img', card), sel = H.$('#an-label', card);
  sel.innerHTML = labels.map((l) => `<option value="${l}">${H.esc(ln(l))}</option>`).join('');
  const color = (l) => COLORS[Math.max(0, labels.indexOf(l)) % COLORS.length];
  let boxes = [], cur = -1, adding = false, focus = false, dirty = false;

  const show = (data) => {
    img = data; boxes = data.boxes.map((b) => ({ ...b })); cur = -1; dirty = false; im.src = data.url;
    H.$('#an-pos', card).textContent = ` ${order.indexOf(data.id) + 1} / ${order.length} `;
    H.$('#an-hint', card).textContent = data.verified ? 'Bereits bestätigt – Änderungen werden beim Bestätigen gespeichert.'
      : boxes.some((b) => b.suggested) ? 'Gestrichelte Rahmen sind Vorschläge der Erkennung: prüfen, korrigieren oder löschen. Alles Fehlende ergänzen.'
        : 'Alle sichtbaren Objekte einrahmen. Nichts Gesuchtes im Bild? Einfach bestätigen – das hilft gegen Fehlalarme.';
    draw();
  };
  const draw = () => {
    layer.innerHTML = '';
    boxes.forEach((b, i) => {
      if (focus && cur >= 0 && i !== cur) return;
      const [x1, y1, x2, y2] = b.box;
      const d = document.createElement('div');
      d.className = `ann-box${i === cur ? ' sel' : ''}${b.fp ? ' fp' : ''}${b.suggested ? ' sug' : ''}${b.difficult ? ' diff' : ''}`;
      d.style.cssText = `left:${x1 * 100}%;top:${y1 * 100}%;width:${(x2 - x1) * 100}%;height:${(y2 - y1) * 100}%;--c:${b.fp ? '#f87171' : color(b.label)}`;
      d.dataset.i = i;
      d.innerHTML = `<span class="ann-tag">${b.fp ? '✕ ' : ''}${H.esc(ln(b.label))}${b.difficult ? ' ?' : ''}</span>`
        + (i === cur ? ['nw', 'ne', 'sw', 'se'].map((h) => `<i class="h ${h}" data-h="${h}"></i>`).join('') : '');
      layer.append(d);
    });
    const b = boxes[cur];
    ['an-fp', 'an-diff', 'an-del'].forEach((k) => (H.$(`#${k}`, card).disabled = !b));
    H.$('#an-fp', card).classList.toggle('on', !!b?.fp);
    H.$('#an-diff', card).classList.toggle('on', !!b?.difficult);
    if (b) sel.value = b.label;
    stage.classList.toggle('adding', adding);
    H.$('#an-add', card).classList.toggle('on', adding);
  };
  const touch = (b) => { if (b) delete b.suggested; dirty = true; };
  const select = (i) => { cur = i; draw(); };

  // Zeigen & Ziehen
  const pt = (e) => { const r = layer.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]; };
  let drag = null;
  layer.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const p = pt(e), hEl = e.target.closest('.h'), bEl = e.target.closest('.ann-box');
    if (adding || (!bEl && !hEl)) {
      if (!adding && !bEl) { select(-1); }
      if (!adding) return;
      boxes.push({ label: sel.value || labels[0], box: [p[0], p[1], p[0], p[1]] }); cur = boxes.length - 1;
      drag = { mode: 'new', start: p }; touch(boxes[cur]);
    } else if (hEl) {
      drag = { mode: hEl.dataset.h, start: p, orig: [...boxes[cur].box] };
    } else {
      select(Number(bEl.dataset.i));
      drag = { mode: 'move', start: p, orig: [...boxes[cur].box] };
    }
    layer.setPointerCapture(e.pointerId);
  });
  layer.addEventListener('pointermove', (e) => {
    if (!drag || cur < 0) return;
    const p = pt(e), b = boxes[cur];
    if (drag.mode === 'new') b.box = [Math.min(drag.start[0], p[0]), Math.min(drag.start[1], p[1]), Math.max(drag.start[0], p[0]), Math.max(drag.start[1], p[1])];
    else if (drag.mode === 'move') {
      const dx = p[0] - drag.start[0], dy = p[1] - drag.start[1], [x1, y1, x2, y2] = drag.orig;
      const ox = Math.min(1 - x2, Math.max(-x1, dx)), oy = Math.min(1 - y2, Math.max(-y1, dy));
      b.box = [x1 + ox, y1 + oy, x2 + ox, y2 + oy];
    } else {
      const [x1, y1, x2, y2] = drag.orig, m = drag.mode;
      b.box = [m.includes('w') ? Math.min(p[0], x2 - 0.005) : x1, m.includes('n') ? Math.min(p[1], y2 - 0.005) : y1,
        m.includes('e') ? Math.max(p[0], x1 + 0.005) : x2, m.includes('s') ? Math.max(p[1], y1 + 0.005) : y2];
    }
    touch(b); draw();
  });
  const endDrag = () => {
    if (drag?.mode === 'new') {
      const b = boxes[cur];
      if (b && (b.box[2] - b.box[0] < 0.006 || b.box[3] - b.box[1] < 0.006)) { boxes.splice(cur, 1); cur = -1; }
      adding = false;
    }
    drag = null; draw();
  };
  layer.addEventListener('pointerup', endDrag);
  layer.addEventListener('pointercancel', endDrag);

  // Werkzeuge
  const act = {
    add: () => { adding = !adding; draw(); },
    label: (dir) => { const i = labels.indexOf(sel.value); sel.value = labels[(i + dir + labels.length) % labels.length]; if (boxes[cur]) { boxes[cur].label = sel.value; touch(boxes[cur]); } draw(); },
    fp: () => { const b = boxes[cur]; if (!b) return; b.fp = !b.fp; touch(b); draw(); },
    diff: () => { const b = boxes[cur]; if (!b) return; b.difficult = !b.difficult; touch(b); draw(); },
    del: () => { if (cur < 0) return; boxes.splice(cur, 1); cur = -1; dirty = true; draw(); },
    nextBox: () => {
      if (!boxes.length) return;
      const area = (b) => (b.box[2] - b.box[0]) * (b.box[3] - b.box[1]);
      const order_ = boxes.map((b, i) => [area(b), i]).sort((a, b) => b[0] - a[0]).map((x) => x[1]);
      select(order_[(order_.indexOf(cur) + 1) % order_.length]);
    },
    nudge: (dx, dy, resize) => {
      const b = boxes[cur]; if (!b) return;
      let [x1, y1, x2, y2] = b.box;
      if (resize) { x2 = Math.min(1, Math.max(x1 + 0.005, x2 + dx)); y2 = Math.min(1, Math.max(y1 + 0.005, y2 + dy)); }
      else { const ox = Math.min(1 - x2, Math.max(-x1, dx)), oy = Math.min(1 - y2, Math.max(-y1, dy)); x1 += ox; x2 += ox; y1 += oy; y2 += oy; }
      b.box = [x1, y1, x2, y2]; touch(b); draw();
    },
  };
  H.$('#an-add', card).onclick = act.add;
  sel.onchange = () => { if (boxes[cur]) { boxes[cur].label = sel.value; touch(boxes[cur]); draw(); } };
  H.$('#an-fp', card).onclick = act.fp;
  H.$('#an-diff', card).onclick = act.diff;
  H.$('#an-del', card).onclick = act.del;
  H.$('#an-help', card).onclick = () => H.toast(`<div style="font-size:12px;line-height:1.6"><b>Tastenkürzel</b><br>
    W – neuer Rahmen · Entf – löschen · Tab – nächster Rahmen (größter zuerst)<br>
    S / Shift+S – nächste / vorige Bezeichnung · D – schwierig · X – Fehlalarm<br>
    Pfeile – verschieben · Shift+Pfeile – Größe · F – nur gewählten Rahmen zeigen<br>
    Leertaste – bestätigen & weiter · Esc – Auswahl aufheben</div>`, null, 12000);

  const go = async (dir) => {
    if (dirty && !confirm('Änderungen verwerfen?')) return;
    const i = order.indexOf(img.id) + dir;
    if (i < 0 || i >= order.length) return;
    const r = await H.api('/api/training?state=all');
    const next = r.images.find((x) => x.id === order[i]);
    if (next) show(next);
  };
  const save = async () => {
    const r = await H.api(`/api/training/${img.id}`, { method: 'PUT', json: { boxes: boxes.map(({ label, box, fp, difficult }) => ({ label, box, fp, difficult })), verified: true } });
    dirty = false;
    img = r;
    H.toast('Bestätigt ✓');
    onDone?.();
    const i = order.indexOf(img.id);
    if (i + 1 < order.length) go(1); else H.closeModal();
  };
  H.$('#an-prev', card).onclick = () => go(-1);
  H.$('#an-next', card).onclick = () => go(1);
  H.$('#an-save', card).onclick = save;
  H.$('#an-remove', card).onclick = async () => {
    if (!confirm('Dieses Bild aus den Trainingsdaten entfernen?')) return;
    await H.api(`/api/training/${img.id}`, { method: 'DELETE' });
    order.splice(order.indexOf(img.id), 1); onDone?.();
    H.closeModal();
  };

  const key = (e) => {
    if (!card.isConnected) { document.removeEventListener('keydown', key, true); return; }
    if (e.target.matches('input, select, textarea')) return;
    const k = e.key, step = 0.005;
    const handled = {
      w: act.add, W: act.add, s: () => act.label(1), S: () => act.label(-1), d: act.diff, D: act.diff, x: act.fp, X: act.fp,
      Delete: act.del, Backspace: act.del, Tab: act.nextBox, f: () => { focus = !focus; draw(); }, F: () => { focus = !focus; draw(); },
      ' ': save, '?': () => H.$('#an-help', card).click(),
      Escape: () => { if (cur >= 0 || adding) { adding = false; select(-1); } else return 'pass'; },
      ArrowLeft: () => act.nudge(-step, 0, e.shiftKey), ArrowRight: () => act.nudge(step, 0, e.shiftKey),
      ArrowUp: () => act.nudge(0, -step, e.shiftKey), ArrowDown: () => act.nudge(0, step, e.shiftKey),
    }[k];
    if (!handled) return;
    if (handled() === 'pass') return;
    e.preventDefault(); e.stopPropagation();
  };
  document.addEventListener('keydown', key, true);
  show(img);
}
