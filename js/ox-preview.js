/*!
 * ox-preview.js —— 从 index.html 的「ox 文本生图」管线抽取出来的独立预览引擎。
 *
 * 来源对应：
 *   index.html [JS-02] 常量定义
 *   index.html [JS-04] 图片预加载（只保留 Notes/0 一套样式 + Bar.png）
 *   index.html [JS-05] normalize / expandRepeat / getGapFactor
 *   index.html [JS-06] parseGlobal（ox 解析）
 *   index.html [JS-07] 音符几何（buildRowSliders / getElementBounds / getElementCenter）
 *   index.html [JS-08] layoutLine（行布局）
 *   index.html [JS-09] drawLine（只保留 ox 用得到的绘制分支）
 *   index.html [JS-14] renderNow 的 ox 分支 + mergeViewActive 的合成逻辑
 *
 * 删掉了 TJA 解析 / 分支视图 / 皮肤切换 / 标题栏 / 统计 / 名牌等与
 * random.txt 记录无关的部分，保证同一段 ox 文本画出来的结果与主页面一致。
 *
 * 对外接口（挂在 window.OxPreview 上）：
 *   OxPreview.ready                    Promise，素材加载完成
 *   OxPreview.render(text, options)    解析 + 布局 + 合成，返回 { canvas, ... }
 *   OxPreview.DIFFICULTIES              random.txt 的难度前缀表
 *   OxPreview.parseRandomText(text)    把 random.txt 全文解析成记录数组
 *   OxPreview.buildRandomText(records) 把记录数组写回 random.txt 文本
 */
(function (global) {
  'use strict';

  /* ==================== 常量（对应 index.html [JS-02]） ==================== */
  var IMG_SMALL = 106,
    IMG_BIG = 160,
    IMG_BOMB = 200,
    IMG_BALLOON_W = 253,
    IMG_BALLOON_H = 106,
    IMG_SWEET_POTATO_W = 288,
    IMG_SWEET_POTATO_H = 170,
    IMG_BELL = { w: 150, h: 175, centerFromBottom: 75 },
    IMG_RATTLE = { w: 160, h: 235, centerFromTop: 80 },
    IMG_NINJA_O = { w: 158, h: 151 },
    IMG_NINJA_X = { w: 112, h: 112 },
    IMG_NINJA_BIG_O = { w: 201, h: 219 },
    IMG_NINJA_BIG_X = { w: 188, h: 189 },
    IMG_NINJA_BALLOON = { w: 191, h: 160 },
    IMG_NINJA_DRUMROLL = { w: 213, h: 160 },
    IMG_HUGE = 305;

  var DEFAULT_GAP = 90,
    FIXED_HEIGHT = 195,
    DECORATION_BLACK = 6,
    DECORATION_GRAY = 40,
    ROW_TOTAL_HEIGHT = FIXED_HEIGHT + DECORATION_BLACK + DECORATION_GRAY,
    EXTRA_GAP_SAME_BRANCH = 100,
    BARLINE_OFF_ALPHA = 0.35,
    DEFAULT_ROW_SPACING = 0.73,
    CANVAS_CENTER_Y = 97.5;

  /* 素材（index.html 的 styleImages[0]：img/Notes/0/*.png） */
  var NOTE_TYPES = ['o', 'x', 'oo', 'xx', 'c1', 'c2', 'c3', 'cc', 'l1', 'll1', 'l2', 'll2',
    'l3', 'll3', 'bomb', 'ox', 'a', 't1', 't2', 't3', 'p', 's', 'r', 'y', 'u', 'yy',
    'uu', 'i', 'ii'];

  /* 中文映射（对应 index.html [JS-18] 的 OFFICIAL_MAP_CATEGORIES + 插件里的补充项） */
  var CHINESE_NOTE_MAP = {
    /* 两仪四象八卦 */
    '乾': 'ooo', '天': 'ooo', '兑': 'oox', '泽': 'oox', '离': 'oxo', '火': 'oxo',
    '震': 'oxx', '雷': 'oxx', '巽': 'xoo', '风': 'xoo', '坎': 'xox', '水': 'xox',
    '艮': 'xxo', '山': 'xxo', '坤': 'xxx', '地': 'xxx', '太阳': 'oo', '少阴': 'ox',
    '少阳': 'xo', '太阴': 'xx', '阳': 'o', '阴': 'x',
    /* 六十四卦 */
    '重乾': 'oooooo', '夬': 'ooooox', '大有': 'ooooxo', '大壮': 'ooooxx',
    '小畜': 'oooxoo', '需': 'oooxox', '大畜': 'oooxxo', '泰': 'oooxxx',
    '履': 'ooxooo', '重兑': 'ooxoox', '睽': 'ooxoxo', '归妹': 'ooxoxx',
    '中孚': 'ooxxoo', '节': 'ooxxox', '损': 'ooxxxo', '临': 'ooxxxx',
    '同人': 'oxoooo', '革': 'oxooox', '重离': 'oxooxo', '丰': 'oxooxx',
    '家人': 'oxoxoo', '既济': 'oxoxox', '贲': 'oxoxxo', '明夷': 'oxoxxx',
    '无妄': 'oxxooo', '随': 'oxxoox', '噬嗑': 'oxxoxo', '重震': 'oxxoxx',
    '益': 'oxxxoo', '屯': 'oxxxox', '颐': 'oxxxxo', '复': 'oxxxxx',
    '姤': 'xooooo', '大过': 'xoooox', '鼎': 'xoooxo', '恒': 'xoooxx',
    '重巽': 'xooxoo', '井': 'xooxox', '蛊': 'xooxxo', '升': 'xooxxx',
    '讼': 'xoxooo', '困': 'xoxoox', '未济': 'xoxoxo', '解': 'xoxoxx',
    '涣': 'xoxxoo', '重坎': 'xoxxox', '蒙': 'xoxxxo', '师': 'xoxxxx',
    '遁': 'xxoooo', '咸': 'xxooox', '旅': 'xxooxo', '小过': 'xxooxx',
    '渐': 'xxoxoo', '蹇': 'xxoxox', '重艮': 'xxoxxo', '谦': 'xxoxxx',
    '否': 'xxxooo', '萃': 'xxxoox', '晋': 'xxxoxo', '豫': 'xxxoxx',
    '观': 'xxxxoo', '比': 'xxxxox', '剥': 'xxxxxo', '重坤': 'xxxxxx',
    /* 象形文字 */
    '董': 'xxxxooooxx', '描': 'xxxxoooo', '猫': 'xxxxoooo', '喵': 'oxxoooo',
    '俉': 'xooooo', '昊': 'ooooo', '倡': 'xoooo', '田': 'oooo', '偘': 'xooo',
    '卓': 'xoox', '若': 'xxxo', '并': 'xxox',
    '品': 'ooo', '目': 'ooo', '卉': 'xxx', '有': 'xoo', '侣': 'xoo',
    '卤': 'xox', '佑': 'xxo', '早': 'oox', '咕': 'oxo', '吽': 'oxx',
    '叶': 'ox', '右': 'xo', '吕': 'oo', '日': 'oo', '回': 'oo',
    '爻': 'xx', '艹': 'xx', '口': 'o', '乂': 'x',
    /* 其他 */
    '↖': 'ox', '↗': 'ox', '↘': 'xo', '↙': 'xo', '滚红': 'oo', '滚蓝': 'xx',
    '外': 'ox', '内': 'xo', '咚': 'o', '咔': 'x', 'd': 'o', 'D': 'O',
    'k': 'x', 'K': 'X', '红': 'o', '蓝': 'x', '紫': 'Q', 'ど': 'o', 'ド': 'o',
    'コ': 'o', 'か': 'x', 'カ': 'x', '面': 'o', '边': 'x', '🥵': 'o', '🥶': 'x',
    '🔴': 'o', '🔵': 'x', '愤怒': 'o', '平静': 'x', '偶': 'o', '像': 'x',
    '普': 'n', '玄': 'e', '进': 'e', '达': 'm'
  };
  var CHINESE_KEYS = Object.keys(CHINESE_NOTE_MAP).sort(function (a, b) {
    return b.length - a.length;
  });

  /* ==================== 素材加载（对应 [JS-04]） ==================== */
  var images = Object.create(null);
  var barImage = new Image();
  var barReady = false;
  var barBranchImage = new Image();
  var barBranchReady = false;
  var readyPromise = null;

  function loadImage(src) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { resolve(null); };
      img.src = src;
    });
  }

  function ready() {
    if (readyPromise) return readyPromise;
    var jobs = NOTE_TYPES.map(function (type) {
      return loadImage('img/Notes/0/' + type + '.png').then(function (img) {
        images[type] = img;
      });
    });
    jobs.push(loadImage('img/Bar.png').then(function (img) {
      if (img) {
        barImage = img;
        barReady = true;
      }
    }));
    jobs.push(loadImage('img/Bar_Branch.png').then(function (img) {
      if (img) {
        barBranchImage = img;
        barBranchReady = true;
      }
    }));
    readyPromise = Promise.all(jobs).then(function () { return true; });
    return readyPromise;
  }
  ready();

  /* ==================== 文本工具（对应 [JS-05]） ==================== */
  function replaceChineseNotes(str) {
    var lines = str.split('\n');
    var resultLines = lines.map(function (line) {
      if (line.trimStart().indexOf('标注') === 0) return line;
      var result = line;
      for (var i = 0; i < CHINESE_KEYS.length; i++) {
        var ch = CHINESE_KEYS[i];
        if (result.indexOf(ch) !== -1) {
          result = result.split(ch).join(CHINESE_NOTE_MAP[ch]);
        }
      }
      return result;
    });
    return resultLines.join('\n');
  }

  function normalize(s) {
    var lines = s.split('\n');
    var resultLines = lines.map(function (line) {
      if (line.trimStart().indexOf('标注') === 0) return line;
      return line
        .replace(/（/g, '(')
        .replace(/）/g, ')')
        .replace(/【/g, '[')
        .replace(/】/g, ']')
        .replace(/｛/g, '{')
        .replace(/｝/g, '}')
        .replace(/，/g, ' ')
        .replace(/,/g, ' ')
        .replace(/＜/g, '<')
        .replace(/＞/g, '>')
        .replace(/〈/g, '<')
        .replace(/〉/g, '>')
        .replace(/A/g, 'a')
        .replace(/S/g, 's')
        .replace(/H/g, 'h')
        .replace(/R/g, 'r')
        .replace(/T/g, 't')
        .replace(/B/g, 'b')
        .replace(/P/g, 'p')
        .replace(/E/g, 'e')
        .replace(/M/g, 'm')
        .replace(/G/g, 'g')
        .replace(/q/g, 'Q');
    });
    return resultLines.join('\n');
  }

  function getGapFactor(a, b) {
    var r = 1;
    var set = new Set();
    for (var i = 1; i < b.length; i++) {
      if (typeof b[i] === 'object' && b[i].id != null) set.add(b[i].id);
    }
    for (var j = 1; j < a.length; j++) {
      if (typeof a[j] === 'object' && a[j].id != null && set.has(a[j].id)) {
        r *= a[j].value;
      }
    }
    return r;
  }

  function expandRepeat(s) {
    var result = s;
    var changed = true;
    while (changed) {
      changed = false;
      result = result.replace(/<([^<>]*)>(\d+)/g, function (match, content, count) {
        changed = true;
        return content.repeat(parseInt(count, 10));
      });
    }
    return result;
  }

  function getSpecialBgColor(styleCode) {
    switch (styleCode) {
      case '': return '#900000';
      case 'e': return '#205371';
      case 'm': return '#852071';
      case 'eg': return '#543F5D';
      case 'mg': return '#B90C5D';
      default: return '#900000';
    }
  }

  function getGogoBgColor(branchType, gogo) {
    if (gogo) {
      if (branchType === 'M') return '#B90C5D';
      if (branchType === 'E') return '#543F5D';
      return '#900000';
    }
    if (branchType === 'M') return '#852071';
    if (branchType === 'E') return '#205371';
    return '#272727';
  }

  /* ==================== ox 解析（对应 [JS-06]） ==================== */
  function parseGlobal(input) {
    /* 标注行正文换成私有区占位符：不参与 normalize / expandRepeat。
       只去掉尾随空白，“标注”与文字之间的空格保留（与脚本版一致）。 */
    var annotationTexts = [];
    var protectedInput = String(input).split('\n').map(function (line) {
      var stripped = line.replace(/^[ \t]*/, '');
      if (stripped.indexOf('标注') !== 0) return line;
      annotationTexts.push(stripped.slice(2).replace(/[ \t]+$/, ''));
      return '标注\ue000' + (annotationTexts.length - 1) + '\ue001';
    }).join('\n');
    function annotationText(holder) {
      var matched = String(holder).trim().match(/^\ue000([0-9]+)\ue001$/);
      if (!matched) return String(holder).trim();
      var idx = parseInt(matched[1], 10);
      return (idx >= 0 && idx < annotationTexts.length) ? annotationTexts[idx] : '';
    }
    var norm = expandRepeat(normalize(protectedInput));
    var rows = [];
    var cur = [];
    var typeStack = [],
      factStack = [];
    var pendHigh = false,
      pendBar = false,
      pendTransparent = false,
      pendBarBranch = false,
      pendBarTransparent = false,
      bracketIdCounter = 0;
    var curlLeftStack = [],
      sliderStack = [],
      curlIntervals = [];
    var globalIdx = 0;
    var lineStartIndex = 0;
    var currentBgMode = 'n';

    function push(e) {
      cur.push(e);
      globalIdx++;
      if (globalIdx > 1) curlIntervals.push(1);
    }

    function applyCurl(left, factor) {
      var right = globalIdx - 1;
      if (right < left) return;
      for (var i = left; i <= right - 1; i++) {
        if (i < curlIntervals.length) curlIntervals[i] *= factor;
      }
    }

    for (var i = 0; i < norm.length; i++) {
      var ch = norm[i];

      /* 标注行：整行跳过，正文挂到上一行的音符上 */
      if (i === lineStartIndex && ch === '标' && i + 1 < norm.length && norm[i + 1] === '注') {
        var newlineIdx = norm.indexOf('\n', i);
        if (newlineIdx === -1) {
          var annotateStr = annotationText(norm.slice(i + 2));
          var lastElements = rows.slice().reverse().find(function (r) { return r.length > 0; }) || [];
          if (lastElements.length) {
            var chars = Array.from(annotateStr);
            var idx = 0;
            for (var ei = 0; ei < lastElements.length; ei++) {
              var el0 = lastElements[ei];
              if (el0.type !== 'space' && el0.type !== 'sliderBody' &&
                  el0.type !== 'bigSliderBody' && el0.type !== 'balloonBody') {
                if (idx < chars.length) el0.annotation = chars[idx++];
                else break;
              }
            }
          }
          break;
        }
        var annotateStr2 = annotationText(norm.slice(i + 2, newlineIdx));
        var lastElements2 = rows.slice().reverse().find(function (r) { return r.length > 0; }) || [];
        if (lastElements2.length) {
          var chars2 = Array.from(annotateStr2);
          var idx2 = 0;
          for (var ej = 0; ej < lastElements2.length; ej++) {
            var el1 = lastElements2[ej];
            if (el1.type !== 'space' && el1.type !== 'sliderBody' &&
                el1.type !== 'bigSliderBody' && el1.type !== 'balloonBody') {
              if (idx2 < chars2.length) el1.annotation = chars2[idx2++];
              else break;
            }
          }
        }
        i = newlineIdx - 1;
        continue;
      }

      /* 染色标记（n / g / e / m / eg / mg） */
      var marker = null;
      if (i + 1 < norm.length && norm[i] === 'e' && norm[i + 1] === 'g') {
        marker = 'eg';
      } else if (i + 1 < norm.length && norm[i] === 'm' && norm[i + 1] === 'g') {
        marker = 'mg';
      } else if (ch === 'n' || ch === 'g' || ch === 'e' || ch === 'm') {
        marker = ch;
      }
      if (marker) {
        currentBgMode = marker;
        i += marker.length - 1;
        continue;
      }

      /* 巨大音符：hO / ho → hugeO，hX / hx → hugeX */
      if (ch === 'h' && i + 1 < norm.length && 'OoXx'.indexOf(norm[i + 1]) !== -1) {
        var nextCh = norm[i + 1];
        var hugeType = (nextCh === 'O' || nextCh === 'o') ? 'hugeO' : 'hugeX';
        var hugeEl = {
          type: hugeType,
          pathFactors: [1].concat(factStack),
          highlight: false,
          hasBar: false,
          curlGapToNext: 1
        };
        if (pendHigh) { hugeEl.highlight = true; pendHigh = false; }
        if (pendTransparent) { hugeEl.transparent = true; pendTransparent = false; }
        if (pendBar) {
          hugeEl.hasBar = true;
          if (pendBarBranch) hugeEl.barBranch = true;
          if (pendBarTransparent) hugeEl.barTransparent = true;
          pendBar = false;
          pendBarBranch = false;
          pendBarTransparent = false;
        }
        if (currentBgMode !== 'n') hugeEl.bgColor = getSpecialBgColor(currentBgMode);
        push(hugeEl);
        i++;
        continue;
      }

      if (ch === '\n') {
        while (sliderStack.length) sliderStack.pop().el.hasTail = false;
        rows.push(cur);
        cur = [];
        if ('()[]{}'.indexOf(ch) === -1) {
          pendHigh = false;
          pendBar = false;
        }
        lineStartIndex = i + 1;
        continue;
      }
      if (ch === '*') { pendHigh = true; continue; }
      if (ch === '~') { pendTransparent = true; continue; }
      if (ch === '|' || ch === '/' || ch === '\\') {
        /* *| 分支样式小节线、~| 半透明小节线：修饰符在小节线处消费 */
        pendBar = true;
        pendBarBranch = pendHigh;
        pendBarTransparent = pendTransparent;
        pendHigh = false;
        pendTransparent = false;
        continue;
      }

      if ('oxOXcC -+=lLbQatpsuryYUiI'.indexOf(ch) !== -1 || ch === ' ') {
        var elType;
        if (ch !== ' ' && '-=+'.indexOf(ch) === -1 && ch !== 'l' && ch !== 'L' && ch !== 't') {
          while (sliderStack.length) {
            var top = sliderStack.pop();
            top.el.hasTail = false;
          }
        }
        if (ch === ' ') elType = 'space';
        else if (ch === '-') elType = 'sliderBody';
        else if (ch === '=') elType = 'bigSliderBody';
        else if (ch === '+') elType = 'balloonBody';
        else if (ch === 'p') elType = 'sweetPotato';
        else if (ch === 'b') elType = 'bomb';
        else if (ch === 'Q') elType = 'oxnote';
        else if (ch === 'a') elType = 'invisible';
        else if (ch === 't') elType = 'timer';
        else if (ch === 'C') elType = 'colorballoon';
        else if (ch === 's') elType = 'bell';
        else if (ch === 'r') elType = 'rattle';
        else if (ch === 'y') elType = 'ninjaO';
        else if (ch === 'u') elType = 'ninjaX';
        else if (ch === 'Y') elType = 'ninjaBigO';
        else if (ch === 'U') elType = 'ninjaBigX';
        else if (ch === 'i') elType = 'ninjaBalloon';
        else if (ch === 'I') elType = 'ninjaDrumroll';
        else elType = ch;

        var el = {
          type: elType,
          pathFactors: [1].concat(factStack),
          highlight: false,
          hasBar: false,
          curlGapToNext: 1
        };
        if (currentBgMode !== 'n') el.bgColor = getSpecialBgColor(currentBgMode);
        if (pendHigh) {
          if (ch !== ' ') el.highlight = true;
          pendHigh = false;
        }
        if (elType === 'invisible') el.transparent = true;
        if (pendBar) {
          el.hasBar = true;
          if (pendBarBranch) el.barBranch = true;
          if (pendBarTransparent) el.barTransparent = true;
          pendBar = false;
          pendBarBranch = false;
          pendBarTransparent = false;
        }

        if (ch === 'l' || ch === 'L' || ch === 't') {
          var isBig = ch === 'L';
          var isTimer = ch === 't';
          el.isSlider = true;
          el.isBalloon = false;
          el.isBig = isBig;
          if (isTimer) el.sliderType = 'timer';
          if (sliderStack.length === 0 ||
              sliderStack[sliderStack.length - 1].pairChar !== ch) {
            var id = bracketIdCounter++;
            el.sliderRole = 'head';
            el.sliderId = id;
            el.hasTail = true;
            el.pairChar = ch;
            sliderStack.push({ el: el, id: id, pairChar: ch });
          } else {
            var head = sliderStack.pop();
            el.sliderRole = 'tail';
            el.pairId = head.id;
            el.pairChar = ch;
          }
        }

        if (pendTransparent) {
          if (elType !== 'space' && elType !== 'sliderBody' &&
              elType !== 'bigSliderBody' && elType !== 'balloonBody') {
            el.transparent = true;
          }
          pendTransparent = false;
        }

        push(el);
        continue;
      }

      if (ch === '(') {
        typeStack.push('(');
        factStack.push({ value: 2 / 3, id: bracketIdCounter++ });
        continue;
      } else if (ch === '[') {
        typeStack.push('[');
        factStack.push({ value: 1 / 2, id: bracketIdCounter++ });
        continue;
      } else if (ch === '{') {
        curlLeftStack.push({ startGlobalIndex: globalIdx });
        continue;
      }

      if (ch === ')' || ch === ']' || ch === '}') {
        if (ch === '}') {
          var j = i + 1, num = '';
          while (j < norm.length && (/[0-9.]/.test(norm[j]))) {
            if (norm[j] !== '\n') num += norm[j];
            j++;
          }
          var y = parseFloat(num) || 16, f = 16 / y;
          if (curlLeftStack.length) {
            var topCurl = curlLeftStack[curlLeftStack.length - 1];
            var left = topCurl.startGlobalIndex;
            if (globalIdx - left === 1 && curlLeftStack.length >= 2) {
              var second = curlLeftStack[curlLeftStack.length - 2];
              applyCurl(second.startGlobalIndex, f);
              curlLeftStack.splice(curlLeftStack.length - 2, 1);
            } else {
              applyCurl(left, f);
              curlLeftStack.pop();
            }
          }
          i = j - 1;
        } else {
          var expected = ch === ')' ? '(' : '[';
          var typeIdx = typeStack.lastIndexOf(expected);
          if (typeIdx !== -1) {
            typeStack.splice(typeIdx, 1);
            factStack.splice(typeIdx, 1);
          }
        }
        continue;
      }

      pendHigh = false;
      pendBar = false;
    }

    while (sliderStack.length) sliderStack.pop().el.hasTail = false;
    var lastLineText = norm.slice(lineStartIndex).trim();
    if (lastLineText.indexOf('标注') === 0) {
      cur = [];
      var annotateStr3 = annotationText(lastLineText.slice(2));
      var lastElements3 = rows.slice().reverse().find(function (r) { return r.length > 0; }) || [];
      if (lastElements3.length) {
        var chars3 = Array.from(annotateStr3);
        var idx3 = 0;
        for (var ek = 0; ek < lastElements3.length; ek++) {
          var el3 = lastElements3[ek];
          if (el3.type !== 'space' && el3.type !== 'sliderBody' &&
              el3.type !== 'bigSliderBody' && el3.type !== 'balloonBody') {
            if (idx3 < chars3.length) el3.annotation = chars3[idx3++];
            else break;
          }
        }
      }
    } else if (cur.length) {
      rows.push(cur);
    }

    var idx4 = 0;
    for (var ri = 0; ri < rows.length; ri++) {
      var r = rows[ri];
      for (var ci = 0; ci < r.length; ci++) {
        r[ci].curlGapToNext = idx4 < curlIntervals.length ? curlIntervals[idx4++] : 1;
      }
    }
    return rows;
  }

  /* ==================== 音符几何（对应 [JS-07]） ==================== */
  function buildRowSliders(elements) {
    var sliders = [], balloons = [];
    var sliderMap = new Map(), balloonMap = new Map();
    for (var i = 0; i < elements.length; i++) {
      var el = elements[i];
      if (el.isSlider) {
        var id = el.sliderId != null ? el.sliderId : el.pairId;
        if (!sliderMap.has(id)) {
          sliderMap.set(id, { sliderId: id, headIdx: -1, tailIdx: -1, isBig: el.isBig });
        }
        var obj = sliderMap.get(id);
        if (el.sliderRole === 'head') obj.headIdx = i;
        if (el.sliderRole === 'tail') obj.tailIdx = i;
      }
      if (el.isBalloon) {
        var bid = el.sliderId != null ? el.sliderId : el.pairId;
        if (!balloonMap.has(bid)) {
          balloonMap.set(bid, { sliderId: bid, headIdx: -1, tailIdx: -1, isBalloon: true });
        }
        var bobj = balloonMap.get(bid);
        if (el.sliderRole === 'head') bobj.headIdx = i;
        if (el.sliderRole === 'tail') bobj.tailIdx = i;
      }
    }
    sliderMap.forEach(function (v) { sliders.push(v); });
    balloonMap.forEach(function (v) { balloons.push(v); });
    return { sliders: sliders, balloons: balloons };
  }

  function getElementBounds(el, pos) {
    if (el.type === 'bell') {
      var bl = pos + IMG_SMALL / 2 - IMG_BELL.w / 2;
      return { left: bl, right: bl + IMG_BELL.w };
    }
    if (el.type === 'rattle') {
      var rl = pos + IMG_SMALL / 2 - IMG_RATTLE.w / 2;
      return { left: rl, right: rl + IMG_RATTLE.w };
    }
    if (el.type === 'ninjaO' || el.type === 'ninjaX' ||
        el.type === 'ninjaBigO' || el.type === 'ninjaBigX' ||
        el.type === 'ninjaBalloon' || el.type === 'ninjaDrumroll') {
      var w = 0;
      if (el.type === 'ninjaO') w = IMG_NINJA_O.w;
      if (el.type === 'ninjaX') w = IMG_NINJA_X.w;
      if (el.type === 'ninjaBigO') w = IMG_NINJA_BIG_O.w;
      if (el.type === 'ninjaBigX') w = IMG_NINJA_BIG_X.w;
      if (el.type === 'ninjaBalloon') w = IMG_NINJA_BALLOON.w;
      if (el.type === 'ninjaDrumroll') w = IMG_NINJA_DRUMROLL.w;
      var nl = pos + IMG_SMALL / 2 - w / 2;
      return { left: nl, right: nl + w };
    }
    if (el.type === 'hugeO' || el.type === 'hugeX') {
      var hl = pos - (IMG_HUGE - IMG_SMALL) / 2;
      return { left: hl, right: hl + IMG_HUGE };
    }
    if (el.type === 'c') {
      return { left: pos - 0.5, right: pos - 0.5 + IMG_BALLOON_W };
    }
    if (el.type === 'bomb') {
      var box = -(IMG_BOMB - IMG_SMALL) / 2;
      return { left: pos + box, right: pos + box + IMG_BOMB };
    }
    if (el.type === 'sweetPotato') {
      return { left: pos - 29, right: pos - 29 + IMG_SWEET_POTATO_W };
    }
    if (el.type === 'oxnote') {
      var oox = -(IMG_BIG - IMG_SMALL) / 2;
      return { left: pos + oox, right: pos + oox + IMG_BIG };
    }
    if (el.type === 'invisible' || el.type === 'timer') {
      return { left: pos, right: pos + IMG_SMALL };
    }
    if (el.type === 'colorballoon') {
      var cox = -(IMG_BIG - IMG_SMALL) / 2;
      return { left: pos + cox, right: pos + cox + IMG_BIG };
    }
    if (el.type === 'space') return { left: pos, right: pos + IMG_SMALL };
    if (el.type === 'sliderBody' || el.type === 'bigSliderBody' || el.type === 'balloonBody') {
      return { left: pos, right: pos + IMG_SMALL };
    }
    if (el.isSlider) {
      var isBig = el.isBig;
      if (el.sliderRole === 'head') {
        var hx = isBig ? -(IMG_BIG - IMG_SMALL) / 2 : 0;
        var hs = isBig ? IMG_BIG : IMG_SMALL;
        return { left: pos + hx, right: pos + hx + hs };
      } else if (el.sliderRole === 'tail') {
        if (isBig) {
          var tx = -(IMG_BIG - IMG_SMALL) / 2;
          return { left: pos + tx, right: pos + tx + IMG_BIG };
        }
        return { left: pos, right: pos + IMG_SMALL };
      }
    }
    if (el.isBalloon) {
      if (el.sliderRole === 'head') {
        return { left: pos - 0.5, right: pos - 0.5 + IMG_BALLOON_W };
      } else if (el.sliderRole === 'tail') {
        return { left: pos, right: pos + IMG_SMALL };
      }
    }
    var big = el.type === 'O' || el.type === 'X';
    var ox = big ? -(IMG_BIG - IMG_SMALL) / 2 : 0;
    var size = big ? IMG_BIG : IMG_SMALL;
    return { left: pos + ox, right: pos + ox + size };
  }

  function getElementCenter(el, pos) {
    if (!el) return pos + IMG_SMALL / 2;
    if (el.type === 'bell') return pos;
    if (el.type === 'rattle') return pos + IMG_SMALL / 2;
    if (el.type === 'ninjaO' || el.type === 'ninjaX' ||
        el.type === 'ninjaBigO' || el.type === 'ninjaBigX' ||
        el.type === 'ninjaBalloon' || el.type === 'ninjaDrumroll') {
      return pos + IMG_SMALL / 2;
    }
    if (el.type === 'hugeO' || el.type === 'hugeX') return pos + IMG_SMALL / 2;
    if (el.type === 'bomb' || el.type === 'oxnote') return pos + IMG_SMALL / 2;
    if (el.type === 'sweetPotato') return pos + 80;
    if (el.type === 'invisible' || el.type === 'timer') return pos + IMG_SMALL / 2;
    if (el.type === 'colorballoon') return pos + IMG_SMALL / 2;
    if (el.type === 'space' || el.type === 'sliderBody' ||
        el.type === 'bigSliderBody' || el.type === 'balloonBody') {
      return pos + IMG_SMALL / 2;
    }
    if (el.isSlider) {
      var isBig = el.isBig;
      if (el.sliderRole === 'head') {
        var hx = isBig ? -(IMG_BIG - IMG_SMALL) / 2 : 0;
        var hs = isBig ? IMG_BIG : IMG_SMALL;
        return pos + hx + hs / 2;
      } else if (el.sliderRole === 'tail') {
        if (isBig) {
          var tx = -(IMG_BIG - IMG_SMALL) / 2;
          return pos + tx + IMG_BIG / 2;
        }
        return pos + IMG_SMALL / 2;
      }
    }
    if (el.isBalloon) return pos + IMG_SMALL / 2;
    var big = el.type === 'O' || el.type === 'X';
    var ox = big ? -(IMG_BIG - IMG_SMALL) / 2 : 0;
    var size = big ? IMG_BIG : IMG_SMALL;
    return pos + ox + size / 2;
  }

  /* 长条内部一格（头 → 身 → 尾）的宽度：与普通音符共用同一套括号 / 卷曲规则。
     ( ) 是 2/3、[ ] 是 1/2；{ }N 通过 prev.curlGapToNext 改变间距（N=16 时为 1，
     12 分音为 16/12≈1.33，32 分音为 0.5）；只有相邻两个元素共享同一个括号 id
     时才按括号缩放。无括号、无花括号时保持 DEFAULT_GAP × hsScale（长度不变）。 */
  function sliderStepGap(prev, el, hsScale) {
    if (!prev) return DEFAULT_GAP * hsScale;
    return DEFAULT_GAP * hsScale *
      getGapFactor(prev.pathFactors || [1], el.pathFactors || [1]) *
      (prev.curlGapToNext || 1);
  }

  /* ==================== 行布局（对应 [JS-08]） ==================== */
  function layoutLine(elements, hsScale) {
    var pos = [];
    var pairData = buildRowSliders(elements);
    var sliders = pairData.sliders, balloons = pairData.balloons;
    var insideSet = new Set(), headSet = new Set(), tailSet = new Set(),
      tailInfoMap = new Map();
    for (var si = 0; si < sliders.length; si++) {
      var s = sliders[si];
      headSet.add(s.headIdx);
      tailSet.add(s.tailIdx);
      tailInfoMap.set(s.tailIdx, { headIdx: s.headIdx, tailIdx: s.tailIdx });
      for (var ai = s.headIdx + 1; ai < s.tailIdx; ai++) insideSet.add(ai);
    }
    for (var bi = 0; bi < balloons.length; bi++) {
      var b = balloons[bi];
      headSet.add(b.headIdx);
      tailSet.add(b.tailIdx);
      tailInfoMap.set(b.tailIdx, { headIdx: b.headIdx, tailIdx: b.tailIdx });
      for (var aj = b.headIdx + 1; aj < b.tailIdx; aj++) insideSet.add(aj);
    }

    var x = 0, prevGapSource = null;
    for (var i = 0; i < elements.length; i++) {
      var el = elements[i];
      if (headSet.has(i)) {
        if (prevGapSource) {
          x += DEFAULT_GAP * (prevGapSource.scrollFactor != null ? prevGapSource.scrollFactor : 1)
            * getGapFactor(prevGapSource.pathFactors, el.pathFactors)
            * hsScale * (prevGapSource.curlGapToNext || 1);
        }
        pos.push(x);
        prevGapSource = el;
        continue;
      }
      if (insideSet.has(i)) {
        /* 长条内部按「相邻元素的实际间距」累加：这样 ( ) / [ ] 才会作用到
           长条长度上（旧实现固定用 unitGap，括号对长条完全无效）。
           无括号时每段仍是 DEFAULT_GAP × hsScale，长度与修改前一致。 */
        pos.push(pos[i - 1] + sliderStepGap(elements[i - 1], el, hsScale));
        continue;
      }
      if (tailSet.has(i)) {
        var pair2 = tailInfoMap.get(i);
        if (pair2 && i > 0) {
          x = pos[i - 1] + sliderStepGap(elements[i - 1], el, hsScale);
        }
        pos.push(x);
        prevGapSource = el;
        continue;
      }
      if (prevGapSource) {
        x += DEFAULT_GAP * (prevGapSource.scrollFactor != null ? prevGapSource.scrollFactor : 1)
          * getGapFactor(prevGapSource.pathFactors, el.pathFactors)
          * hsScale * (prevGapSource.curlGapToNext || 1);
      }
      pos.push(x);
      prevGapSource = el;
    }

    var minX = Infinity, maxX = -Infinity, first = IMG_SMALL / 2;
    for (var gi = 0; gi < elements.length; gi++) {
      var bounds = getElementBounds(elements[gi], pos[gi]);
      if (bounds.left < minX) minX = bounds.left;
      if (bounds.right > maxX) maxX = bounds.right;
      if (gi === 0) first = pos[gi] + IMG_SMALL / 2;
    }
    if (!isFinite(minX)) {
      minX = 0;
      maxX = IMG_SMALL;
    }

    /* 染色段（与 index.html layoutLine 内联实现一致） */
    var colorSegments = [];
    var currentColor = null, segStart = null, segEnd = null;
    for (var ci = 0; ci < elements.length; ci++) {
      var cel = elements[ci];
      if (cel._virtualTail) continue;
      var cb = getElementBounds(cel, pos[ci]);
      var left = cb.left - minX;
      var right = cb.right - minX;
      var color = cel.bgColor || null;
      if (color !== currentColor) {
        if (currentColor !== null && segStart !== null && segEnd !== null) {
          colorSegments.push({ startX: segStart, endX: segEnd, color: currentColor });
        }
        currentColor = color;
        if (color !== null) {
          segStart = Math.min(left, right);
          segEnd = Math.max(left, right);
        } else {
          segStart = null;
          segEnd = null;
        }
      } else if (color !== null) {
        segStart = Math.min(segStart, left);
        segEnd = Math.max(segEnd, right);
      }
    }
    if (currentColor !== null && segStart !== null && segEnd !== null) {
      colorSegments.push({
        startX: segStart,
        endX: Math.max(segEnd, maxX - minX),
        color: currentColor
      });
    }

    var firstBarCanvasX = first - minX;
    var firstBarOriginal = null;
    for (var fi = 0; fi < elements.length; fi++) {
      if (elements[fi].hasBar) {
        var bx = pos[fi] + IMG_SMALL / 2;
        if (firstBarOriginal === null || bx < firstBarOriginal) firstBarOriginal = bx;
      }
    }
    if (firstBarOriginal !== null) firstBarCanvasX = firstBarOriginal - minX;

    return {
      elements: elements,
      positions: pos,
      minX: minX,
      maxX: maxX,
      width: maxX - minX,
      height: FIXED_HEIGHT,
      firstNoteCanvasX: first - minX,
      firstBarCanvasX: firstBarCanvasX,
      colorSegments: colorSegments.length ? colorSegments : null
    };
  }

  function invertType(t, inv) {
    if (!inv || t === 'c') return t;
    if (t === 'hugeO') return 'hugeX';
    if (t === 'hugeX') return 'hugeO';
    var map = { o: 'x', x: 'o', O: 'X', X: 'O' };
    return map[t] || t;
  }

  function smallifyType(t) {
    return t === 'O' ? 'o' : t === 'X' ? 'x' : t;
  }

  /* ==================== 行绘制（对应 [JS-09] drawLine 的 ox 分支） ==================== */
  function drawRow(canvas, layout, opts) {
    var ctx = canvas.getContext('2d');
    var showTrack = opts.showTrack !== false;
    var rowH = showTrack ? ROW_TOTAL_HEIGHT : FIXED_HEIGHT;
    var doInvert = !!opts.invert;
    var doSmallify = !!opts.smallify;

    canvas.width = Math.max(1, Math.ceil(layout.width));
    canvas.height = rowH;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    /* 空行（含纯空格行）只占高度：不画轨道、小节线、音符 */
    if (!layout.elements.length) return;

    if (showTrack) {
      /* 轨道底色（默认皮肤 getGogoBgColor('COMMON', false) = #272727） */
      ctx.fillStyle = getGogoBgColor('COMMON', false);
      ctx.fillRect(0, 0, canvas.width, FIXED_HEIGHT);

      /* <> 背景染色 */
      if (layout.colorSegments) {
        for (var segI = 0; segI < layout.colorSegments.length; segI++) {
          var seg = layout.colorSegments[segI];
          ctx.fillStyle = seg.color;
          ctx.fillRect(seg.startX, 0, seg.endX - seg.startX, FIXED_HEIGHT);
        }
      }

      ctx.fillStyle = '#000000';
      ctx.fillRect(0, FIXED_HEIGHT, canvas.width, DECORATION_BLACK);

      var grayY = FIXED_HEIGHT + DECORATION_BLACK;
      ctx.fillStyle = '#818181';
      ctx.fillRect(0, grayY, canvas.width, DECORATION_GRAY);

      /* 标注文字（灰条里） */
      if (layout.elements && layout.elements.length) {
        ctx.save();
        ctx.font = '30px "FZYuan", sans-serif';
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        var annotateY = FIXED_HEIGHT + DECORATION_BLACK + DECORATION_GRAY / 2;
        for (var an = 0; an < layout.elements.length; an++) {
          var ael = layout.elements[an];
          if (ael.annotation) {
            var acx = layout.positions[an] + IMG_SMALL / 2 - layout.minX;
            ctx.fillText(ael.annotation, acx, annotateY);
          }
        }
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    }

    /* 小节线 */
    if (opts.showBars !== false) {
      for (var bi = 0; bi < layout.elements.length; bi++) {
        var bel = layout.elements[bi];
        if (!bel.hasBar) continue;
        var bcx = layout.positions[bi] + IMG_SMALL / 2 - layout.minX;
        var barlineOff = bel.barlineEnabled === false;
        /* *| 用分支样式小节线（Bar_Branch.png）；~| 以 1/2 透明度绘制 */
        var barImg = (bel.barBranch && barBranchReady && barBranchImage.complete &&
          barBranchImage.naturalWidth > 0) ? barBranchImage : barImage;
        ctx.save();
        if (barlineOff) ctx.globalAlpha = BARLINE_OFF_ALPHA;
        else if (bel.barTransparent) ctx.globalAlpha = 0.5;
        if (barReady && barImg.complete && barImg.naturalWidth > 0) {
          var bw = barImg.naturalWidth || 5;
          var bh = Math.max(barImg.naturalHeight || 200, FIXED_HEIGHT);
          ctx.drawImage(barImg, bcx - bw / 2, CANVAS_CENTER_Y - bh / 2, bw, bh);
        }
        ctx.restore();
      }
    }

    /* 滑条 / 气球配对 */
    var pairData = buildRowSliders(layout.elements);
    var sliders = pairData.sliders, balloons = pairData.balloons;
    var ignoredIndices = new Set();
    for (var pi = 0; pi < sliders.length + balloons.length; pi++) {
      var pair = pi < sliders.length ? sliders[pi] : balloons[pi - sliders.length];
      if (pair.headIdx === -1 || pair.tailIdx === -1) continue;
      for (var ii = pair.headIdx + 1; ii < pair.tailIdx; ii++) ignoredIndices.add(ii);
    }

    var items = [];

    /* 普通音符 */
    for (var ni = 0; ni < layout.elements.length; ni++) {
      (function (i) {
        var el = layout.elements[i];
        if (el.type === 'space' || el.sliderRole === 'tail') return;
        if (ignoredIndices.has(i)) return;
        if (el.type === 'sliderBody' || el.type === 'bigSliderBody' || el.type === 'balloonBody') return;

        var dt = el.type;
        /* 长条头（l/L/t）由下面的 sliders 循环绘制，这里跳过，
           否则会先画一颗「素材缺失」的兜底圆再被贴图盖住（index.html 的现象）。 */
        if (dt === 'l' || dt === 'L' || dt === 't') return;
        var keepAsIs = dt === 'bomb' || dt === 'oxnote' || dt === 'invisible' || dt === 'timer' ||
          dt === 'colorballoon' || dt === 'sweetPotato' || dt === 'bell' || dt === 'rattle' ||
          dt === 'hugeO' || dt === 'hugeX' || dt.indexOf('ninja') === 0;
        if (!keepAsIs) {
          dt = invertType(dt, doInvert);
          if (doSmallify && dt !== 'c') dt = smallifyType(dt);
        }

        var size, ox, img;
        if (dt === 'bomb') {
          size = IMG_BOMB; ox = -(IMG_BOMB - IMG_SMALL) / 2; img = images.bomb;
        } else if (dt === 'sweetPotato') {
          size = IMG_SWEET_POTATO_W; ox = -29; img = images.p;
        } else if (dt === 'oxnote') {
          size = IMG_BIG; ox = -(IMG_BIG - IMG_SMALL) / 2; img = images.ox;
        } else if (dt === 'invisible') {
          size = IMG_SMALL; ox = 0; img = images.a;
        } else if (dt === 'timer') {
          size = IMG_SMALL; ox = 0; img = images.t1;
        } else if (dt === 'colorballoon') {
          size = IMG_BIG; ox = -(IMG_BIG - IMG_SMALL) / 2; img = images.cc;
        } else if (dt === 'bell') {
          size = IMG_SMALL; ox = -IMG_BELL.w / 2 + IMG_SMALL / 2; img = images.s;
        } else if (dt === 'rattle') {
          size = IMG_RATTLE.w; ox = IMG_SMALL / 2 - IMG_RATTLE.w / 2; img = images.r;
        } else if (dt === 'ninjaO') {
          size = IMG_NINJA_O.w; ox = IMG_SMALL / 2 - IMG_NINJA_O.w / 2; img = images.y;
        } else if (dt === 'ninjaX') {
          size = IMG_NINJA_X.w; ox = IMG_SMALL / 2 - IMG_NINJA_X.w / 2; img = images.u;
        } else if (dt === 'ninjaBigO') {
          size = IMG_NINJA_BIG_O.w; ox = IMG_SMALL / 2 - IMG_NINJA_BIG_O.w / 2; img = images.yy;
        } else if (dt === 'ninjaBigX') {
          size = IMG_NINJA_BIG_X.w; ox = IMG_SMALL / 2 - IMG_NINJA_BIG_X.w / 2; img = images.uu;
        } else if (dt === 'ninjaBalloon') {
          size = IMG_NINJA_BALLOON.w; ox = IMG_SMALL / 2 - IMG_NINJA_BALLOON.w / 2; img = images.i;
        } else if (dt === 'ninjaDrumroll') {
          size = IMG_NINJA_DRUMROLL.w; ox = IMG_SMALL / 2 - IMG_NINJA_DRUMROLL.w / 2; img = images.ii;
        } else if (dt === 'hugeO') {
          size = IMG_HUGE; ox = -(IMG_HUGE - IMG_SMALL) / 2; img = images.oo;
        } else if (dt === 'hugeX') {
          size = IMG_HUGE; ox = -(IMG_HUGE - IMG_SMALL) / 2; img = images.xx;
        } else {
          var isBig = dt === 'O' || dt === 'X';
          size = dt === 'c' ? IMG_BALLOON_W : (isBig ? IMG_BIG : IMG_SMALL);
          ox = dt === 'c' ? -0.5 : (isBig ? -(IMG_BIG - IMG_SMALL) / 2 : 0);
          img = dt === 'c' ? images.c1
            : (dt === 'o' ? images.o : dt === 'x' ? images.x
              : dt === 'O' ? images.oo : dt === 'X' ? images.xx : null);
        }

        var x = layout.positions[i] + ox;
        var transparent = el.transparent || false;

        items.push({
          order: i,
          draw: function () {
            ctx.save();
            ctx.translate(-layout.minX, 0);
            if (el.highlight) {
              ctx.shadowColor = 'white';
              ctx.shadowBlur = 20;
            }
            if (transparent) ctx.globalAlpha = 0.5;
            if (img && img.complete) {
              if (dt === 'c') {
                ctx.drawImage(img, x, CANVAS_CENTER_Y - IMG_BALLOON_H / 2, size, IMG_BALLOON_H);
              } else if (dt === 'bell') {
                ctx.drawImage(img, x, CANVAS_CENTER_Y - (IMG_BELL.h - IMG_BELL.centerFromBottom), IMG_BELL.w, IMG_BELL.h);
              } else if (dt === 'rattle') {
                ctx.drawImage(img, x, CANVAS_CENTER_Y - IMG_RATTLE.centerFromTop, IMG_RATTLE.w, IMG_RATTLE.h);
              } else if (dt === 'hugeO' || dt === 'hugeX') {
                ctx.drawImage(img, x, CANVAS_CENTER_Y - IMG_HUGE / 2, IMG_HUGE, IMG_HUGE);
              } else if (dt === 'sweetPotato') {
                ctx.drawImage(img, x, CANVAS_CENTER_Y - IMG_SWEET_POTATO_H / 2, size, IMG_SWEET_POTATO_H);
              } else if (dt === 'ninjaO') {
                ctx.drawImage(img, x, CANVAS_CENTER_Y - IMG_NINJA_O.h / 2, IMG_NINJA_O.w, IMG_NINJA_O.h);
              } else if (dt === 'ninjaX') {
                ctx.drawImage(img, x, CANVAS_CENTER_Y - IMG_NINJA_X.h / 2, IMG_NINJA_X.w, IMG_NINJA_X.h);
              } else if (dt === 'ninjaBigO') {
                ctx.drawImage(img, x, CANVAS_CENTER_Y - IMG_NINJA_BIG_O.h / 2, IMG_NINJA_BIG_O.w, IMG_NINJA_BIG_O.h);
              } else if (dt === 'ninjaBigX') {
                ctx.drawImage(img, x, CANVAS_CENTER_Y - IMG_NINJA_BIG_X.h / 2, IMG_NINJA_BIG_X.w, IMG_NINJA_BIG_X.h);
              } else if (dt === 'ninjaBalloon') {
                ctx.drawImage(img, x, CANVAS_CENTER_Y - IMG_NINJA_BALLOON.h / 2, IMG_NINJA_BALLOON.w, IMG_NINJA_BALLOON.h);
              } else if (dt === 'ninjaDrumroll') {
                ctx.drawImage(img, x, CANVAS_CENTER_Y - IMG_NINJA_DRUMROLL.h / 2, IMG_NINJA_DRUMROLL.w, IMG_NINJA_DRUMROLL.h);
              } else {
                ctx.drawImage(img, x, CANVAS_CENTER_Y - size / 2, size, size);
              }
            } else {
              /* 素材缺失的兜底圆：红=咚，蓝=咔，灰=其它 */
              var fallbackR = (size || IMG_SMALL) / 2 - 4;
              var fcx = x + (size || IMG_SMALL) / 2;
              ctx.beginPath();
              ctx.arc(fcx, CANVAS_CENTER_Y, fallbackR, 0, Math.PI * 2);
              var isKat = (dt === 'x' || dt === 'X' || dt === 'xx');
              ctx.fillStyle = isKat ? '#3ba7c4' : (dt === 'space' ? '#888888' : '#e0532a');
              ctx.fill();
              ctx.lineWidth = 4;
              ctx.strokeStyle = '#000000';
              ctx.stroke();
              ctx.closePath();
            }
            if (el.highlight) {
              ctx.shadowColor = 'transparent';
              ctx.shadowBlur = 0;
            }
            ctx.restore();
            ctx.globalAlpha = 1;
          }
        });
      })(ni);
    }

    var startBarX = layout.startBarCanvasX != null ? layout.startBarCanvasX : 0;
    var endBarX = layout.endBarCanvasX != null ? layout.endBarCanvasX : layout.width;

    /* 长条 */
    for (var lsi = 0; lsi < sliders.length; lsi++) {
      (function (s) {
        var isBig = s.isBig;
        if (doSmallify) isBig = false;
        var hSize = isBig ? IMG_BIG : IMG_SMALL;
        var midH = isBig ? 160 : 106;
        var tSize = hSize;
        var headEl = s.headIdx !== -1 ? layout.elements[s.headIdx]
          : (s.tailIdx !== -1 ? layout.elements[s.tailIdx] : null);
        var currentTransparent = headEl ? !!headEl.transparent : false;
        var hImg, mImg, tImg;
        if (headEl && headEl.sliderType === 'timer') {
          hImg = images.t1; mImg = images.t2; tImg = images.t3;
        } else {
          hImg = isBig ? images.ll1 : images.l1;
          mImg = isBig ? images.ll2 : images.l2;
          tImg = isBig ? images.ll3 : images.l3;
        }
        var headOnly = s.headIdx !== -1 && s.tailIdx === -1;
        var tailOnly = s.headIdx === -1 && s.tailIdx !== -1;

        if (headOnly) {
          var headX = layout.positions[s.headIdx] + IMG_SMALL / 2;
          items.push({
            order: s.headIdx,
            draw: function () {
              if (currentTransparent) ctx.globalAlpha = 0.5;
              ctx.save();
              ctx.translate(-layout.minX, 0);
              if (headImgReady(hImg)) {
                ctx.drawImage(hImg, headX - hSize / 2, CANVAS_CENTER_Y - hSize / 2, hSize, hSize);
              }
              ctx.restore();
              ctx.globalAlpha = 1;
            }
          });
          return;
        }

        if (tailOnly) {
          var tailX = layout.positions[s.tailIdx] + IMG_SMALL / 2;
          var tailCanvasX = tailX - layout.minX;
          var bodyWidth = tailCanvasX - startBarX;
          var bodyStartOriginal = startBarX + layout.minX;
          items.push({
            order: s.tailIdx,
            draw: function () {
              if (currentTransparent) ctx.globalAlpha = 0.5;
              ctx.save();
              ctx.translate(-layout.minX, 0);
              if (headImgReady(mImg)) {
                ctx.drawImage(mImg, bodyStartOriginal, CANVAS_CENTER_Y - midH / 2, bodyWidth, midH);
              }
              if (headImgReady(tImg)) {
                ctx.drawImage(tImg, tailX - tSize / 2, CANVAS_CENTER_Y - tSize / 2, tSize, tSize);
              }
              ctx.restore();
              ctx.globalAlpha = 1;
            }
          });
          return;
        }

        if (s.headIdx !== -1 && s.tailIdx !== -1) {
          var hx = layout.positions[s.headIdx] + IMG_SMALL / 2;
          var tx = layout.positions[s.tailIdx] + IMG_SMALL / 2;
          items.push({
            order: s.headIdx,
            draw: function () {
              if (currentTransparent) ctx.globalAlpha = 0.5;
              ctx.save();
              ctx.translate(-layout.minX, 0);
              if (headImgReady(hImg)) {
                ctx.drawImage(hImg, hx - hSize / 2, CANVAS_CENTER_Y - hSize / 2, hSize, hSize);
              }
              ctx.restore();
              ctx.globalAlpha = 1;
            }
          });
          items.push({
            order: s.headIdx + 1,
            draw: function () {
              if (currentTransparent) ctx.globalAlpha = 0.5;
              ctx.save();
              ctx.translate(-layout.minX, 0);
              if (headImgReady(mImg)) {
                ctx.drawImage(mImg, Math.min(hx, tx), CANVAS_CENTER_Y - midH / 2, Math.abs(tx - hx), midH);
              }
              ctx.restore();
              ctx.globalAlpha = 1;
            }
          });
          items.push({
            order: s.tailIdx,
            draw: function () {
              if (currentTransparent) ctx.globalAlpha = 0.5;
              ctx.save();
              ctx.translate(-layout.minX, 0);
              if (headImgReady(tImg)) {
                ctx.drawImage(tImg, tx - tSize / 2, CANVAS_CENTER_Y - tSize / 2, tSize, tSize);
              }
              ctx.restore();
              ctx.globalAlpha = 1;
            }
          });
        }
      })(sliders[lsi]);
    }

    /* 气球（连打/气球用 c2/c3 画一条细带） */
    for (var bai = 0; bai < balloons.length; bai++) {
      (function (b) {
        var headOnly = b.headIdx !== -1 && b.tailIdx === -1;
        var tailOnly = b.headIdx === -1 && b.tailIdx !== -1;
        var complete = b.headIdx !== -1 && b.tailIdx !== -1;
        var headEl = b.headIdx !== -1 ? layout.elements[b.headIdx] : null;
        var currentTransparent = headEl ? !!headEl.transparent : false;
        var c2 = images.c2, c3 = images.c3;

        if (headOnly) {
          var headX = layout.positions[b.headIdx] + IMG_SMALL / 2;
          var headCanvasX = headX - layout.minX;
          var bodyWidth = endBarX - headCanvasX;
          items.push({
            order: b.headIdx + 1,
            draw: function () {
              if (currentTransparent) ctx.globalAlpha = 0.5;
              ctx.save();
              ctx.translate(-layout.minX, 0);
              ctx.globalAlpha = 0.7;
              if (headImgReady(c2)) ctx.drawImage(c2, headX, 73.5, bodyWidth, 48);
              ctx.globalAlpha = 1;
              ctx.restore();
            }
          });
          return;
        }

        if (tailOnly) {
          var tailX = layout.positions[b.tailIdx] + IMG_SMALL / 2;
          var tailCanvasX = tailX - layout.minX;
          var tailWidth = tailCanvasX - startBarX;
          var tailStartOriginal = startBarX + layout.minX;
          items.push({
            order: b.tailIdx,
            draw: function () {
              if (currentTransparent) ctx.globalAlpha = 0.5;
              ctx.save();
              ctx.translate(-layout.minX, 0);
              ctx.globalAlpha = 0.7;
              if (headImgReady(c2)) ctx.drawImage(c2, tailStartOriginal, 73.5, tailWidth, 48);
              if (headImgReady(c3)) ctx.drawImage(c3, tailX - 24, 73.5, 48, 48);
              ctx.globalAlpha = 1;
              ctx.restore();
            }
          });
          return;
        }

        if (complete) {
          var bhx = layout.positions[b.headIdx] + IMG_SMALL / 2;
          var btx = layout.positions[b.tailIdx] + IMG_SMALL / 2;
          items.push({
            order: b.headIdx + 0.5,
            draw: function () {
              if (currentTransparent) ctx.globalAlpha = 0.5;
              ctx.save();
              ctx.translate(-layout.minX, 0);
              ctx.globalAlpha = 0.7;
              if (headImgReady(c2)) ctx.drawImage(c2, Math.min(bhx, btx), 73.5, Math.abs(btx - bhx), 48);
              ctx.globalAlpha = 1;
              ctx.restore();
            }
          });
          items.push({
            order: b.tailIdx,
            draw: function () {
              if (currentTransparent) ctx.globalAlpha = 0.5;
              ctx.save();
              ctx.translate(-layout.minX, 0);
              ctx.globalAlpha = 0.7;
              if (headImgReady(c3)) ctx.drawImage(c3, btx - 24, 73.5, 48, 48);
              ctx.globalAlpha = 1;
              ctx.restore();
            }
          });
        }
      })(balloons[bai]);
    }

    items.sort(function (a, b) { return b.order - a.order; });
    for (var it = 0; it < items.length; it++) items[it].draw();
    ctx.globalAlpha = 1;

    /* 气球打数：画在音符之后，否则被气球贴图盖住 */
    if (layout.elements && layout.elements.length) {
      ctx.save();
      ctx.font = 'bold 40px "FZYuan", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      for (var bl2 = 0; bl2 < layout.elements.length; bl2++) {
        var el2 = layout.elements[bl2];
        if (el2.balloonSize == null) continue;
        var isPlainBalloon = el2.type === 'c';
        var cx2 = getElementCenter(el2, layout.positions[bl2]) - layout.minX
          + (isPlainBalloon ? IMG_BALLOON_W / 2 : 0);
        ctx.strokeStyle = '#000000';
        ctx.strokeText(String(el2.balloonSize), cx2, CANVAS_CENTER_Y);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(String(el2.balloonSize), cx2, CANVAS_CENTER_Y);
      }
      ctx.restore();
    }
  }

  function headImgReady(img) {
    return !!img && img.complete && img.naturalWidth > 0;
  }

  /* ==================== 预处理：开头的 #...# 效果块 ==================== */
  /* 对应插件 parse_effects 的简化版：识别 #hs1.5# 这类写法并剥离，
     其余（随机 / 颠倒 / 无轨 / #tja）在编辑器里只做标记，不参与预览。 */
  function stripEffects(text) {
    var i = 0;
    var hs = null;
    var flags = [];
    while (i < text.length && text[i] === '#') {
      var end = text.indexOf('#', i + 1);
      if (end === -1) break;
      var block = text.slice(i + 1, end).trim().toLowerCase();
      if (block.indexOf('tja') !== -1) flags.push('tja');
      if (/随机|大随|大乱|\?\?|？？/.test(block)) flags.push('random');
      if (/颠倒|↔|←→/.test(block)) flags.push('invert');
      if (block.indexOf('无轨') !== -1) flags.push('no-track');
      var m = block.match(/hs([\d.]+)/i);
      if (m) {
        var v = parseFloat(m[1]);
        if (!isNaN(v)) hs = v;
      }
      i = end + 1;
      while (i < text.length && (text[i] === ' ' || text[i] === '\t')) i++;
    }
    return { hs: hs, flags: flags, note: text.slice(i).trim() };
  }

  /* ==================== 对外：渲染 ==================== */
  var DEFAULT_OPTIONS = {
    hs: 1,
    invert: false,
    smallify: false,
    showBars: true,
    showTrack: true,
    rowSpacing: DEFAULT_ROW_SPACING,
    maxWidth: 0,      // > 0 时把合成图限制在这个宽度内（内部先降采样）
    background: '#151515'
  };

  function render(text, options) {
    var opts = {};
    var key;
    for (key in DEFAULT_OPTIONS) opts[key] = DEFAULT_OPTIONS[key];
    for (key in (options || {})) opts[key] = options[key];

    var input = String(text == null ? '' : text).replace(/\r\n?/g, '\n').trim();
    var result = {
      canvas: null,
      rows: 0,
      notes: 0,
      hs: null,
      flags: [],
      error: null,
      isEmpty: !input
    };
    if (!input) return result;

    try {
      var effects = stripEffects(input);
      result.hs = effects.hs;
      result.flags = effects.flags;
      var hs = parseFloat(opts.hs);
      if (effects.hs != null) {
        var effectHs = parseFloat(effects.hs);
        if (isFinite(effectHs) && effectHs !== 0) hs = effectHs;
      }
      /* 负 HS = 坐标水平镜像；绝对值按 0.25~4 保护画布（与主页面 / 脚本版一致） */
      if (!isFinite(hs) || hs === 0) hs = 1;
      else hs = (hs < 0 ? -1 : 1) * Math.min(Math.max(Math.abs(hs), 0.25), 4);
      result.hs = hs;

      var rows = parseGlobal(replaceChineseNotes(effects.note));
      var layouts = [];
      var noteCount = 0;
      for (var i = 0; i < rows.length; i++) {
        /* 空行同样成行、占一段行距：压成空布局只保留高度 */
        var hasNotes = rows[i].some(function (e) { return e.type !== 'space'; });
        var layout = layoutLine(hasNotes ? rows[i] : [], hs);
        var visible = 0;
        for (var j = 0; j < layout.elements.length; j++) {
          var el = layout.elements[j];
          if (el.type !== 'space' || el.isSlider) visible++;
        }
        layouts.push(layout);
        noteCount += visible;
      }
      result.rows = layouts.length;
      result.notes = noteCount;
      if (!layouts.length) return result;

      result.canvas = compose(layouts, opts);
      return result;
    } catch (err) {
      result.error = err && err.message ? err.message : String(err);
      return result;
    }
  }

  /* 合成：多行按「行距」叠加到一张图上（对应 renderNow 的合并分支） */
  function compose(layouts, opts) {
    var showTrack = opts.showTrack !== false;
    var rowH = showTrack ? ROW_TOTAL_HEIGHT : FIXED_HEIGHT;
    var rowSpacing = isFinite(opts.rowSpacing) && opts.rowSpacing > 0
      ? opts.rowSpacing : DEFAULT_ROW_SPACING;

    var rowCanvases = [];
    var maxFirstX = 0;
    var maxW = 0;
    for (var i = 0; i < layouts.length; i++) {
      var l = layouts[i];
      var c = document.createElement('canvas');
      drawRow(c, l, opts);
      var firstX = l.firstNoteCanvasX != null ? l.firstNoteCanvasX : l.firstBarCanvasX;
      rowCanvases.push({ canvas: c, firstX: firstX });
      if (firstX > maxFirstX) maxFirstX = firstX;
    }
    var totalH = 0;
    for (var k = 0; k < rowCanvases.length; k++) {
      if (k > 0) totalH += (rowH + EXTRA_GAP_SAME_BRANCH) * rowSpacing;
      /* 行距已经包含行高与行间缺口，最后一行才单独补一个行高 */
      if (k === rowCanvases.length - 1) totalH += rowH;
      maxW = Math.max(maxW, (maxFirstX - rowCanvases[k].firstX) + rowCanvases[k].canvas.width);
    }
    totalH = Math.max(1, Math.ceil(totalH));

    var scale = 1;
    if (opts.maxWidth > 0 && maxW > opts.maxWidth) {
      /* 直接按目标宽度降采样：小预览里 canvas 的像素宽度就正好等于容器宽，
         再由 CSS 铺满，不再出现「先 1/4 再被 CSS 缩一次」的双重模糊。
         超长谱面本身会被压得很密，点开大图（maxWidth=0）可看原始尺寸。 */
      scale = Math.max(opts.maxWidth / maxW, 1 / 10);
    }

    var mc = document.createElement('canvas');
    mc.width = Math.max(1, Math.round(maxW * scale));
    mc.height = Math.max(1, Math.round(totalH * scale));
    var ctx = mc.getContext('2d');
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.fillStyle = opts.background || '#151515';
    ctx.fillRect(0, 0, maxW, totalH);

    var y = 0;
    for (var r = 0; r < rowCanvases.length; r++) {
      var rc = rowCanvases[r];
      ctx.drawImage(rc.canvas, maxFirstX - rc.firstX, y);
      /* 与 index.html renderNow 一致：行距倍率作用在「行高 + 行间缺口」上 */
      y += (rowH + EXTRA_GAP_SAME_BRANCH) * rowSpacing;
    }
    return mc;
  }

  /* ==================== random.txt 记录读写 ==================== */
  var DIFFICULTIES = [
    { prefix: '鬼', label: '鬼（Mania）', key: 'Mania' },
    { prefix: '里', label: '里（Ura）', key: 'Ura' },
    { prefix: '表', label: '表（Mania）', key: 'Mania' },
    { prefix: '松', label: '松（Hard）', key: 'Hard' },
    { prefix: '竹', label: '竹（Normal）', key: 'Normal' },
    { prefix: '梅', label: '梅（Easy）', key: 'Easy' }
  ];

  /* 与插件 taiko_image.py 的 _RANDOM_ID_RE / load_random_notes 对齐：
       曲目行 = 可选难度前缀 + id + 数字 + 同行剩余内容
       谱面 = 从曲目行开始到下一个曲目行之前，去掉两端单引号 */
  function parseRandomText(text) {
    var records = [];
    var lines = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
    var current = null;
    function flush() {
      if (!current) return;
      var body = current.lines.join('\n').trim();
      var first = body.indexOf("'");
      var last = body.lastIndexOf("'");
      var note = (first !== -1 && last > first) ? body.slice(first + 1, last).trim() : body;
      if (note) {
        records.push({
          difficulty: current.difficulty,
          id: current.id,
          note: note
        });
      }
      current = null;
    }
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var m = !/^\s*'/.test(line)
        ? /^\s*(梅|竹|松|鬼|里|表)?\s*id\s*(\d+)\s*(.*)$/i.exec(line)
        : null;
      if (m) {
        flush();
        var diff = m[1] || '鬼';
        current = {
          difficulty: diff,
          id: parseInt(m[2], 10),
          lines: m[3] && m[3].trim() ? [m[3]] : []
        };
        continue;
      }
      if (current) current.lines.push(line);
    }
    flush();
    return records;
  }

  function buildRandomText(records) {
    var out = [];
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      var diff = r.difficulty || '鬼';
      out.push(diff + 'id' + r.id);
      out.push("'" + String(r.note == null ? '' : r.note).replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '') + "'");
    }
    return out.join('\n') + (out.length ? '\n' : '');
  }

  global.OxPreview = {
    /* 素材加载完成的 Promise（页面加载时已开始加载） */
    ready: ready(),
    render: render,
    parseGlobal: parseGlobal,
    layoutLine: layoutLine,
    parseRandomText: parseRandomText,
    buildRandomText: buildRandomText,
    stripEffects: stripEffects,
    DIFFICULTIES: DIFFICULTIES,
    DEFAULT_OPTIONS: DEFAULT_OPTIONS
  };
})(window);
