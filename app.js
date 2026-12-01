(function () {
  "use strict";
  var DATA = window.KANJI_DATA, STROKES = window.STROKES;
  var QUESTIONS = 10, STORE = "kanji6-first-test-v1";
  var $ = function (id) { return document.getElementById(id); };
  var SVGNS = "http://www.w3.org/2000/svg";

  var best = load();     // 回ごとの最高点
  var quiz = null;       // {id, title, items, answers, results}
  var index = 0;         // いま見ている問題
  var strokes = [];      // いまの問題の線: [[{x, y, p}]] 座標は 0〜1
  var active = null;     // 書いている途中の線
  var penSeen = false;
  var compare = true;    // 結果の画面で手本を重ねるか
  var refCache = {};
  var timers = [];

  function load() {
    try { return JSON.parse(localStorage.getItem(STORE)) || {}; }
    catch (e) { return {}; }
  }
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(best)); } catch (e) { /* 保存できなくても使える */ }
  }
  function reviewing() { return !!(quiz && quiz.results); }

  /* ---------- 出題 ---------- */
  function shuffle(list) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1)), t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }
  var SET_COUNT = Math.ceil(DATA.length / QUESTIONS);
  function setItems(n) {
    var items = DATA.slice(n * QUESTIONS, (n + 1) * QUESTIONS);
    // 最後の回で足りない分は、前の回からまんべんなく復習する
    var short = QUESTIONS - items.length, step = Math.floor(n * QUESTIONS / Math.max(short, 1));
    for (var i = 0; i < short; i++) items.push(DATA[i * step]);
    return items;
  }
  function startQuiz(id, title, items) {
    quiz = { id: id, title: title, items: shuffle(items), answers: items.map(function () { return []; }), results: null };
    $("start").hidden = true;
    $("app").hidden = false;
    $("title").textContent = title;
    showPanels();
    show(0);
  }
  function showStart() {
    stopAnimation();
    quiz = null;
    active = null;
    $("app").hidden = true;
    $("start").hidden = false;
    var box = $("sets");
    box.textContent = "";
    for (var n = 0; n < SET_COUNT; n++) box.appendChild(setButton(n));
  }
  function setButton(n) {
    var b = document.createElement("button"), id = "set" + (n + 1), title = "第" + (n + 1) + "回";
    b.innerHTML = "<b></b><small></small>";
    b.children[0].textContent = title;
    b.children[1].textContent = id in best ? "最高 " + best[id] + "点" : "まだ";
    b.onclick = function () { startQuiz(id, title, setItems(n)); };
    return b;
  }
  function showPanels() {
    var done = reviewing();
    $("testPanel").hidden = done;
    $("writeTools").hidden = done;
    $("resultPanel").hidden = !done;
    $("reviewTools").hidden = !done;
  }

  /* ---------- 問題文 ---------- */
  // reveal が false の間は、答えの漢字を空らんにする
  function renderSentence(box, item, reveal) {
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
        span.className = reveal ? "target" : "blank";
        span.textContent = reveal ? ch : "";
        holder.appendChild(span);
      });
      if (m) {
        var rt = document.createElement("rt");
        rt.textContent = m[2];
        holder.appendChild(rt);
      }
    });
  }

  /* ---------- 手本(SVG) ---------- */
  function el(name, attrs, parent) {
    var node = document.createElementNS(SVGNS, name);
    for (var k in attrs) node.setAttribute(k, attrs[k]);
    parent.appendChild(node);
    return node;
  }
  function drawGlyph(svg, c) {
    return STROKES[c].s.map(function (d) { return el("path", { d: d, "class": "ink" }, svg); });
  }
  // 手本の線を点の列にする(座標はマスの1辺 = 1)
  function referenceStrokes(c) {
    if (refCache[c]) return refCache[c];
    var holder = el("svg", { width: 0, height: 0, style: "position:absolute;visibility:hidden" }, document.body);
    refCache[c] = drawGlyph(holder, c).map(function (path) {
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
  function level(s) {
    if (s.ref === null || s.score < 0.55) return "bad";
    return s.score < 0.8 ? "near" : "good";
  }
  // 結果の画面: 手本と、何画目かの数字を重ねる
  function renderOver() {
    var svg = $("over");
    svg.textContent = "";
    if (!reviewing() || !compare) return;
    drawGlyph(svg, quiz.items[index].c);
    var result = quiz.results[index];
    result.strokes.forEach(function (s) {
      var start = strokes[s.index][0];
      // 数字がマスからはみ出さないようにする
      var x = Math.max(3, Math.min(106, start.x * 109)), y = Math.max(5, Math.min(107, start.y * 109 - 1.5));
      el("text", { x: x, y: y, "class": level(s) }, svg).textContent = s.ref === null ? "×" : s.ref + 1;
    });
  }
  function stopAnimation() {
    timers.forEach(clearTimeout);
    timers = [];
  }
  // 大きなマスで、手本を1画ずつ書いて見せる
  function playOrder() {
    stopAnimation();
    var svg = $("over");
    svg.textContent = "";
    canvas.style.opacity = 0.15;
    var delay = 200;
    drawGlyph(svg, quiz.items[index].c).forEach(function (path, i) {
      var length = path.getTotalLength(), duration = Math.max(300, length * 9);
      var start = STROKES[quiz.items[index].c].n[i];
      path.classList.add("demo");
      path.style.visibility = "hidden";
      timers.push(setTimeout(function () {
        path.style.visibility = "visible";
        path.style.strokeDasharray = length + " " + length;
        path.animate([{ strokeDashoffset: length }, { strokeDashoffset: 0 }], { duration: duration, easing: "ease-in-out" });
        el("text", { x: start[0], y: start[1], "class": "demo" }, svg).textContent = i + 1;
      }, delay));
      delay += duration + 300;
    });
    timers.push(setTimeout(restoreView, delay + 1200));
  }
  function restoreView() {
    stopAnimation();
    canvas.style.opacity = 1;
    renderOver();
  }

  /* ---------- 書くマス(canvas) ---------- */
  var canvas = $("canvas"), ctx = canvas.getContext("2d");
  var COLORS = { good: "#23803f", near: "#d17b00", bad: "#c62828" };

  function resize() {
    var rect = canvas.getBoundingClientRect(), ratio = window.devicePixelRatio || 1;
    if (!rect.width) return;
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
    if (reviewing()) quiz.results[index].strokes.forEach(function (s) { colors[s.index] = COLORS[level(s)]; });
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
    if (!quiz || reviewing() || !allowed(e) || (active && !(e.pointerType === "pen" && active.type !== "pen"))) return;
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 取得できなくても書ける */ }
    var first = point(e);
    active = { id: e.pointerId, type: e.pointerType, line: [first] };
    strokes.push(active.line);
    dot(first);
    updateTest();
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

  /* ---------- テストの画面 ---------- */
  function updateTest() {
    $("undo").disabled = $("clear").disabled = !strokes.length;
    Array.prototype.forEach.call($("chips").children, function (b, i) {
      b.className = (quiz.answers[i].length ? "written" : "") + (i === index ? " current" : "");
    });
  }
  function show(i) {
    stopAnimation();
    canvas.style.opacity = 1;
    index = i;
    active = null;
    strokes = quiz.answers[i];
    if (reviewing()) showDetail();
    else {
      var chips = $("chips");
      chips.textContent = "";
      quiz.items.forEach(function (item, n) {
        var b = document.createElement("button");
        b.textContent = n + 1;
        b.onclick = function () { show(n); };
        chips.appendChild(b);
      });
      $("number").textContent = "第" + (i + 1) + "問 / " + quiz.items.length + "問";
      renderSentence($("sentence"), quiz.items[i], false);
      $("prev").disabled = i === 0;
      $("next").disabled = i === quiz.items.length - 1;
      updateTest();
    }
    renderOver();
    resize();
  }

  /* ---------- 採点と結果 ---------- */
  function finish() {
    active = null;
    var blank = quiz.answers.filter(function (a) { return !a.length; }).length;
    var message = blank ? "まだ書いていない問題が" + blank + "問あります。採点しますか?" : "採点しますか? 採点すると書き直せません。";
    if (!window.confirm(message)) return;
    quiz.results = quiz.items.map(function (item, i) {
      return window.KanjiScore.judge(quiz.answers[i], referenceStrokes(item.c));
    });
    var total = totals().points;
    if (quiz.id && !(best[quiz.id] >= total)) {
      best[quiz.id] = total;
      save();
    }
    compare = true;
    $("compare").textContent = "手本をかくす";
    showPanels();
    renderResult();
    // まちがいのある最初の問題を開く
    var first = quiz.results.findIndex(function (r) { return r.points < 3; });
    show(Math.max(first, 0));
  }
  function totals() {
    var t = { points: 0, correct: 0, order: 0, shape: 0 };
    quiz.results.forEach(function (r) {
      t.points += r.points;
      ["correct", "order", "shape"].forEach(function (k) { if (r[k]) t[k]++; });
    });
    return t;
  }
  var CHECKS = [["correct", "漢字"], ["order", "書き順"], ["shape", "形"]];
  function renderResult() {
    var t = totals(), max = quiz.items.length;
    $("total").textContent = t.points;
    $("verdict").textContent = t.points === 30 ? "まんてん!" : t.points >= 24 ? "すばらしい!" : t.points >= 18 ? "その調子!" : "もう一度ちょうせんしよう";
    $("breakdown").textContent = CHECKS.map(function (c) { return c[1] + " " + t[c[0]] + "/" + max; }).join("  ");
    var box = $("cards");
    box.textContent = "";
    quiz.items.forEach(function (item, i) {
      var b = document.createElement("button"), r = quiz.results[i];
      b.innerHTML = "<span class='no'></span><span class='kanji'></span>";
      b.children[0].textContent = i + 1;
      b.children[1].textContent = item.c;
      CHECKS.forEach(function (c) {
        var m = document.createElement("span");
        m.className = "mark " + (r[c[0]] ? "yes" : "none");
        m.innerHTML = "<small></small><b></b>";
        m.children[0].textContent = c[1] === "書き順" ? "順" : c[1].charAt(0);
        m.children[1].textContent = r[c[0]] ? "○" : "×";
        b.appendChild(m);
      });
      b.setAttribute("aria-label", (i + 1) + "問目 " + item.c + " " + r.points + "点");
      b.onclick = function () { show(i); };
      box.appendChild(b);
    });
  }
  function showDetail() {
    Array.prototype.forEach.call($("cards").children, function (b, i) { b.classList.toggle("current", i === index); });
    renderSentence($("answer"), quiz.items[index], true);
    var r = quiz.results[index], list = $("notes");
    list.textContent = "";
    (r.notes.length ? r.notes : ["よく書けています。"]).forEach(function (note) {
      var li = document.createElement("li");
      li.textContent = note;
      list.appendChild(li);
    });
    list.scrollTop = 0;
  }

  $("random").onclick = function () {
    startQuiz(null, "おまかせ10問", shuffle(DATA).slice(0, QUESTIONS));
  };
  $("quit").onclick = function () {
    var writing = !reviewing() && quiz.answers.some(function (a) { return a.length; });
    if (writing && !window.confirm("書いた答えは消えます。やめますか?")) return;
    showStart();
  };
  $("prev").onclick = function () { show(index - 1); };
  $("next").onclick = function () { show(index + 1); };
  $("undo").onclick = function () { strokes.pop(); active = null; redraw(); updateTest(); };
  $("clear").onclick = function () { strokes.length = 0; active = null; redraw(); updateTest(); };
  $("finish").onclick = finish;
  $("again").onclick = function () { startQuiz(quiz.id, quiz.title, quiz.items); };
  $("play").onclick = playOrder;
  $("compare").onclick = function () {
    compare = !compare;
    $("compare").textContent = compare ? "手本をかくす" : "手本を重ねる";
    restoreView();
  };

  showStart();
  new ResizeObserver(resize).observe(canvas);
})();
