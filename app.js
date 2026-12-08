(function () {
  'use strict';

  var UI = {
    mn: {
      hint: 'Дарж эргүүлнэ · удаан дараад чирж эргэлдүүлнэ · хажуу тийш гүйлгэж солино',
      loading: 'Ачаалж байна…',
      error: 'Картуудыг ачаалж чадсангүй.',
      flip: 'Картыг эргүүлэх'
    },
    en: {
      hint: 'Tap to flip · hold and drag to spin · swipe for the others',
      loading: 'Loading…',
      error: 'Could not load the cards.',
      flip: 'Flip card'
    }
  };
  var LANG_KEY = 'cards.lang';
  var MODEL_W = 650;            // card art is laid out on a 650 × 1064 grid
  var INTER_LINE = 1.2109;      // Inter ascender + descender, in em
  var REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var stage = document.getElementById('stage');
  var dots = document.getElementById('dots');
  var caption = document.getElementById('caption');
  var hint = document.getElementById('hint');
  var langGroup = document.querySelector('.lang');
  var langButtons = document.querySelectorAll('[data-lang]');
  var ambient = document.querySelector('.ambient');

  var data = null;
  var lang = readLang();
  var sizes = {};               // image url -> { w, h } (natural size == size on the printed card)
  var cards = [];               // [{ el, spin, angle, goal, w, lift, qr }]
  var active = 0;
  var cw = 300;                 // card width in CSS px

  qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];

  // ---------- helpers ----------

  function readLang() {
    try {
      var stored = localStorage.getItem(LANG_KEY);
      if (stored === 'mn' || stored === 'en') return stored;
    } catch (e) {}
    return 'mn';
  }

  function saveLang(value) {
    try { localStorage.setItem(LANG_KEY, value); } catch (e) {}
  }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // Localised value: { mn, en } picks the current language (falling back to the other);
  // anything else (string, number) passes through.
  function loc(field) {
    if (field != null && typeof field === 'object' && ('mn' in field || 'en' in field)) {
      return field[lang] != null ? field[lang] : (field.mn != null ? field.mn : field.en);
    }
    return field;
  }

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function vcardEscape(value) {
    return String(value).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
  }

  // Coarse-grained contact: English first name, English title and phone, regardless of UI language.
  // iOS Camera offers "Add to Contacts".
  function vcard(card) {
    var given = data.person.given.en;
    return [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'N:;' + vcardEscape(given) + ';;;',
      'FN:' + vcardEscape(given),
      'TITLE:' + vcardEscape((card.title.en || '').replace(/\s*\n\s*/g, ' ')),
      'TEL:' + String(card.phone || '').replace(/[^\d+]/g, ''),
      'END:VCARD'
    ].join('\r\n');
  }

  // Returns { svg, mask }: the QR in its paint, and a data URL of the bare modules (for the foil sheen).
  function qrArt(text, paint, uid) {
    var qr = qrcode(0, 'L');
    qr.addData(text, 'Byte');
    qr.make();
    var n = qr.getModuleCount();
    var d = '';
    // One rect per horizontal run of dark modules keeps the path short.
    for (var r = 0; r < n; r++) {
      for (var c = 0; c < n; c++) {
        if (!qr.isDark(r, c)) continue;
        var start = c;
        while (c + 1 < n && qr.isDark(r, c + 1)) c++;
        d += 'M' + start + ' ' + r + 'h' + (c - start + 1) + 'v1h-' + (c - start + 1) + 'z';
      }
    }
    var defs = '';
    var fill = esc(paint);
    if (paint === 'foil') {
      var id = 'foil-' + uid;
      defs = '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="1" y2="1">' +
        '<stop offset="0" stop-color="#d2a95a"/><stop offset=".22" stop-color="#f7e4a6"/>' +
        '<stop offset=".45" stop-color="#e3c47e"/><stop offset=".68" stop-color="#fbecbb"/>' +
        '<stop offset=".86" stop-color="#e6c983"/><stop offset="1" stop-color="#cba150"/>' +
        '</linearGradient></defs>';
      fill = 'url(#' + id + ')';
    }
    var view = 'viewBox="0 0 ' + n + ' ' + n + '"';
    return {
      svg: '<svg ' + view + ' role="img" aria-label="QR">' + defs + '<path fill="' + fill + '" d="' + d + '"/></svg>',
      mask: 'url("data:image/svg+xml,' +
        encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" ' + view + ' shape-rendering="crispEdges"><path d="' + d + '"/></svg>') + '")'
    };
  }

  // ---------- assets ----------

  function collectUrls() {
    var urls = [];
    function add(v) {
      if (!v) return;
      if (typeof v === 'string') urls.push(v);
      else Object.keys(v).forEach(function (k) { add(v[k]); });
    }
    data.cards.forEach(function (card) {
      ['front', 'back'].forEach(function (side) {
        var face = card[side] || {};
        add(face.background);
        if (face.logo) add(face.logo.src);
      });
    });
    return urls.filter(function (u, i) { return urls.indexOf(u) === i; });
  }

  function preload(urls) {
    var jobs = urls.map(function (url) {
      return new Promise(function (resolve) {
        var img = new Image();
        img.onload = function () {
          sizes[url] = { w: img.naturalWidth, h: img.naturalHeight };
          (img.decode ? img.decode() : Promise.resolve()).then(resolve, resolve);
        };
        img.onerror = function () { resolve(); };
        img.src = url;
      });
    });
    var all = Promise.all(jobs);
    if (document.fonts && document.fonts.load) {
      all = Promise.all([all, document.fonts.load('400 16px Inter', 'Аа Өө Үү'), document.fonts.load('700 16px Inter', 'Аа')]);
    }
    // Never hold the cards back for long on a slow connection.
    return Promise.race([all, new Promise(function (r) { setTimeout(r, 6000); })]);
  }

  // ---------- rendering ----------

  function nameHtml() {
    var given = esc(loc(data.person.given).toLocaleUpperCase(lang === 'mn' ? 'mn' : 'en'));
    var family = esc(loc(data.person.family));
    // Mongolian: patronymic first; English: given name first. Given name is always the bold caps part.
    return lang === 'mn' ? '<span>' + family + '</span> <b>' + given + '</b>' : '<b>' + given + '</b> <span>' + family + '</span>';
  }

  function logoHtml(logo, foil, alt) {
    if (!logo || !logo.src) return '';
    var src = loc(logo.src);
    var size = sizes[src] || { w: 200, h: 200 };
    var w = size.w * (logo.scale || 1);
    var top = loc(logo.top);
    var left = loc(logo.left);
    var cls = 'logo' + (left == null ? ' logo--center' : '') + (top == null ? ' logo--middle' : '');
    var h = w * size.h / size.w;
    var style = '--w:' + w.toFixed(2) + ';--h:' + h.toFixed(2) + ';--top:' + (top || 0) + ';--left:' + (left || 0);
    return '<div class="' + cls + '" style="' + esc(style) + '">' +
      '<img src="' + esc(src) + '" alt="' + esc(alt) + '" draggable="false">' +
      (foil ? '<span class="sheen" style="' + esc('--mask:url("' + src + '")') + '"></span>' : '') +
      '</div>';
  }

  function faceHtml(card, side, index) {
    var face = card[side] || {};
    var cls = 'face face--' + side + (face.foil ? ' foil' : '') + ' align-' + (face.align === 'left' ? 'left' : 'center');
    var style = (face.background ? 'background-image:url("' + face.background + '");' : '') +
      (face.fill ? 'background-color:' + face.fill + ';' : '') +
      '--ink:' + (face.ink || '#fff') + ';' +
      (face.inkStrong ? '--ink-strong:' + face.inkStrong + ';' : '');
    var html = '<div class="' + cls + '" style="' + esc(style) + '" aria-hidden="true">' + logoHtml(face.logo, face.foil, loc(card.org));

    if (side === 'back') {
      var n = face.name || {};
      var nSize = loc(n.size) || 32;
      html += '<p class="name" style="' + esc('--cap:' + (loc(n.cap) || 408) + ';--size:' + nSize) + '">' + nameHtml() + '</p>';

      var t = face.title || {};
      var tSize = loc(t.size) || 24;
      var tLh = loc(t.lineHeight) || +(tSize * INTER_LINE).toFixed(3);
      html += '<p class="title' + (t.uppercase ? ' title--upper' : '') + '" style="' +
        esc('--cap:' + (loc(t.cap) || 452) + ';--size:' + tSize + ';--lh:' + tLh) + '">' + esc(loc(card.title)) + '</p>';

      var qr = cards[index].qr;
      html += '<div class="qr">' + qr.svg + (face.qr === 'foil' ? '<span class="sheen" style="' + esc('--mask:' + qr.mask) + '"></span>' : '') + '</div>';
    }
    return html + '<div class="face__turn"></div><div class="face__glare"></div><div class="face__shade"></div></div>';
  }

  function fillCard(i) {
    var card = data.cards[i];
    var c = cards[i];
    c.spin.innerHTML = faceHtml(card, 'front', i) + faceHtml(card, 'back', i) +
      '<div class="card__edge card__edge--l"></div><div class="card__edge card__edge--r"></div>';
    c.el.setAttribute('aria-label', loc(card.org) + ' — ' + UI[lang].flip);
    syncFaces(i);
  }

  function build() {
    stage.innerHTML = '';
    dots.innerHTML = '';
    cards = data.cards.map(function (card, i) {
      var el = document.createElement('div');
      el.className = 'card';
      el.setAttribute('role', 'group');
      el.setAttribute('aria-roledescription', 'card');
      el.dataset.index = i;
      el.style.setProperty('--edge', card.accent || '#bbb');
      el.innerHTML = '<div class="card__deal"><div class="card__shadow"></div><div class="card__float"><div class="card__spin"></div></div></div>';
      stage.appendChild(el);

      var dot = document.createElement('button');
      dot.type = 'button';
      dot.setAttribute('role', 'tab');
      dot.addEventListener('click', function () { goTo(i); });
      dots.appendChild(dot);

      var back = card.back || {};
      return {
        el: el,
        float: el.querySelector('.card__float'),
        spin: el.querySelector('.card__spin'),
        angle: 0,       // degrees about the vertical axis; multiples of 180 are at rest
        goal: 0,
        w: 0,           // degrees per second
        lift: 0,        // how far it is tossed towards you, in card widths
        moving: false,
        held: false,
        qr: qrArt(vcard(card), back.qr || back.ink || '#000', i)
      };
    });
    cards.forEach(function (_, i) { fillCard(i); });

    measure();
    pos = target = active;
    setActive(active, true);
    layout();
    deal();
  }

  function syncFaces(i) {
    var flipped = isFlipped(i);
    var front = cards[i].spin.querySelector('.face--front');
    var back = cards[i].spin.querySelector('.face--back');
    var shown = i === active;
    if (front) front.setAttribute('aria-hidden', String(!shown || flipped));
    if (back) back.setAttribute('aria-hidden', String(!shown || !flipped));
  }

  function isFlipped(i) {
    return Math.abs(Math.round(cards[i].goal / 180)) % 2 === 1;
  }

  // ---------- cover-flow layout ----------

  var pos = 0;        // continuous position: 2.0 = card 2 in front
  var target = 0;
  var vel = 0;        // cards per second
  var lean = 0;       // degrees, follows swipe velocity
  var frame = 0;
  var lastT = 0;

  function measure() {
    if (cards[0]) cw = cards[0].el.offsetWidth || cw;
  }

  function placement(d) {
    var a = Math.abs(d);
    var s = d < 0 ? -1 : 1;
    var near = Math.min(a, 1);
    var far = clamp(a - 1, 0, 2);
    return {
      x: s * cw * (0.56 * near + 0.34 * far),
      z: -cw * (0.28 * near + 0.16 * far),
      ry: -s * near * 26 + lean,
      scale: 1 - 0.2 * near - 0.12 * far,
      dim: 0.4 * near + 0.25 * Math.min(far, 1),
      fade: a <= 2 ? 1 : clamp(1 - (a - 2) / 0.7, 0, 1),
      z_index: 1000 - Math.round(a * 100)
    };
  }

  function layout() {
    for (var i = 0; i < cards.length; i++) {
      var p = placement(i - pos);
      var st = cards[i].el.style;
      st.transform = 'translate3d(' + p.x.toFixed(2) + 'px,0,' + p.z.toFixed(2) + 'px) rotateY(' + p.ry.toFixed(2) + 'deg) scale(' + p.scale.toFixed(4) + ')';
      st.zIndex = p.z_index;
      st.visibility = p.fade <= 0 ? 'hidden' : 'visible';
      st.setProperty('--dim', p.dim.toFixed(3));
      st.setProperty('--fade', p.fade.toFixed(3));
    }
    var nearest = clamp(Math.round(pos), 0, cards.length - 1);
    if (nearest !== active) setActive(nearest);
  }

  function kick() {
    if (!frame) {
      lastT = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }

  function tick(now) {
    var dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    frame = 0;
    if (!drag || drag.mode !== 'swipe') {
      if (REDUCED) {
        pos = target; vel = 0;
      } else {
        var k = 210, damping = 2 * Math.sqrt(k) * 0.86;   // a hair under-damped: settles with a tiny give
        vel += (k * (target - pos) - damping * vel) * dt;
        pos += vel * dt;
      }
    }
    var wantLean = clamp(-vel * 4, -12, 12);
    lean += (wantLean - lean) * Math.min(1, dt * 12);
    var settled = Math.abs(target - pos) < 0.0005 && Math.abs(vel) < 0.002 && Math.abs(lean) < 0.02;
    if (settled && (!drag || drag.mode !== 'swipe')) {
      pos = target; vel = 0; lean = 0;
      layout();
      onSettle();
      return;
    }
    layout();
    frame = requestAnimationFrame(tick);
  }

  var settledOn = -1;
  function onSettle() {
    if (settledOn === active) return;
    settledOn = active;
    glint(active);
  }

  function glint(i) {
    if (REDUCED || !cards[i]) return;
    var el = cards[i].el;
    el.classList.remove('is-glint');
    void el.offsetWidth;
    el.classList.add('is-glint');
    setTimeout(function () { el.classList.remove('is-glint'); }, 1300);
  }

  function goTo(index) {
    target = clamp(index, 0, cards.length - 1);
    settledOn = -1;
    kick();
  }

  function setActive(index, initial) {
    var previous = active;
    active = index;
    cards.forEach(function (c, i) {
      c.el.classList.toggle('is-active', i === index);
      c.el.tabIndex = i === index ? 0 : -1;
      syncFaces(i);
    });
    // The card that leaves the front turns its face back up.
    if (!initial && previous !== index && cards[previous] && isFlipped(previous)) spinBy(previous, previous < index ? -1 : 1);
    if (!initial && previous !== index && navigator.vibrate && drag) {
      try { navigator.vibrate(6); } catch (e) {}
    }
    Array.prototype.forEach.call(dots.children, function (dot, i) {
      dot.setAttribute('aria-selected', String(i === index));
    });
    ambient.style.setProperty('--accent', data.cards[index].accent || '#2a3550');
    setCaption(loc(data.cards[index].org), initial);
  }

  var captionTimer = 0;
  function setCaption(text, instant) {
    if (instant || REDUCED) { caption.textContent = text; return; }
    if (caption.textContent === text) return;
    caption.classList.add('is-swapping');
    clearTimeout(captionTimer);
    captionTimer = setTimeout(function () {
      caption.textContent = text;
      caption.classList.remove('is-swapping');
    }, 180);
  }

  // ---------- spin about the vertical axis ----------
  // Each card's turn is a damped spring on its angle. While it turns, the card is tossed
  // towards you and leans back with the speed, its face darkens as it goes edge-on, a band
  // of light runs across it and its edge shows; it lands with a slight overshoot and a glint.

  var SPIN_K = 85;
  var SPIN_DAMP = 2 * Math.sqrt(SPIN_K) * 0.72;
  var spinFrame = 0;
  var spinLast = 0;

  function renderSpin(i, dt) {
    var c = cards[i];
    var speed = Math.abs(c.w);
    var wantLift = REDUCED ? 0 : Math.max(c.held ? 0.07 : 0, 0.085 * clamp(speed / 900, 0, 1.3));
    c.lift += (wantLift - c.lift) * (dt ? Math.min(1, dt * 12) : 1);
    if (c.lift < 0.0005 && !wantLift) c.lift = 0;
    var lean = REDUCED ? 0 : Math.min(speed * 0.008, 9);
    c.spin.style.transform = 'translateZ(' + (c.lift * cw).toFixed(2) + 'px) rotateX(' + lean.toFixed(2) +
      'deg) rotateY(' + c.angle.toFixed(2) + 'deg)';

    var cos = Math.abs(Math.cos(c.angle * Math.PI / 180));
    var n = c.angle / 180;
    var t = n - Math.floor(n);                     // progress through the current half-turn
    var st = c.el.style;
    st.setProperty('--lift', c.lift.toFixed(4));
    st.setProperty('--span', (0.3 + 0.7 * cos).toFixed(3));
    st.setProperty('--turn-shade', REDUCED ? '0' : ((1 - cos) * 0.6).toFixed(3));
    st.setProperty('--sweep', (1 - 2 * t).toFixed(3));
    st.setProperty('--sweep-a', REDUCED ? '0' : Math.pow(4 * t * (1 - t), 1.4).toFixed(3));
  }

  function spinTick(now) {
    var dt = Math.min(0.04, (now - spinLast) / 1000);
    spinLast = now;
    spinFrame = 0;
    var busy = false;
    cards.forEach(function (c, i) {
      if (!c.moving) return;
      if (!c.held) {
        c.w += (SPIN_K * (c.goal - c.angle) - SPIN_DAMP * c.w) * dt;
        c.angle += c.w * dt;
        if (Math.abs(c.goal - c.angle) < 0.05 && Math.abs(c.w) < 2 && c.lift < 0.002) {
          c.angle = c.goal; c.w = 0; c.lift = 0; c.moving = false;
          renderSpin(i, 0);
          landed(i);
          return;
        }
      }
      renderSpin(i, dt);
      busy = true;
    });
    if (busy) spinFrame = requestAnimationFrame(spinTick);
  }

  function spinKick(i) {
    cards[i].moving = true;
    if (!spinFrame) {
      spinLast = performance.now();
      spinFrame = requestAnimationFrame(spinTick);
    }
  }

  function landed(i) {
    var c = cards[i];
    syncFaces(i);
    if (c.flipping) {
      c.flipping = false;
      if (i === active) glint(i);
    }
  }

  function spinTo(i, goal, w) {
    var c = cards[i];
    if (goal !== c.goal) c.flipping = true;
    c.goal = goal;
    if (w != null) c.w = w;
    syncFaces(i);
    if (REDUCED) {
      c.angle = goal; c.w = 0; c.lift = 0;
      renderSpin(i, 0);
      landed(i);
      return;
    }
    spinKick(i);
  }

  // Turns by whole half-turns; positive = the right-hand edge goes away from you.
  function spinBy(i, halfTurns) {
    var c = cards[i];
    var from = Math.round(c.goal / 180) * 180;
    spinTo(i, from + 180 * halfTurns, c.w + 140 * halfTurns);   // a small flick so it leaves briskly
  }

  // Press and hold the front card to pick it up; then it turns with your finger.
  function grab() {
    if (!drag || drag.mode || drag.idx !== active) return;
    var c = cards[active];
    drag.mode = 'grab';
    drag.angle0 = c.angle;
    drag.goal0 = c.goal;
    drag.gx = drag.lastX;
    c.held = true;
    c.el.classList.add('is-grabbed');
    stage.classList.add('is-dragging');
    clearTilt(active);
    if (navigator.vibrate) { try { navigator.vibrate(10); } catch (e) {} }
    spinKick(active);
  }

  // ---------- pointer: swipe sideways, drag/tap to spin ----------

  var drag = null;

  function cardIndexFrom(target) {
    var el = target && target.closest ? target.closest('.card') : null;
    return el ? +el.dataset.index : -1;
  }

  function setTilt(i, px, py, strength) {
    var st = cards[i].el.style;
    st.setProperty('--tilt-x', ((0.5 - py) * strength).toFixed(2));
    st.setProperty('--tilt-y', ((px - 0.5) * strength).toFixed(2));
    st.setProperty('--gx', (px * 100).toFixed(1) + '%');
    st.setProperty('--gy', (py * 100).toFixed(1) + '%');
    st.setProperty('--glare', '1');
  }

  function clearTilt(i) {
    if (!cards[i]) return;
    var st = cards[i].el.style;
    st.setProperty('--tilt-x', '0');
    st.setProperty('--tilt-y', '0');
    st.setProperty('--glare', '0');
  }

  function relPoint(i, e) {
    var r = cards[i].el.getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) };
  }

  stage.addEventListener('pointerdown', function (e) {
    if (!data || drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
    var idx = cardIndexFrom(e.target);
    drag = {
      id: e.pointerId,
      x0: e.clientX, y0: e.clientY, t0: performance.now(),
      pos0: pos, idx: idx, mode: null, lastX: e.clientX,
      samples: [{ x: e.clientX, y: e.clientY, t: performance.now() }]
    };
    if (idx === active) drag.holdTimer = setTimeout(grab, 380);
    try { stage.setPointerCapture(e.pointerId); } catch (err) {}
    if (idx === active) {
      cards[active].el.classList.add('is-held');
      var p = relPoint(active, e);
      setTilt(active, p.x, p.y, 10);
    }
  });

  stage.addEventListener('pointermove', function (e) {
    if (!data) return;
    if (!drag) {
      // mouse hover: the front card leans towards the pointer and catches the light
      if (e.pointerType !== 'mouse' || REDUCED) return;
      if (cardIndexFrom(e.target) === active && Math.abs(target - pos) < 0.01) {
        var p = relPoint(active, e);
        setTilt(active, p.x, p.y, 12);
      } else {
        clearTilt(active);
      }
      return;
    }
    if (e.pointerId !== drag.id) return;
    var now = performance.now();
    drag.samples.push({ x: e.clientX, y: e.clientY, t: now });
    while (drag.samples.length > 2 && now - drag.samples[0].t > 100) drag.samples.shift();
    drag.lastX = e.clientX;
    var dx = e.clientX - drag.x0;
    var dy = e.clientY - drag.y0;

    if (!drag.mode && Math.hypot(dx, dy) > 8) {
      clearTimeout(drag.holdTimer);
      drag.mode = 'swipe';
      stage.classList.add('is-dragging');
      clearTilt(active);
      cards[active].el.classList.remove('is-held');
    }

    if (drag.mode === 'swipe') {
      var raw = drag.pos0 - dx / (cw * 0.8);
      var max = cards.length - 1;
      // rubber-band past either end
      if (raw < 0) raw = -Math.pow(-raw, 0.7) * 0.35;
      else if (raw > max) raw = max + Math.pow(raw - max, 0.7) * 0.35;
      var t = (now - (drag.lastT || drag.t0)) / 1000;
      if (t > 0) vel = vel * 0.6 + ((raw - pos) / t) * 0.4;
      drag.lastT = now;
      pos = raw;
      kick();
    } else if (drag.mode === 'grab') {
      var g = cards[active];
      g.angle = drag.angle0 + (e.clientX - drag.gx) * (180 / (cw * 0.9));
      g.w = velocity(drag.samples).x * (180 / (cw * 0.9));
    } else if (drag.idx === active) {
      var p2 = relPoint(active, e);
      setTilt(active, p2.x, p2.y, 10);
    }
  });

  function velocity(samples) {
    if (samples.length < 2) return { x: 0, y: 0 };
    var a = samples[0], b = samples[samples.length - 1];
    var dt = Math.max(1, b.t - a.t);
    return { x: (b.x - a.x) / dt * 1000, y: (b.y - a.y) / dt * 1000 };   // px per second
  }

  function endDrag(e, cancelled) {
    if (!drag || e.pointerId !== drag.id) return;
    var d = drag;
    drag = null;
    clearTimeout(d.holdTimer);
    stage.classList.remove('is-dragging');
    if (cards[active]) cards[active].el.classList.remove('is-held');
    var v = velocity(d.samples);

    if (d.mode === 'swipe') {
      var vc = -v.x / (cw * 0.8);                       // cards per second
      vel = vc;
      var projected = pos + vc * 0.18;
      var from = Math.round(d.pos0);
      goTo(clamp(Math.round(projected), from - 3, from + 3));
    } else if (d.mode === 'grab') {
      var c = cards[active];
      var w = v.x * (180 / (cw * 0.9));                // degrees per second
      c.held = false;
      c.el.classList.remove('is-grabbed');
      c.goal = d.goal0;                                 // so spinTo can tell whether it turned over
      spinTo(active, Math.round((c.angle + w * 0.22) / 180) * 180, w);
    } else if (!cancelled && d.idx >= 0) {
      if (d.idx === active) spinBy(active, relPoint(active, e).x < 0.5 ? -1 : 1);   // push the side you tap
      else goTo(d.idx);
    }
    if (d.idx === active || d.mode) clearTilt(active);
  }

  stage.addEventListener('pointerup', function (e) { endDrag(e, false); });
  stage.addEventListener('pointercancel', function (e) { endDrag(e, true); });
  stage.addEventListener('pointerleave', function (e) {
    if (!drag && e.pointerType === 'mouse' && cards[active]) clearTilt(active);
  });
  stage.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  // ---------- keyboard ----------

  document.addEventListener('keydown', function (e) {
    if (!data) return;
    var onButton = document.activeElement && document.activeElement.tagName === 'BUTTON';
    if (e.key === 'ArrowRight') { goTo(target + 1); e.preventDefault(); }
    else if (e.key === 'ArrowLeft') { goTo(target - 1); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { spinBy(active, 1); e.preventDefault(); }
    else if (e.key === 'ArrowDown') { spinBy(active, -1); e.preventDefault(); }
    else if ((e.key === 'Enter' || e.key === ' ') && !onButton) { spinBy(active, 1); e.preventDefault(); }
  });

  // ---------- intro ----------

  function deal() {
    if (REDUCED) { glint(active); return; }
    cards.forEach(function (c, i) {
      c.el.style.setProperty('--deal-order', Math.abs(i - active));
      c.el.style.setProperty('--deal-tilt', (i - active) * 7);
    });
    stage.classList.add('is-dealing');
    var span = 120 + 90 * cards.length + 1000;
    setTimeout(function () {
      stage.classList.remove('is-dealing');
      settledOn = active;
      glint(active);
    }, span);
  }

  // ---------- language ----------

  function applyLang(value) {
    lang = value;
    document.documentElement.lang = value;
    langGroup.dataset.active = value;
    Array.prototype.forEach.call(langButtons, function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.lang === value));
    });
    hint.textContent = UI[value].hint;
    if (!data || !cards.length) return;
    cards.forEach(function (_, i) { fillCard(i); });
    Array.prototype.forEach.call(dots.children, function (dot, i) {
      dot.setAttribute('aria-label', loc(data.cards[i].org));
    });
    setCaption(loc(data.cards[active].org));
    if (!REDUCED) {
      stage.classList.remove('is-relang');
      void stage.offsetWidth;
      stage.classList.add('is-relang');
      setTimeout(function () { stage.classList.remove('is-relang'); }, 500);
    }
  }

  Array.prototype.forEach.call(langButtons, function (b) {
    b.addEventListener('click', function () {
      if (b.dataset.lang === lang) return;
      saveLang(b.dataset.lang);
      applyLang(b.dataset.lang);
    });
  });

  window.addEventListener('resize', function () {
    if (!cards.length) return;
    measure();
    layout();
  });

  function status(message) {
    stage.innerHTML = '<p class="status">' + esc(message) + '</p>';
  }

  // ---------- boot ----------

  applyLang(lang);
  status(UI[lang].loading);

  fetch('cards.json', { cache: 'no-cache' })
    .then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    })
    .then(function (json) {
      data = json;
      return preload(collectUrls());
    })
    .then(function () {
      build();
      Array.prototype.forEach.call(dots.children, function (dot, i) {
        dot.setAttribute('aria-label', loc(data.cards[i].org));
      });
    })
    .catch(function () { status(UI[lang].error); });

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }
})();
