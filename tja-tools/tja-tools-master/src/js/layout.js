/* ── 横向布局层 ───────────────────────────────────────────────────────────
   drawChart 原来的定位是「beat 的纯函数」：
       x = ROW_LEADING + beat × BEAT_WIDTH
   这个模型没有「元素之间的间距」这个概念，只有一根连续数轴，
   所以 #SCROLL / BPM 变化没办法只影响某一段——这也是之前打补丁越改越乱的原因：
   补丁得同时改坐标、行宽、画布宽、裁剪与锚定，每处都要再加一个「开了倍率就……」的分支。

   TaikoImager 的模型正好相反：逐个元素往下排，
       x_i = x_{i-1} + 拍差 × 格宽 × 前一个音符的 scrollFactor
   于是「间距归前一个音符」，倍率天然按段生效，断行也是按累积像素算的。

   这里把定位抽成接口，两种模型并存，drawChart 只问 loc.x(beat)：
     · linear —— 两个功能都关；逐字节等价于原来的行为
     · accum  —— 注重目视 / 流速固定；TaikoImager 模型，
                 并且断行改用「有效拍数」Σ(拍数 × 倍率)

   接口：
     layout.mode                        'linear' | 'accum'
     layout.forRow(row)                 → { x(beat), width() }
     layout.canvasWidth(ttRowBeat, rows)
     layout.effectiveBeat(measure)      断行时累加的单位（linear = 名义拍数）
                                                                        */

/* SCROLL 事件的值是按分支存的对象（{N,E,M}），但几何只有一套 x 轴，
   取一个代表值：N → E → M 里第一个非空的。 */
function scrollValueOf(event) {
    const v = event.value;
    if (v === null || v === undefined) return NaN;
    if (typeof v === 'number') return v;
    if (typeof v === 'string') return parseFloat(v);
    for (const bt of ['N', 'E', 'M']) {
        if (v[bt] !== null && v[bt] !== undefined && v[bt] !== '') return parseFloat(v[bt]);
    }
    return NaN;
}

export function createLayout(opts) {
    const {
        mode,          // 'linear' | 'accum'
        beatWidth,     // 当前每拍宽度（已含 HS）
        rowLeading,
        rowTrailing,
        fixedBpm,      // 流速固定的基准 BPM
        chart,
        course,
    } = opts;

    const linear = mode !== 'accum';

    /* ── linear：原行为，一字不改 ───────────────────────────────────── */
    if (linear) {
        return {
            mode: 'linear',
            forRow: row => ({
                x: beat => rowLeading + (beat * beatWidth),
                width: () => rowLeading + (beatWidth * row.totalBeat) + rowTrailing,
            }),
            canvasWidth: (ttRowBeat) => rowLeading + (beatWidth * ttRowBeat) + rowTrailing,
            /* 断行用名义拍数（TTROWBEAT 的老口径） */
            effectiveBeat: measure => Math.abs(measure.length[0] / measure.length[1] * 4),
        };
    }

    /* ── accum：TaikoImager 模型 ─────────────────────────────────────
       两件事：
       1) 每小节的「音符段表」：按音符位置切段，倍率 = 该音符处的 #SCROLL / fixedBpm÷BPM。
          段边界取音符而不是事件 —— 间距归前一个音符，事件要等下一个音符才生效。
       2) 「有效拍数」= Σ(段拍数 × 倍率)，断行按它装，等价于 TaikoImager 的像素断行。 */

    const factorOf = (bpm, scroll) => {
        if (fixedBpm > 0) {
            return (isFinite(bpm) && bpm > 0) ? (fixedBpm / bpm) : 1;
        }
        return (isFinite(scroll) && scroll > 0) ? scroll : 1;
    };

    /* 每小节：{ segs: [{position, factor}], beats: 名义拍数, eff: 有效拍数 } */
    const measureInfo = new Map();
    {
        let bpm = chart.headers.bpm;
        let scroll = 1;
        const noteTypesToSkip = { blank: 1, end: 1, endForced: 1 };
        for (const measure of course.measures) {
            const bpmAtStart = bpm, scrollAtStart = scroll;
            const nominal = Math.abs(measure.length[0] / measure.length[1] * 4);
            const noteBeats = Math.abs(measure.lengthNotes[0] / measure.lengthNotes[1] * 4);

            const events = measure.events
                .filter(e => e.name === 'bpm' || e.name === 'scroll')
                .sort((a, b) => a.position - b.position);
            const applyEvent = e => {
                if (e.name === 'bpm') {
                    const v = parseFloat(e.value);
                    if (isFinite(v) && v > 0) bpm = v;
                } else {
                    const v = scrollValueOf(e);
                    if (isFinite(v) && v > 0) scroll = v;
                }
            };

            /* 音符位置（含小节起点）—— 只有这些位置才切段 */
            const positions = [0];
            const seen = new Set([0]);
            for (const br of measure.dataBranches) {
                const notes = measure.data[br];
                if (!notes) continue;
                for (const n of notes) {
                    if (!n || noteTypesToSkip[n.type]) continue;
                    if (!seen.has(n.position)) { seen.add(n.position); positions.push(n.position); }
                }
            }
            positions.sort((a, b) => a - b);

            const segs = [];
            let ei = 0;
            for (const pos of positions) {
                /* 先把「这个音符位置之前（含同位置）」的事件应用掉，音符才吃到新值 */
                while (ei < events.length && events[ei].position <= pos) applyEvent(events[ei++]);
                segs.push({ position: pos, factor: factorOf(bpm, scroll) });
            }
            /* 最后一个音符之后还有事件：补一段，免得小节尾部漏掉状态 */
            if (ei < events.length) {
                const pos = events[ei].position;
                while (ei < events.length) applyEvent(events[ei++]);
                segs.push({ position: pos, factor: factorOf(bpm, scroll) });
            }
            if (!segs.length) segs.push({ position: 0, factor: factorOf(bpmAtStart, scrollAtStart) });

            /* 有效拍数 = Σ(段拍数 × 倍率)；position 是格，换算成拍用 noteBeats / nDivisions */
            const toBeat = p => (measure.nDivisions > 0) ? (p / measure.nDivisions * noteBeats) : 0;
            let eff = 0;
            for (let i = 0; i < segs.length; i++) {
                const b0 = toBeat(segs[i].position);
                const b1 = (i + 1 < segs.length) ? toBeat(segs[i + 1].position) : noteBeats;
                if (b1 > b0) eff += (b1 - b0) * segs[i].factor;
            }
            if (!(eff > 0)) eff = nominal * factorOf(bpmAtStart, scrollAtStart);
            measureInfo.set(measure, { segs, beats: nominal, noteBeats, eff });
        }
    }

    /* 行定位器缓存（同一 row 只构建一次） */
    const rowCache = new WeakMap();

    /* 把一行的各小节分段拼成「行内 beat → x」映射，以 beat 0 ⇔ rowLeading 锚定，
       于是行首被裁掉的那半小节（beat 为负）自然落在 rowLeading 左边。 */
    function buildRowLocator(row) {
        const cached = rowCache.get(row);
        if (cached) return cached;

        const segs = [];
        const measures = row.measures;
        for (let midx = 0; midx < measures.length; midx++) {
            const m = measures[midx];
            const info = measureInfo.get(m);
            if (!info) continue;
            const rowBeatM = row.rowBeats[midx];
            /* 行只覆盖小节的一部分时（首尾、以及小节内软换行），按 position 区间裁剪 */
            const pBegin = (midx === 0) ? row.positionBegin : 0;
            const pEnd = (midx === measures.length - 1) ? row.positionEnd : m.nDivisions;
            const toBeat = p => (m.nDivisions > 0) ? (p / m.nDivisions * info.noteBeats) : 0;
            const bBegin = toBeat(pBegin);
            const bEnd = toBeat(pEnd);
            const ms = info.segs;
            for (let i = 0; i < ms.length; i++) {
                const d0 = toBeat(ms[i].position);
                const d1 = (i + 1 < ms.length) ? toBeat(ms[i + 1].position) : info.noteBeats;
                const b0 = Math.max(d0, bBegin);
                const b1 = Math.min(d1, bEnd);
                if (b1 <= b0) continue;
                segs.push({ b0: rowBeatM + b0, b1: rowBeatM + b1, factor: ms[i].factor });
            }
        }

        let locator;
        if (!segs.length) {
            /* 没有分段信息（空行）：退回线性，别让调用方拿不到 x */
            locator = {
                x: beat => rowLeading + (beat * beatWidth),
                width: () => rowLeading + (beatWidth * row.totalBeat) + rowTrailing,
            };
        } else {
            let anchor = -1;
            for (let i = 0; i < segs.length; i++) {
                if (segs[i].b0 <= 0 && 0 <= segs[i].b1) { anchor = i; break; }
            }
            if (anchor === -1) anchor = (segs[0].b0 > 0) ? 0 : segs.length - 1;

            const xs = new Array(segs.length);
            xs[anchor] = rowLeading + (segs[anchor].b0 * beatWidth * segs[anchor].factor);
            for (let i = anchor + 1; i < segs.length; i++) {
                xs[i] = xs[i - 1] + ((segs[i - 1].b1 - segs[i - 1].b0) * beatWidth * segs[i - 1].factor);
            }
            for (let i = anchor - 1; i >= 0; i--) {
                xs[i] = xs[i + 1] - ((segs[i].b1 - segs[i].b0) * beatWidth * segs[i].factor);
            }

            const map = segs.map((s, i) => ({ beat: s.b0, x: xs[i], factor: s.factor }));
            const last = segs[segs.length - 1];
            const endX = xs[xs.length - 1] + ((last.b1 - last.b0) * beatWidth * last.factor);

            locator = {
                x: beat => {
                    let lo = 0, hi = map.length - 1, idx = 0;
                    while (lo <= hi) {
                        const mid = (lo + hi) >> 1;
                        if (map[mid].beat <= beat) { idx = mid; lo = mid + 1; }
                        else hi = mid - 1;
                    }
                    const seg = map[idx];
                    return seg.x + ((beat - seg.beat) * beatWidth * seg.factor);
                },
                width: () => endX + rowTrailing,
            };
        }
        rowCache.set(row, locator);
        return locator;
    }

    return {
        mode: 'accum',
        forRow: buildRowLocator,
        /* 画布宽：既装得下被倍率拉宽的段落，也不比原来的基准宽更窄 */
        canvasWidth: (ttRowBeat, rows) => {
            let maxEnd = 0;
            for (const r of rows) {
                const w = buildRowLocator(r).width() - rowTrailing;
                if (w > maxEnd) maxEnd = w;
            }
            return Math.max(rowLeading + (beatWidth * ttRowBeat), maxEnd) + rowTrailing;
        },
        effectiveBeat: measure => {
            const info = measureInfo.get(measure);
            if (!info) return Math.abs(measure.length[0] / measure.length[1] * 4);
            return info.eff;
        },
        /* 调试：让调用方能把每行的分段表导出去 */
        debugRows: rows => rows.map((r, i) => {
            const loc = buildRowLocator(r);
            return {
                row: i + 1,
                totalBeat: r.totalBeat,
                measures: (r.measures || []).map(m => course.measures.indexOf(m)),
                /* 只有 accum 才有分段表可言，linear 直接给 null */
                segs: null,
                endX: Math.round((loc.width() - rowTrailing) * 10) / 10,
            };
        }),
    };
}
