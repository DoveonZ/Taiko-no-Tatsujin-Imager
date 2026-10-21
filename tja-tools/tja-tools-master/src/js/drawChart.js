import { drawLine, drawCircle, drawCircleRightHalf, drawRect, drawText, drawPixelText, drawSprite, drawImageText, initSprites } from './canvasHelper';
import { isRollType } from './parseTJA';
import { toFixedZero } from './common';
import { createLayout } from './layout';
import { getFontSetting, getTextPositionY, getUraSymbol } from './font/font';

//==============================================================================
// Drawing config and helpers

const CHART_PADDING_TOP = {MIN: 62, current: 62};
const CHART_PADDING_BOTTOM = -14;
const CHART_BG = '#cccccc';

const ROW_MARGIN_BOTTOM = 14;
const ROW_HEIGHT_INFO = 18;
const ROW_HEIGHT_NOTE = 32;
const ROW_HEIGHT = ROW_HEIGHT_INFO + ROW_HEIGHT_NOTE;
const ROW_OFFSET_NOTE_CENTER = ROW_HEIGHT_INFO + (ROW_HEIGHT_NOTE / 2);
const ROW_LEADING = 24;
const ROW_TRAILING = 24;
const ROW_COLOR = {'N':'#808080','E':'#609f9f','M':'#9f6060'};
const LINE_COLOR = {normal: '#fff', branch: '#ffe400', event: '#444'};

/* 每拍的横向像素宽度 —— HS = 1 时的基准值，也是默认值。
   整张图的横向几何（音符中心、长条端点、小节线、行宽、画布宽）都是
   beat × BEAT_WIDTH，所以「HS 调整」只需改这一个值就能整体缩放，
   不必碰任何坐标公式。写成 let 是因为 drawChart 每次调用会按 options.hs 重设它。 */
const DEFAULT_BEAT_WIDTH = 48;
let BEAT_WIDTH = DEFAULT_BEAT_WIDTH;

const NOTE_RADIUS = 9;

const rowDeltaSums = [];
const getRowDeltaSums = (offset = -1) => rowDeltaSums[(offset < 0 || offset >= rowDeltaSums.length) ? rowDeltaSums.length - 1 : offset];

const GET_ROW_Y = row => CHART_PADDING_TOP.current + ((ROW_HEIGHT + ROW_MARGIN_BOTTOM) * row) + getRowDeltaSums(row);
/* 当前行的定位器（由行循环赋值）：linear = 原线性映射，accum = 按音符累积 */
let loc = null;

const GET_MEASURE_POS_BEAT = (rowBeat, measure, position) => rowBeat + (measure.nBeats / measure.nDivisions * position);
const GET_MEASURE_POS_BEAT_NOTE = (rowBeat, measure, position) => rowBeat + (measure.nBeatNotes / measure.nDivisions * position);

const GET_BEAT_ROW_MIDX = (row, beat) => row.rowBeats.findLastIndex(beatI => (beatI <= beat)) || 0;
const IS_POSITION_IN_ROW = (row, midx, position) => ((midx !== 0 || position >= row.positionBegin)
    && (midx !== row.measures.length - 1 || position < row.positionEnd))

const branchTypes = ['N','E','M'];

export function compareArray(array1, array2) {
    if (array1.length !== array2.length) {
        return false;
    }

    for (let i = 0; i < array1.length; i++) {
        if (array1[i] !== array2[i]) {
            return false;
        }
    }

    return true;
}

//==============================================================================
// Notes

function getNoteCenter(row, beat) {
    return {
        x: loc.x(beat),
        y: GET_ROW_Y(row) + ROW_OFFSET_NOTE_CENTER,
    };
}

function drawNoteSprite(ctx, row, yDelta, beat, type, alignY = 'center', alignX = 'center') {
	const { x, y } = getNoteCenter(row, beat);
	drawSprite(ctx, x, y + yDelta, type, 'notes', alignY, alignX);
}

function drawHandSprite(ctx, row, yDelta, beat, type) {
	const { x, y } = getNoteCenter(row, beat);
	drawSprite(ctx, x, y + yDelta, type, 'notes', 'center', 'center');
}

//==============================================================================
// Long notes

const COLOR_GOGO = '#ffc0c0';

function drawLongOnMeasure(ctx, rows, bt, ridx, midx, sBeat, eBeat, type) {
    const isGogo = type === 'gogo';
    const sx = (sBeat > 0) ? loc.x(sBeat)
        : isGogo ? 0
        : ROW_LEADING;
    const ex = !isNaN(eBeat) ? loc.x(eBeat)
        : isGogo ? loc.x(rows[ridx].totalBeat) + ROW_TRAILING
        : loc.x(rows[ridx].totalBeat);
    let y = GET_ROW_Y(ridx);
    if (isGogo) {
        drawRect(ctx, sx, y, ex - sx, ROW_HEIGHT_INFO, COLOR_GOGO);
    }
    else {
        const bidx = rows[ridx].measures[midx].dataBranches.indexOf(bt);
        if (bidx >= 0) {
            y += bidx * 24 + ROW_OFFSET_NOTE_CENTER;
            drawRectSprite(ctx, sx, y, ex - sx, type)
        }
    }
}

function drawLongOnRow(ctx, rows, bt, ridx, sBeat, eBeat, type) {
    const sMidx = GET_BEAT_ROW_MIDX(rows[ridx], sBeat);
    const eMidx = !isNaN(eBeat) ? GET_BEAT_ROW_MIDX(rows[ridx], eBeat)
        : rows[ridx].measures.length - 1;
    if (sMidx === eMidx) {
        drawLongOnMeasure(ctx, rows, bt, ridx, sMidx, sBeat, eBeat, type);
    } else {
        // start to end-of-measure
        drawLongOnMeasure(ctx, rows, bt, ridx, sMidx, sBeat, rows[ridx].rowBeats[sMidx + 1], type);

        // full measures
        for (let m = sMidx + 1; m < eMidx; ++m) {
            drawLongOnMeasure(ctx, rows, bt, ridx, m, rows[ridx].rowBeats[m], rows[ridx].rowBeats[m + 1], type);
        }

        // start-of-measure to end
        drawLongOnMeasure(ctx, rows, bt, ridx, eMidx, rows[ridx].rowBeats[eMidx], eBeat, type);
    }
}

function drawLongSprite(ctx, rows, bt, sRow, sBeat, eRow, eBeat, type) {
    if (eRow === undefined)
        eRow = rows.length - 1;

    if (sRow === eRow) {
        drawLongOnRow(ctx, rows, bt, sRow, sBeat, eBeat, type);
    }
    else {
        // start to end-of-row
        drawLongOnRow(ctx, rows, bt, sRow, sBeat, undefined, type);

        // full rows
        for (let r = sRow + 1; r < eRow; r++) {
            drawLongOnRow(ctx, rows, bt, r, 0, undefined, type);
        }

        // start-of-row to end
        drawLongOnRow(ctx, rows, bt, eRow, 0, eBeat, type);
    }
}

function drawRectSprite(ctx, x, y, w, type) {
	for (let i = 0; i < w; i++) {
		drawSprite(ctx, x + i, y, type, 'notes', 'center', 'left');
	}
}

function drawRendaSprite(ctx, rows, bt, sRow, sBeat, eRow, eBeat, omitEnd, type) {
	const midx = GET_BEAT_ROW_MIDX(rows[sRow], sBeat);
	const bidx = rows[sRow].measures[midx].dataBranches.indexOf(bt);
	if (eRow != undefined && !omitEnd) {
		const midxE = !isNaN(eBeat) ? GET_BEAT_ROW_MIDX(rows[eRow], eBeat) : rows[eRow].measures.length - 1;
		const bidxE = rows[eRow].measures[midxE].dataBranches.indexOf(bt);
		if (bidxE >= 0)
			drawNoteSprite(ctx, eRow, bidxE * 24, eBeat, type + 'End');
	}
	drawLongSprite(ctx, rows, bt, sRow, sBeat, eRow, eBeat, type + 'Middle');
	drawNoteSprite(ctx, sRow, bidx * 24, sBeat, type + 'Start', 'center', 'right');
}

function drawBalloonSprite(ctx, rows, bt, sRow, sBeat, eRow, eBeat, omitEnd, count, imo = false, spSymbol = 'kusudama') {
	let symbol = 'balloon';
	if (imo) {
		if (spSymbol === 'denden') {
			symbol = 'denden';
		}
		else if (spSymbol === 'potato') {
			symbol = 'potato';
		}
		else if (spSymbol === 'suzudon') {
			symbol = 'suzudon';
		}
		else {
			symbol = 'kusudama';
		}
	}

	const midx = GET_BEAT_ROW_MIDX(rows[sRow], sBeat);
	const bidx = rows[sRow].measures[midx].dataBranches.indexOf(bt);
	if (eRow != undefined && !omitEnd) {
		const midxE = !isNaN(eBeat) ? GET_BEAT_ROW_MIDX(rows[eRow], eBeat) : rows[eRow].measures.length - 1;
		const bidxE = rows[eRow].measures[midxE].dataBranches.indexOf(bt);
		if (bidxE >= 0)
			drawNoteSprite(ctx, eRow, bidxE * 24, eBeat, 'spRollEnd');
	}
	drawLongSprite(ctx, rows, bt, sRow, sBeat, eRow, eBeat, 'spRollMiddle');
	drawNoteSprite(ctx, sRow, bidx * 24, sBeat, 'spRollStart', 'center', 'right');
	drawNoteSprite(ctx, sRow, bidx * 24, sBeat, symbol);

	const { x, y } = getNoteCenter(sRow, sBeat);
	const xDelta = Math.floor((count.toString().length * 6) / 2) - 3
	drawImageText(ctx, x - 3 - xDelta, y - 3 + (bidx * 24), count.toString(), 'num');
}

function drawFuseSprite(ctx, rows, bt, sRow, sBeat, eRow, eBeat, omitEnd, count) {
	const midx = GET_BEAT_ROW_MIDX(rows[sRow], sBeat);
	const bidx = rows[sRow].measures[midx].dataBranches.indexOf(bt);
	if (eRow != undefined && !omitEnd) {
		const midxE = !isNaN(eBeat) ? GET_BEAT_ROW_MIDX(rows[eRow], eBeat) : rows[eRow].measures.length - 1;
		const bidxE = rows[eRow].measures[midxE].dataBranches.indexOf(bt);
		if (bidxE >= 0)
			drawNoteSprite(ctx, eRow, bidxE * 24, eBeat, 'fuseEnd');
	}
	drawLongSprite(ctx, rows, bt, sRow, sBeat, eRow, eBeat, 'fuseMiddle');
	drawNoteSprite(ctx, sRow, bidx * 24, sBeat, 'fuse');

	const { x, y } = getNoteCenter(sRow, sBeat);
	const xDelta = Math.floor((count.toString().length * 6) / 2) - 3
	drawImageText(ctx, x - 3 - xDelta, y - 3 + (bidx * 24), count.toString(), 'num');
}

//==============================================================================
// Main drawing function

export default function (chart, courseId, options = {}) {
    /* HS（横向整体缩放）。钳到 0.25–4，与 TaikoImager 的 HS 输入同一范围。
       它只影响「一格有多宽」，不影响每行放几拍 —— 断行只看 TTROWBEAT。
       这与 TaikoImager 一致：那边 TARGET_WIDTH 与每格宽度同步乘 hs，比值不变，
       所以 HS 同样是纯横向缩放，不改断行结果。 */
    const hs = Number(options.hs);
    BEAT_WIDTH = DEFAULT_BEAT_WIDTH * ((isFinite(hs) && hs > 0) ? Math.min(Math.max(hs, 0.25), 4) : 1);

    const course = chart.courses[courseId];

    /* 横向布局层：位置计算全部委托给它。
       linear = 原来的线性映射（两个功能都关，逐字节等价）；
       accum  = TaikoImager 的按音符累积（注重目视 / 流速固定），
                断行也用它给出的「有效拍数」。 */
    const layout = createLayout({
        mode: (options.visualFocus || Number(options.fixedBpm) > 0) ? 'accum' : 'linear',
        beatWidth: BEAT_WIDTH,
        rowLeading: ROW_LEADING,
        rowTrailing: ROW_TRAILING,
        fixedBpm: (Number(options.fixedBpm) > 0) ? Number(options.fixedBpm) : 0,
        chart,
        course,
    });

    // Useful values
    /* 每行放几拍（TTROWBEAT）。单位一律是「拍」，与 TaikoImager 的「行宽」
       控件同口径 —— 那边会 ×4 换算成 16 分格，结果等价。
       谱面写了 TTROWBEAT 时由调用方决定不传 rowBeat（谱面优先），
       所以这里 options.rowBeat 有效就直接覆盖，最后兜底 headers 的默认值。 */
    const ttRowBeat = (isFinite(options.rowBeat) && options.rowBeat >= 1)
        ? options.rowBeat
        : course.headers.ttRowBeat;

    //============================================================================
    // 1. Calculate canvas size, split measures into rows

    const rows = [], midxToPosRmidx = [];
    let rowTemp = [], rowBeats = [0];
	let nPrevBranches = 0;
	let moveLineTemp = 0;
    let positionBegin = 0, positionEnd = Infinity; // for the first and last measures in a row
    let rowEffBeat = 0;   // 本行已用的「有效拍数」（accum 断行用）

    for (let midx = 0; midx < course.measures.length; midx++) {
        const rowBeatM = rowBeats[rowBeats.length - 1];
        const measure = course.measures[midx];
        const measureBeat = measure.nBeats = Math.abs(measure.length[0] / measure.length[1] * 4);
        measure.nBeatNotes = Math.abs(measure.lengthNotes[0] / measure.lengthNotes[1] * 4);
        measure.rowDelta = (measure.dataBranches.length - 1) * 24;

        const pushMeasure = (measureBeatPushed) => {
            const positionBeginPushed = (rowTemp.length > 0) ? 0 : positionBegin;
            midxToPosRmidx[midx] = midxToPosRmidx[midx] || [];
            midxToPosRmidx[midx].push([positionBeginPushed, rows.length, rowTemp.length]);
            rowTemp.push(measure);
            rowBeats.push(rowBeatM + measureBeatPushed);
            rowEffBeat += layout.effectiveBeat(measure);
            if (measure.dataBranches.length > nPrevBranches)
                nPrevBranches = measure.dataBranches.length;

            const moveLineM = measure.properties.moveLines.findLast(e => (e.position >= positionBeginPushed && e.position < positionEnd && !isNaN(e.value)));
            if (moveLineM !== undefined)
                moveLineTemp = moveLineM.value;
        }

        // calculate row wrap
        let rowBeatWrap = Infinity;
        // manual wrap
        let measureBeatTail = measureBeat;
        const ttBreakNext = measure.properties.ttBreaks.find(e => (rowBeatM + e.position / measure.nDivisions * measure.nBeatNotes > 0));
        if (ttBreakNext !== undefined) {
            measureBeatTail = ttBreakNext.position / measure.nDivisions * measure.nBeatNotes;
            rowBeatWrap = rowBeatM + measureBeatTail;
        }
        // auto wrap
        if (layout.mode === 'accum') {
            /* 按「有效拍数」Σ(拍数 × 倍率) 判断，且不拆小节 —— 与 TaikoImager 的像素断行同构 */
            const need = layout.effectiveBeat(measure);
            if (rowEffBeat > 0 && rowEffBeat + need >= ttRowBeat + 1 / BEAT_WIDTH) {
                rowBeatWrap = Math.min(rowBeatWrap, rowBeatM);      // 整小节换行
            } else if (rowEffBeat === 0 && need >= ttRowBeat + 1 / BEAT_WIDTH) {
                rowBeatWrap = Math.min(rowBeatWrap, ttRowBeat);     // 单小节就超宽 → 独占一行
            }
        } else if (rowBeatM + measureBeatTail >= ttRowBeat + 1 / BEAT_WIDTH) {
            if (rowBeatM > 0)
                rowBeatWrap = Math.min(rowBeatWrap, rowBeatM); // whole-measure wrap
            else {
                const measureMajorTail = Math.floor(ttRowBeat - rowBeatM) / Math.abs(measure.length[1]);
                if (measureMajorTail >= 1)
                    rowBeatWrap = Math.min(rowBeatWrap, rowBeatM + measureMajorTail * Math.abs(measure.length[1])); // soft mid-measure wrap at major grid
                else
                    rowBeatWrap = Math.min(rowBeatWrap, ttRowBeat); // hard mid-measure wrap
            }
        }

        if (!isFinite(rowBeatWrap)) {
            pushMeasure(measureBeat); // with unbounded end
        } else {
            const wrapAtHead = (rowBeatWrap <= rowBeatM);
            const wrapAtEnd = (rowBeatWrap >= rowBeatM + measureBeat);
            const measureBeatWrap = wrapAtHead ? 0
                : wrapAtEnd ? measureBeat
                : rowBeatWrap - rowBeatM;
            if (!wrapAtHead) {
                positionEnd = measure.nDivisions * measureBeatWrap / measure.nBeatNotes;
                pushMeasure(measureBeatWrap);
            }
            rows.push({ totalBeat: rowBeats.pop(), rowBeats: rowBeats, measures: rowTemp, positionBegin: positionBegin, positionEnd: positionEnd, nBranches: nPrevBranches, moveLine: moveLineTemp});
            rowTemp = [];
            rowBeats = [wrapAtEnd ? 0 : -measureBeatWrap];
            rowEffBeat = 0;   // accum 不拆小节，换行即清零
            nPrevBranches = 0;
            moveLineTemp = 0;
            if (measureBeatWrap > 0)
                positionBegin = positionEnd;
            else
                positionBegin = 0;
            positionEnd = Infinity;
            if (!wrapAtEnd)
                --midx; // continue process at next row
        }
    }

    if (rowTemp.length)
        rows.push({ totalBeat: rowBeats.pop(), rowBeats: rowBeats, measures: rowTemp, positionBegin: positionBegin, positionEnd: positionEnd, nBranches: nPrevBranches, moveLine: moveLineTemp });

    rowDeltaSums.length = 0;
    rowDeltaSums.push(0);
	for (let ridx = 0; ridx < rows.length; ridx++) {
		const moveDelta = rows[ridx].moveLine;
		rowDeltaSums[ridx] += moveDelta;

		const branchDelta = (rows[ridx].nBranches - 1) * 24;
		rowDeltaSums.push(rowDeltaSums[ridx] + branchDelta);
	}

	const maker = (course.headers.maker !== null) ? course.headers.maker : chart.headers.maker;
	const fontSetting = getFontSetting(chart.headers.font.toLowerCase());
	const textPositionY = getTextPositionY(fontSetting, chart.headers.subtitle, maker !== null);
	CHART_PADDING_TOP.current = textPositionY.paddingTop;

    const canvasWidth = layout.canvasWidth(ttRowBeat, rows);
    const getCanvasHeight = () => GET_ROW_Y(rows.length) + CHART_PADDING_BOTTOM;
    let canvasHeight = getCanvasHeight();

    const $canvas = document.createElement('canvas');
    $canvas.width = canvasWidth;
    $canvas.height = canvasHeight;

    // Add canvas element temporarily for small font rendering
    // Ref: https://bugs.chromium.org/p/chromium/issues/detail?id=826129
    //document.body.appendChild($canvas);

    const ctx = $canvas.getContext('2d');

    try {
        //============================================================================
        // 2. Background, rows, informations

        drawRect(ctx, 0, 0, canvasWidth, canvasHeight, CHART_BG);

        for (let ridx = 0; ridx < rows.length; ridx++) {
            function drawLaneRow(ctx, y, sx, ex, branches) {
                const w = ex - sx;
				const rowOffsetTop = 4;
				const rowOffsetBottom = rowOffsetTop + branches.length * 24;

				for (let bidx = 0; bidx < branches.length; ++bidx) {
					drawRect(ctx, sx, y + ROW_HEIGHT_INFO + rowOffsetTop + bidx * 24, w, 24, ROW_COLOR[branches[bidx]]);
				}

				drawRect(ctx, sx, y + ROW_HEIGHT_INFO, w, 2, '#000');
				drawRect(ctx, sx, y + ROW_HEIGHT_INFO + 2, w, 2, '#fff');

				drawRect(ctx, sx, y + ROW_HEIGHT_INFO + rowOffsetTop, w, 1, '#ffffffa8');
				drawRect(ctx, sx, y + ROW_HEIGHT_INFO + rowOffsetTop + 1, w, 1, '#ffffff54');

				drawRect(ctx, sx, y + ROW_HEIGHT_INFO + rowOffsetBottom - 2, w, 1, '#ffffff54');
				drawRect(ctx, sx, y + ROW_HEIGHT_INFO + rowOffsetBottom - 1, w, 1, '#ffffffa8');
				drawRect(ctx, sx, y + ROW_HEIGHT_INFO + rowOffsetBottom, w, 2, '#fff');
				drawRect(ctx, sx, y + ROW_HEIGHT_INFO + rowOffsetBottom + 2, w, 2, '#000');
            }

            const row = rows[ridx];
            const measures = row.measures;

            loc = layout.forRow(row);
            const rowWidth = loc.width();
            const y = GET_ROW_Y(ridx);

            row.sxNoPads = [];
            row.exNoPads = [];
			for (let midx = 0; midx < measures.length; ++midx) {
                const measure = row.measures[midx];
                const sx = (midx === 0) ? 0 : loc.x(row.rowBeats[midx]);
                const ex = (midx + 1 >= measures.length) ? rowWidth : loc.x(row.rowBeats[midx + 1]);
                const branches = measure.dataBranches;
                const branchesPrev = (midx === 0) ? branches : row.measures[midx - 1].dataBranches;
                const branchesNext = (midx + 1 >= measures.length) ? branches : row.measures[midx + 1].dataBranches;
                const padPrev = (branchesPrev.length > branches.length);
                const padNext = (branchesNext.length > branches.length);
                let sxNoPad = row.sxNoPads[midx] = (padPrev ? Math.min(ex, sx + ROW_TRAILING) : sx);
                let exNoPad = row.exNoPads[midx] = (padNext ? Math.max(sx, ex - ROW_LEADING) : ex);
                if (padPrev && padNext && sxNoPad >= exNoPad) {
                    // space is not enough; do not pad
                    sxNoPad = sx;
                    exNoPad = ex;
                }
                if (padPrev) {
                    const branchesPad = branchesPrev.map((e, i) => (branches[i] || e));
                    drawLaneRow(ctx, y, sx, sxNoPad, branchesPad);
                }
                drawLaneRow(ctx, y, sxNoPad, exNoPad, measure.dataBranches);
                if (padNext) {
                    const branchesPad = branchesNext.map((e, i) => (branches[i] || e));
                    drawLaneRow(ctx, y, exNoPad, ex, branchesPad);
                }
			}
        }

		let uraSymbols = getUraSymbol(chart.headers.font.toLowerCase());
		let titleUraSymbol = uraSymbols.title;
		let levelUraSymbol = uraSymbols.level;

		const fixedTitle = (course.headers.course === 4 && chart.headers.levelUra != 1) ? chart.headers.title + titleUraSymbol : chart.headers.title;

		const difficulty = ['かんたん', 'ふつう', 'むずかしい', 'おに', 'おに' + (chart.headers.levelUra === 1 ? levelUraSymbol : '')];
        const levelMax = [5, 7, 8, 10, 10];
        const levelInt = parseInt(course.headers.level);
        const difficultyText = (
            difficulty[course.headers.course] + ' ' +
            '★'.repeat(Math.max(Math.min(levelMax[course.headers.course], levelInt), 0)) +
            ((levelInt > levelMax[course.headers.course]) ? '+' : '') +
            '☆'.repeat(Math.max(levelMax[course.headers.course] - levelInt, 0)) +
            ` Lv.${course.headers.level}`
        );

		let titleTextColor = '#000';
		if (chart.headers.titleColor === 1 || chart.headers.titleColor === 2) {
			if (chart.headers.genre === 'J-POP' || chart.headers.genre === 'ポップス') {
				titleTextColor = chart.headers.titleColor === 2 ? '#49d5eb' : '#005057';
			}
			else if (chart.headers.genre === 'キッズ') {
				titleTextColor = chart.headers.titleColor === 2 ? '#fdc000' : '#a53200';
			}
			else if (chart.headers.genre === 'アニメ') {
				titleTextColor = chart.headers.titleColor === 2 ? '#ffad33' : '#a73b00';
			}
			else if (chart.headers.genre === 'アニメ2') {
				titleTextColor = chart.headers.titleColor === 2 ? '#fe90d2' : '#9b1863';
			}
			else if (chart.headers.genre === 'ボーカロイド™楽曲' || chart.headers.genre === 'ボーカロイド™' || chart.headers.genre === 'ボーカロイド' || chart.headers.genre === 'ボーカロイド楽曲' || chart.headers.genre === 'ボカロ楽曲' || chart.headers.genre === 'ボカロ') {
				titleTextColor = chart.headers.titleColor === 2 ? '#cbcfde' : '#263449';
			}
			else if (chart.headers.genre === 'ゲームミュージック' || chart.headers.genre === 'ゲーミュ') {
				titleTextColor = chart.headers.titleColor === 2 ? '#cc8aeb' : '#4e1d76';
			}
			else if (chart.headers.genre === 'バラエティ') {
				titleTextColor = chart.headers.titleColor === 2 ? '#0acc2a' : '#144f14';
			}
			else if (chart.headers.genre === 'クラシック') {
				titleTextColor = chart.headers.titleColor === 2 ? '#ded523' : '#65432a';
			}
			else if (chart.headers.genre === 'ナムコオリジナル' || chart.headers.genre === 'ナムオリ') {
				titleTextColor = chart.headers.titleColor === 2 ? '#ff7028' : '#961f00';
			}
		}

		let levelTextColor = '#000';
		const diffColors = ['#f22706', '#92c400', '#0090e8', '#ce00a2', '#5a3cdc'];
		switch (chart.headers.levelColor) {
			case 1:
				levelTextColor = diffColors[course.headers.course];
				if (course.headers.course === 4) {
					levelTextColor = diffColors[3];
				}
				break;
			case 2:
				levelTextColor = diffColors[course.headers.course];
				break;
		}

		drawText(ctx, fontSetting.xTitle, textPositionY.title, fixedTitle, fontSetting.titleText, titleTextColor, 'top', 'left', fontSetting.strokeTitle);
		if (chart.headers.subtitle) {
			drawText(ctx, fontSetting.xTitle, textPositionY.subtitle, chart.headers.subtitle, fontSetting.subtitleText, titleTextColor, 'top', 'left', fontSetting.strokeTitle);
		}
		if (maker !== null) {
			drawText(ctx, fontSetting.xDifficulty, textPositionY.maker, `Charter: ${maker}`, fontSetting.subtitleText, levelTextColor, 'top', 'left', fontSetting.strokeTitle);
		}
		drawText(ctx, fontSetting.xDifficulty, textPositionY.difficulty, difficultyText, fontSetting.subtitleText, levelTextColor, 'top', 'left', fontSetting.strokeDifficulty);

        //============================================================================
        // 3. Go-go time, measure grid, events

        let gogoStart = false;
        let measureNumber = 1;
		let barline = true;
		let moveEvent = 0;
		let avoidText = true;

        for (let ridx = 0; ridx < rows.length; ridx++) {
            const row = rows[ridx], measures = row.measures;

            for (let midx = 0; midx < measures.length; midx++) {
                const measure = measures[midx];

                // Go-go time
                for (let i = 0; i < measure.events.length; i++) {
                    const event = measure.events[i];
                    if (!IS_POSITION_IN_ROW(row, midx, event.position))
                        continue;
                    const eBeat = GET_MEASURE_POS_BEAT(row.rowBeats[midx], measure, event.position);

                    if (event.name === 'gogoStart' && !gogoStart) {
                        gogoStart = [ridx, eBeat];
                    }
                    else if (event.name === 'gogoEnd' && gogoStart) {
                        drawLongSprite(ctx, rows, 'N', gogoStart[0], gogoStart[1], ridx, eBeat, 'gogo');
                        gogoStart = false;
                    }
                }
            }

			if (ridx == rows.length - 1 && gogoStart) {
				drawLongSprite(ctx, rows, 'N', gogoStart[0], gogoStart[1], ridx, row.totalBeat + 0.5, 'gogo');
			}
        }

        for (let ridx = 0; ridx < rows.length; ridx++) {
            const row = rows[ridx], measures = row.measures;
			let eventCover = [];

            const y = GET_ROW_Y(ridx);

            for (let midx = 0; midx < measures.length; midx++) {
                const measure = measures[midx];
                const mx = loc.x(row.rowBeats[midx]);

                // Sub grid
                const ny = y + ROW_HEIGHT_INFO;

                const isRowEnd = (midx == measures.length - 1);
                const nGridsBody = Math.ceil(Math.abs(measure.length[0]) * 2);
                const nGrids = nGridsBody + (isRowEnd ? 1 : 0);
                for (let i = 0; i < nGrids; i++) {
                    const subBeat = (i >= nGridsBody) ? measure.nBeats : i / Math.abs(measure.length[1]) * 2;
                    const beat = row.rowBeats[midx] + subBeat;
                    if (!(beat >= 0 && beat <= row.totalBeat))
                        continue;
                    const subx = loc.x(beat);
                    const style = '#ffffff' + ((i % 2 === 0 || i >= nGridsBody) ? '7f' : '3f');
                    // Measure-end grid for just-"merged" branch lanes
                    const rowDelta = (i === 0 && midx > 0) ? Math.max(row.measures[midx - 1].rowDelta, measure.rowDelta)
                        : measure.rowDelta;
                    const edgeDelta = (subx < row.sxNoPads[midx] || subx > row.exNoPads[midx]) ? -4 : 0;
                    drawLine(ctx, subx, ny, subx, ny + ROW_HEIGHT_NOTE + rowDelta + edgeDelta, 2, style);
                }

                // Measure number
                //drawPixelText(ctx, mx + 2, y + ROW_HEIGHT_INFO - 1, measureNumber.toString(), '#000', 'bottom', 'left');
                let barlineDrawn = false;
                if (IS_POSITION_IN_ROW(row, midx, 0)) {
                    drawImageText(ctx, mx, y + ROW_HEIGHT_INFO - 6, measureNumber.toString(), 'num');
                    measureNumber += 1;
                } else {
                    barlineDrawn = true;
                }

                // Measure lines
                let branchStart = {};
                let lastUpperLinePosition = null;
                let lastLowerLinePosition = null;
                function drawBarline(ex, position, isEvent, scrollCount = 1) {
                    const edgeDelta = (ex < row.sxNoPads[midx] || ex > row.exNoPads[midx]) ? -4 : 0;
                    if (position !== lastUpperLinePosition) {
                        const lineColorUpper = (position === branchStart.position) ? LINE_COLOR.branch
                            : (position !== 0) ? (isEvent ? LINE_COLOR.event : null)
                            : !barline ? null
                            : LINE_COLOR.normal;
                        if (lineColorUpper !== null) {
                            drawLine(ctx, ex, y + moveEvent - ((scrollCount - 1) * 6), ex, y + ROW_HEIGHT_INFO, 2, lineColorUpper, eventCover, avoidText);
                            lastUpperLinePosition = position;
                        }
                    }
                    if (position !== lastLowerLinePosition) {
                        const lineColorLower = (position !== 0) ? (isEvent ? LINE_COLOR.event : null)
                            : !barline ? null
                            : (position === branchStart.position) ? LINE_COLOR.branch
                            : LINE_COLOR.normal;
                        if (lineColorLower !== null) {
                            drawLine(ctx, ex, y + ROW_HEIGHT_INFO, ex, y + ROW_HEIGHT + measure.rowDelta + edgeDelta, 2, lineColorLower, eventCover, avoidText);
                            lastLowerLinePosition = position;
                        }
                        if (ridx > 0 && midx === 0 && position === 0 && barline) {
                            // Draw last measure line
                            const lastRow = rows[ridx - 1];
                            const y2 = GET_ROW_Y(ridx - 1);
                            const mx2 = layout.forRow(lastRow).x(lastRow.totalBeat);
                            const lastMidx = lastRow.measures.length - 1;
                            const edgeDelta2 = (mx2 < lastRow.sxNoPads[lastMidx] || mx2 > lastRow.exNoPads[lastMidx]) ? -4 : 0;
                            drawLine(ctx, mx2, y2, mx2, y2 + ROW_HEIGHT + lastRow.measures[lastMidx].rowDelta + edgeDelta2, 2, LINE_COLOR.normal, eventCover, avoidText);
                        }
                    }
                    if (position === 0) {
                        barlineDrawn = true;
                    }
                    if (position === branchStart.position) {
                        branchStart.position = undefined;
                        branchStart.ex = undefined;
                    }
                }

                // Events
                function eventProcessOrder(event) {
                    switch (event.name) {
                        default: // no lines
                            return 0;
                        case 'scroll': // has line, highest
                            return 1;
                        case 'bpm':
                            return 2;
                    }
                }
                const events = measure.events.map((e, i) => ({e, i}))
                    .sort((a, b) => a.e.position - b.e.position
                        || eventProcessOrder(a.e) - eventProcessOrder(b.e)
                        || a.i - b.i)
                    .map(e => e.e);

                for (let event of events) {
                    if (!IS_POSITION_IN_ROW(row, midx, event.position))
                        continue;
                    const eBeat = GET_MEASURE_POS_BEAT(row.rowBeats[midx], measure, event.position);
                    const ex = loc.x(eBeat);

                    if (event.position !== 0 && !barlineDrawn) {
                        drawBarline(mx, 0, false);
                    } else if (event.position > branchStart.position) {
                        drawBarline(branchStart.ex, branchStart.position, false);
                    }

                    if (event.name === 'scroll') {
						let scrollsTemp = [];
						let valueLookup = {};
						for (const bt in event.value) {
							if (event.value[bt] === null) {
								continue;
							}
							if (valueLookup[event.value[bt]] === undefined) {
								scrollsTemp.push(valueLookup[event.value[bt]] = {value: event.value[bt], branch: []});
							}
							valueLookup[event.value[bt]].branch.push(bt);
						}

						drawBarline(ex, event.position, true, scrollsTemp.length);
                        //drawPixelText(ctx, ex + 2, y + ROW_HEIGHT_INFO - 13, 'HS ' + toFixedZero(event.value.toFixed(2)), '#f00', 'bottom', 'left');

						let scrollCount = 0;
						for (let si = scrollsTemp.length; si-- > 0;) {
							const sTemp = scrollsTemp[si];
							let scrollText = '';

							if (event.branching) {
								for (let stb of sTemp.branch) {
									if (stb === 'N') {
										scrollText += '普';
									}
									else if (stb === 'E') {
										scrollText += '玄';
									}
									else if (stb === 'M') {
										scrollText += '達';
									}
								}
							}

							scrollText += 'HS' + toFixedZero(parseFloat(sTemp.value).toFixed(2));
							drawImageText(ctx, ex, y + ROW_HEIGHT_INFO - 18 + moveEvent - (scrollCount * 6), scrollText, 'hs');
							eventCover.push({
								stx:ex + 1, sty:y + ROW_HEIGHT_INFO - 18 + moveEvent - (scrollCount * 6),
								enx:ex + (6 * scrollText.length) - 1, eny:y + ROW_HEIGHT_INFO - 18 + moveEvent - (scrollCount * 6) + 5,
							});
							scrollCount++;
						}
                    }
                    else if (event.name === 'bpm') {
						drawBarline(ex, event.position, true);
                        //drawPixelText(ctx, ex + 2, y + ROW_HEIGHT_INFO - 7, 'BPM ' + toFixedZero(event.value.toFixed(2)), '#00f', 'bottom', 'left');

						let bpmText = 'BPM' + toFixedZero(parseFloat(event.value).toFixed(2));
						drawImageText(ctx, ex, y + ROW_HEIGHT_INFO - 12 + moveEvent, bpmText, 'bpm');
						eventCover.push({
							stx:ex + 1, sty:y + ROW_HEIGHT_INFO - 12 + moveEvent,
							enx:ex + (6 * bpmText.length) - 1, eny:y + ROW_HEIGHT_INFO - 12 + moveEvent + 5,
						});
                    }
                    else if (event.name === 'barlineon') {
						barline = true;
					}
					else if (event.name === 'barlineoff') {
						barline = false;
					}
					else if (event.name === 'branchStart') {
						branchStart.position = event.position;
						branchStart.ex = ex;
					}
					else if (event.name === 'moveEvent') {
						moveEvent = isNaN(event.value) ? moveEvent : event.value;
					}
					else if (event.name === 'countChange') {
						measureNumber = isNaN(event.value) ? measureNumber : event.value;
					}
					else if (event.name === 'avoidtexton') {
						avoidText = true;
					}
					else if (event.name === 'avoidtextoff') {
						avoidText = false;
					}
                }

                if (!barlineDrawn) {
                    drawBarline(mx, 0, false);
                } else if (branchStart.position !== undefined) {
                    drawBarline(branchStart.ex, branchStart.position, false);
                }
            }
        }

        //============================================================================
        // 4. Notes

		for (let bt of branchTypes) {
			// Draw (backward scanning)

			for (let ridx = rows.length; ridx-- > 0;) {
				const row = rows[ridx], measures = row.measures;

				for (let midx = measures.length; midx-- > 0;) {
					const measure = measures[midx];
					if (!measure.dataBranches.includes(bt)) {
						continue
					}
					const rowYDelta = measure.dataBranches.indexOf(bt) * 24;

					for (let didx = measure.data[bt].length; didx-- > 0;) {
						const note = measure.data[bt][didx];
						if (!IS_POSITION_IN_ROW(row, midx, note.position))
							continue;
						const nBeat = GET_MEASURE_POS_BEAT_NOTE(row.rowBeats[midx], measure, note.position);

						let longEnd = null;

						// look up the parsed results for roll & balloon
						if (isRollType(note.type)) {
							const rollEnd = note.end;
							if (rollEnd === undefined) {
								longEnd = [undefined, undefined, true];
							} else {
								const measureE = course.measures[rollEnd.midx], positionE = rollEnd.note.position;
								const posRmidxE = midxToPosRmidx[rollEnd.midx];
								const rmidxE = posRmidxE.findLast(x => (x[0] <= positionE)) || posRmidxE[0];
								const ridxE = rmidxE[1], midxE = rmidxE[2];

								const omitE = (rollEnd.note.type !== 'end'); // omit forced roll ends for clarity
								const rowE = rows[ridxE];
								const nBeatE = GET_MEASURE_POS_BEAT_NOTE(rowE.rowBeats[midxE], measureE, positionE);
								if (ridxE > 0 && nBeatE === 0) {
									longEnd = [ridxE - 1, rows[ridxE - 1].totalBeat, omitE];
								}
								else {
									longEnd = [ridxE, nBeatE, omitE];
								}
							}
						}

						// Hand
						switch (note.handType) {
							case 'hand':
								drawNoteSprite(ctx, ridx, rowYDelta, nBeat, 'hand');
								break;

							case 'handBig':
								drawNoteSprite(ctx, ridx, rowYDelta, nBeat, 'bigHand');
								break;
						}

						// Note
						switch (note.type) {
							case 'don':
								drawNoteSprite(ctx, ridx, rowYDelta, nBeat, 'don');
								break;

							case 'kat':
								drawNoteSprite(ctx, ridx, rowYDelta, nBeat, 'kat');
								break;

							case 'donBig':
								drawNoteSprite(ctx, ridx, rowYDelta, nBeat, 'bigDon');
								break;

							case 'katBig':
								drawNoteSprite(ctx, ridx, rowYDelta, nBeat, 'bigKat');
								break;

							case 'renda':
								drawRendaSprite(ctx, rows, bt, ridx, nBeat, longEnd[0], longEnd[1], longEnd[2], 'roll');
								break;

							case 'rendaBig':
								drawRendaSprite(ctx, rows, bt, ridx, nBeat, longEnd[0], longEnd[1], longEnd[2], 'bigRoll');
								break;

							case 'balloon':
								drawBalloonSprite(ctx, rows, bt, ridx, nBeat, longEnd[0], longEnd[1], longEnd[2], note.count);
								break;

							case 'balloonEx':
								drawBalloonSprite(ctx, rows, bt, ridx, nBeat, longEnd[0], longEnd[1], longEnd[2], note.count, true, chart.headers.spRoll);
								break;

							case 'mine':
								drawNoteSprite(ctx, ridx, rowYDelta, nBeat, 'bomb');
								break;

							case 'fuse':
								drawFuseSprite(ctx, rows, bt, ridx, nBeat, longEnd[0], longEnd[1], longEnd[2], note.count);
								break;

							case 'adlib':
								drawNoteSprite(ctx, ridx, rowYDelta, nBeat, 'adlib');
								break;

							case 'kadon':
								drawNoteSprite(ctx, ridx, rowYDelta, nBeat, 'purple');
								break;
						}

						// Overlay text
						switch (note.handType) {
							case 'handBig':
								drawNoteSprite(ctx, ridx, rowYDelta, nBeat, 'bigHandText');
								break;
						}
					}
				}
			}
		}

        //document.body.removeChild($canvas);
        return $canvas;
    } catch (e) {
        //document.body.removeChild($canvas);
        throw e;
    }
}

export async function initUsedSprite() {
	await initSprites();
}
