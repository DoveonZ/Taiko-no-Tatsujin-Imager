/* tja-tools 渲染库入口。

   把「TJA 文本 → 谱面 canvas」这条链路单独暴露出来，给 TaikoImager 的
   「生图风格 = Tja Tools」用。这里只 import 绘制链路
   （parseTJA / drawChart / sprite / 字体），刻意不碰 main.js ——
   那是完整应用，一加载就会去操作它自己的 DOM。 */

import parseTJA from './parseTJA';
import drawChart, { initUsedSprite } from './drawChart';
import { loadAllFonts } from './font/font';
import { applyChartEffects } from './chartEffects';

/* 构建标记。排查「页面到底加载了哪一版渲染库」时看它（浏览器缓存问题）：
   控制台执行 TjaToolsRender.version 即可确认。 */
export const version = 'per-segment-width';

/* 与 main.js 的 processTJA 保持一致：难度 → 视角 → 玩家顺序。
   界面上的难度按钮顺序就是排序后的下标，所以两边下标能对上。 */
function compareCourses(a, b) {
    return (a.headers.course !== b.headers.course) ? a.headers.course - b.headers.course
        : (a.headers.style !== b.headers.style) ? a.headers.style - b.headers.style
        : a.headers.startPlayer - b.headers.startPlayer;
}

function parseSorted(tjaText, options) {
    const chart = parseTJA(applyChartEffects(tjaText, options));
    const courses = chart.courses || [];
    courses.sort(compareCourses);
    return { chart, courses };
}

/**
 * 列出文本里的所有难度（排序后），供调用方挑选要画哪一个。
 * @returns {Array<{index:number, course:*, style:*, startPlayer:*, title:*, subtitle:*, level:*}>}
 */
export function listCourses(tjaText, options = {}) {
    const { courses } = parseSorted(tjaText, options);
    return courses.map((c, index) => ({
        index,
        course: c.headers.course,
        style: c.headers.style,
        startPlayer: c.headers.startPlayer,
        title: c.headers.title,
        subtitle: c.headers.subtitle,
        level: c.headers.level,
    }));
}

/* options.courseIndex 优先；否则按 course（1-4）+ style（1/2）匹配；
   再不行退回第一个难度。TaikoImager 传的是它自己归一化过的难度值。 */
function pickCourseIndex(courses, options) {
    if (typeof options.courseIndex === 'number' && courses[options.courseIndex]) {
        return options.courseIndex;
    }
    const want = options.course;
    if (typeof want === 'number') {
        if (typeof options.style === 'number') {
            const exact = courses.findIndex(c => c.headers.course === want && c.headers.style === options.style);
            if (exact !== -1) return exact;
        }
        const byCourse = courses.findIndex(c => c.headers.course === want);
        if (byCourse !== -1) return byCourse;
    }
    return 0;
}

let initPromise = null;
/** 加载 sprite 与字体（只做一次）。drawChart 是同步绘制，必须先 await 它。 */
export function init() {
    if (!initPromise) {
        initPromise = (async () => {
            await initUsedSprite();
            await loadAllFonts();
        })();
    }
    return initPromise;
}

/**
 * 渲染一张谱面图。
 * @param {string} tjaText
 * @param {object} [options] invert / smallify / random / randomRate（文本层效果）
 *                          + hs（横向整体缩放，即 HS 调整）
 *                          + rowBeat（每行几拍，即「行宽」；谱面自带 TTROWBEAT 时不生效）
 *                          + visualFocus（注重目视：间距按 #SCROLL 缩放）
 *                          + fixedBpm（流速固定：间距按 fixedBpm / BPM 缩放，开了它就不看 #SCROLL）
 *                          + course / style / courseIndex（选哪个难度）
 * @returns {{canvas: HTMLCanvasElement, courseIndex: number, courseCount: number, headers: object}}
 */
export function renderChart(tjaText, options = {}) {
    const { chart, courses } = parseSorted(tjaText, options);
    if (!courses.length) throw new Error('TJA 里没有可渲染的难度');
    const courseIndex = pickCourseIndex(courses, options);
    /* 谱面自带 TTROWBEAT 时以谱面为准 —— 与 TaikoImager 的优先级一致：
       谱面头 > 「行宽」控件 > 默认 16 拍。parseTJA 会把没写的也填成默认值，
       光看 headers 分不出「写了 16」和「没写」，所以这里直接看原文。 */
    const hasTtRowBeat = /^[ \t]*TTROWBEAT[ \t]*:/im.test(tjaText);
    return {
        /* hs / rowBeat / 宽度倍率交给绘制层；其余字段 drawChart 不关心 */
        canvas: drawChart(chart, courseIndex, {
            hs: options.hs,
            rowBeat: hasTtRowBeat ? undefined : options.rowBeat,
            visualFocus: options.visualFocus,
            fixedBpm: options.fixedBpm,
            debugRows: options.debugRows,
        }),
        courseIndex,
        courseCount: courses.length,
        headers: courses[courseIndex].headers,
    };
}

export { parseTJA, drawChart, applyChartEffects };
