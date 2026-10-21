/* TaikoImager 的三个渲染效果在 tja-tools 侧的适配层。

   tja-tools 的绘制入口只吃【TJA 文本】（它自己 parseTJA），所以
   「随机 / 颠倒 / 大音符小化」这三个原本作用于渲染阶段的开关，
   在这里落到文本层：只改写 #START..#END 之间的谱面数据行，
   头部、命令、注释一律不动。

   顺带把字母记法的音符（o/x/O/X）标准化成 TJA 数字（1/2/3/4）：
   tja-tools 的 noteSymbolToNoteType 只认数字与大写 A-G，
   小写 o/x 会被当成无法识别的字符直接忽略，整份谱面会画成空白。 */

/* 字母记法 → TJA 数字。大小写与 TaikoImager 一致：o 小咚 / x 小咔 / O 大咚 / X 大咔 */
const LETTER_TO_DIGIT = { 'o': '1', 'x': '2', 'O': '3', 'X': '4' };

/* 数字记法下：1 小咚、2 小咔、3 大咚、4 大咔。
   颠倒 = 咚咔对调（1↔2、3↔4）；大音符小化 = 大降小（3→1、4→2）。 */
const INVERT = { '1': '2', '2': '1', '3': '4', '4': '3' };
const SMALLIFY = { '3': '1', '4': '2' };

/* 参与效果的字符：两种记法下的小/大音符。其余字符（0 空拍、5-9 连打气球、
   A-G 等 tja-tools 扩展）原样保留。 */
const NOTE_CHARS = /[oxOX1-4]/g;

/**
 * 对 TJA 文本应用 TaikoImager 的渲染效果。
 *
 * @param {string} tjaText   原始 TJA 文本
 * @param {object} [options]
 * @param {boolean} [options.invert]     颠倒：咚咔对调
 * @param {boolean} [options.smallify]   大音符小化：大音符降为小音符
 * @param {boolean} [options.random]     随机：按 rate 概率再对调一次（与颠倒叠加）
 * @param {number}  [options.randomRate] 随机概率，默认 0.5
 * @param {function} [options.randomFn]  随机源，默认 Math.random（便于测试固定结果）
 * @returns {string} 变换后的 TJA 文本
 */
export function applyChartEffects(tjaText, options = {}) {
    const invert = !!options.invert;
    const smallify = !!options.smallify;
    const random = !!options.random;
    const randomRate = (typeof options.randomRate === 'number') ? options.randomRate : 0.5;
    const randomFn = (typeof options.randomFn === 'function') ? options.randomFn : Math.random;

    /* 没有效果时也要走一遍：字母 → 数字的标准化是 tja-tools 能画出谱面的前提 */
    const lines = String(tjaText == null ? '' : tjaText).replace(/\r\n?/g, '\n').split('\n');
    let inStart = false;

    const out = lines.map(line => {
        const trimmed = line.trim();
        const upper = trimmed.toUpperCase();

        if (trimmed.startsWith('#')) {
            /* 命令行的分支标记也用 # 开头，只有 #START / #END 改变状态 */
            if (upper.startsWith('#START')) inStart = true;
            else if (upper.startsWith('#END')) inStart = false;
            return line;
        }
        if (!inStart || !trimmed) return line;

        /* 行尾注释（如 `1111, //1`）原样保留，只处理它前面的数据部分 */
        const commentAt = line.indexOf('//');
        const head = (commentAt === -1) ? line : line.slice(0, commentAt);
        const tail = (commentAt === -1) ? '' : line.slice(commentAt);

        const mapped = head.replace(NOTE_CHARS, ch => {
            let c = LETTER_TO_DIGIT[ch] || ch;
            /* 两个开关各算一次：都开时等于每个音符被换两次 = 抵消，
               与 TaikoImager 里「先颠倒、再按 randomMap 随机换」的行为一致 */
            if (invert) c = INVERT[c] || c;
            if (random && randomFn() < randomRate) c = INVERT[c] || c;
            if (smallify) c = SMALLIFY[c] || c;
            return c;
        });

        return mapped + tail;
    });

    return out.join('\n');
}
