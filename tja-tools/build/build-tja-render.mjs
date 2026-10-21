/* 把 tja-tools 的绘制链路打包成单文件渲染库。

   产物：tja-tools/tja-render/tja-render.js
   全局：window.TjaToolsRender = { init, renderChart, listCourses, parseTJA, drawChart, applyChartEffects }

   为什么不用上游自带的 webpack：那套配置是给「完整应用 + 页面」用的，
   会连带 d3 / html2canvas / jszip / umbrellajs 和 main.js 的 DOM 副作用一起打包。
   这里只要绘制链路，esbuild 一个依赖就够，产物也不依赖任何外部图片。 */

import * as esbuild from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const tjaToolsRoot = path.resolve(here, '..');
const srcDir = path.join(tjaToolsRoot, 'tja-tools-master', 'src', 'js');
const outFile = path.join(tjaToolsRoot, 'tja-render', 'tja-render.js');

/* sprite.js 用 CJS 的 require("./x.png").default 引用 92 张 png。
   esbuild 在 ESM 文件里遇到裸 require 会把它当成运行时全局，浏览器里直接报
   "require is not defined"，所以构建期把这种写法改写成 import 语句 ——
   上游源码保持原样不动。 */
const spriteRewrite = {
    name: 'sprite-require-rewrite',
    setup(build) {
        build.onLoad({ filter: /sprite\.js$/ }, async args => {
            const raw = await fs.readFile(args.path, 'utf8');
            const imports = [];
            const contents = raw.replace(/require\("(\.\/[^"]+)"\)\.default/g, (_match, relative) => {
                const id = `__sprite_${imports.length}`;
                imports.push(`import ${id} from ${JSON.stringify(relative)};`);
                return id;
            });
            return { contents: imports.join('\n') + '\n' + contents, loader: 'js' };
        });

        /* 图片全部内联成 base64：产物是单个自包含文件，
           TaikoImager 不管放在哪一层目录都能直接引用。 */
        build.onLoad({ filter: /\.png$/ }, async args => {
            const bytes = await fs.readFile(args.path);
            const dataUrl = 'data:image/png;base64,' + bytes.toString('base64');
            return { contents: `export default ${JSON.stringify(dataUrl)};`, loader: 'js' };
        });
    },
};

await fs.mkdir(path.dirname(outFile), { recursive: true });

await esbuild.build({
    entryPoints: [path.join(srcDir, 'renderEntry.js')],
    outfile: outFile,
    bundle: true,
    format: 'iife',
    globalName: 'TjaToolsRender',
    platform: 'browser',
    target: ['es2020'],
    charset: 'utf8',
    legalComments: 'none',
    minify: true,
    plugins: [spriteRewrite],
    logLevel: 'warning',
});

const stat = await fs.stat(outFile);
console.log(`built ${path.relative(process.cwd(), outFile)} (${(stat.size / 1024).toFixed(1)} KB)`);
