// 書いた字の採点。座標はすべて「マスの1辺 = 1」。
// 画面の部品には触らないので、基準や配点はこのファイルだけで調整できます。
(function () {
  "use strict";
  var N = 32;                  // 1画を同じ間かくの32点にそろえて比べる
  var PASS = 80;               // 合格点
  var POINTS = { shape: 50, order: 25, direction: 15, balance: 10 };
  var NO_MATCH = 0.25;         // これより離れた線は、どの画にも当てはまらないとみなす

  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function length(s) {
    var sum = 0;
    for (var i = 1; i < s.length; i++) sum += dist(s[i - 1], s[i]);
    return sum;
  }
  function resample(s) {
    var total = length(s), out = [], i = 1, done = 0;
    for (var k = 0; k < N; k++) {
      var target = total * k / (N - 1);
      while (i < s.length - 1 && done + dist(s[i - 1], s[i]) < target) done += dist(s[i - 1], s[i++]);
      var a = s[i - 1], b = s[i] || a, d = dist(a, b);
      var t = d ? Math.max(0, Math.min(1, (target - done) / d)) : 0;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
    return out;
  }
  function centroid(s) {
    var x = 0, y = 0;
    s.forEach(function (p) { x += p.x; y += p.y; });
    return { x: x / s.length, y: y / s.length };
  }
  function bounds(list) {
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    list.forEach(function (s) {
      s.forEach(function (p) {
        x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
        y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
      });
    });
    var w = x1 - x0, h = y1 - y0;
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: w, h: h, diag: Math.hypot(w, h) };
  }
  function meanDist(a, b) {
    var sum = 0;
    for (var i = 0; i < N; i++) sum += dist(a[i], b[i]);
    return sum / N;
  }
  // 位置の差をのぞいた、形だけの差
  function formDist(a, b) {
    var ca = centroid(a), cb = centroid(b), sum = 0;
    for (var i = 0; i < N; i++) {
      sum += Math.hypot(a[i].x - ca.x - b[i].x + cb.x, a[i].y - ca.y - b[i].y + cb.y);
    }
    return sum / N;
  }
  // good 以下なら1点、bad 以上なら0点、間はなめらかに下げる
  function grade(value, good, bad) {
    return Math.max(0, Math.min(1, (bad - value) / (bad - good)));
  }

  /* ---------- どの線が、手本の何画目か ---------- */
  function pairCost(u, r, i, j) {
    var rev = u.slice().reverse();
    var d = Math.min(meanDist(u, r), meanDist(rev, r) + 0.03);
    // 順番の差はごく小さく加える(似た画があるときの決め手)
    return d + 0.3 * Math.abs(length(u) - length(r)) + 0.0008 * Math.abs(i - j);
  }
  // 合計のずれが最も小さくなる組み合わせ(ハンガリー法)
  function assign(cost) {
    var n = cost.length, u = [], v = [], p = [], way = [], i, j;
    for (i = 0; i <= n; i++) { u[i] = v[i] = p[i] = way[i] = 0; }
    for (i = 1; i <= n; i++) {
      p[0] = i;
      var j0 = 0, minv = [], used = [];
      for (j = 0; j <= n; j++) { minv[j] = Infinity; used[j] = false; }
      do {
        used[j0] = true;
        var i0 = p[j0], delta = Infinity, j1 = 0;
        for (j = 1; j <= n; j++) {
          if (used[j]) continue;
          var cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
          if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
          if (minv[j] < delta) { delta = minv[j]; j1 = j; }
        }
        for (j = 0; j <= n; j++) {
          if (used[j]) { u[p[j]] += delta; v[j] -= delta; }
          else minv[j] -= delta;
        }
        j0 = j1;
      } while (p[j0] !== 0);
      do { var prev = way[j0]; p[j0] = p[prev]; j0 = prev; } while (j0);
    }
    var result = [];
    for (j = 1; j <= n; j++) result[p[j] - 1] = j - 1;
    return result;
  }
  function match(user, ref) {
    var n = Math.max(user.length, ref.length), cost = [];
    for (var i = 0; i < n; i++) {
      cost.push([]);
      for (var j = 0; j < n; j++) {
        cost[i].push(user[i] && ref[j] ? Math.min(pairCost(user[i], ref[j], i, j), NO_MATCH) : NO_MATCH);
      }
    }
    return assign(cost).map(function (j, i) { return { u: i, r: j, cost: cost[i][j] }; })
      .filter(function (m) { return m.cost < NO_MATCH; })
      .sort(function (a, b) { return a.u - b.u; });
  }
  function isReversed(u, r) {
    var forward = formDist(u, r), backward = formDist(u.slice().reverse(), r);
    return backward < forward * 0.7 && forward - backward > 0.015;
  }

  function transform(list, scale, tx, ty) {
    return list.map(function (s) {
      return s.map(function (p) { return { x: p.x * scale + tx, y: p.y * scale + ty }; });
    });
  }
  function clampScale(s) { return Math.max(0.4, Math.min(2.5, s)); }
  // 字全体の大きさと位置を手本に合わせる(大きさと位置は「全体のバランス」で別に採点する)
  function alignByBounds(user, ref) {
    var a = bounds(user), b = bounds(ref);
    var s = a.diag ? clampScale(b.diag / a.diag) : 1;
    return transform(user, s, b.cx - a.cx * s, b.cy - a.cy * s);
  }
  // 当てはまった画だけを使って合わせ直す(書き忘れや余分な線の影響を受けないようにする)
  function alignByPairs(user, ref, pairs) {
    var us = [], rs = [];
    pairs.forEach(function (m) {
      var s = isReversed(user[m.u], ref[m.r]) ? user[m.u].slice().reverse() : user[m.u];
      us = us.concat(s);
      rs = rs.concat(ref[m.r]);
    });
    var cu = centroid(us), cr = centroid(rs), top = 0, bottom = 0;
    for (var i = 0; i < us.length; i++) {
      var x = us[i].x - cu.x, y = us[i].y - cu.y;
      top += x * (rs[i].x - cr.x) + y * (rs[i].y - cr.y);
      bottom += x * x + y * y;
    }
    var scale = bottom ? clampScale(top / bottom) : 1;
    return transform(user, scale, cr.x - cu.x * scale, cr.y - cu.y * scale);
  }

  /* ---------- 1画ごとの形 ---------- */
  function angle(s) {
    return Math.atan2(s[s.length - 1].y - s[0].y, s[s.length - 1].x - s[0].x) * 180 / Math.PI;
  }
  function judgeStroke(u, r) {
    var cu = centroid(u), cr = centroid(r), lu = length(u), lr = length(r);
    var ratio = Math.max(lu, 0.001) / lr;
    var offset = dist(cu, cr);
    var bend = formDist(u, r) / Math.max(lr, 0.15);
    var parts = [grade(offset, 0.02, 0.12), grade(bend, 0.05, 0.28), grade(Math.abs(Math.log(ratio)), 0.1, 0.6)];
    var average = parts[0] * 0.35 + parts[1] * 0.4 + parts[2] * 0.25;
    // 1つでも大きくずれていると点が下がる
    var score = average * 0.7 + Math.min.apply(null, parts) * 0.3;

    var notes = [];
    if (offset > 0.05) {
      var dx = cu.x - cr.x, dy = cu.y - cr.y;
      var where = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "右" : "左") : (dy > 0 ? "下" : "上");
      notes.push("位置が" + where + "にずれています");
    }
    if (ratio < 0.78) notes.push("短いです");
    else if (ratio > 1.28) notes.push("長いです");
    var tilted = false;
    if (dist(r[0], r[N - 1]) / lr > 0.85) {
      var diff = angle(u) - angle(r);
      diff = ((diff + 540) % 360) - 180;
      if (Math.abs(diff) > 10) {
        tilted = true;
        // 横画は、右上がりの強さで伝える(画面は下向きがプラス)
        if (Math.abs(angle(r)) < 30) notes.push(diff < 0 ? "右上がりが強すぎます" : "右上がりが足りません");
        else notes.push("かたむきがちがいます");
      }
    }
    if (!tilted && bend > 0.13) notes.push("曲がり方や、はねの形がちがいます");
    return { score: score, notes: notes };
  }

  // 順番どおりに書けた画(いちばん長い、番号が増えていく並び)
  function inOrder(seq) {
    var best = [];
    seq.forEach(function (value, i) {
      var chain = [i];
      for (var j = 0; j < i; j++) {
        if (seq[j] < value && best[j].length + 1 > chain.length) chain = best[j].concat(i);
      }
      best.push(chain);
    });
    return best.reduce(function (a, b) { return b.length > a.length ? b : a; }, []);
  }

  // まちがえた画の数だけ引く。画数の多い字でも、1か所で each 点以上は下がる
  function deduct(max, wrong, most, each) {
    return Math.max(0, Math.round(max - wrong * Math.max(each, max / most)));
  }

  function balance(user, ref) {
    var a = bounds(user), b = bounds(ref);
    var size = a.diag / b.diag || 0.001;
    var offset = Math.hypot(a.cx - b.cx, a.cy - b.cy);
    var shape = ((a.w + 0.02) / (a.h + 0.02)) / ((b.w + 0.02) / (b.h + 0.02));
    var notes = [];
    if (size < 0.82) notes.push("字が小さいです。マスいっぱいに書きましょう");
    else if (size > 1.15) notes.push("字が大きいです。まわりに少しすき間をあけましょう");
    if (offset > 0.06) notes.push("字がマスの中心からずれています。十字の線を目安にしましょう");
    if (shape > 1.18) notes.push("字が横長になっています");
    else if (shape < 0.85) notes.push("字が縦長になっています");
    var score = (grade(Math.abs(Math.log(size)), 0.1, 0.55) +
                 grade(offset, 0.035, 0.2) +
                 grade(Math.abs(Math.log(shape)), 0.1, 0.5)) / 3;
    return { score: score, notes: notes };
  }

  /**
   * @param userStrokes 書いた線(書いた順) [[{x, y}]]
   * @param refStrokes  手本の画(正しい書き順) [[{x, y}]]
   */
  function score(userStrokes, refStrokes) {
    // うっかり付いた小さな点は数えない。kept は元の線の番号
    var kept = [];
    userStrokes.forEach(function (s, i) { if (length(s) >= 0.012) kept.push(i); });
    var raw = kept.map(function (i) { return resample(userStrokes[i]); });
    var ref = refStrokes.map(resample);
    var result = {
      total: 0, pass: false,
      parts: { shape: 0, order: 0, direction: 0, balance: 0 },
      count: { written: raw.length, expected: ref.length },
      strokes: [],             // 書いた線ごと: {index, ref(何画目か。なければ null), score}
      notes: []
    };
    if (!raw.length) return result;

    var aligned = alignByBounds(raw, ref);
    var pairs = match(aligned, ref);
    if (pairs.length) {
      aligned = alignByPairs(raw, ref, pairs);
      pairs = match(aligned, ref);
    }
    var most = Math.max(raw.length, ref.length);
    var ordered = inOrder(pairs.map(function (m) { return m.r; }));

    var shapeSum = 0, rightWay = 0, strokeNotes = [], orderNotes = [], directionNotes = [];
    var byUser = {};
    pairs.forEach(function (m, k) {
      var u = aligned[m.u], reversed = isReversed(u, ref[m.r]);
      if (reversed) {
        u = u.slice().reverse();
        directionNotes.push({ r: m.r, text: (m.r + 1) + "画目: 書く向きが逆です" });
      } else rightWay++;
      var judged = judgeStroke(u, ref[m.r]);
      shapeSum += judged.score;
      byUser[m.u] = { ref: m.r, score: judged.score };
      if (judged.notes.length) strokeNotes.push({ r: m.r, score: judged.score, text: (m.r + 1) + "画目: " + judged.notes.join("。") });
      if (ordered.indexOf(k) === -1) {
        orderNotes.push({ r: m.r, text: (m.r + 1) + "画目の線を、" + (m.u + 1) + "番目に書いています" });
      }
    });
    raw.forEach(function (s, i) {
      var hit = byUser[i];
      result.strokes.push({ index: kept[i], ref: hit ? hit.ref : null, score: hit ? hit.score : 0 });
    });

    var whole = balance(raw, ref);
    var parts = result.parts;
    parts.shape = Math.round(POINTS.shape * shapeSum / most);
    parts.order = deduct(POINTS.order, most - ordered.length, most, 6);
    parts.direction = deduct(POINTS.direction, most - rightWay, most, 4);
    // 手本と当てはまらない線には、バランスの点もつけない
    parts.balance = Math.round(POINTS.balance * whole.score * pairs.length / most);
    result.total = parts.shape + parts.order + parts.direction + parts.balance;

    var notes = result.notes;
    if (raw.length !== ref.length) {
      notes.push("画数がちがいます(手本は" + ref.length + "画、書いた線は" + raw.length + "本)");
      result.total = Math.min(result.total, PASS - 1);
    }
    var missing = ref.map(function (s, j) { return j; }).filter(function (j) {
      return !pairs.some(function (m) { return m.r === j; });
    });
    if (missing.length) {
      notes.push("見つからない画: " + missing.map(function (j) { return (j + 1) + "画目"; }).join("、"));
      result.total = Math.min(result.total, PASS - 1);
    }
    function byRef(a, b) { return a.r - b.r; }
    function text(n) { return n.text; }
    result.notes = notes.concat(
      orderNotes.sort(byRef).map(text),
      directionNotes.sort(byRef).map(text),
      whole.notes,
      strokeNotes.sort(function (a, b) { return a.score - b.score; }).map(text)
    );
    result.pass = result.total >= PASS;
    return result;
  }

  window.KanjiScore = { score: score, points: POINTS, pass: PASS };
})();
