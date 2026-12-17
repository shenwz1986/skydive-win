import { readFile } from 'node:fs/promises'

export async function fieldGuide(zh) {
  // Static reading material, without search, form fields or input handlers.
  // The familiar landscape comes from the practice canvas.
  const art = await readFile(new URL('../ui/art.mjs', import.meta.url), 'utf8')
  const slides = zh
    ? [
        ['sea', '01', '蓝湖栈道', '港口台阶', '07:30', '沿着湖边栈道，慢慢走到水边。'],
        ['forest', '02', '杉林山口', '北门', '11:00', '循着溪水，穿过古老的杉树林。'],
        ['dusk', '03', '日落山脊', '西门', '17:40', '在山脊上，看夕阳落入山谷。'],
      ]
    : [
        ['sea', '01', 'Blue Lake', 'Harbour steps', '07:30', 'A leisurely walk along the water’s edge.'],
        ['forest', '02', 'Cedar Pass', 'North gate', '11:00', 'Follow the stream through the old forest.'],
        ['dusk', '03', 'Sunset Ridge', 'West gate', '17:40', 'Watch the last light fall across the valley.'],
      ]
  return `<!doctype html><html lang="${zh ? 'zh-CN' : 'en'}"><meta charset=utf-8><meta name="google" content="notranslate"><title>${zh ? '徒步手册 · ' : ''}Field Guide</title>
<style>
*{box-sizing:border-box} body{margin:0;background:#f8f6ef;color:#17283a;font-family:Arial,sans-serif}
section{height:100vh;display:grid;grid-template-columns:44% 56%;align-items:center}
article{padding:0 0 0 5vw}
section:last-of-type{height:calc(100vh + 150px)}
section:last-of-type canvas{height:100%}
small{display:block;color:#586978;font-size:17px;font-weight:bold;letter-spacing:3px}
h1{margin:22px 0;font:normal 5vw/1.03 Georgia,"Liberation Serif",serif;letter-spacing:-1.5px}
p{font-size:22px;line-height:1.36;width:85%;color:#43515c;margin:0}
dl{display:flex;margin:9vh 0 0;gap:5vw}
dt{font-size:14px;color:#586978;font-weight:600;letter-spacing:1.4px}
dd{margin:10px 0 0;font-size:29px;font-weight:600}
canvas{display:block;width:100%;height:100vh;object-fit:cover;object-position:83% 50%}
</style>
${slides
  .map(
    ([color, n, title, place, time, copy]) => `<section><article>
<small>${zh ? '徒步手册' : 'FIELD GUIDE'}　 /　 ${n}</small><h1>${title}</h1><p>${copy}</p>
<dl><div><dt>${zh ? '集合地点' : 'MEET AT'}</dt><dd>${place}</dd></div><div><dt>${zh ? '出发时间' : 'START'}</dt><dd>${time}</dd></div></dl>
</article><canvas id="${color}"></canvas></section>`,
  )
  .join('')}
<script type=module>${art}
for(const c of document.querySelectorAll('canvas'))paint(c,c.id)
</script></html>`
}
