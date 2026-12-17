import { ink } from './ink.mjs'
window.overlay.listen((a) => ink(document.getElementById('ink'), a))
