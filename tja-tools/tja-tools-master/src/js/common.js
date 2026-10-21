export function gcd(a, b) {
    return b === 0 ? a : gcd(b, a % b);
}

export function lcm(a, b) {
    return (a * b) / gcd(a, b);
}

export function arrayLCM(arr) {
    let result = arr[0];
    for (let i = 1; i < arr.length; i++) {
        result = lcm(result, arr[i]);
    }
    return result;
}

export function addZero(notes, max) {
	const rate = Math.trunc(max / notes.nDivisions);
	if (rate > 1) {
		notes.nDivisions *= rate;
		for (let i = 0; i < notes.length; ++i) {
			notes[i].position *= rate;
		}
	}
}

/*
export function convertPngIndexed(dataUrl) {
	const base64Data = dataUrl.replace(/^data:image\/png;base64,/, '');
	const buffer = Buffer.from(base64Data, 'base64');

	let img = sharp(buffer);
	const indexedBuffer = img.png({palette:true}).toBuffer();
	const indexedBase64Data = indexedBuffer.toString('base64');
	const indexedDataUrl = `data:image/png;base64,${indexedBase64Data}`;

	return indexedDataUrl;
}
*/

/* 去掉小数末尾多余的 0（以及只剩小数点的情况）。
   原本定义在 main.js 里，但 drawChart.js 只需要这一个纯函数，
   从 main.js 导入会把整个应用（umbrellajs / d3 / html2canvas / DOM 副作用）
   一起拖进渲染库，所以挪到无副作用的 common.js，main.js 再 re-export 保持兼容。 */
export function toFixedZero(num) {
    let newNum = num;
    while (true) {
        if (newNum.charAt(newNum.length - 1) === '0') {
            newNum = newNum.slice(0, -1);
        } else if (newNum.charAt(newNum.length - 1) === '.') {
            newNum = newNum.slice(0, -1);
            break;
        } else {
            break;
        }
    }

    return newNum;
}

export function bsearchLeftmost(keyfunc, max, target) {
	let l = 0
	let r = max
	while (l < r) {
		const m = l + Math.floor((r - l) / 2)
		if (keyfunc(m) < target)
			l = m + 1
		else
			r = m
	}
	return l
}
