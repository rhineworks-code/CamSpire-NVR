/* CamSpire – Produktseite: Animationen und Bedienung (ohne Fremdbibliotheken) */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  document.documentElement.classList.add('js');

  /** Ruft fn auf, sobald el sichtbar wird (und optional out beim Verlassen). */
  function whenVisible(el, fn, out, threshold = 0.25) {
    const io = new IntersectionObserver((es) => es.forEach((e) => (e.isIntersecting ? fn() : out && out())), { threshold });
    io.observe(el);
  }

  // Kopfzeile
  const top = $('.top');
  const onScroll = () => top && top.classList.toggle('scrolled', scrollY > 10);
  addEventListener('scroll', onScroll, { passive: true }); onScroll();

  // Menü auf dem Handy
  const burger = $('#burger'), nav = $('#nav');
  if (burger && nav) {
    const set = (open) => { nav.classList.toggle('open', open); burger.setAttribute('aria-expanded', String(open)); };
    burger.addEventListener('click', () => set(!nav.classList.contains('open')));
    nav.addEventListener('click', (e) => e.target.closest('a') && set(false));
    addEventListener('keydown', (e) => e.key === 'Escape' && set(false));
  }

  // Aktiver Menüpunkt
  const links = $$('.nav a[href^="#"]');
  const secs = links.map((a) => $(a.getAttribute('href'))).filter(Boolean);
  if (secs.length) {
    const io = new IntersectionObserver((es) => es.forEach((e) => {
      if (e.isIntersecting) links.forEach((a) => a.classList.toggle('active', a.getAttribute('href') === '#' + e.target.id));
    }), { rootMargin: '-45% 0px -50% 0px' });
    secs.forEach((s) => io.observe(s));
  }

  // Einblenden
  const rio = new IntersectionObserver((es) => es.forEach((e) => {
    if (e.isIntersecting) { e.target.classList.add('seen'); rio.unobserve(e.target); }
  }), { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
  $$('.reveal').forEach((el) => rio.observe(el));

  // Zähler
  $$('.count').forEach((el) => {
    const to = parseFloat(String(el.dataset.to).replace(',', '.'));
    if (!isFinite(to) || reduce) return;
    el.textContent = '0';
    whenVisible(el, () => {
      if (el.dataset.done) return; el.dataset.done = 1;
      const t0 = performance.now(), dur = 1600;
      const step = (t) => {
        const p = Math.min(1, (t - t0) / dur), v = to * (1 - Math.pow(1 - p, 3));
        el.textContent = Number.isInteger(to) ? Math.round(v).toLocaleString(document.documentElement.lang) : v.toFixed(1);
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  });

  // Wechselnde Wörter (Schreibmaschine)
  const rot = $('.rot');
  if (rot && !reduce) {
    const words = JSON.parse(rot.dataset.words || '[]');
    (async () => {
      let i = 0;
      for (;;) {
        await sleep(1900);
        for (let n = rot.textContent.length; n >= 0; n--) { rot.textContent = rot.textContent.slice(0, n); await sleep(32); }
        i = (i + 1) % words.length;
        for (const ch of words[i]) { rot.textContent += ch; await sleep(60); }
      }
    })();
  }

  // Lichtschein unter der Maus auf den Funktionskarten
  $$('.feature').forEach((c) => c.addEventListener('pointermove', (e) => {
    const r = c.getBoundingClientRect();
    c.style.setProperty('--mx', `${e.clientX - r.left}px`); c.style.setProperty('--my', `${e.clientY - r.top}px`);
  }));

  // KI-Vorführung
  const demo = $('#ai-demo');
  if (demo) {
    const typed = $('.typed', demo), desc = demo.dataset.desc || '', score = $('.det-score', demo);
    let running = false, visible = false;
    const cls = (...c) => { demo.className = 'ai-demo reveal seen ' + c.join(' '); };
    async function loop() {
      if (running) return; running = true;
      while (visible) {
        typed.textContent = '';
        cls(); await sleep(60);
        cls('go'); await sleep(900);
        cls('go', 'scanning', 'st1'); await sleep(900);
        cls('go', 'det-on', 'st1', 'st2');
        for (let s = 61; s <= 94; s += 3) { if (score) score.textContent = s + ' %'; await sleep(40); }
        await sleep(2400);
        cls('go', 'stop', 'det-on', 'face-on', 'st1', 'st2', 'st3'); await sleep(1100);
        cls('go', 'stop', 'det-on', 'face-on', 'st1', 'st2', 'st3', 'st4');
        for (const ch of desc) { typed.textContent += ch; await sleep(reduce ? 0 : 28); }
        await sleep(4200);
      }
      running = false;
    }
    if (reduce) { cls('go', 'stop', 'det-on', 'face-on', 'st2', 'st3', 'st4'); typed.textContent = desc; }
    else whenVisible(demo, () => { visible = true; loop(); }, () => { visible = false; }, 0.35);
  }

  // Galerie
  const gal = $('[data-gallery]');
  if (gal) {
    const tabs = $$('.g-tabs button', gal), slides = $$('.g-slide', gal), caps = $$('.g-cap', gal), bar = $('.g-progress i', gal);
    let cur = 0, timer = null, vis = false;
    const show = (i) => {
      cur = (i + tabs.length) % tabs.length;
      tabs.forEach((t, k) => t.setAttribute('aria-selected', String(k === cur)));
      slides.forEach((s) => s.classList.toggle('on', +s.dataset.i === cur));
      caps.forEach((c) => c.classList.toggle('on', +c.dataset.i === cur));
      tabs[cur].scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
      restart();
    };
    const restart = () => {
      clearTimeout(timer); bar.classList.remove('run'); void bar.offsetWidth;
      if (!vis || reduce) return;
      bar.classList.add('run'); timer = setTimeout(() => show(cur + 1), 6000);
    };
    tabs.forEach((t) => t.addEventListener('click', () => show(+t.dataset.i)));
    $$('.g-nav button', gal).forEach((b) => b.addEventListener('click', () => show(cur + +b.dataset.dir)));
    let x0 = null;
    const st = $('.g-slides', gal);
    st.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    st.addEventListener('touchend', (e) => { if (x0 === null) return; const d = e.changedTouches[0].clientX - x0; if (Math.abs(d) > 40) show(cur + (d < 0 ? 1 : -1)); x0 = null; });
    gal.addEventListener('mouseenter', () => { clearTimeout(timer); bar.classList.remove('run'); });
    gal.addEventListener('mouseleave', restart);
    whenVisible(gal, () => { vis = true; restart(); }, () => { vis = false; restart(); });
  }

  // Designs: kreisförmiger Übergang
  const th = $('[data-themes]');
  if (th) {
    const imgs = $$('.t-img', th), picks = $$('.t-picks button', th);
    let cur = 0, timer = null, vis = false;
    const show = (i, ev) => {
      i = (i + picks.length) % picks.length;
      if (i === cur) return;
      const stage = $('.t-stage', th), r = stage.getBoundingClientRect();
      let cx = '85%', cy = '15%';
      if (ev && ev.clientX && r.width) { cx = '50%'; cy = '50%'; }
      imgs.forEach((im) => { im.classList.remove('was'); });
      const old = imgs.find((im) => +im.dataset.i === cur), nw = imgs.find((im) => +im.dataset.i === i);
      if (old) { old.classList.remove('on'); old.classList.add('was'); }
      if (nw) { nw.style.setProperty('--cx', cx); nw.style.setProperty('--cy', cy); nw.classList.add('on'); }
      picks.forEach((p) => p.classList.toggle('on', +p.dataset.i === i));
      cur = i; restart();
    };
    const restart = () => { clearTimeout(timer); if (vis && !reduce) timer = setTimeout(() => show(cur + 1), 3200); };
    picks.forEach((p) => p.addEventListener('click', (e) => show(+p.dataset.i, e)));
    whenVisible(th, () => { vis = true; restart(); }, () => { vis = false; clearTimeout(timer); });
  }

  // Mitteilungen auf dem Handy
  const notes = $('[data-notes]');
  if (notes) {
    const items = $$('.note', notes);
    let vis = false, running = false;
    async function loop() {
      if (running) return; running = true;
      while (vis) {
        for (const n of items) { n.classList.remove('in', 'out'); }
        await sleep(700);
        for (const n of items) { if (!vis) break; notes.prepend(n); await sleep(30); n.classList.add('in'); await sleep(1900); }
        await sleep(2600);
        for (const n of items) { n.classList.add('out'); }
        await sleep(600);
      }
      running = false;
    }
    if (reduce) items.forEach((n) => n.classList.add('in'));
    else whenVisible(notes, () => { vis = true; loop(); }, () => { vis = false; });
  }

  // YAML-Hervorhebung im Beispiel
  $$('.code-card code').forEach((c) => {
    const esc = (s) => s.replace(/[&<>]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[m]);
    c.innerHTML = c.textContent.split('\n').map((ln) => {
      const m = ln.match(/^(\s*-?\s*)([\w.]+)(:)(.*)$/);
      if (/^\s*#/.test(ln)) return `<span class="y-c">${esc(ln)}</span>`;
      if (!m) return esc(ln);
      return `${esc(m[1])}<span class="y-k">${esc(m[2])}</span>${m[3]}${m[4] ? `<span class="y-s">${esc(m[4])}</span>` : ''}`;
    }).join('\n');
  });

  // Kopieren
  $$('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    const code = b.closest('.code-card, .term').querySelector('code').textContent;
    try { await navigator.clipboard.writeText(code); } catch {
      const t = document.createElement('textarea'); t.value = code; document.body.append(t); t.select(); document.execCommand('copy'); t.remove();
    }
    const old = b.innerHTML; b.classList.add('ok');
    if (b.textContent.trim()) b.lastChild.textContent = b.dataset.ok;
    setTimeout(() => { b.innerHTML = old; b.classList.remove('ok'); }, 1600);
  }));

  // Großansicht
  const lb = $('#lightbox');
  if (lb) {
    const close = () => { lb.hidden = true; document.body.style.overflow = ''; };
    $$('[data-zoom]').forEach((im) => im.addEventListener('click', () => {
      $('img', lb).src = im.currentSrc || im.src; $('img', lb).alt = im.alt; lb.hidden = false; document.body.style.overflow = 'hidden';
      $('button', lb).focus();
    }));
    lb.addEventListener('click', (e) => { if (e.target !== $('img', lb)) close(); });
    addEventListener('keydown', (e) => { if (e.key === 'Escape' && !lb.hidden) close(); });
  }
})();
