(function () {
  "use strict";
  var DATA = window.KANJI_DATA, STROKES = window.STROKES;
  var PER_LESSON = 8, STORE = "kanji6-first-v1";
  var $ = function (id) { return document.getElementById(id); };
  var SVGNS = "http://www.w3.org/2000/svg";

  var saved = load();
  var index = Math.min(saved.index || 0, DATA.length - 1);
  var mode = "trace";
  var strokes = [];      // 書いた線: [[{x, y, p}]] 座標は 0〜1
  var active = null;     // 書いている途中の線
  var penSeen = false;
  var overlay = false;
  var graded = null;     // 採点の結果(採点中は書けない)
  var refCache = {};
  var timers = [];

  function load() {
    try { return JSON.parse(localStorage.getItem(STORE)) || { results: {} }; }
    catch (e) { return { results: {} }; }
  }
  function save() {
    saved.index = index;
    try { localStorage.setItem(STORE, JSON.stringify(saved)); } catch (e) { /* 保存できなくても使える */ }
  }

  /* ---------- 手本(SVG) ---------- */
  function el(name, attrs, parent) {
    var node = document.createElementNS(SVGNS, name);
    for (var k in attrs) node.setAttribute(k, attrs[k]);
    parent.appendChild(node);
    return node;
  }
  function drawGlyph(svg, c, numbers, cls) {
    var g = STROKES[c];
    var paths = g.s.map(function (d) { return el("path", { d: d, "class": "ink " + (cls || "") }, svg); });
    if (numbers) g.n.forEach(function (p, i) {
      el("text", { x: p[0], y: p[1] }, svg).textContent = i + 1;
    });
    return paths;
  }
  function stopAnimation() {
    timers.forEach(clearTimeout);
    timers = [];
  }
  function renderModel() {
    stopAnimation();
    var svg = $("model");
    svg.textContent = "";
    el("line", { x1: 54.5, y1: 0, x2: 54.5, y2: 109 }, svg);
    el("line", { x1: 0, y1: 54.5, x2: 109, y2: 54.5 }, svg);
    drawGlyph(svg, DATA[index].c, $("showNumbers").checked);
  }
  function playOrder() {
    renderModel();
    var svg = $("model");
    var paths = Array.prototype.slice.call(svg.querySelectorAll("path"));
    // うすい字を下じきにして、その上に1画ずつ書く
    paths.forEach(function (p) {
      var ghost = p.cloneNode();
      ghost.classList.add("ghost");
      ghost.style.stroke = "#e6e0d4";
      svg.insertBefore(ghost, paths[0]);
      p.style.visibility = "hidden";
    });
    var delay = 200;
    paths.forEach(function (p) {
      var length = p.getTotalLength();
      var duration = Math.max(280, length * 9);
      timers.push(setTimeout(function () {
        p.style.visibility = "visible";
        p.style.strokeDasharray = length + " " + length;
        p.animate([{ strokeDashoffset: length }, { strokeDashoffset: 0 }], { duration: duration, easing: "ease-in-out" });
      }, delay));
      delay += duration + 250;
    });
  }

  function renderLayers() {
    var c = DATA[index].c;
    $("under").textContent = "";
    $("over").textContent = "";
    if (mode === "trace") drawGlyph($("under"), c, $("showNumbers").checked);
    if (overlay) drawGlyph($("over"), c, false);
    if (graded) graded.strokes.forEach(function (s) {
      var start = strokes[s.index][0];
      // 数字がマスからはみ出さないようにする
      var x = Math.max(3, Math.min(106, start.x * 109)), y = Math.max(5, Math.min(107, start.y * 109 - 1.5));
      el("text", { x: x, y: y, "class": level(s) }, $("over")).textContent = s.ref === null ? "×" : s.ref + 1;
    });
  }

  /* ---------- 採点 ---------- */
  var COLORS = { good: "#23803f", near: "#d17b00", bad: "#c62828" };
  function level(s) {
    if (s.ref === null || s.score < 0.55) return "bad";
    return s.score < 0.8 ? "near" : "good";
  }
  // 手本の線を点の列にする(座標はマスの1辺 = 1)
  function referenceStrokes(c) {
    if (refCache[c]) return refCache[c];
    var holder = el("svg", { width: 0, height: 0, style: "position:absolute;visibility:hidden" }, document.body);
    refCache[c] = drawGlyph(holder, c, false).map(function (path) {
      var total = path.getTotalLength(), points = [];
      for (var i = 0; i <= 64; i++) {
        var p = path.getPointAtLength(total * i / 64);
        points.push({ x: p.x / 109, y: p.y / 109 });
      }
      return points;
    });
    holder.remove();
    return refCache[c];
  }
  function showResult() {
    var box = $("result");
    box.hidden = !graded;
    $("info").hidden = !!graded;
    if (!graded) return;
    var total = graded.total;
    $("total").textContent = total;
    $("verdict").textContent = total >= 95 && graded.parts.order + graded.parts.direction === 40 ? "すばらしい!" : graded.pass ? "合格!" : total >= 60 ? "おしい!" : "もう一度練習しよう";
    $("bars").textContent = "";
    [["shape", "画の形"], ["order", "書き順"], ["direction", "書く向き"], ["balance", "全体のバランス"]].forEach(function (row) {
      var got = graded.parts[row[0]], max = window.KanjiScore.points[row[0]];
      var line = document.createElement("div");
      line.innerHTML = "<span></span><meter></meter><span></span>";
      line.children[0].textContent = row[1];
      line.children[1].max = max;
      line.children[1].value = got;
      line.children[2].textContent = got + " / " + max;
      $("bars").appendChild(line);
    });
    $("notes").textContent = "";
    (graded.notes.length ? graded.notes : ["直すところは見つかりませんでした。"]).forEach(function (note) {
      var li = document.createElement("li");
      li.textContent = note;
      $("notes").appendChild(li);
    });
    $("left").scrollTop = 0;
  }
  function grade() {
    if (!strokes.length || graded) return;
    active = null;
    var c = DATA[index].c;
    graded = window.KanjiScore.score(strokes, referenceStrokes(c));
    // 記録に残すのはテストの点だけ
    if (mode === "test") {
      saved.results[c] = graded.pass ? "ok" : "ng";
      save();
      renderChips();
    }
    setOverlay(true);
    showResult();
    redraw();
  }

  /* ---------- 書くマス(canvas) ---------- */
  var canvas = $("canvas"), ctx = canvas.getContext("2d");

  function resize() {
    var rect = canvas.getBoundingClientRect(), ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * ratio);
    canvas.height = Math.round(rect.height * ratio);
    redraw();
  }
  function lineWidth(p) { return canvas.width * (0.012 + 0.024 * p); }
  function segment(a, b, color) {
    var w = canvas.width, h = canvas.height;
    ctx.strokeStyle = color || "#1f1d1a";
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.lineWidth = lineWidth((a.p + b.p) / 2);
    ctx.beginPath();
    ctx.moveTo(a.x * w, a.y * h);
    ctx.lineTo(b.x * w, b.y * h);
    ctx.stroke();
  }
  function dot(a, color) {
    ctx.fillStyle = color || "#1f1d1a";
    ctx.beginPath();
    ctx.arc(a.x * canvas.width, a.y * canvas.height, lineWidth(a.p) / 2, 0, Math.PI * 2);
    ctx.fill();
  }
  function redraw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    var colors = {};
    if (graded) graded.strokes.forEach(function (s) { colors[s.index] = COLORS[level(s)]; });
    strokes.forEach(function (s, n) {
      dot(s[0], colors[n]);
      for (var i = 1; i < s.length; i++) segment(s[i - 1], s[i], colors[n]);
    });
  }
  function point(e) {
    var r = canvas.getBoundingClientRect();
    // 筆圧がとれない指やマウスは一定の太さにする
    var p = e.pointerType === "pen" && e.pressure > 0 ? Math.min(e.pressure, 1) : 0.45;
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, p: p };
  }
  function allowed(e) {
    if (e.pointerType === "pen") return true;
    if (e.pointerType === "mouse") return e.button === 0;
    // 指: Pencilを一度使ったあとは、手のひらが当たっても書かれないようにする
    return $("finger").checked || !penSeen;
  }
  canvas.addEventListener("pointerdown", function (e) {
    if (e.pointerType === "pen" && !penSeen) {
      penSeen = true;
      // Pencilより先に手のひらが当たってできた線は取り消す
      if (active && active.type === "touch" && !$("finger").checked) {
        strokes.splice(strokes.indexOf(active.line), 1);
        active = null;
        redraw();
      }
    }
    if (graded || !allowed(e) || (active && !(e.pointerType === "pen" && active.type !== "pen"))) return;
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 取得できなくても書ける */ }
    var first = point(e);
    active = { id: e.pointerId, type: e.pointerType, line: [first] };
    strokes.push(active.line);
    dot(first);
    updateTools();
  });
  canvas.addEventListener("pointermove", function (e) {
    if (!active || e.pointerId !== active.id) return;
    e.preventDefault();
    var events = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    if (!events.length) events = [e];
    events.forEach(function (ev) {
      var next = point(ev), last = active.line[active.line.length - 1];
      active.line.push(next);
      segment(last, next);
    });
  });
  function end(e) {
    if (active && e.pointerId === active.id) active = null;
  }
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  // iPadの「スクリブル」やスクロールが線を横取りしないようにする
  ["touchstart", "touchmove", "touchend"].forEach(function (type) {
    canvas.addEventListener(type, function (e) { e.preventDefault(); }, { passive: false });
  });
  document.addEventListener("dblclick", function (e) { e.preventDefault(); });

  function updateTools() {
    $("clear").disabled = !strokes.length;
    $("clear").textContent = graded ? "もう一度書く" : "ぜんぶ消す";
    $("undo").disabled = !strokes.length || !!graded;
    $("grade").disabled = !strokes.length || !!graded;
    $("count2").textContent = mode === "test" && !graded ? "" : strokes.length + " / " + STROKES[DATA[index].c].s.length + "画";
  }
  function clearPaper() {
    strokes = [];
    active = null;
    graded = null;
    showResult();
    setOverlay(false);
    redraw();
  }
  function setOverlay(value) {
    overlay = value;
    $("check").textContent = value ? "手本をかくす" : "手本を重ねる";
    // テストでは、採点するまで手本を見られないようにする
    $("check").hidden = mode === "test" && !graded;
    renderLayers();
    renderAnswer();
    updateTools();
  }

  /* ---------- 画面 ---------- */
  function renderSentence() {
    var item = DATA[index], hide = mode === "test" && !graded;
    var box = $("sentence");
    box.textContent = "";
    item.ex.split(/(\{[^}]+\})/).forEach(function (part) {
      var m = part.match(/^\{(.+)\|(.+)\}$/);
      var text = m ? m[1] : part;
      var holder = box;
      if (m) {
        holder = document.createElement("ruby");
        box.appendChild(holder);
      }
      Array.from(text).forEach(function (ch) {
        if (ch !== item.c) return holder.appendChild(document.createTextNode(ch));
        var span = document.createElement("span");
        span.className = hide ? "blank" : "target";
        span.textContent = hide ? "" : ch;
        holder.appendChild(span);
      });
      if (m) {
        var rt = document.createElement("rt");
        rt.textContent = m[2];
        holder.appendChild(rt);
      }
    });
  }
  // テスト中は、採点するまで手本をかくす
  function renderAnswer() {
    var hide = mode === "test" && !graded;
    $("model").classList.toggle("hidden", hide);
    $("play").disabled = hide;
    renderSentence();
  }
  function mark(button, c) {
    if (saved.results[c]) button.classList.add(saved.results[c]);
  }
  function renderChips() {
    var start = Math.floor(index / PER_LESSON) * PER_LESSON;
    var box = $("chips");
    box.textContent = "";
    DATA.slice(start, start + PER_LESSON).forEach(function (item, i) {
      var b = document.createElement("button");
      // テスト中は字を見せず、番号にする
      b.textContent = mode === "test" ? i + 1 : item.c;
      if (start + i === index) b.className = "current";
      mark(b, item.c);
      b.onclick = function () { go(start + i); };
      box.appendChild(b);
    });
    $("lesson").value = start / PER_LESSON;
    $("position").textContent = (index + 1) + " / " + DATA.length + "字";
  }
  function render() {
    var item = DATA[index];
    renderChips();
    $("on").textContent = item.on || "—";
    $("kun").textContent = item.kun || "—";
    $("count").textContent = STROKES[item.c].s.length + "画";
    Array.prototype.forEach.call($("modes").children, function (b) {
      b.classList.toggle("current", b.dataset.mode === mode);
    });
    $("prev").disabled = index === 0;
    $("next").disabled = index === DATA.length - 1;
    renderModel();
    clearPaper();
  }
  function go(i) {
    index = Math.max(0, Math.min(DATA.length - 1, i));
    save();
    render();
  }

  for (var n = 0; n * PER_LESSON < DATA.length; n++) {
    var option = document.createElement("option");
    option.value = n;
    // 選たくらんに漢字を出すとテストの答えが見えるので、番号だけにする
    option.textContent = "第" + (n + 1) + "回(" + (n * PER_LESSON + 1) + "〜" + Math.min((n + 1) * PER_LESSON, DATA.length) + "字目)";
    $("lesson").appendChild(option);
  }
  $("lesson").onchange = function () { go(this.value * PER_LESSON); };
  $("prev").onclick = function () { go(index - 1); };
  $("next").onclick = function () { go(index + 1); };
  Array.prototype.forEach.call($("modes").children, function (b) {
    b.onclick = function () { mode = b.dataset.mode; render(); };
  });
  $("play").onclick = playOrder;
  $("showNumbers").onchange = function () { renderModel(); renderLayers(); };
  $("undo").onclick = function () { strokes.pop(); active = null; redraw(); updateTools(); };
  $("clear").onclick = clearPaper;
  $("check").onclick = function () { setOverlay(!overlay); };
  $("grade").onclick = grade;

  function renderGrid() {
    var grid = $("grid");
    grid.textContent = "";
    DATA.forEach(function (item, i) {
      var b = document.createElement("button");
      b.textContent = item.c;
      mark(b, item.c);
      b.onclick = function () {
        $("list").close();
        // 一覧で字を見たので、なぞる練習から始める
        mode = "trace";
        go(i);
      };
      grid.appendChild(b);
    });
  }
  $("openList").onclick = function () { renderGrid(); $("list").showModal(); };
  $("closeList").onclick = function () { $("list").close(); };
  $("reset").onclick = function () {
    if (!window.confirm("テストの記録をすべて消しますか?")) return;
    saved.results = {};
    save();
    renderGrid();
    renderChips();
  };

  render();
  new ResizeObserver(resize).observe(canvas);
})();
