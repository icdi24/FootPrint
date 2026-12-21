/* 荔程碑 · 双人桌面工作台 / oil-ui 方向 A · 打卡台
   纯前端原型：数据为模拟值，交互在本地演示，不写回服务端。
   像素图标复用项目 hzh 分支资产：_hzh-ui/public/js/icons.js（单色剪影）
   与 pixel-art.js（多色徽章），核心数据与绘制函数内联于此，保持一套画法。 */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const fmt = (n) => n.toLocaleString('en-US');
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ── 像素图标：16×16 单色剪影 ───────────────────────── */
  /* 主源是 /web/icons.js；这里内联一份完整兜底，防止部署漏文件时
     图标全空、tab 变宽、选中框与文字错位（线上曾出过这个事故）。 */
  const PIX_FALLBACK = {
    home: '6-9/5-10/4-11/3-12/2-13/1-14/1-14/3-12/3-12/3-12/3-6,9-12/3-6,9-12/3-6,9-12/3-6,9-12/3-6,9-12/2-13',
    target: '-/-/5-10/4-11/3-12/2-13/2-5,10-13/2-5,10-13/2-5,10-13/2-5,10-13/2-13/3-12/4-11/5-10/-/-',
    gift: '-/-/-/5-10/4-6,9-11/4-11/3-12/3-12/3-12/3-6,9-12/3-6,9-12/3-6,9-12/3-12/-/-/-',
    us: '-/-/-/3-4,11-12/3-4,11-12/3-4,11-12/2-5,10-13/2-5,10-13/2-5,10-13/3-4,11-12/3-4,11-12/2-3,12-13/2-3,12-13/-/-/-',
    me: '-/-/-/6-9/6-9/6-9/7-8/3-12/2-13/2-13/1-4,11-14/1-4,11-14/-/-/-/-',
    check: '-/-/-/-/11-12/10-11/8-10/7-9/6-8/5-7/3-6/3-5/-/-/-/-',
    plus: '-/-/-/-/7-8/7-8/2-13/2-13/7-8/7-8/7-8/7-8/-/-/-/-',
    left: '-/-/-/9-10/8-9/7-8/6-7/5-6/6-7/7-8/8-9/9-10/-/-/-/-',
    right: '-/-/-/5-6/6-7/7-8/8-9/9-10/8-9/7-8/6-7/5-6/-/-/-/-',
    flame: '-/-/-/6-7/5-8/5-9/4-10/4-10/5-11/5-11/6-11/7-10/8-9/-/-/-',
    coin: '-/-/5-10/4-11/3-12/3-12/3-5,8-12/3-5,8-12/3-12/3-12/3-12/3-12/4-11/5-10/-/-',
    camera: '-/-/2-13/2-13/2-4,6-13/2-4,6-13/2-13/2-5,10-13/2-5,10-13/2-13/2-13/2-13/2-13/-/-/-',
    gear: '6-9/6-9/4-11/3-12/2-13/2-13/0-5,10-15/0-5,10-15/0-5,10-15/0-5,10-15/2-13/2-13/3-12/4-11/6-9/6-9',
    close: '-/-/2-3,12-13/3-4,11-12/4-5,10-11/5-6,9-10/6-9/7-8/6-9/5-6,9-10/4-5,10-11/3-4,11-12/2-3,12-13/-/-/-',
    download: '-/7-8/7-8/6-9/5-10/4-11/3-12/7-8/7-8/7-8/7-8/2-13/2-13/2-13/-/-',
    doc: '-/5-12/5-12/5-12/5-12/5-12/2-12/2-12/2-3,5-7/2-3,5-7/2-3,5-10/2-3,5-10/2-3,5-8/2-12/-/-',
    alert: '-/7-8/6-9/6-9/5-10/5-6,9-10/4-6,9-11/4-6,9-11/3-6,9-12/3-6,9-12/2-6,9-13/2-6,9-13/2-13/2-13/-/-',
    edit: '-/11-12/10-12/9-11/8-10/7-9/6-8/5-7/4-6/3-5/2-4/1-3/2-13/2-13/-/-',
    exit: '-/-/2-3,9-13/2-3,9-13/2-3,8-13/2-3,7-13/2-3,6-13/2-3,7-13/2-3,8-13/2-3,9-13/2-3,9-13/2-13/2-13/2-13/-/-',
    lock: '-/-/6-9/6-9/5-10/4-11/2-13/2-6,9-13/2-6,9-13/2-6,9-13/2-6,9-13/2-13/2-13/-/-/-',
    clock: '-/5-10/4-11/3-4,11-12/2-3,7-8,12-13/2-3,7-8,12-13/2-3,7-8,12-13/2-3,7-13/2-3,7-13/2-3,12-13/2-3,12-13/3-4,11-12/4-11/5-10/-/-',
    calendar: '-/3-4,11-12/3-4,11-12/3-12/3-12/2-3,12-13/2-3,12-13/2-3,12-13/2-3,5-6,9-10,12-13/2-3,12-13/2-3,12-13/2-3,5-6,9-10,12-13/2-3,12-13/2-3,12-13/2-3,12-13/-',
    apple: '9-10/8-10/8-9/-/4-6,9-12/3-4,7-9,12-13/2-3,7-9,12-13/1-2,11-13/1-2,11-12/1-2,11-12/1-2,11-12/1-2,12-13/1-2,12-13/2-3,7-9,12-13/3-13/4-6,9-12',
    art: '4-11/4-11/3-4,11-12/3-4,11-12/3-4,11-12/1-14/1-14/1-2,4-11,13-14/1-2,4-11,13-14/1-2,4-5,8-9,13-14/1-2,4-5,8-9,13-14/1-2,4-5,13-14/1-2,5-5,13-14/1-2,13-14/1-14/1-14',
    bag: '6-9/4-11/4-5,10-11/1-14/1-14/1-2,4-5,10-11,13-14/1-2,4-4,11-11,13-14/1-2,13-14/1-2,13-14/1-2,13-14/1-2,13-14/1-2,13-14/1-2,13-14/1-2,13-14/1-14/2-13',
    bell: '6-9/4-11/4-5,10-11/2-3,12-13/2-3,12-13/2-3,12-13/2-3,12-13/2-3,12-13/2-3,12-13/1-2,13-14/1-14/1-14/-/5-6,9-10/5-10/6-9',
    bike: '-/-/8-10/3-5,11-11/3-6,11-11/3-6,11-11/4-11/1-5,10-14/0-0,3-3,6-6,9-9,11-11,15-15/0-0,2-2,6-6,9-9,11-11,15-15/0-0,2-9,12-12,15-15/0-0,6-6,9-9,15-15/0-1,5-5,10-10,14-15/1-4,11-14/-/-',
    boba: '7-11/7-12/7-9/1-12/0-14/0-14/1-14/1-13/1-13/1-13/1-13/2-13/2-13/2-12/2-12/3-11',
    book: '-/1-6,9-14/0-1,7-8,14-15/0-0,7-8,10-12,15-15/0-0,7-8,10-12,15-15/0-0,7-8,15-15/0-0,7-8,10-12,15-15/0-0,7-8,10-12,15-15/0-0,7-8,15-15/0-0,7-8,10-10,15-15/0-0,7-8,15-15/0-15/0-15/7-8/-/-',
    briefcase: '6-9/5-10/5-6,9-10/2-13/1-14/0-1,14-15/0-1,14-15/0-1,14-15/0-1,14-15/0-1,14-15/0-1,14-15/0-1,14-15/0-1,14-15/0-1,14-15/0-15/1-14',
    broom: '-/12-13/11-13/11-12/10-12/9-11/8-10/8-9/7-9/2-9/2-9/2-9/3-8/4-7/5-6/-',
    cake: '4-6,8-11/5-12/4-8,10-11,13-14/4-8,11-13,15-15/4-8,12-13,15-15/3-3,5-7,10-15/2-2,7-11,15-15/1-2,5-8,12-15/0-4,8-15/0-2,6-15/0-0,3-11,14-15/0-7,12-13/0-5,10-12/0-2,7-9/0-0,3-6/0-4',
    cat: '-/2-4,11-13/2-4,11-13/2-13/2-13/3-12/3-4,7-8,11-12/3-4,7-8,11-12/1-14/3-6,9-12/3-12/3-12/3-12/4-11/-/-',
    chair: '3-12/3-12/2-2,13-13/2-2,6-9,13-13/2-2,7-8,13-13/2-2,13-13/0-1,3-12,14-15/0-2,4-5,10-11,13-15/0-15/1-1,14-14/2-13/3-12/4-5,10-11/6-9/6-9/4-5,10-11',
    climb: '9-10/3-3,9-9,11-11/1-4,9-12/0-4,9-9/1-3,9-9,13-14/8-10,12-12,15-15/7-11,13-14/7-11/6-12/6-12/5-13/5-10,13-13/1-5,7-8,13-14/0-1,4-4,14-15/0-0,3-3,15-15/0-0,3-3,15-15',
    coffee: '-/1-14/1-15/1-2,11-12,14-15/1-2,11-12,14-15/1-2,11-12,14-15/1-2,11-14/1-2,11-13/1-2,11-12/3-10/3-10/-/0-13/0-14/-/-',
    flag: '1-2/1-13/1-13/1-2,10-12/1-2,10-11/1-2,9-10/1-2,9-11/1-2,11-12/1-13/1-13/1-2/1-2/1-2/1-2/1-2/1-2',
    flower: '7-8/6-9/4-4,6-9,11-11/3-5,7-8,10-12/2-13/3-12/4-4,6-9,11-11/3-5,7-8,10-12/2-13/3-5,7-8,10-12/4-4,7-11/4-11/4-8/7-8/7-8/-',
    gamepad: '-/1-14/0-15/0-1,14-15/0-1,14-15/0-1,5-6,9-10,14-15/0-1,4-6,10-10,14-15/0-1,3-7,14-15/0-1,4-6,11-12,14-15/0-1,5-6,11-12,14-15/0-1,14-15/0-1,14-15/0-15/1-14/-/-',
    grad: '5-10/4-11/3-12/2-13/2-13/2-13/2-13/2-13/3-13/3-12/3-12/3-12/3-12/3-12/3-12/3-5,10-12',
    guitar: '12-14/11-15/11-15/10-15/6-14/5-12/2-11/1-11/0-11/0-11/0-10/0-9/0-9/1-9/1-8/3-7',
    gym: '5-8/5-6,8-9/5-6,8-9/2-13/11-13/1-1,11-13/1-1,11-14/1-1,8-8,11-14/0-1,3-3,5-5,7-8,12-14/0-1,3-4,7-7,9-9,12-15/0-0,3-3,5-5,7-7,9-10,13-15/0-0,3-3,8-9,13-15/0-0,13-15/0-0,13-15/0-0,13-14/1-13',
    headphone: '3-12/3-12/2-3,12-13/0-2,13-15/0-1,14-15/0-1,14-15/0-1,14-15/0-1,14-15/0-1,14-15/0-5,10-15/0-5,10-15/0-1,4-5,10-11,14-15/0-1,4-5,10-11,14-15/0-1,4-5,10-11,14-15/1-5,10-14/2-5,10-13',
    heart: '3-5,10-12/2-6,9-13/1-2,6-6,9-9,13-14/0-1,7-8,14-15/0-1,7-8,14-15/0-1,14-15/0-1,14-15/0-2,13-15/1-2,13-14/3-4,11-12/3-5,10-12/4-5,10-11/6-6,9-9/6-9/7-8/-',
    hotpot: '7-11/7-12/7-9/1-12/0-14/0-14/1-14/1-13/1-13/1-13/1-13/2-13/2-13/2-12/2-12/3-11',
    house: '6-9/5-10/5-6,9-10/3-4,11-12/3-4,11-12/1-2,13-14/0-2,13-15/0-1,14-15/0-1,6-9,14-15/0-1,5-10,14-15/0-1,5-6,9-10,14-15/0-1,5-6,9-10,14-15/0-1,5-6,9-10,14-15/0-1,5-6,9-10,14-15/0-15/1-14',
    laptop: '-/1-14/1-14/1-2,13-14/1-2,13-14/1-2,13-14/1-2,13-14/1-2,13-14/1-2,13-14/1-14/2-13/-/0-15/0-15/-/-',
    lipstick: '-/6-9/5-10/5-10/5-10/5-10/5-10/4-11/4-4,11-11/4-11/4-11/4-11/4-11/4-11/4-11/-',
    medal: '5-10/4-11/3-12/2-13/2-13/2-13/2-13/2-13/3-13/3-12/3-12/3-12/3-12/3-12/3-12/3-5,10-12',
    meditate: '-/6-8/6-9/5-9/1-3,5-13/1-14/2-14/2-14/0-14/1-15/1-14/2-14/3-12/3-12/4-12/-',
    mountain: '-/6-6/5-6/4-7/4-8/3-8,10-11/3-12/2-12/2-13/1-13/1-14/0-14/0-15/1-15/-/-',
    mountainbike: '-/-/8-10/3-5,11-11/3-6,11-11/3-6,11-11/4-11/1-5,10-14/0-0,3-3,6-6,9-9,11-11,15-15/0-0,2-2,6-6,9-9,11-11,15-15/0-0,2-9,12-12,15-15/0-0,6-6,9-9,15-15/0-1,5-5,10-10,14-15/1-4,11-14/-/-',
    movie: '-/1-14/0-15/0-1,3-4,9-10,14-15/0-1,5-6,11-12,14-15/0-1,4-6,11-12,14-15/0-15/0-1,14-15/0-1,14-15/0-1,14-15/0-1,14-15/0-1,14-15/0-1,14-15/0-15/1-14/-',
    muscle: '7-8/7-8/3-4,7-8,11-12/2-2,7-8,13-13/1-2,7-8,13-14/0-1,7-8,14-15/0-1,7-8,14-15/0-1,14-15/0-1,14-15/0-1,14-15/0-1,14-15/0-1,14-15/0-1,14-15/1-2,13-14/2-13/3-12',
    phone: '2-12/2-12/2-3,6-8,11-12/2-3,6-8,11-12/2-3,11-12/2-3,11-12/2-3,11-12/2-3,11-12/2-3,11-12/2-3,11-12/2-3,11-12/2-3,6-8,11-12/2-3,7-7,11-12/2-3,11-12/2-12/2-12',
    piano: '-/1-14/0-15/0-1,14-15/0-1,3-6,9-9,11-12,14-15/0-1,14-15/0-1,14-15/0-15/0-1,3-12,14-15/0-1,3-4,6-6,9-9,11-12,14-15/0-1,3-4,6-6,9-9,11-12,14-15/0-1,14-15/0-15/1-14/-/-',
    pizza: '-/7-8/7-11/7-12/6-14/5-5,7-8,11-15/4-4,7-7,9-9,12-15/3-3,5-6,9-10,12-13,15-15/2-2,4-6,10-11,14-15/1-1,3-3,8-9,12-14/0-1,3-4,6-8,11-12/0-0,3-5,8-10/0-3,6-8/0-2,5-6/1-4/-',
    plane: '-/9-11,14-15/8-9,11-11,13-15/7-7,11-11,13-13,15-15/6-6,10-10,12-12,15-15/2-11,15-15/1-3,13-15/0-0,3-3,10-14/0-2,5-13/0-8,12-12/1-8,13-13/8-10,14-14/10-12,14-15/12-14/-/-',
    ring: '-/6-8/5-9/5-5,9-9/5-5,9-9/5-9/6-9/5-10/4-5,10-11/4-4,11-11/4-4,11-11/4-4,11-11/4-5,10-11/5-10/6-9/-',
    rocket: '10-14/7-15/6-15/4-15/2-15/0-15/0-14/0-14/1-14/2-13/1-12/1-12/1-12/1-11/2-5,7-11/8-10',
    run: '9-11/8-12/8-12/8-12/5-12/4-10/3-13/3-13/4-8,10-12/5-9,11-11/4-10/2-10/1-10/2-5,7-10/7-9/8-9',
    shoe: '9-12/8-13/8-14/2-3,8-14/1-5,8-14/0-5,8-14/0-6,8-14/0-6,9-14/0-6,9-14/0-6,9-14/0-6,9-13/1-6,10-13/1-6,11-12/1-5/1-5/2-5',
    skateboard: '-/5-6/4-6/4-7/3-7/3-8/0-8,11-14/0-4,7-9,11-15/0-4,7-15/7-12/8-12/8-11/9-11/9-10/-/-',
    sleep: '13-14/12-15/12-15/5-10,13-14/4-4,8-8/3-3,7-7,12-12/3-3,7-7,12-12/3-3,7-7,11-12/3-3,8-10,12-12/3-3,12-12/3-3,12-12/4-4,11-11/1-2,5-10/0-3/0-3/1-2',
    sprout: '-/-/-/10-13/2-6,10-13/2-6,9-13/2-7,9-13/4-8/7-8/7-8/5-10/5-10/7-8/7-8/7-8/-',
    star: '7-8/6-9/6-6,9-9/6-6,9-9/0-5,10-15/0-5,10-15/0-1,14-15/1-2,13-14/2-3,12-13/3-4,11-12/3-3,12-12/1-2,6-9,13-14/1-2,5-6,9-10,13-14/1-5,10-14/1-4,11-14/-',
    sunrise: '7-8/7-8/2-3,12-13/2-3,12-13/5-10/4-11/4-5,10-11/0-1,4-5,10-11,14-15/0-1,4-5,10-11,14-15/4-5,10-11/4-11/5-10/2-3,12-13/2-3,12-13/7-8/7-8',
    swim: '-/-/3-5/3-5/3-5/3-5/4-6/4-10/6-12/10-12/-/1-14/1-14/-/2-7,9-13/2-7,9-13',
    tooth: '2-6,9-13/1-1,7-8,14-14/0-0,15-15/0-0,11-12,15-15/0-0,13-13,15-15/0-0,6-6,9-9,13-13,15-15/0-0,13-13,15-15/0-0,6-9,15-15/1-1,7-8,14-14/1-1,7-8,14-14/1-1,6-9,14-14/1-1,5-5,10-10,14-14/1-2,4-4,11-11,13-14/2-2,4-4,11-11,13-13/3-3,12-12/-',
    trophy: '-/3-12/0-15/0-4,11-15/0-1,3-4,11-12,14-15/0-1,3-4,11-12,14-15/0-1,3-4,11-12,14-15/1-4,11-14/2-4,11-13/3-4,11-12/4-11/5-10/7-8/6-9/5-10/-',
    umbrella: '4-10/2-7,10-12/1-4,7-8,12-13/1-1,3-4,8-8,12-13/0-1,3-3,9-12/0-1,3-3,9-10/0-0,4-4,7-8/0-0,4-7/0-0,2-4,7-7/1-1,7-8/7-9/6-10,12-14/5-5,9-9,11-15/2-4,7-8,13-15/1-1,3-3,7-7,13-13,15-15/0-15',
    watch: '6-6,9-9/6-6,9-9/6-9/6-9/4-11/4-5,10-11/3-4,7-8,11-12/3-4,7-9,11-12/3-4,7-9,11-12/3-4,11-12/4-5,10-11/4-11/6-9/6-9/6-6,9-9/6-6,9-9',
    water: '7-7/5-9/5-6,8-9/5-6,8-9/5-6,8-9/3-4,10-11/3-4,10-11/3-4,10-11/2-3,11-12/2-3,11-12/2-3,11-12/2-3,11-12/2-3,11-12/3-4,10-11/4-10/5-9',
    write: '11-12/0-5,10-13/0-6,9-10,13-14/0-1,8-9,14-15/0-1,8-9,14-15/0-1,6-7,13-14/0-1,5-7,11-13/0-1,5-6,11-12/0-1,3-4,9-10/0-1,3-4,8-10,13-13/0-1,3-4,8-9,13-14/0-1,3-7,13-14/0-1,3-7,13-14/0-1,13-14/0-14/0-14',
    dog: '-/-/1-3,12-14/1-14/1-14/1-14/1-4,7-8,11-14/1-4,7-8,11-14/1-14/1-14/4-11/4-11/4-11/5-10/-/-',
    mouse: '-/-/3-5,10-12/2-6,9-13/2-13/2-13/3-12/4-5,8-8,11-11/4-5,8-8,11-11/4-11/4-6,9-11/4-11/4-11/6-9/7-8/-',
    menu: '-/-/-/2-13/2-13/-/-/2-13/2-13/-/-/2-13/2-13/-/-/-',
    filter: '-/-/1-14/1-14/2-2,13-13/3-3,12-12/4-4,11-11/5-5,10-10/6-6,9-9/7-8/7-8/7-8/7-8/7-8/7-8/-',
    save: '-/1-14/1-1,4-4,10-10,14-14/1-1,4-4,10-10,14-14/1-1,4-4,10-10,14-14/1-1,4-10,14-14/1-1,14-14/1-1,14-14/1-1,14-14/1-1,4-11,14-14/1-1,4-11,14-14/1-1,4-11,14-14/1-1,4-11,14-14/1-1,4-11,14-14/1-14/-',
    upload: '-/7-9/7-10/6-11/6-11/5-12/4-9,11-13/3-5,7-9,12-14/3-4,7-9,13-14/7-9/-/-/2-13/2-13/2-13/-',
    copy: '-/5-14/5-5,14-14/5-5,14-14/5-5,14-14/1-10,14-14/1-1,5-5,10-10,14-14/1-1,5-5,10-10,14-14/1-1,5-5,10-10,14-14/1-1,5-5,10-10,14-14/1-1,5-14/1-1,10-10/1-1,10-10/1-1,10-10/1-10/-',
    link: '-/-/-/9-14/9-14/9-14/9-11,13-14/1-6,8-14/1-14/1-2,5-8/1-2,5-7/1-6/1-6/-/-/-',
    send: '-/14-14/12-14/10-11,14-14/8-9,14-14/6-7,14-14/4-5,14-14/1-6,14-14/1-6,14-14/1-6,14-14/5-6,14-14/7-8,14-14/9-10,14-14/11-12,14-14/13-14/-',
    undo: '-/-/7-8/6-10/5-7,10-11/4-6,11-12/3-5,12-12/2-4,12-13/2-4,12-13/3-5,12-12/4-6,11-12/5-7,10-11/6-10/7-8/-/-',
    paw: '-/1-2,5-6,9-10,13-14/1-2,5-6,9-10,13-14/1-2,5-6,9-10,13-14/-/4-11/3-12/3-12/2-13/2-13/3-12/4-11/-/-/-/-',
    avatar: '-/-/7-8/5-10/5-10/4-11/4-11/5-10/5-10/6-8/6-8/3-12/2-13/2-13/2-13/1-14',
    chat: '-/-/1-14/1-14/1-2,13-14/1-4,7-8,11-14/1-4,7-8,11-14/1-2,13-14/1-2,13-14/1-2,13-14/1-14/1-14/3-6/3-6/3-6/4-5',
    success: '-/-/5-10/3-5,10-12/3-4,11-12/2-3,10-10,12-13/2-2,9-9,13-13/2-2,8-8,13-13/2-2,4-4,8-8,13-13/2-2,5-5,7-7,13-13/2-3,6-6,12-13/3-4,11-12/3-5,10-12/5-10/-/-',
    info: '-/-/5-10/3-5,10-12/3-4,7-8,11-12/2-3,7-8,12-13/2-2,13-13/2-2,7-8,13-13/2-2,7-8,13-13/2-2,7-8,13-13/2-3,7-8,12-13/3-4,7-8,11-12/3-5,10-12/5-10/-/-',
    help: '-/-/5-10/3-5,10-12/3-6,9-12/2-3,10-13/2-2,10-11,13-13/2-2,8-11,13-13/2-2,8-10,13-13/2-2,7-8,13-13/2-3,7-8,12-13/3-4,11-12/3-5,7-8,10-12/5-10/-/-',
    search: '-/-/6-7/4-9/3-4,9-10/3-3,10-10/2-3,10-11/2-3,10-11/3-3,10-10/3-4,9-10/4-11/6-7,10-12/11-13/12-14/13-15/14-15',
    trash: '-/5-10/5-10/3-12/4-11/4-11/4-5,10-11/4-5,10-11/4-5,10-11/4-5,10-11/4-5,10-11/4-5,10-11/4-5,10-11/4-11/4-11/-',
    eye: '-/-/-/-/7-8/5-10/3-12/1-4,6-9,11-14/1-4,6-9,11-14/3-12/5-10/7-8/-/-/-/-',
    refresh: '-/10-14/10-14/10-14/12-14/3-4,11-14/3-3,12-12/2-3,12-13/2-3,12-13/3-3,12-12/3-4,11-12/1-5,10-11/1-10/1-5,7-8/1-5/-',
    share: '-/-/11-13/10-14/10-14/9-13/3-4,7-8/2-6/2-5/2-6/3-4,7-8/9-13/10-14/10-14/11-13/-',
    pin: '-/5-10/5-5,10-10/5-5,10-10/5-5,10-10/5-10/7-8/7-8/7-8/7-8/7-8/7-8/7-8/4-11/4-11/-',
    image: '-/-/1-14/1-1,14-14/1-1,5-5,14-14/1-1,4-6,14-14/1-1,5-5,14-14/1-1,14-14/1-1,14-14/1-1,14-14/1-1,14-14/1-1,14-14/1-1,14-14/1-14/-/-',
    chart: '-/-/2-3,12-14/2-3,12-14/2-3,12-14/2-3,8-10,12-14/2-3,8-10,12-14/2-3,8-10,12-14/2-3,8-10,12-14/2-6,8-10,12-14/2-6,8-10,12-14/2-6,8-10,12-14/2-6,8-10,12-14/2-13/2-13/-',
    moon: '-/-/5-5/4-5/3-5/2-5/2-5/2-6/2-6/2-7/2-13/3-12/4-11/5-10/-/-',
    sun: '-/-/7-8/3-4,7-8,12-13/3-4,12-13/6-9/5-10/5-10/2-3,5-10,14-15/2-3,5-10,14-15/6-9/-/3-4,12-13/3-4,12-13/8-9/8-9',
    sparkle: '-/7-8/7-8/5-10/7-8/7-8/7-8/1-2,7-8,12-13/1-2,12-13/-/7-8/3-4,7-8,11-12/3-12/7-8/7-8/-',
    more: '-/-/-/-/-/-/2-4,7-9,12-14/2-4,7-9,12-14/2-4,7-9,12-14/-/-/-/-/-/-/-',
    bookmark: '-/3-12/3-12/3-12/3-12/3-12/3-12/3-12/3-12/3-12/3-12/4-11/5-10/6-9/7-8/-',
    cook: '-/-/-/-/-/-/1-11/1-11/1-1,5-6,11-15/1-1,4-7,11-15/1-1,4-7,11-11/1-1,5-6,11-11/1-1,11-11/1-11/-/-',
    lifebuoy: '6-9/6-9/5-10/3-12/3-5,10-12/2-4,11-13/0-3,12-15/0-3,12-15/0-3,12-15/0-3,12-15/2-4,11-13/3-5,10-12/3-12/5-10/6-9/6-9',
    wallet: '-/-/-/1-13/1-13/1-2,12-13/1-2,12-13/1-2,10-15/1-2,10-10,15-15/1-2,10-10,15-15/1-2,10-15/1-2,12-13/1-13/1-13/-/-',
    globe: '-/7-8/5-10/3-5,7-8,10-12/3-3,7-8,12-12/2-3,6-9,12-13/2-2,5-5,7-8,10-10,13-13/1-14/1-14/2-2,5-5,7-8,10-10,13-13/2-3,6-9,12-13/3-3,7-8,12-12/3-5,7-8,10-12/5-10/7-8/-',
    brain: '-/-/-/4-6,9-11/3-6,9-12/2-6,9-13/2-6,9-13/2-6,9-13/3-6,9-12/4-6,9-11/4-6,9-11/4-6,9-11/-/-/-/-',
    pill: '-/-/4-11/4-11/2-13/2-6,9-13/1-6,9-14/1-6,9-14/1-6,9-14/1-6,9-14/2-6,9-13/2-13/4-11/4-11/-/-',
    salad: '-/-/-/7-9/6-10/4-4,6-10,12-12/3-13/2-14/1-14/1-14/1-14/1-14/1-14/2-13/2-13/-',
    thought: '-/-/1-13/1-13/1-2,12-13/1-2,4-5,7-8,10-13/1-2,4-5,7-8,10-13/1-2,12-13/1-2,12-13/1-13/1-13/4-6/4-6/2-4/2-4/1-2',
    stretch: '-/8-8/7-9/2-4,7-9,12-14/2-8,10-14/4-12/6-10/7-8/7-8/7-9/6-10/5-7,9-11/5-6,10-12/4-6,11-13/3-5,12-14/3-4,13-14',
    up: '-/-/8-9/7-10/6-11/5-7,10-12/5-6,11-12/4-6,11-13/3-5,12-14/2-4,7-9,13-15/2-3,7-9,14-15/7-9/7-9/7-9/7-9/-',
    down: '-/7-9/7-9/7-9/7-9/7-9/2-3,7-9,14-15/2-4,13-15/3-5,12-14/4-6,11-13/5-6,11-12/5-7,10-12/6-11/7-10/8-9/-',
    cloud: '-/-/-/-/8-12/4-13/3-13/2-13/2-13/2-13/3-12/4-12/-/-/-/-',
    mail: '-/-/-/1-14/1-2,13-14/1-1,3-3,12-12,14-14/1-1,4-5,11-11,14-14/1-1,6-6,10-10,14-14/1-1,7-7,9-9,14-14/1-1,8-8,14-14/1-1,14-14/1-1,14-14/1-14/-/-/-',
    key: '-/-/-/3-6/2-3,6-7/2-3,6-7/2-3,6-7/3-7/6-8/7-9,13-15/8-11,13-15/9-15/11-13/11-14/13-15/14-15',
    music: '-/9-14/9-14/9-14/9-10,13-14/9-10,13-14/9-10,13-14/9-10,13-14/9-10,13-14/9-10,13-14/9-10,13-14/6-14/6-14/6-14/6-14/-',
    video: '-/-/-/1-10/1-1,10-10/1-1,10-10,15-15/1-1,10-10,12-15/1-1,10-10,12-15/1-1,10-10,12-15/1-1,10-10,12-15/1-1,10-10,15-15/1-1,10-10/1-10/-/-/-',
    wifi: '-/-/-/-/-/5-10/4-11/3-4,7-8,11-12/2-3,5-10,12-13/1-2,4-6,9-11,13-14/1-1,4-4,6-9,11-11,14-14/3-3,6-9,12-12/3-3,7-8,12-12/7-8/-/-',
    crown: '-/7-8/7-8/7-8/2-3,7-8,12-13/2-3,7-8,12-13/2-3,7-8,12-13/2-3,7-8,12-13/2-3,7-8,12-13/2-3,7-8,12-13/1-14/1-14/1-14/1-14/1-14/-'
  };

  if (!window.FP_ICONS) {
    const fallbackPixPath = (rows) => {
      const rects = [];
      let y = 0;
      for (const row of String(rows).split('/')) {
        for (const seg of row.split(',')) {
          const mm = seg.trim().match(/^(\d+)-(\d+)$/);
          if (mm) rects.push({ x1: +mm[1], x2: +mm[2], y });
        }
        y++;
      }
      if (!rects.length) return '';
      const minX = Math.min(...rects.map((r) => r.x1));
      const maxX = Math.max(...rects.map((r) => r.x2));
      const minY = Math.min(...rects.map((r) => r.y));
      const maxY = Math.max(...rects.map((r) => r.y));
      const dx = Math.round((16 - (maxX - minX + 1)) / 2) - minX;
      const dy = Math.round((16 - (maxY - minY + 1)) / 2) - minY;
      return rects.map((r) => `M${r.x1 + dx} ${r.y + dy}h${r.x2 - r.x1 + 1}v1H${r.x1 + dx}z`).join('');
    };
    window.FP_ICONS = {
      PIX: PIX_FALLBACK,
      pixPath: fallbackPixPath,
      iconSvg: (name, cls) => {
        const rows = PIX_FALLBACK[name];
        if (!rows) return '';
        return `<svg class="px-ico${cls ? ' ' + cls : ''}" viewBox="0 0 16 16" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><path d="${fallbackPixPath(rows)}"/></svg>`;
      },
      names: Object.keys(PIX_FALLBACK),
    };
  }
  const PIX = (window.FP_ICONS && window.FP_ICONS.PIX) || PIX_FALLBACK;

  function monoIcon(name) {
    const rows = PIX[name];
    if (!rows) return '';
    const d = window.FP_ICONS && window.FP_ICONS.pixPath
      ? window.FP_ICONS.pixPath(rows) : '';
    return `<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="${d}"/></svg>`;
  }

  /* ── 像素图标：12×12 多色徽章 ───────────────────────── */
  const PX_PAL = {
    o: '#4E3220', w: '#A2703F', W: '#E8C89A', y: '#F6D365', Y: '#D19A2E',
    r: '#E2605A', R: '#A83531', g: '#7CBF55', G: '#3F7A34', b: '#63A9DC',
    B: '#2F6E9E', c: '#7FD3C0', k: '#FFF6DC', K: '#E7D3A9', p: '#B98BD6', P: '#6E4491',
  };
  const PX_ART = {
    paw: [
      '............', '..oo....oo..', '.oPpo..oPpo.', '.oPpo..oPpo.', '..oo....oo..',
      '...oPPPPo...', '..oPppppPo..', '..oPppppPo..', '...oPPPPo...', '....oooo....',
      '............', '............',
    ],
    avatar: [
      '....oooo....', '..ooWWWWoo..', '.oWkkkkkkWo.', '.oWkKkkKkWo.', '.oWkKkkKkWo.',
      '.oWkkkkkkWo.', '.oWkkKKkKWo.', '..oWkkkkWo..', '...oGGGGo...', '..oGGGGGGo..',
      '.oGGGGGGGGo.', '....oooo....',
    ],
    flame: [
      '.....rr.....', '....rRRr....', '...rRyyRr...', '...rRyyRr...', '..rRRyyRRr..',
      '..rRyyyyRr..', '.rRRyyyyRRr.', '.rRyyKKyyRr.', '.rRyyKKyyRr.', '..rRyyyyRr..',
      '...rRRRRr...', '....oooo....',
    ],
    purse: [
      '....oooo....', '...oWWWWo...', '..oWwwwwWo..', '..owKKKKwo..', '.oWwwwwwwWo.',
      '.oWwYYYYwWo.', '.oWwYyyYwWo.', '.oWwYyyYwWo.', '.oWwYYYYwWo.', '.oWwwwwwwWo.',
      '..oWwwwwWo..', '...oooooo...',
    ],
    giftbox: [
      '...oooooo...', '..oRrrrrRo..', '..oRrRRrRo..', '.oooooooooo.', '.oyyyyyyyyo.',
      '.oyyYRRyyyo.', '.oyyYRRyyyo.', '.oyyyyyyyyo.', '.oyyYRRyyyo.', '.oyyYRRyyyo.',
      '.oyyyyyyyyo.', '.oooooooooo.',
    ],
    scroll: [
      '............', '.oooooooooo.', '.oWWWWWWWWo.', '.okkkkkkkko.', '.okKKKKKKko.',
      '.okkkkkkkko.', '.okKKKKKKko.', '.okkkkkkkko.', '.okKKKKKKko.', '.okkkkkkkko.',
      '.oWWWWWWWWo.', '.oooooooooo.',
    ],
    calendar: [
      '..o......o..', '.oooooooooo.', '.oWWWWWWWWo.', '.oooooooooo.', '.okkkkkkkko.',
      '.okKKkkKKko.', '.okkkkkkkko.', '.okKKkkKKko.', '.okkkkkkkko.', '.okKKkkKKko.',
      '.okkkkkkkko.', '.oooooooooo.',
    ],
    hearts: [
      '............', '..rr....rr..', '.rkRr..rRRr.', 'rRkRRrrRRRRr', 'rRRRRRRRRRRr',
      '.rRRRRRRRRr.', '..rRRRRRRr..', '...rRRRRr...', '....rRRr....', '.....rr.....',
      '............', '............',
    ],
    sun: [
      '.....YY.....', '..Y..yy..Y..', '...YyyyyY...', '..YyyyyyyY..', '.YyyyyyyyyY.',
      '.YyykRRkyyY.', '.YyykRRkyyY.', '.YyyyyyyyyY.', '..YyyyyyyY..', '...YyyyyY...',
      '..Y..yy..Y..', '.....YY.....',
    ],
    bullseye: [
      '....oooo....', '..ooKKKKoo..', '.oKkkkkkKKo.', '.oKkRRRRkKo.', '.oKkRkkRkKo.',
      '.oKkRyyRkKo.', '.oKkRyyRkKo.', '.oKkRkkRkKo.', '.oKkRRRRkKo.', '.oKkkkkkKKo.',
      '..ooKKKKoo..', '....oooo....',
    ],
    hourglass: [
      '..oooooooo..', '..oWWWWWWo..', '..oWbbbbWo..', '...oWbWbo...', '....obbo....',
      '....obbo....', '...oWbWbo...', '..oWbbbbWo..', '..oWbbbbWo..', '..oWWWWWWo..',
      '..oooooooo..', '............',
    ],
    lens: [
      '....oooo....', '..ooBBBBoo..', '.oBBbbbbBBo.', '.oBbbkkbbBo.', '.oBbbkkbbBo.',
      '.oBBbbbbBBo.', '..ooBBBBoo..', '....oWWo....', '.....oWo....', '.....oWo....',
      '.....ooo....', '............',
    ],
    score: [
      '....oooo....', '..ooYYYYoo..', '.oYYyyyyYYo.', '.oYyYkkYyYo.', '.oYyyKKyyYo.',
      '.oYyKyyKyYo.', '.oYyKKKKyYo.', '.oYyKyyKyYo.', '.oYyyKKyyYo.', '.oYYyyyyYYo.',
      '..ooYYYYoo..', '....oooo....',
    ],
    bars: [
      '............', '........gg..', '........gg..', '..rr....gg..', '..rr..bbgg..',
      '..rr..bbgg..', '..rr..bbgg..', '.oooooooooo.', '..oooooooo..', '............',
      '............', '............',
    ],
    chest: [
      '............', '..oooooooo..', '.oWWWWWWWWo.', '.oWYYYYYYWo.', '.oooooooooo.',
      '.oWwKKKKwWo.', '.oWwKYYKwWo.', '.oWwKYYKwWo.', '.oWwKKKKwWo.', '.oWwwwwwwWo.',
      '.oooooooooo.', '............',
    ],
    house: [
      '.....oo.....', '....oRRo....', '...oRRRRo...', '..oRRRRRRo..', '.oRRRRRRRRo.',
      'oooooooooooo', 'oWkkkkkkkkWo', 'oWkkKKKKkkWo', 'oWkkKkkKkkWo', 'oWkkKkkKkkWo',
      'oWkkKKKKkkWo', 'oooooooooooo',
    ],
  };

  function badgeIcon(name) {
    const rows = PX_ART[name];
    if (!rows) return monoIcon(name);
    const w = Math.max(...rows.map((r) => r.length)), h = rows.length;
    const W = Math.max(12, w + 2), H = Math.max(12, h + 2);
    const dx = Math.floor((W - w) / 2), dy = Math.floor((H - h) / 2);
    const byColor = {};
    rows.forEach((row, y) => {
      let x = 0;
      while (x < row.length) {
        const ch = row[x];
        if (!PX_PAL[ch]) { x += 1; continue; }
        let x2 = x;
        while (x2 + 1 < row.length && row[x2 + 1] === ch) x2 += 1;
        const color = PX_PAL[ch];
        (byColor[color] || (byColor[color] = [])).push(`M${x + dx} ${y + dy}h${x2 - x + 1}v1h-${x2 - x + 1}Z`);
        x = x2 + 1;
      }
    });
    const paths = Object.keys(byColor).map((c) => `<path fill="${c}" d="${byColor[c].join('')}"/>`).join('');
    return `<svg viewBox="0 0 ${W} ${H}" shape-rendering="crispEdges" aria-hidden="true">${paths}</svg>`;
  }

  function paintIcons(root = document) {
    root.querySelectorAll('[data-icon]:not([data-painted])').forEach((el) => {
      el.innerHTML = el.dataset.iconKind === 'badge' ? badgeIcon(el.dataset.icon) : monoIcon(el.dataset.icon);
      el.dataset.painted = '1';
    });
    if (window.FP_ICONS && window.FP_ICONS.paintEmojiIcons) window.FP_ICONS.paintEmojiIcons(root);
  }
  /* ── 反馈 ───────────────────────────────────────────── */
  let toastTimer;
  function toast(msg, opts) {
    const o = typeof opts === 'function' ? { undo: opts } : (opts || {});
    const el = $('#toast');
    const action = o.undo ? '<button class="toast-undo" type="button">撤销</button>'
      : o.action ? `<button class="toast-undo" type="button">${esc(o.action.label)}</button>` : '';
    el.innerHTML = `${esc(msg)}${action}`;
    el.classList.add('is-on');
    const handler = o.undo || (o.action && o.action.run);
    if (handler) {
      $('.toast-undo', el).addEventListener('click', () => {
        clearTimeout(toastTimer);
        el.classList.remove('is-on');
        handler();
      });
    }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-on'), handler ? 5200 : 2600);
  }
  let walletFrame = 0;
  function stopWalletAnimation() {
    cancelAnimationFrame(walletFrame);
    walletFrame = 0;
  }

  function rollNumber(el, from, to, ms = 420) {
    stopWalletAnimation();
    const start = performance.now();
    const frame = (now) => {
      const p = Math.min(1, (now - start) / ms);
      const v = Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3)));
      el.textContent = fmt(v);
      walletFrame = p < 1 ? requestAnimationFrame(frame) : 0;
    };
    walletFrame = requestAnimationFrame(frame);
  }

  /* ═══════════════════════════════════════════════════════
     底部弹层：统一抽屉，支持返回栈
     ═══════════════════════════════════════════════════════ */
  const layer = $('#sheetLayer');
  const sheetStack = [];
  let sheetSeq = 0;

  function openSheet({ title, body, actions = '', width, onMount, closeOnBackdrop = true }) {
    const id = `sheet${++sheetSeq}`;
    const el = document.createElement('div');
    el.className = 'sheet-backdrop';
    el.dataset.sheet = id;
    el.innerHTML = `
      <div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}" ${width ? `style="--sheet-w:${width}px"` : ''}>
        <div class="sheet-head">
          <h2>${esc(title)}</h2>
        </div>
        <div class="sheet-body">${body}</div>
        ${actions ? `<div class="sheet-actions">${actions}</div>` : ''}
      </div>`;
    layer.appendChild(el);
    paintIcons(el);
    const api = {
      id, el,
      close: () => closeSheet(el),
      body: () => $('.sheet-body', el),
      root: el,
    };
    sheetStack.push(api);
    requestAnimationFrame(() => {
      if (sheetStack.includes(api)) el.classList.add('is-on');
    });
    el.addEventListener('click', (e) => {
      // 点遮罩空白处关闭
      if (e.target === el && closeOnBackdrop) closeSheet(el);
    });
    if (onMount) onMount(api);
    const focusable = $('.sheet input, .sheet select, .sheet textarea, .sheet button.wood-btn', el);
    if (focusable) setTimeout(() => focusable.focus(), 60);
    return api;
  }

  function closeSheet(el) {
    if (!el) { const top = sheetStack[sheetStack.length - 1]; if (top) el = top.el; else return; }
    el.classList.remove('is-on');
    const i = sheetStack.findIndex((s) => s.el === el);
    if (i >= 0) sheetStack.splice(i, 1);
    setTimeout(() => el.remove(), 220);
  }
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    // ① 先关最上层 sheet
    if (sheetStack.length) {
      e.stopPropagation();
      closeSheet(sheetStack[sheetStack.length - 1].el);
      return;
    }
    // ② 再关登录/注册弹层
    const authLayer = document.getElementById('authLayer');
    if (authLayer && authLayer.classList.contains('is-open')) {
      e.stopPropagation();
      closeAuth();
      return;
    }
    // ③ 再收 荔子 面板
    if (store.zoowyOpen) {
      e.stopPropagation();
      store.zoowyOpen = false;
      mountZoowyDock();
    }
  });

  function confirmSheet({ title, text, confirmText = '确定', danger = false }) {
    return new Promise((resolve) => {
      const s = openSheet({
        title,
        body: `<p class="sheet-text">${text}</p>`,
        actions: `<button class="text-btn" type="button" data-cancel>取消</button>
          <button class="wood-btn${danger ? ' wood-btn-danger' : ''}" type="button" data-ok>${esc(confirmText)}</button>`,
      });
      $('[data-cancel]', s.el).addEventListener('click', () => { s.close(); resolve(false); });
      $('[data-ok]', s.el).addEventListener('click', () => { s.close(); resolve(true); });
    });
  }

  /* 行内「⋯」菜单：点按钮在它旁边弹出，点别处或按 Esc 关闭。
     items: [{ label, danger, onClick }] */
  let rowMenuEl = null;
  function closeRowMenu() {
    if (!rowMenuEl) return;
    const { el, cleanup } = rowMenuEl;
    el.remove();
    cleanup();
    rowMenuEl = null;
  }
  function openRowMenu(anchor, items) {
    closeRowMenu();
    const menu = document.createElement('div');
    menu.className = 'row-menu';
    menu.setAttribute('role', 'menu');
    menu.innerHTML = items.map((it, i) =>
      `<button class="row-menu-item${it.danger ? ' is-danger' : ''}" type="button" role="menuitem" data-mi="${i}">${esc(it.label)}</button>`
    ).join('');
    document.body.appendChild(menu);

    // 定位到按钮右下方，贴边时自动翻到上方 / 收进视口
    const r = anchor.getBoundingClientRect();
    const mw = menu.offsetWidth, mh = menu.offsetHeight;
    let left = r.right - mw;
    let top = r.bottom + 6;
    if (left < 8) left = 8;
    if (left + mw > window.innerWidth - 8) left = window.innerWidth - 8 - mw;
    if (top + mh > window.innerHeight - 8) top = r.top - mh - 6;
    menu.style.left = `${left}px`;
    menu.style.top = `${Math.max(8, top)}px`;

    menu.addEventListener('click', (e) => {
      const b = e.target.closest('[data-mi]');
      if (!b) return;
      const it = items[Number(b.dataset.mi)];
      closeRowMenu();
      if (it && it.onClick) it.onClick();
    });
    const onDoc = (e) => { if (!menu.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) closeRowMenu(); };
    const onKey = (e) => { if (e.key === 'Escape') closeRowMenu(); };
    setTimeout(() => document.addEventListener('pointerdown', onDoc), 0);
    document.addEventListener('keydown', onKey);
    rowMenuEl = { el: menu, cleanup: () => { document.removeEventListener('pointerdown', onDoc); document.removeEventListener('keydown', onKey); } };
  }

  /* 删除目标（软删除）：二次确认后走 abandon；大目标走 DELETE /biggoals/:id */
  async function deleteGoal(goal) {
    if (!goal) return;
    const yes = await confirmSheet({
      title: '删除这个目标',
      text: `确定删除「${esc(goal.title)}」吗？已经攒下的积分和打卡记录会保留，但它不再出现在列表里。`,
      confirmText: '删除', danger: true,
    });
    if (!yes) return;
    try { await API.abandonGoal(goal.id); await loadAll(); renderAll(); toast('已删除'); }
    catch (e) { toast(e.message || '删除失败'); }
  }
  async function deleteBigGoal(bid) {
    const b = store.biggoals.find((x) => String(x.id) === String(bid));
    if (!b) return;
    const yes = await confirmSheet({
      title: '删除这个大目标',
      text: `确定删除「${esc(b.title)}」吗？路线里还没完成的小目标会一并归档，记录仍会保留。`,
      confirmText: '删除', danger: true,
    });
    if (!yes) return;
    try { await API.deleteBigGoal(bid); await loadAll(); renderAll(); toast('已删除'); }
    catch (e) { toast(e.message || '删除失败'); }
  }

  /* ═══════════════════════════════════════════════════════
     内存 store：账号 / 目标 / 打卡 / 流水 / 验收 / 兑换
     ═══════════════════════════════════════════════════════ */
  const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const fmtMD = (s) => { if (!s) return ''; const [, m, d] = s.split('-'); return `${Number(m)}/${Number(d)}`; };
  const shiftDay = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const weekdayIdx = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d).getDay(); };
  const WEEK = ['日', '一', '二', '三', '四', '五', '六'];

  const CFG = {
    unit: 0.5, cap: 60, maxPer: 300,
    difficulty: { 1: 1.0, 2: 1.2, 3: 1.5, 4: 1.8, 5: 2.2 },
    freq: { daily: 1.0, weekly34: 1.2, weekly12: 1.5, weekdays: 1.0 },
    window: { in: 1.1, none: 1.0, out: 0.8 },
    milestones: [{ n: 3, p: 10 }, { n: 7, p: 25 }, { n: 14, p: 50 }, { n: 30, p: 120 }],
  };

  /* 积分公式：与手机端 window.__calcClient 保持一致 */
  function calcPoints(goal, minutes, inWindow) {
    if (Number.isInteger(goal.customPoints) && goal.customPoints > 0) return goal.customPoints;
    const B = Math.min(minutes * CFG.unit, CFG.cap);
    const D = CFG.difficulty[goal.difficulty] || 1.5;
    const F = goal.freqMode === 'daily' ? CFG.freq.daily
      : goal.freqMode === 'weekly' ? (Number(goal.freqN) >= 3 ? CFG.freq.weekly34 : CFG.freq.weekly12)
        : CFG.freq.weekdays;
    const T = inWindow ? CFG.window.in : (goal.windowStart ? CFG.window.out : CFG.window.none);
    return Math.min(Math.round(B * D * F * T), CFG.maxPer);
  }
  const stagePoints = (goal) => (Number.isInteger(goal.customPoints) && goal.customPoints > 0
    ? goal.customPoints : Math.min(Math.round(goal.estTotalMin * 0.5 * (CFG.difficulty[goal.difficulty] || 1.5)), 1200));

  /* 性价比 = 单次积分 ÷ (时长 × 难度系数) */
  function ratioOf(goal, points) {
    const denom = goal.durationMin * (CFG.difficulty[goal.difficulty] || 1.5);
    return denom ? points / denom : 0;
  }

  const store = {
    /* ── 后端模式下的账号与状态 ── */
    me: null,          // { id, username, avatar }
    partnerUser: null, // 搭档
    pair: null,        // 配对状态
    stats: null,
    balance: 0,
    monthPoints: 0,
    currentStreak: 0,
    bestStreak: 0,
    wishBalance: 0,
    loaded: false,

    accounts: [
      { id: 'u1', name: '栗子', pwd: '123456', avatar: 'me', invite: 'FOOT-6C2A' },
      { id: 'u2', name: '阿白', pwd: '123456', avatar: 'partner', invite: 'FOOT-3B7D' },
    ],
    pairs: [{ id: 'p1', a: 'u1', b: 'u2', since: shiftDay(-127), code: 'FOOT-6C2A' }],
    pairRequests: [],   // { id, from, to, at } 待对方确认的配对申请
    status: {},   // uid -> { emoji, label, group, text, at }
    chat: [],     // { id, from, text, at } 搭子之间的短消息
    chatReadAt: 0, // 我上次看到的时间点（用于红点）
    usTab: 'more', // （旧）保留兼容
    usSub: 'partner', // 「荔行」合并栏目子页签：partner 搭档 / wish 愿望单 / groups 小组
    usDrawers: { review: true, compare: false, plan: false, shared: false }, // 「我们」页四个抽屉的展开态
    goalsTab: 'daily', // @deprecated Tab2 去重后已不再使用；详情层状态改走 goalsPane
    goalsPane: null,   // Tab2 第二层：null = 像素 RPG 总览板；commission / daily / bounty / mainline = 全屏详情
    goalsTodoFilter: 'open', // 自由委托详情：open 待办 / done 已完成
    meTab: 'account',  // 「我的」页子 tab：account 账号 / record 记录 / setting 设置
    goalsRange: 'month', // 目标页左栏：week 周视图 / month 月视图
    weekStart: '',       // 当前周视图的周一
    zoowyOpen: false,  // 荔子 聊天窗是否展开
    zoowyMsgs: [],     // 荔子 对话记录 { role, content }
    usage: {
      // 手机端每天上报的 App 使用时长；这里给一份演示快照
      u1: {
        today: { total: 7380, apps: [{ name: '微信', sec: 2460 }, { name: '抖音', sec: 1800 }, { name: 'B 站', sec: 1260 }, { name: '小红书', sec: 960 }, { name: '其他', sec: 900 }] },
        week: [5120, 6480, 7380, 4260, 8100, 6600, 5220],
      },
      u2: {
        today: { total: 5460, apps: [{ name: '微信', sec: 1980 }, { name: 'B 站', sec: 1500 }, { name: '抖音', sec: 1080 }, { name: '其他', sec: 900 }] },
        week: [4300, 5600, 7200, 3900, 5460, 4800, 4020],
      },
    },
    hall: {
      myNote: '',        // 我的自我介绍
      invites: [],       // { id, from, to, status } 邀请
      // 大厅里其他人（演示数据，非当前两个账号）
      listings: [
        { id: 'h1', name: '小舟', avatar: '🐳', note: '早起型，想找个人一起背单词。每天 7 点起床，晚上 10 点睡。', goal: '考研英语 · 每天 60 分钟' },
        { id: 'h2', name: '阿青', avatar: '🦉', note: '夜猫子，晚上效率最高。想找人一起读完一套书。', goal: '每月读两本书' },
        { id: 'h3', name: '老周', avatar: '🐢', note: '慢但稳。跑了两年，想找个搭子一起坚持跑步。', goal: '每周跑三次 · 每次 5 公里' },
      ],
    },
    currentUser: '',          // 登录后才有值
    loggedIn: false,
    guest: true,              // 访客：能逛，不能写
    goals: [],
    checks: [],       // {id, goalId, userId, date, minutes, points, inWindow, note, evidence, status}
    ledger: [],       // {id, userId, delta, type, note, ref, at, date, balanceAfter}
    verifications: [],// {id, goalId, userId, selfStatement, evidence, submitCount, status, reason, at, decidedAt}
    wishes: [],
    partnerWishes: null,   // 搭档的愿望单（懒加载，null=未加载）
    wishTab: 'mine',       // 愿望单页子 tab：mine | partner
    redemptions: [],
    diary: [],
    dailyReports: [],   // { date, userId, text, shared, edited }
    profiles: {},       // uid -> { blocks: {basic,resume,skills,goal,important}, history: [] }
    settings: {},       // uid -> { aiReport, dailyDigest }
    backups: [],        // { at, size }
    calCursor: '',      // 当前月 YYYY-MM
    selDay: '',         // 选中日期 YYYY-MM-DD
    seq: 1000,
  };


  /* ═══════════════════════════════════════════════════════
     访客模式：先逛，写入时才提示登录
     ═══════════════════════════════════════════════════════ */
  const isGuest = () => store.guest || !store.loggedIn;
  let accountSheet;

  /* 就地弹一个不打断浏览的提示：可以关掉继续看 */
  function needAccount(actionText) {
    if (accountSheet?.el.isConnected) return accountSheet;
    if ($('#authLayer').classList.contains('is-open')) return;
    const s = openSheet({
      title: '这个要登录才能记下来',
      width: 430,
      body: `
        <p class="sheet-text">${esc(actionText || '现在的数据只在你眼前，登录后才会真的存下来。')}</p>
        <p class="guest-tip">先随便逛逛也完全没问题，不登录也能看全部页面。</p>`,
      actions: `<button class="text-btn" type="button" data-keep>先逛逛</button>
        <button class="wood-btn" type="button" data-register>建个账号</button>`,
    });
    accountSheet = s;
    $('[data-keep]', s.el).addEventListener('click', () => s.close());
    $('[data-register]', s.el).addEventListener('click', () => { s.close(); openAuth('register'); });
    return s;
  }

  /* 写操作统一守卫：访客直接拦下并提示 */
  function guard(actionText) {
    if (!isGuest()) return true;
    needAccount(actionText);
    return false;
  }

  const nid = (p) => `${p}${++store.seq}`;

  /* 邀请码：每个账号固定一个，注册时生成，之后不变 */
  function makeInvite() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 去掉易混的 I O 0 1
    let code = '';
    do {
      code = 'FOOT-';
      for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
    } while (store.accounts.some((a) => a.invite === code));
    return code;
  }
  const inviteOf = (uid) => { const a = userById(uid); return a ? (a.invite || '') : ''; };

  /* 统一用户查询：后端模式读 store.me / partnerUser，演示模式读 store.accounts */
  const userById = (id) => {
    if (id === null || id === undefined || id === '') return undefined;
    // 后端模式
    if (store.backendUp) {
      if (store.me && String(store.me.id) === String(id)) {
        return { id: store.me.id, name: store.me.username || store.me.name || '我', avatar: store.me.avatar || '🐾', invite: store.me.invite || '' };
      }
      if (store.partnerUser && String(store.partnerUser.id) === String(id)) {
        return { id: store.partnerUser.id, name: store.partnerUser.username || store.partnerUser.name || '搭档', avatar: store.partnerUser.avatar || '🐾', invite: '' };
      }
      // 后端模式但没匹配上：给个占位，避免渲染崩
      return { id, name: '对方', avatar: '🐾', invite: '' };
    }
    // 演示模式
    return store.accounts.find((a) => String(a.id) === String(id));
  };
  const pairOf = (uid) => {
    if (store.backendUp) {
      if (!store.partnerUser) return null;
      // 用后端返回的配对信息拼一个和演示模式同构的对象
      const since = (store.pair && (store.pair.since || store.pair.pairedAt)) || todayKey();
      return {
        id: 'pair', a: uid, b: store.partnerUser.id,
        since: String(since).slice(0, 10),
        code: (store.pair && store.pair.code) || '',
      };
    }
    return store.pairs.find((p) => p.a === uid || p.b === uid);
  };
  const partnerId = () => {
    if (store.backendUp) {
      return store.partnerUser ? store.partnerUser.id : null;
    }
    const p = pairOf(store.currentUser);
    return p ? (p.a === store.currentUser ? p.b : p.a) : null;
  };
  const me = () => userById(store.currentUser);
  const partner = () => userById(partnerId());

  /* 余额 = 流水求和（与需求文档一致：不存余额字段） */
  function balanceOf(uid) {
    return store.ledger.filter((l) => l.userId === uid).reduce((s, l) => s + l.delta, 0);
  }
  function ledgerAdd(uid, delta, type, note, ref) {
    const row = {
      id: nid('L'), userId: uid, delta, type, note, ref,
      at: Date.now(), date: todayKey(), balanceAfter: balanceOf(uid) + delta,
    };
    store.ledger.push(row);
    return row;
  }
  const isWindowNow = (goal) => {
    if (!goal.windowStart || !goal.windowEnd) return false;
    const d = new Date(); const cur = d.getHours() * 60 + d.getMinutes();
    const [h1, m1] = goal.windowStart.split(':').map(Number);
    const [h2, m2] = goal.windowEnd.split(':').map(Number);
    return cur >= h1 * 60 + m1 && cur < h2 * 60 + m2;
  };
  /* 已入账的打卡（只有对方审核通过才算完成） */
  const checkOf = (goalId, userId, date) =>
    store.checks.find((c) => c.goalId === goalId && c.userId === userId && c.date === date && c.status === 'credited');

  /* 待审核的打卡（本人已提交，等对方处理） */
  const pendingCheckOf = (goalId, userId, date) =>
    store.checks.find((c) => c.goalId === goalId && c.userId === userId && c.date === date && c.status === 'pending');
  function dueToday(goal, date) {
    if (!goal || goal.status !== 'active') return false;
    if (goal.startDate && date < goal.startDate) return false;
    if (goal.endDate && date > goal.endDate) return false;
    if (goal.type === 'stage') return false;
    if (goal.freqMode === 'daily') return true;
    if (goal.freqMode === 'weekdays') return (goal.weekdays || []).includes(weekdayIdx(date));
    return true; // weekly：当天都可打，按周统计
  }
  function streakOf(goalId, userId) {
    const pid = partnerId();
    const isPartner = pid != null && String(userId) === String(pid);
    // 对方的目标不在 store.goals 里，得从 partnerGoals 找，否则 dueToday 拿不到、必然中断
    const pool = isPartner ? (store.partnerGoals || []) : store.goals;
    const goal = pool.find((g) => String(g.id) === String(goalId));
    let n = 0;
    for (let d = 0; d < 400; d++) {
      const key = shiftDay(-d);
      const c = checkOf(goalId, userId, key);
      if (c) n += 1;
      else if (d > 0 && dueToday(goal, key)) break;
    }
    // 对方的历史打卡前端没有（/api/checkins 只返回自己的），用后端维护的 streak_count 兜底
    return isPartner ? Math.max(n, Number(goal && goal.streak) || 0) : n;
  }
  function weekProgress(goal, userId) {
    let done = 0;
    for (let d = 0; d < 7; d++) {
      const key = shiftDay(-d);
      if (weekdayIdx(key) !== 0 || d === 0) { if (checkOf(goal.id, userId, key)) done += 1; }
    }
    const need = goal.freqMode === 'weekly' ? goal.freqN : 7;
    return { done, need };
  }

  /* 首次启动的演示数据（相对今天生成，保证「今天」总有待办） */

  /* ═══════════════════════════════════════════════════════
     数据层：全部从后端 /api 拉取（替换原 seed 演示数据）
     ═══════════════════════════════════════════════════════ */
  const API = window.FP_API;
  const AD = window.FP_ADAPT;


  /* 状态字段统一：后端 at 是 ISO 字符串，前端用毫秒时间戳 */
  function normalizeStatus(s) {
    if (!s) return null;
    const at = s.at ? (typeof s.at === 'number' ? s.at : new Date(s.at).getTime()) : Date.now();
    return {
      emoji: s.emoji || '🐾',
      label: s.label || '',
      group: s.group || 'mood',
      text: s.text || '',
      at: Number.isFinite(at) ? at : Date.now(),
    };
  }


  /* 使用时长：把 today / range 两个接口拼成前端要的结构 */
  function adaptUsageToday(todayRes, rangeRes, isMe) {
    const apps = (todayRes && (todayRes.apps || todayRes.items)) || [];
    const series = (rangeRes && rangeRes[isMe ? 'me' : 'partner'] && rangeRes[isMe ? 'me' : 'partner'].series) || [];
    return {
      today: {
        total: AD.num(todayRes && (todayRes.totalSeconds ?? todayRes.total), 0),
        apps: apps.map((a) => ({
          name: a.appName || a.app_name || a.name || '其他',
          sec: AD.num(a.seconds ?? a.sec, 0),
        })),
      },
      week: Array.isArray(series) && series.length
        ? series.map((p) => AD.num(p.totalSeconds ?? p, 0))
        : [0, 0, 0, 0, 0, 0, 0],
    };
  }

  /* 一次性拉齐首屏需要的所有数据 */
  async function loadAll() {
    if (isGuest() || !store.loggedIn) return;
    const uid = store.currentUser;
    const generation = API.generation;
    const isCurrent = () => generation === API.generation && uid === store.currentUser && !isGuest();

    try {
      const [
        home, goalsRes, bigRes, wishRes, statusRes, pairRes, statsRes, ledgerRes,
        checkinsRes, verifRes, usageTodayRes, usagePartnerRes, usageRangeRes, chatRes, diaryRes, groupsRes, pRes, profileRes,
      ] = await Promise.all([
        API.home().catch(() => null),
        API.goals().catch(() => ({ goals: [] })),
        API.bigGoals().catch(() => ({ bigGoals: [] })),
        API.wishes().catch(() => ({ items: [], redemptions: [], balance: 0 })),
        API.status().catch(() => ({ mine: null, partner: null })),
        API.pairStatus().catch(() => null),
        API.stats().catch(() => null),
        API.ledger().catch(() => ({ ledger: [] })),
        // 补：打卡记录（含各状态）
        API.checkins().catch(() => ({ checkins: [] })),
        // 补：待我审核的验收
        API.pendingVerifications().catch(() => ({ verifications: [] })),
        // 补：手机使用时长
        API.usageToday().catch(() => null),
        // 没有搭档时 /usage/partner 必返 404，浏览器会记一条 console.error。
        // 与手机端 pages/partner.js 一致：先确认有搭档再请求，没搭档直接给 null。
        partnerId() ? API.usagePartner().catch(() => null) : Promise.resolve(null),
        API.usageRange(7).catch(() => null),
        // 补：聊天（/api/chat 一次拿到消息 + 未读数）
        API.chat().catch(() => ({ messages: [], unread: 0 })),
        // 补：日记
        API.get('/diaries?limit=7').catch(() => ({ diaries: [] })),
        API.get('/groups/mine').catch(() => null),
        API.partner().catch(() => null),
        API.profile().catch(() => null),
      ]);
      if (!isCurrent()) return;
      const bgs = (bigRes && (bigRes.bigGoals || bigRes.goals)) || [];
      const bigGoals = bgs.map(AD.adaptBigGoal);
      await Promise.all(bigGoals.map(async (b) => {
        try {
          const detail = await API.bigGoal(b.id);
          b.chain = ((detail && (detail.chain || detail.goals)) || []).map(AD.adaptChainItem);
          if (typeof detail?.done === 'number') b.done = detail.done;
          if (typeof detail?.total === 'number') b.total = detail.total;
        } catch (_) { b.chain = b.chain || []; }
      }));

      // 账号与搭档
      if (!isCurrent()) return;
      // 先落搭档，后面 /api/partner 的判空与合并都依赖它
      store.me = home?.me || store.me;
      store.partnerUser = home?.partner || null;
      if (pairRes) store.pair = pairRes;
      if (home) {
        store.balance = AD.num(home.balance, 0);
        store.monthPoints = AD.num(home.monthPoints, 0);
        store.currentStreak = AD.num(home.currentStreak, 0);
        store.bestStreak = AD.num(home.bestStreak, 0);
      }
      // 小组（多人小组维度）
      store.groups = groupsRes?.groups || [];

      // 目标（日常 + 小目标）
      const allGoals = (goalsRes && goalsRes.goals) || [];
      store.goals = allGoals.map(AD.adaptGoal);

      // 大目标：chain 已在 Promise.all 里并发补完（列表接口只给计数，详情才有路线）
      store.biggoals = bigGoals;

      // 搭档的目标 / 今日打卡 / 统计：/api/goals 只返回自己的，需要单独拉 /api/partner
      if (pRes) {
        store.partnerGoals = (pRes.partnerGoals || []).map(AD.adaptGoal);
        store.partnerStats = pRes.partnerStats || null;
        store.partnerBigGoals = (pRes.partnerBigGoals || []).map(AD.adaptBigGoal);
        store.sharedProfile = pRes.sharedProfile || null;
        store.sharedDiaries = pRes.sharedDiaries || [];
        // 对方今天的打卡：稍后并入 store.checks（/api/checkins 只返回自己的）
        store.partnerToday = pRes.partnerToday || [];
      } else {
        store.partnerGoals = [];
        store.partnerBigGoals = [];
        store.partnerStats = null;
        store.sharedProfile = null;
        store.sharedDiaries = [];
        store.partnerToday = [];
      }

      // 愿望单
      if (wishRes) {
        store.wishes = (wishRes.items || []).map(AD.adaptWish);
        store.redemptions = (wishRes.redemptions || []).map(AD.adaptRedemption);
        store.wishBalance = AD.num(wishRes.balance, store.balance);
      }

      // 状态：后端返回 { mine: 状态|null, partner: { username, avatar, status: 状态|null } }
      if (statusRes) {
        store.status = {};
        if (statusRes.mine) store.status[uid] = normalizeStatus(statusRes.mine);
        const pid = partnerId();
        const pStatus = statusRes.partner && statusRes.partner.status;
        if (pid && pStatus) store.status[pid] = normalizeStatus(pStatus);
      }

      // 打卡记录：优先用 /api/checkins（含 pending/rejected/revoked 全状态）
      const rawChecks = (checkinsRes && (checkinsRes.checkins || checkinsRes.checks)) || [];
      if (rawChecks.length) {
        store.checks = rawChecks.map((c) => ({
          id: c.id,
          goalId: c.goal_id ?? c.goalId,
          userId: c.user_id ?? c.userId,
          date: c.check_date ?? c.date,
          minutes: AD.num(c.duration_min ?? c.minutes, 0),
          points: AD.num(c.points, 0),
          inWindow: !!(c.in_window ?? c.inWindow),
          note: c.evidence_text || c.note || '',
          evidence: c.evidence_url || '',
          status: c.status || 'credited',
          rejectReason: c.reason || c.reject_reason || '',
          at: c.created_at ? new Date(c.created_at).getTime() : Date.now(),
          isMakeup: !!(c.is_makeup ?? c.isMakeup),
        }));
      } else {
        // 兜底：从 home.todos 推导
        const myChecks = (home && home.todos) || [];
        store.checks = [];
        myChecks.forEach((t) => {
          if (t.checked) {
            store.checks.push({
              id: t.checked.id, goalId: t.goal.id, userId: uid,
              date: home.today || todayKey(),
              minutes: AD.num(t.checked.durationMin, 0),
              points: AD.num(t.checked.points, 0),
              status: t.checked.status || 'credited',
              note: t.checked.evidenceText || '',
              at: Date.now(),
            });
          }
        });
      }

      // 对方今天的打卡并入 store.checks：/api/checkins 只返回自己的，
      // 不补的话对方栏的「已打卡 / 等对方」判断永远落空
      const pidToday = store.partnerUser ? store.partnerUser.id : null;
      const pTodayRows = store.partnerToday || [];
      if (pidToday && pTodayRows.length) {
        const tk = todayKey();
        pTodayRows.forEach((ci) => {
          const gid = ci.goalId ?? ci.goal_id;
          const dup = store.checks.some((c) =>
            String(c.goalId) === String(gid) && String(c.userId) === String(pidToday) && c.date === tk);
          if (dup) return;
          store.checks.push({
            id: ci.id,
            goalId: gid,
            userId: pidToday,
            date: tk,
            minutes: AD.num(ci.durationMin ?? ci.duration_min, 0),
            points: AD.num(ci.points, 0),
            inWindow: false,
            note: ci.evidenceText || ci.evidence_text || '',
            evidence: ci.evidenceUrl || ci.evidence_url || '',
            status: ci.status || 'credited',
            at: ci.createdAt ? new Date(ci.createdAt).getTime() : Date.now(),
            isMakeup: false,
            rejectReason: '',
          });
        });
      }

      // 待我审核的验收
      const rawVerif = (verifRes && (verifRes.verifications || verifRes.items)) || [];
      store.verifications = rawVerif.map((v) => ({
        id: v.id,
        goalId: v.goal_id ?? v.goalId,
        userId: v.submitter_id ?? v.userId,
        submitCount: AD.num(v.submit_count ?? v.submitCount, 1),
        selfStatement: v.self_statement || v.selfStatement || '',
        evidence: v.evidence_text || v.evidence || '',
        status: v.status || 'pending',
        reason: v.reason || '',
        at: v.created_at ? new Date(v.created_at).getTime() : Date.now(),
        goalTitle: v.goal_title || '',
        goalEmoji: v.goal_emoji || '',
      }));

      // 手机使用时长（两人 + 7 天趋势）
      store.usage = {};
      const pUid = store.partnerUser ? store.partnerUser.id : null;
      if (usageTodayRes) store.usage[uid] = adaptUsageToday(usageTodayRes, usageRangeRes, true);
      if (pUid && usagePartnerRes) store.usage[pUid] = adaptUsageToday(usagePartnerRes, usageRangeRes, false);

      // 聊天（/api/chat 结构：{ partner, unread, messages: [{ id, senderId, content, createdAt, readAt }] }）
      const rawMsgs = (chatRes && (chatRes.messages || chatRes.items)) || [];
      store.chat = rawMsgs.map(chatMessage);
      // 未读数：后端 /api/chat 直接给
      const pidForChat = store.partnerUser ? store.partnerUser.id : null;
      store.chatUnread = (chatRes && typeof chatRes.unread === 'number')
        ? chatRes.unread
        : store.chat.filter((m) => pidForChat && String(m.from) === String(pidForChat) && !m.read).length;
      store.chatReadAt = Date.now();

      // 日记
      const rawDiary = (diaryRes && (diaryRes.diaries || [])) || [];
      store.diaries = rawDiary.map((x) => ({
        date: x.diary_date || x.date || '',
        mine: x.content || x.user_edited || x.ai_original || '',
        aiOriginal: x.ai_original || '',
        shared: !!x.shared,
      }));
      store.diary = store.diaries.map((x) => ({ date: x.date, from: uid, text: x.mine }));

      if (Array.isArray(profileRes?.blocks)) {
        const blocks = {};
        const nameMap = { goal_progress: 'goal', basic: 'basic', resume: 'resume', skills: 'skills', important: 'important' };
        for (const b of profileRes.blocks) blocks[nameMap[b.block] || b.block] = b.content || '';
        store.profiles[uid] = { blocks, history: [] };
      }

      // 统计与流水
      if (statsRes && statsRes.stats) store.stats = statsRes.stats;
      store.ledger = ((ledgerRes && ledgerRes.ledger) || []).map((l) => ({
        id: l.id, userId: uid, delta: AD.num(l.delta, 0),
        type: l.type || 'checkin', note: l.note || '',
        date: l.created_at ? String(l.created_at).slice(0, 10) : todayKey(),
        balanceAfter: AD.num(l.balance_after, 0),
        at: l.created_at ? new Date(l.created_at).getTime() : Date.now(),
      }));

      store.loaded = true;
      renderAll();
    } catch (e) {
      if (!isCurrent()) return;
      console.error('loadAll failed', e);
      toast(e.message || '数据加载失败，检查后端是否运行');
    }
  }

  function seed() {
    const g = (o) => {
      const goal = {
        id: nid('G'), type: 'daily', ownerId: 'u1', emoji: '🌱', title: '',
        desc: '', freqMode: 'daily', freqN: 3, weekdays: [1, 3, 5],
        durationMin: 30, difficulty: 3, windowStart: '', windowEnd: '',
        startDate: shiftDay(-60), endDate: '', customPoints: 0,
        status: 'active', createdAt: Date.now() - 86400000 * 60, ...o,
      };
      store.goals.push(goal);
      return goal;
    };
    const spoken = g({ ownerId: 'u1', title: '背单词', emoji: '📖', durationMin: 30, difficulty: 2, windowStart: '07:00', windowEnd: '09:00', customPoints: 14, desc: '30 分钟 · 每天早读' });
    const water = g({ ownerId: 'u1', title: '喝水', emoji: '💧', durationMin: 10, difficulty: 1, customPoints: 3, desc: '每天 8 杯' });
    const read = g({ ownerId: 'u1', title: '阅读', emoji: '📚', durationMin: 45, difficulty: 3, freqMode: 'weekdays', weekdays: [1, 3, 5], customPoints: 14, desc: '读 20 页 · 周一 / 三 / 五' });
    const sleep = g({ ownerId: 'u1', title: '早睡', emoji: '🌙', durationMin: 20, difficulty: 4, windowStart: '22:30', windowEnd: '23:59', customPoints: 20, desc: '23:30 前熄灯' });
    const pSleep = g({ ownerId: 'u2', title: '早睡', emoji: '🌙', durationMin: 20, difficulty: 4, customPoints: 20, desc: '23:30 前熄灯' });
    const pWater = g({ ownerId: 'u2', title: '喝水', emoji: '💧', durationMin: 10, difficulty: 1, customPoints: 3, desc: '每天 8 杯' });
    const pRead = g({ ownerId: 'u2', title: '阅读', emoji: '📚', durationMin: 45, difficulty: 3, freqMode: 'weekdays', weekdays: [1, 3, 5], customPoints: 14, desc: '读 20 页' });

    const mk = (goal, uid, date, minutes, points, note) => {
      const c = { id: nid('C'), goalId: goal.id, userId: uid, date, minutes, points, inWindow: false, note: note || '', evidence: '', status: 'credited', at: Date.now() };
      store.checks.push(c);
      return c;
    };
    // 过去几天：制造连续与积分底数
    for (let d = 1; d <= 6; d++) {
      const key = shiftDay(-d);
      if (d <= 6) mk(spoken, 'u1', key, 30, 14, '');
      if (d <= 5) mk(water, 'u1', key, 10, 3, '');
      if ([1, 3, 5].includes(d)) mk(read, 'u1', key, 45, 14, '');
      if (d <= 4) mk(pSleep, 'u2', key, 20, 20, '');
      if (d <= 5) mk(pWater, 'u2', key, 10, 3, '');
      if ([2, 4].includes(d)) mk(pRead, 'u2', key, 45, 14, '');
    }
    // 造一天全勤：选一个阅读也要做的日子，且在那天只有初始 4 个目标
    let fullDay = shiftDay(-2);
    for (let i = 2; i <= 8; i++) {
      if ([1, 3, 5].includes(weekdayIdx(shiftDay(-i)))) { fullDay = shiftDay(-i); break; }
    }
    mk(spoken, 'u1', fullDay, 30, 14, '');
    mk(water, 'u1', fullDay, 10, 3, '');
    if ([1, 3, 5].includes(weekdayIdx(fullDay))) mk(read, 'u1', fullDay, 45, 14, '');
    mk(sleep, 'u1', fullDay, 20, 20, '');

    mk(spoken, 'u1', todayKey(), 30, 14, '');
    mk(pSleep, 'u2', todayKey(), 20, 20, '');
    mk(pWater, 'u2', todayKey(), 10, 3, '');

    // 历史流水：让余额有底数
    const base1 = 1180;
    const base2 = 480;
    store.ledger.push({ id: nid('L'), userId: 'u1', delta: base1, type: 'opening', note: '本月累计打卡所得', ref: '', at: Date.now() - 86400000 * 6, date: shiftDay(-6), balanceAfter: base1 });
    store.ledger.push({ id: nid('L'), userId: 'u2', delta: base2, type: 'opening', note: '本月累计打卡所得', ref: '', at: Date.now() - 86400000 * 6, date: shiftDay(-6), balanceAfter: base2 });
    store.checks.forEach((c) => {
      store.ledger.push({ id: nid('L'), userId: c.userId, delta: c.points, type: 'checkin', note: `打卡${c.note ? ' · ' + c.note : ''}`, ref: c.goalId, at: c.at, date: c.date, balanceAfter: 0 });
    });
    // 按时间重排并回填每条的结余快照（余额 = 流水求和）
    const running = { u1: 0, u2: 0 };
    store.ledger
      .sort((a, b) => a.at - b.at || String(a.id).localeCompare(String(b.id)))
      .forEach((l) => { running[l.userId] = (running[l.userId] || 0) + l.delta; l.balanceAfter = running[l.userId]; });

    // 小目标 + 待审核
    const stage = g({ ownerId: 'u1', type: 'stage', title: '整理房间', emoji: '🧹', desc: '本周内把房间和衣柜整理一遍', status: 'active', estTotalMin: 120, difficulty: 2, customPoints: 120, startDate: shiftDay(-3), endDate: shiftDay(4) });
    const stage2 = g({ ownerId: 'u2', type: 'stage', title: '练会一首曲子', emoji: '🎸', desc: '月底前完整弹下来一首', status: 'active', estTotalMin: 240, difficulty: 3, customPoints: 200, startDate: shiftDay(-5), endDate: shiftDay(10) });
    store.verifications.push({
      id: nid('V'), goalId: stage.id, userId: 'u1', submitCount: 1,
      selfStatement: '房间和衣柜都整理完了，旧衣服装了两袋准备捐掉，书桌抽屉也清空重排。',
      evidence: '照片 2 张', status: 'pending', at: Date.now() - 3600_000 * 5, decidedAt: 0, reason: '',
    });
    stage.status = 'reviewing';

    // 愿望单：商品 + 事件
    store.wishes.push(
      { id: nid('W'), ownerId: 'u1', kind: 'goods', title: '周末双人温泉券', emoji: '♨️', priceCny: 320, pointsCost: 3200, cooldown: 30, status: 'active', desc: '两个人都能去的那种' },
      { id: nid('W'), ownerId: 'u1', kind: 'goods', title: '一台拍立得', emoji: '📷', priceCny: 560, pointsCost: 5600, cooldown: 60, status: 'active', desc: '拍完当场取片。' },
      { id: nid('W'), ownerId: 'u1', kind: 'event', title: '阿白陪我跑一次夜跑', emoji: '🏃', priceCny: 0, pointsCost: 300, cooldown: 7, validDays: 30, needConfirm: true, status: 'active', desc: '代劳 · 约 1 小时' },
      { id: nid('W'), ownerId: 'u1', kind: 'event', title: '一起看一部电影', emoji: '🎬', priceCny: 0, pointsCost: 400, cooldown: 7, validDays: 60, needConfirm: true, status: 'active', desc: '共同活动 · 一个晚上' },
      { id: nid('W'), ownerId: 'u1', kind: 'event', title: '豁免卡', emoji: '🛟', priceCny: 0, pointsCost: 100, cooldown: 0, validDays: 30, needConfirm: false, status: 'active', desc: '今天不算断' },
    );
    store.redemptions.push(
      { id: nid('R'), wishId: store.wishes[0].id, userId: 'u1', title: '周末电影票 ×2', points: 900, status: 'done', appliedAt: Date.now() - 86400000 * 13, note: '' },
    );
    // 大目标（共同）
    store.biggoals = [{
      id: 'B1', title: '今年一起读完 24 本书', emoji: '📚', done: 9, total: 24,
      note: '当前在读《人类简史》第 3 章',
      // 链上的小目标：planned 未启动 / released 进行中 / done 已完成
      chain: [
        { title: '读完《人类简史》', emoji: '📕', plannedDate: shiftDay(3), status: 'released' },
        { title: '读完《枪炮、病菌与钢铁》', emoji: '📗', plannedDate: shiftDay(14), status: 'planned' },
        { title: '读完《思考，快与慢》', emoji: '📘', plannedDate: shiftDay(28), status: 'planned' },
      ],
    }];
    store.diary = [
      { date: shiftDay(-1), from: 'u2', text: '今天早上 7 点就起来了，背单词没断。晚上想早点睡，你记得提醒我。' },
      { date: shiftDay(-1), from: 'u1', text: '我今天被打扰比较多，阅读只看了 10 页，明天补上。' },
    ];
    store.dailyReports = [{
      date: shiftDay(-1), userId: 'u1', shared: true, edited: '',
      text: '昨天完成了背单词、喝水、早睡三件事，阅读只看了 10 页。连续打卡 6 天，积分比上周多 32 分。今天想把阅读补回来。',
    }];
    store.profiles = {
      u1: {
        blocks: {
          basic: '栗子，26 岁，产品经理。喜欢早起和跑步。',
          resume: '做过两个 0-1 的产品，擅长需求梳理和原型设计。',
          skills: '原型设计、需求分析、数据分析；正在学英语。',
          goal: '今年读完 24 本书，把英语捡起来。',
          important: '不喜欢被催，但希望对方记得提醒我早睡。',
        },
        history: [
          { at: Date.now() - 86400000 * 3, summary: '把「目标」从「学好英语」改成「雅思 6.5」', seen: false },
          { at: Date.now() - 86400000 * 6, summary: '新增技能「数据分析」', seen: true },
        ],
      },
    };
    store.settings = { u1: { aiReport: true, dailyDigest: true }, u2: { aiReport: true, dailyDigest: false } };
    store.chat = [
      { id: 'M1', from: 'u2', text: '今天背单词了没', at: Date.now() - 3600_000 * 6 },
      { id: 'M2', from: 'u1', text: '背了，还多背了一组', at: Date.now() - 3600_000 * 5.5 },
      { id: 'M3', from: 'u2', text: '厉害，我今天还没动', at: Date.now() - 3600_000 * 5 },
      { id: 'M4', from: 'u1', text: '晚上一起补上？', at: Date.now() - 3600_000 * 4 },
    ];
    store.status = {
      u1: { emoji: '📚', label: '沉迷学习', group: 'work', text: '今晚把报告写完了', at: Date.now() - 3600_000 * 2 },
      u2: { emoji: '😮‍💨', label: '疲惫', group: 'mood', text: '加班到现在，先睡了', at: Date.now() - 3600_000 * 5 },
    };

    /* ─────────────────────────────────────────────────────
       栗子账号的「全状态」演示数据：每种情况各一条
       ───────────────────────────────────────────────────── */
    const today = todayKey();
    const now = Date.now();

    // ① 还没打卡（喝水 water：今日无记录）
    // ② 已打卡并通过（背单词 spoken：已在上面 mk 过）
    // ③ 已提交、等对方审核
    const pendingGoal = g({
      ownerId: 'u1', title: '冥想 10 分钟', emoji: '🧘', durationMin: 10, difficulty: 2,
      customPoints: 8, desc: '每天睡前静一静', createdAt: now,
    });
    store.checks.push({
      id: nid('C'), goalId: pendingGoal.id, userId: 'u1', date: today, minutes: 10, points: 8,
      inWindow: false, note: '睡前做的，感觉不错', evidence: '', status: 'pending', at: now - 3600_000 * 2,
    });

    // ④ 被对方驳回的打卡（昨天）
    const rejectedGoal = g({
      ownerId: 'u1', title: '跑步 3 公里', emoji: '🏃', durationMin: 30, difficulty: 4,
      customPoints: 25, desc: '隔天跑一次', createdAt: now,
    });
    store.checks.push({
      id: nid('C'), goalId: rejectedGoal.id, userId: 'u1', date: shiftDay(-1), minutes: 30, points: 25,
      inWindow: false, note: '', evidence: '', status: 'rejected', at: now - 86400000,
      rejectedAt: now - 86400000 + 3600000, rejectReason: '那天没看到你出门',
    });

    // ⑤ 小目标：待审核（已提交，等对方处理）
    // ⑥ 小目标：已达成（对方通过了）
    const stageDone = g({
      ownerId: 'u1', type: 'stage', title: '交完课程报告', emoji: '📄', desc: '写完整份报告并提交',
      status: 'achieved', estTotalMin: 300, difficulty: 3, customPoints: 450,
      startDate: shiftDay(-14), endDate: shiftDay(-2), achievedAt: now - 86400000 * 2,
    });
    store.verifications.push({
      id: nid('V'), goalId: stageDone.id, userId: 'u1', submitCount: 1,
      selfStatement: '报告全文 9000 字，已导出 PDF 提交，附件是截图。',
      evidence: 'PDF + 截图 3 张', status: 'approved',
      at: now - 86400000 * 3, decidedAt: now - 86400000 * 2, reason: '',
    });

    // ⑦ 小目标：被驳回（对方要求补材料）
    const stageRejected = g({
      ownerId: 'u1', type: 'stage', title: '整理相册', emoji: '🖼️', desc: '把两年的照片分类归档',
      status: 'active', estTotalMin: 180, difficulty: 2, customPoints: 180,
      startDate: shiftDay(-6), endDate: shiftDay(6),
    });
    store.verifications.push({
      id: nid('V'), goalId: stageRejected.id, userId: 'u1', submitCount: 1,
      selfStatement: '照片分好文件夹了，按年份和事件归档。',
      evidence: '截图 1 张', status: 'rejected',
      at: now - 86400000, decidedAt: now - 3600_000 * 6, reason: '截图看不清目录结构，补一张展开的',
    });

    // ⑧ 对方提交了验收，等我处理（栗子视角的「待我审核」）
    const partnerStage = g({
      ownerId: 'u2', type: 'stage', title: '练会一首曲子', emoji: '🎸', desc: '月底前完整弹下来一首',
      status: 'reviewing', estTotalMin: 240, difficulty: 3, customPoints: 200,
      startDate: shiftDay(-5), endDate: shiftDay(10),
    });
    store.verifications.push({
      id: nid('V'), goalId: partnerStage.id, userId: 'u2', submitCount: 1,
      selfStatement: '《天空之城》完整弹下来了，录了一段视频。',
      evidence: '视频 1 段', status: 'pending', at: now - 3600_000 * 8,
    });

    // ⑨ 对方提交了打卡，等我审核
    const pPending = g({
      ownerId: 'u2', title: '拉伸 15 分钟', emoji: '🤸', durationMin: 15, difficulty: 2,
      customPoints: 10, desc: '每天起床后',
    });
    store.checks.push({
      id: nid('C'), goalId: pPending.id, userId: 'u2', date: today, minutes: 15, points: 10,
      inWindow: false, note: '起床做的', evidence: '', status: 'pending', at: now - 3600_000 * 3,
    });

    // ⑩ 愿望：可兑换 / 冷却中 / 分不够，各一条
    store.wishes.push(
      { id: nid('W'), ownerId: 'u1', kind: 'goods', title: '一起喝杯奶茶', emoji: '🧋', priceCny: 30, pointsCost: 300, cooldown: 3, status: 'active', desc: '楼下的那家' },
      { id: nid('W'), ownerId: 'u1', kind: 'event', title: '阿白做一顿晚饭', emoji: '🍳', priceCny: 0, pointsCost: 500, cooldown: 7, validDays: 30, needConfirm: true, status: 'active', desc: '代劳 · 一个晚上' },
    );

    // ⑪ 兑换记录：待对方确认 / 已扣分待兑现
    store.redemptions.push(
      { id: nid('R'), wishId: store.wishes[3].id, userId: 'u1', title: '阿白陪我跑一次夜跑', points: 300, status: 'applied', appliedAt: now - 3600_000 * 4, note: '', kind: 'event' },
    );
  }

  /* 通知：由状态推导，不落库 */
  /* 提醒只放「今天要做什么」，不放展示性信息（连续天数之类） */
  function notices() {
    if (isGuest()) return [{ tone: 'ok', text: '还没有账号，先随便逛逛' }];
    const list = [];
    const uid = store.currentUser;
    const pid = partnerId();
    const today = todayKey();

    // 我自己今天还没打的
    const mine = store.goals.filter((g) => g.ownerId === uid && g.type === 'daily' && g.status === 'active' && dueToday(g, today));
    const left = mine.filter((g) => !checkOf(g.id, uid, today) && !pendingCheckOf(g.id, uid, today));
    if (left.length) list.push({ tone: 'warn', text: `还有 ${left.length} 个目标没打卡` });

    // 我提交的、等对方审核
    const myPending = mine.filter((g) => pendingCheckOf(g.id, uid, today)).length;
    if (myPending) list.push({ tone: 'warn', text: `${myPending} 条打卡等对方审核` });

    if (pid) {
      // 对方提交的、等我审核（打卡 + 小目标合成一件事）
      const toReview = store.checks.filter((c) => c.userId === pid && c.status === 'pending').length;
      const toVerify = store.verifications.filter((v) => v.userId === pid && v.status === 'pending').length;
      const total = toReview + toVerify;
      if (total) list.push({ tone: 'alert', text: `${total} 件等你审核` });

      // 我今天被驳回的打卡，需要重做
      const rej = store.checks.filter((c) => c.userId === uid && c.status === 'rejected' && c.date === today);
      if (rej.length) list.push({ tone: 'alert', text: `${rej.length} 次打卡被驳回，要重做` });
    }

    if (!list.length) list.push({ tone: 'ok', text: '今天没有要做的事' });
    return list.slice(0, 4);
  }
  /* ═══════════════════════════════════════════════════════
     渲染：今日双列清单
     ═══════════════════════════════════════════════════════ */
  const goalOf = (id) => store.goals.find((g) => String(g.id) === String(id));

  function taskRow(goal, uid, isMe) {
    const today = todayKey();
    const c = checkOf(goal.id, uid, today);
    const pend = pendingCheckOf(goal.id, uid, today);
    const due = dueToday(goal, today);
    const pts = calcPoints(goal, goal.durationMin, false);
    const streak = streakOf(goal.id, uid);
    // 最近一次被驳回（用于提示重做）
    const lastRejected = store.checks
      .filter((x) => x.goalId === goal.id && x.userId === uid && x.status === 'rejected')
      .sort((a, b) => b.at - a.at)[0];
    const rejectedRecently = lastRejected && isMe && !c && !pend && lastRejected.date >= shiftDay(-1);
    let action;
    if (c) action = '<span class="done-stamp" title="对方已通过审核">✓ 已打卡</span>';
    else if (pend) action = isMe
      ? `<span class="pending-tag" title="等对方审核；${reviewLeftText(pend)}；点一下可以撤回">等审核</span>`
      : `<button class="chip-btn review-btn" type="button" data-review="${pend.id}">去审核</button>`;
    else if (!isMe) action = '<span class="wait-tag" title="由对方自己打卡">等对方</span>';
    else if (!due) action = '<span class="wait-tag" title="今天不需要打卡">今天不用</span>';
    else action = `<button class="check-btn" type="button" data-check="${goal.id}"><span data-icon="check" data-icon-kind="mono"></span>打卡</button>`;

    const win = goal.windowStart ? `${goal.windowStart}–${goal.windowEnd}` : '';
    const freq = goal.freqMode === 'daily' ? '每日' : goal.freqMode === 'weekly' ? `每周 ${goal.freqN} 次`
      : (goal.weekdays || []).map((d) => '周' + WEEK[d]).join(' / ');
    const sub = [goal.durationMin + ' 分钟', freq, win].filter(Boolean).join(' · ');
    const diff = goal.difficulty || 3;

    return `<li class="task-row${c ? ' is-done' : ''}${pend && !c ? ' is-pending' : ''}${rejectedRecently ? ' is-rejected' : ''}" data-goal="${goal.id}">
      <span class="tick-box" aria-hidden="true"><span data-icon="check" data-icon-kind="mono"></span></span>
      <span class="task-emoji" aria-hidden="true">${goal.emoji || '🌱'}</span>
      <span class="task-main">
        <b>${esc(goal.title)}</b>
        <small>${esc(sub)}</small>
        <small class="task-meta">
          <span class="meta-diff" title="难度 ${diff}/5">${'◆'.repeat(diff)}<i>${'◇'.repeat(5 - diff)}</i></span>
          ${streak > 0 ? `<span class="meta-streak" title="连续打卡"><span data-icon="flame" aria-hidden="true"></span>连续 ${streak} 天</span>` : ''}
        </small>
        ${rejectedRecently ? `<small class="reject-hint">上次被驳回：${esc(lastRejected.rejectReason || '没写理由')}</small>` : ''}
      </span>
      <span class="task-points">+${pts}</span>
      <span class="task-act">${action}</span>
    </li>`;
  }

  function tasksFor(uid) {
    if (isGuest()) return [];   // 访客看到的是干净的空壳，不是演示数据
    const today = todayKey();
    const pid = partnerId();
    // 对方的目标在 /api/partner 的 partnerGoals 里（/api/goals 只返回自己的）
    const isPartner = pid != null && String(uid) === String(pid);
    const pool = isPartner ? (store.partnerGoals || []) : store.goals;
    const list = pool.filter((g) => g && g.type === 'daily' && g.status === 'active'
      && (isPartner || String(g.ownerId) === String(uid))
      && dueToday(g, today));
    // 已完成的排后面，保持原有顺序
    return list.sort((a, b) => {
      const ca = checkOf(a.id, uid, today) ? 1 : 0;
      const cb = checkOf(b.id, uid, today) ? 1 : 0;
      return ca - cb;
    });
  }

  function completionRate(uid) {
    const today = todayKey();
    const due = store.goals.filter((g) => g.ownerId === uid && g.type === 'daily' && g.status === 'active' && dueToday(g, today));
    if (!due.length) return 0;
    const done = due.filter((g) => checkOf(g.id, uid, today)).length;
    return Math.round((done / due.length) * 100);
  }


  /* 空状态：像素小插画 + 一句有温度的话（学手机端） */
  const EMPTY_ART = {
    sprout: ['6-9', '5-10', '4-5,10-11', '3-4,11-12', '2-13', '2-13', '3-12', '4-11', '5-10'],
    cup: ['4-11', '3-12', '3-12', '3-12', '4-11', '5-10', '7-8'],
    moon: ['7-8', '6-9', '5-10', '4-11', '4-11', '5-10', '6-9', '7-8'],
    book: ['2-3,12-13', '2-13', '2-6,9-13', '2-6,9-13', '2-6,9-13', '2-13', '2-3,12-13'],
    gift: ['5-10', '4-11', '3-12', '3-12', '3-6,9-12', '3-6,9-12', '3-12'],
  };

  function emptyArt(name) {
    const rows = EMPTY_ART[name] || EMPTY_ART.sprout;
    const rects = [];
    rows.forEach((row, y) => {
      row.split(',').forEach((seg) => {
        const m = seg.match(/^(\d+)-(\d+)$/);
        if (m) rects.push(`M${m[1]} ${y}h${Number(m[2]) - Number(m[1]) + 1}v1H${m[1]}z`);
      });
    });
    return `<svg viewBox="0 0 16 16" width="40" height="40" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><path d="${rects.join('')}"/></svg>`;
  }

  /* 统一的空状态块：art 选插画，text 是那句话 */
  function emptyBlock(text, art) {
    return `<div class="empty-block">
      <span class="empty-art">${emptyArt(art || 'sprout')}</span>
      <p class="empty-text">${text}</p>
    </div>`;
  }

  function renderToday() {
    if (isGuest()) return renderGuestToday();

    // 已登录：隐藏访客引导卡
    const guide = $('#guestGuide');
    if (guide) guide.hidden = true;

    const uid = store.currentUser;
    const pid = partnerId();
    const today = todayKey();
    const mineList = tasksFor(uid);
    const theirList = pid ? tasksFor(pid) : [];

    const myUl = $('#myTasks'), theirUl = $('#partnerTasks');
    myUl.innerHTML = mineList.length ? mineList.map((g) => taskRow(g, uid, true)).join('')
      : '<li class="task-empty-wrap">' + emptyBlock('今天还没有目标，点右上角「新目标」加一个。', 'sprout') + '</li>';
    theirUl.innerHTML = pid
      ? (theirList.length ? theirList.map((g) => taskRow(g, pid, false)).join('') : `<li class="task-empty-wrap">${emptyBlock('ta 今天没有要打卡的目标。', 'cup')}</li>`)
      : '<li class="task-empty-wrap">' + emptyBlock('还没有搭档。去「我的」生成邀请码，让对方输进来。', 'moon') + '</li>';
    paintIcons(myUl); paintIcons(theirUl);

    const myDone = mineList.filter((g) => checkOf(g.id, uid, today)).length;
    const theirDone = theirList.filter((g) => checkOf(g.id, pid, today)).length;
    // 三者互斥：还没打 / 打了等审核 / 已通过
    const myPending = mineList.filter((g) => !checkOf(g.id, uid, today) && pendingCheckOf(g.id, uid, today)).length;
    const theirPending = pid ? theirList.filter((g) => !checkOf(g.id, pid, today) && pendingCheckOf(g.id, pid, today)).length : 0;
    const todo = mineList.length - myDone - myPending;   // 真正还没打的
    const theirTodo = theirList.length - theirDone - theirPending;

    $('#doneCount').textContent = myDone;
    $('#totalCount').textContent = mineList.length;
    const footEl = document.querySelector('.foot-count');
    if (footEl) {
      footEl.innerHTML = myPending > 0
        ? `已通过 <b id="doneCount">${myDone}</b> / <span id="totalCount">${mineList.length}</span> 件 · 待审核 ${myPending} 条`
        : `我今天已完成 <b id="doneCount">${myDone}</b> / <span id="totalCount">${mineList.length}</span> 件`;
    }
    $('#doneBar').style.width = `${mineList.length ? Math.round((myDone / mineList.length) * 100) : 0}%`;
    const badge = $('#navBadge');
    badge.textContent = todo;
    badge.style.display = todo === 0 ? 'none' : '';

    const myRate = completionRate(uid);
    const theirRate = pid ? completionRate(pid) : 0;
    $('#meRate').textContent = myRate;
    $('#meBar').style.width = `${myRate}%`;
    $('#partnerRate').textContent = theirRate;
    $('#partnerBar').style.width = `${theirRate}%`;

    const meU = userById(uid), pU = pid ? userById(pid) : null;
    $('#meName').textContent = meU.name;
    $('#partnerName').textContent = pU ? pU.name : '—';
    const monthChecks = (id) => store.checks.filter((c) => c.userId === id && c.status === 'credited' && c.date.slice(0, 7) === today.slice(0, 7)).length;
    const bestStreak = (id) => Math.max(0, ...store.goals.filter((g) => g.ownerId === id).map((g) => streakOf(g.id, id)));
    $('#meDetail').textContent = `${monthChecks(uid)} 次 · 连续 ${bestStreak(uid)} 天`;
    $('#partnerDetail').textContent = pid ? `${monthChecks(pid)} 次 · 连续 ${bestStreak(pid)} 天` : '未配对';

    // 区分三种情况：还没建目标 / 还有事没做 / 全做完了
    const hintEl = $('#partnerHint');
    if (hintEl) {
      // 对方没有目标时，空状态插画已经说明了，不再重复一句话
      if (!pid) {
        hintEl.textContent = '还没有搭档，去「我的」里配对。';
        hintEl.hidden = false;
      } else if (theirList.length === 0) {
        hintEl.hidden = true;
      } else {
        hintEl.hidden = false;
        hintEl.textContent = theirTodo === 0
          ? `${pU ? pU.name : '对方'}今天的事全划掉了。`
          : `${pU ? pU.name : '对方'}今天还差 ${theirTodo} 件事。`;
      }
    }

    const noGoals = mineList.length === 0;
    // 页头只保留一句引导，不再重复统计（统计已在提醒列表与底部进度里）
    $('#todoLine').textContent = noGoals ? '还没有目标。先去「目标」加一个每天想坚持的事。' : '';
    $('#goalsHint').textContent = noGoals
      ? '从一件小事开始，比如「背 20 个单词」。'
      : (todo > 0 ? '' : (theirTodo > 0 ? '去看看对方还差哪件。' : ''));


    $('#duoSummary').innerHTML = `<b>${meU.name}</b> ${todo} 件 · <b>${pU ? pU.name : '—'}</b> ${theirTodo} 件`;

    const days = pairOf(uid) ? Math.max(1, Math.round((Date.now() - new Date(pairOf(uid).since.replace(/-/g, '/')).getTime()) / 86400000) + 1) : 0;
    $('#duoTitle').textContent = pU ? `${meU.name} & ${pU.name}` : '还没有搭档';
    $('#duoSub').textContent = pU ? `一起坚持的第 ${days} 天` : '配对后才能互相看见';

    const hour = new Date().getHours();
    const greet = hour < 6 ? '凌晨好' : hour < 11 ? '早上好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好';
    $('#greeting').textContent = `${greet}，${meU.name}`;

    // 像素日程表面板：渲染今日后刷新（依赖 schedule-panel.js）
    if (window.FP_SCH_PANEL) { try { window.FP_SCH_PANEL.refresh(); } catch (_) {} }
  }

  /* 右栏：积分 + 待审核 + 提醒 */

  /* 访客版今日页：干净空壳 + 一张说明下一步的引导卡 */
  function renderGuestToday() {
    const myUl = $('#myTasks'), theirUl = $('#partnerTasks');
    myUl.innerHTML = '<li class="task-empty guest-empty">登录后这里会出现你今天要做的事。</li>';
    theirUl.innerHTML = '<li class="task-empty guest-empty">搭档的待办也会出现在这里。</li>';

    $('#doneCount').textContent = '0';
    $('#totalCount').textContent = '0';
    $('#doneBar').style.width = '0%';
    $('#navBadge').style.display = 'none';
    $('#meRate').textContent = '0';
    $('#meBar').style.width = '0%';
    $('#partnerRate').textContent = '0';
    $('#partnerBar').style.width = '0%';
    $('#meName').textContent = '你';
    $('#partnerName').textContent = '搭档';
    $('#meDetail').textContent = '还没登录';
    $('#partnerDetail').textContent = '还没配对';

    const hour = new Date().getHours();
    const greet = hour < 6 ? '凌晨好' : hour < 11 ? '早上好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好';
    $('#greeting').textContent = `${greet}，先随便看看`;
    $('#todoLine').innerHTML = `登录后这里会出现今天要做的事。
      <button class="text-btn guest-inline-btn" type="button" data-open-login>登录</button>
      <button class="text-btn guest-inline-btn" type="button" data-open-register>注册</button>`;
    $('#duoSummary').textContent = '';
    $('#goalsHint').textContent = '';
    $('#duoTitle').textContent = '还没有搭档';
    $('#duoSub').textContent = '注册后互相配对就能一起用';


    // 引导入口统一放在「我的」页
  }

  function renderRail() {
    if (isGuest()) return renderGuestRail();

    const uid = store.currentUser;
    const pid = partnerId();
    const bal = balanceOf(uid);
    const firstWish = store.wishes.find((w) => w.ownerId === uid && w.kind === 'goods' && w.status === 'active');
    const cost = firstWish ? firstWish.pointsCost : 3200;
    const gap = Math.max(0, cost - bal);
    const pct = Math.min(100, Math.round((bal / cost) * 100));

    const numEl = $('#walletNum');
    if (numEl) {
      const prev = Number(numEl.textContent.replace(/,/g, '')) || 0;
      if (prev !== bal) rollNumber(numEl, prev, bal);
      else { stopWalletAnimation(); numEl.textContent = fmt(bal); }
    }
    const subEl = $('#walletSub');
    if (subEl) subEl.textContent = `≈ ¥${(bal / 10).toFixed(1)}`;
    const streakEl = $('#walletStreak');
    if (streakEl) streakEl.textContent = `🔥 ${bestStreak(uid)} 天连续`;
    const monthEl = $('#walletMonth');
    if (monthEl) monthEl.textContent = `本月 +${fmt(monthPoints(uid))}`;

    const pend = pid ? store.verifications.filter((v) => v.userId === pid && v.status === 'pending') : [];
    const card = $('#verifyCard');
    if (card) {
      card.hidden = !pend.length;
      if (pend.length) {
        const cnt = $('#verifyCount');
        if (cnt) cnt.textContent = pend.length;
        const v = pend[0];
        const g = goalOf(v.goalId);
        const line = $('#verifyLine');
        if (line) line.textContent = g ? `${userById(v.userId).name}提交了「${g.title}」验收` : '';
      }
    }

    const list = $('#noticeList');
    if (list) {
      list.innerHTML = notices().map((n) =>
        `<li class="notice-${n.tone}"><i></i>${esc(n.text)}</li>`).join('');
    }
  }


  /* 访客右栏：不显示任何演示数据 */
  function renderGuestRail() {
    stopWalletAnimation();
    const set = (sel, fn) => { const el = $(sel); if (el) fn(el); };
    set('#walletNum', (el) => { el.textContent = '0'; });
    set('#walletSub', (el) => { el.textContent = '≈ ¥0.0'; });
    set('#walletStreak', (el) => { el.textContent = '🔥 0 天连续'; });
    set('#walletMonth', (el) => { el.textContent = '本月 +0'; });
    set('#verifyCard', (el) => { el.hidden = true; });
    set('#noticeList', (el) => {
      el.innerHTML =
        '<li class="notice-ok"><i></i>还没有账号，先随便逛逛</li>' +
        '<li><i></i>注册后这里会提醒你今天还差几件事</li>';
    });
  }

  function renderAll() {
    renderToday();
    renderRail();
    if (document.body.dataset.view !== 'today') renderView(document.body.dataset.view);
    mountZoowyDock();
  }

  /* ═══════════════════════════════════════════════════════
     打卡弹层
     ═══════════════════════════════════════════════════════ */
  const DURATIONS = [15, 30, 45, 60];

  function openCheckin(goalId, instant) {
    if (!guard('打卡需要先登录，记下来才会真的存住。')) return;
    const uid = store.currentUser;
    const goal = goalOf(goalId);
    if (!goal) return;
    const inWin = isWindowNow(goal);
    let minutes = goal.durationMin;
    let note = '';

    const body = `
      <div class="ck-goal">
        <span class="ck-emoji">${goal.emoji || '🌱'}</span>
        <div><b>${esc(goal.title)}</b><small>${esc(goal.desc || '')}</small></div>
      </div>
      <p class="ck-label">这次花了多久</p>
      <div class="ck-chips">
        ${DURATIONS.map((d) => `<button class="chip-btn${d === minutes ? ' is-on' : ''}" type="button" data-min="${d}">${d} 分钟</button>`).join('')}
        <span class="ck-stepper">
          <button type="button" data-step="-5" aria-label="减 5 分钟">−</button>
          <b id="ckMin">${minutes}</b>
          <button type="button" data-step="5" aria-label="加 5 分钟">+</button>
        </span>
      </div>
      <p class="ck-warn" id="ckWarn" hidden></p>
      <label class="ck-field">一句备注（可选）
        <input id="ckNote" type="text" maxlength="80" placeholder="比如：比平时多背了一组"/>
      </label>
      <div class="ck-evidence">
        <span class="ck-label" style="margin:0">附个证据（可选）</span>
        <div class="ev-row">
          <button class="chip-btn ev-btn" type="button" data-ev="photo">📷 拍张照</button>
          <button class="chip-btn ev-btn" type="button" data-ev="file">📄 传个文件</button>
          <span class="ev-picked" id="evPicked"></span>
        </div>
        <p class="fg-note">证据只是给对方的参考，不影响积分。</p>
      </div>
      <div class="ck-preview">
        <span>这次可得</span>
        <b id="ckPts">+${calcPoints(goal, minutes, inWin)}</b>
        <small id="ckHint">${inWin ? '在打卡窗口内，+10%' : (goal.windowStart ? `窗口 ${goal.windowStart}–${goal.windowEnd}，现在不在窗口内` : '')}</small>
      </div>`;

    const s = openSheet({
      title: '打卡',
      body,
      actions: `<button class="text-btn" type="button" data-cancel>取消</button>
        <button class="wood-btn" type="button" data-ok><span class="btn-ico" data-icon="check" data-icon-kind="mono"></span>提交打卡</button>`,
    });

    const refresh = () => {
      $('#ckMin', s.el).textContent = minutes;
      $('#ckPts', s.el).textContent = `+${calcPoints(goal, minutes, inWin)}`;
      const dev = minutes / goal.durationMin;
      const warn = $('#ckWarn', s.el);
      if (dev > 1.5) { warn.hidden = false; warn.textContent = `比平时多了一倍多，对方可能会问一句。`; }
      else if (dev < 0.5) { warn.hidden = false; warn.textContent = '比设定时长少了一半，积分会按实际时长算。'; }
      else warn.hidden = true;
      $$('.chip-btn', s.el).forEach((b) => b.classList.toggle('is-on', Number(b.dataset.min) === minutes));
    };

    let evidence = '';
    s.el.addEventListener('click', (e) => {
      const ev = e.target.closest('[data-ev]');
      if (ev) {
        evidence = ev.dataset.ev === 'photo' ? '照片 1 张' : '文件 1 个';
        $$('.ev-btn', s.el).forEach((b) => b.classList.toggle('is-on', b === ev));
        const picked = $('#evPicked', s.el);
        if (picked) picked.textContent = `已附：${evidence}`;
        return;
      }
      const chip = e.target.closest('.chip-btn');
      if (chip) { minutes = Number(chip.dataset.min); refresh(); return; }
      const step = e.target.closest('[data-step]');
      if (step) { minutes = Math.max(1, Math.min(1440, minutes + Number(step.dataset.step))); refresh(); }
    });
    $('[data-cancel]', s.el).addEventListener('click', () => s.close());
    $('[data-ok]', s.el).addEventListener('click', async () => {
      const btn = $('[data-ok]', s.el);
      if (btn) { btn.disabled = true; btn.textContent = '提交中…'; }
      note = $('#ckNote', s.el).value.trim();
      const res = await doCheckin(goal, minutes, note, inWin, evidence);
      if (!res || !res.ok) {
        if (btn) { btn.disabled = false; btn.textContent = '提交打卡'; }
        toast((res && res.msg) || '打卡失败');
        return;
      }
      s.close();
      toast(`「${goal.title}」已提交，等对方审核后 +${res.points} 分`);
    });

    if (instant) {
      // 长按秒打卡：用预填时长直接提交
      doCheckin(goal, goal.durationMin, '', inWin).then((res) => {
        if (res && res.ok) toast(`「${goal.title}」已提交，等对方审核后 +${res.points} 分`);
      });
    }
  }

  /* 打卡：进入待审核，积分不入账，等对方通过 */
  /* 打卡：调接口提交，成功后重新拉取数据 */
  async function doCheckin(goal, minutes, note, inWin, evidence) {
    const uid = store.currentUser;
    const today = todayKey();
    if (!dueToday(goal, today)) return { ok: false, msg: '今天不需要打卡' };
    if (checkOf(goal.id, uid, today)) return { ok: false, msg: '今天已经通过审核了' };
    if (pendingCheckOf(goal.id, uid, today)) return { ok: false, msg: '今天已经提交过，等对方审核' };

    const points = calcPoints(goal, minutes, inWin);
    try {
      await API.checkin(goal.id, {
        duration_min: minutes,
        evidence_text: note || '',
      });
      await loadAll();
      return { ok: true, points, pending: true };
    } catch (e) {
      return { ok: false, msg: e.message || '打卡失败' };
    }
  }

  /* 对方审核：通过才入账 */
  /* 审核时限：超过这个时间未处理，自动通过 */
  const REVIEW_WINDOW_MS = 24 * 3600 * 1000;

  /* 真正入账（手动通过 / 自动通过共用） */
  function creditCheck(c, auto) {
    if (!c || c.status !== 'pending') return false;
    c.status = 'credited';
    c.approvedAt = Date.now();
    c.autoApproved = !!auto;
    ledgerAdd(c.userId, c.points, 'checkin', `打卡${c.note ? ' · ' + c.note : ''}`, c.goalId);

    // 入账后结算连续里程碑
    const streak = streakOf(c.goalId, c.userId);
    const bonus = CFG.milestones.find((m) => m.n === streak);
    if (bonus) ledgerAdd(c.userId, bonus.p, 'streak_bonus', `连续 ${bonus.n} 天奖励`, c.goalId);
    return true;
  }

  async function approveCheck(checkId) {
    const c = store.checks.find((x) => x.id === checkId);
    if (!c || c.status !== 'pending') return;
    // 后端通过打卡审核走 reject 的反向接口；当前用本地入账 + 刷新
    if (!creditCheck(c, false)) return;
    renderAll();
    toast('已通过');
  }

  /* 扫描所有待审核打卡，超时的自动通过；返回自动通过的条数 */
  function sweepAutoApprove(quiet) {
    const now = Date.now();
    const expired = store.checks.filter(
      (c) => c.status === 'pending' && now - c.at >= REVIEW_WINDOW_MS
    );
    if (!expired.length) return 0;
    expired.forEach((c) => creditCheck(c, true));
    renderAll();
    if (!quiet) {
      const names = [...new Set(expired.map((c) => userById(c.userId).name))].join('、');
      toast(`${expired.length} 条打卡超过 24 小时未审核，已自动通过（${names}）`);
    }
    return expired.length;
  }

  /* 剩余审核时间，用于界面提示 */
  function reviewLeftMs(c) {
    return Math.max(0, REVIEW_WINDOW_MS - (Date.now() - c.at));
  }
  function reviewLeftText(c) {
    const ms = reviewLeftMs(c);
    if (ms <= 0) return '即将自动通过';
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    return h >= 1 ? `${h} 小时后自动通过` : `${m} 分钟后自动通过`;
  }

  /* 对方驳回：不入账，记录理由 */
  async function rejectCheck(checkId, reason) {
    try {
      await API.rejectCheckin(checkId, reason);
      await loadAll();
      toast('已驳回，这次不计分');
    } catch (e) {
      toast(e.message || '驳回失败');
    }
  }

  async function revokeCheck(checkId, silent) {
    try {
      await API.revokeCheckin(checkId);
      await loadAll();
      if (!silent) toast('已撤回');
    } catch (e) {
      toast(e.message || '撤回失败');
    }
  }


  /* ═══════════════════════════════════════════════════════
     打卡审核（对方视角）
     ═══════════════════════════════════════════════════════ */
  function openCheckReview(checkId) {
    const c = store.checks.find((x) => x.id === checkId);
    if (!c || c.status !== 'pending') return;
    const g = goalOf(c.goalId);
    const who = userById(c.userId);
    const s = openSheet({
      title: '审核这次打卡',
      width: 460,
      body: `
        <div class="ck-goal">
          <span class="ck-emoji">${g ? (g.emoji || '🌱') : '🌱'}</span>
          <div><b>${esc(g ? g.title : '打卡')}</b>
            <small>${esc(who.name)} · ${c.date.slice(5)} · ${c.minutes} 分钟 · 通过后 +${c.points} 分</small></div>
        </div>
        ${c.note ? `<div class="vf-block"><p class="fg-label">备注</p><p class="vf-text">${esc(c.note)}</p></div>` : ''}
        ${c.evidence ? `<div class="vf-block"><p class="fg-label">证据</p><p class="vf-text">${esc(c.evidence)}</p></div>` : ''}
        <p class="guest-tip">${reviewLeftText(c)}。不处理的话会自动通过，不会卡住对方的连续记录。</p>
        <label class="fg-field">驳回理由（只在驳回时填）
          <input id="ckReason" type="text" maxlength="80" placeholder="比如：今天没看到你打卡"/>
        </label>`,
      actions: `<button class="text-btn" type="button" data-cancel>稍后</button>
        <button class="text-btn" type="button" data-reject>驳回</button>
        <button class="wood-btn" type="button" data-approve>通过，入账</button>`,
    });
    $('[data-cancel]', s.el).addEventListener('click', () => s.close());
    $('[data-approve]', s.el).addEventListener('click', () => {
      s.close();
      approveCheck(checkId);
    });
    $('[data-reject]', s.el).addEventListener('click', () => {
      const reason = ($('#ckReason', s.el).value || '').trim();
      if (!reason) { toast('驳回要写一句理由'); return; }
      s.close();
      rejectCheck(checkId, reason);
    });
  }

  /* ═══════════════════════════════════════════════════════
     目标表单
     ═══════════════════════════════════════════════════════ */
  const EMOJIS = ['🌱', '📖', '💧', '🏃', '🌙', '🎸', '🧘', '🥗', '✍️', '🎨', '🧹', '💊', '📷', '🎧', '🪴', '☀️'];

  function openGoalForm(goalId, type) {
    if (!guard('建目标要先登录，建好后两个人都能看见。')) return;
    const editing = goalId ? goalOf(goalId) : null;
    const g = editing || {
      type: type || 'daily', ownerId: store.currentUser, emoji: '🌱', title: '', desc: '',
      freqMode: 'daily', freqN: 3, weekdays: [1, 3, 5], durationMin: 30, difficulty: 3,
      windowStart: '', windowEnd: '', startDate: todayKey(), endDate: '',
      customPoints: 0, estTotalMin: 120, status: 'draft',
    };

    const freqLabel = { daily: '每日', weekly: '每周 N 次', weekdays: '指定星期' };
    const body = `
      <div class="fg-tabs">
        <button class="fg-tab${g.type === 'daily' ? ' is-on' : ''}" type="button" data-type="daily">日常习惯</button>
        <button class="fg-tab${g.type === 'stage' ? ' is-on' : ''}" type="button" data-type="stage">小目标</button>
      </div>
      <label class="fg-field">名字
        <input id="fgTitle" type="text" maxlength="30" placeholder="比如：每天散步 20 分钟" value="${esc(g.title)}"/>
      </label>
      <div class="fg-emojis">
        ${EMOJIS.map((e) => `<button class="fg-emoji${e === g.emoji ? ' is-on' : ''}" type="button" data-emoji="${e}">${e}</button>`).join('')}
      </div>
      <label class="fg-field">做到什么算数
        <input id="fgDesc" type="text" maxlength="120" placeholder="写清楚一点，对方才好验收" value="${esc(g.desc || '')}"/>
      </label>

      <div id="fgDaily" ${g.type === 'stage' ? 'hidden' : ''}>
        <p class="fg-label">频率</p>
        <div class="fg-chips">
          ${Object.keys(freqLabel).map((k) => `<button class="chip-btn${g.freqMode === k ? ' is-on' : ''}" type="button" data-freq="${k}">${freqLabel[k]}</button>`).join('')}
        </div>
        <div class="fg-weekly" id="fgWeekly" ${g.freqMode !== 'weekly' ? 'hidden' : ''}>
          每周 <span class="ck-stepper"><button type="button" data-fn="-1">−</button><b id="fgN">${g.freqN}</b><button type="button" data-fn="1">+</button></span> 次
        </div>
        <div class="fg-weekdays" id="fgWeekdays" ${g.freqMode !== 'weekdays' ? 'hidden' : ''}>
          ${[1, 2, 3, 4, 5, 6, 0].map((d) => `<button class="wd-btn${(g.weekdays || []).includes(d) ? ' is-on' : ''}" type="button" data-wd="${d}">${WEEK[d]}</button>`).join('')}
        </div>
        <p class="fg-label">每次时长</p>
        <div class="fg-chips">
          ${DURATIONS.map((d) => `<button class="chip-btn" type="button" data-dur="${d}">${d} 分钟</button>`).join('')}
          <span class="ck-stepper"><button type="button" data-dur-step="-5">−</button><b id="fgDur">${g.durationMin}</b><button type="button" data-dur-step="5">+</button></span>
        </div>
        <p class="fg-label">难度</p>
        <div class="fg-diff">
          <input id="fgDiff" type="range" min="1" max="5" step="1" value="${g.difficulty}"/>
          <b id="fgDiffText">${['', '很简单', '有点难度', '要专门腾时间', '比较硬', '长期专业投入'][g.difficulty]}</b>
        </div>
        <div class="fg-row2">
          <label class="fg-field">打卡窗口（可选）
            <span class="fg-time"><input id="fgWinS" type="time" value="${g.windowStart || ''}"/><input id="fgWinE" type="time" value="${g.windowEnd || ''}"/></span>
          </label>
        </div>
      </div>

      <div id="fgStage" ${g.type !== 'stage' ? 'hidden' : ''}>
        <p class="fg-label">完成标准（要能答「是 / 否」）</p>
        <input id="fgCriteria" class="fg-input" type="text" maxlength="100" placeholder="比如：初稿全文 ≥ 8000 字，导出 PDF" value="${esc(g.criteria || '')}"/>
        <p class="fg-label">预估总时长（分钟）</p>
        <div class="fg-chips">
          ${[60, 120, 240, 600, 1200].map((m) => `<button class="chip-btn" type="button" data-est="${m}">${m < 60 ? m + ' 分' : (m / 60) + ' 小时'}</button>`).join('')}
          <span class="ck-stepper"><button type="button" data-est-step="-30">−</button><b id="fgEst">${g.estTotalMin}</b><button type="button" data-est-step="30">+</button></span>
        </div>
        <p class="fg-label">难度</p>
        <div class="fg-diff">
          <input id="fgDiff2" type="range" min="1" max="5" step="1" value="${g.difficulty}"/>
          <b id="fgDiffText2">${['', '很简单', '有点难度', '要专门腾时间', '比较硬', '长期专业投入'][g.difficulty]}</b>
        </div>
      </div>

      <div class="fg-row2">
        <label class="fg-field">开始
          <input id="fgStart" type="date" value="${g.startDate || todayKey()}"/>
        </label>
        <label class="fg-field"><span id="fgEndLabel">${g.type === 'stage' ? '截止' : '结束（可留空）'}</span>
          <input id="fgEnd" type="date" value="${g.endDate || ''}"/>
        </label>
      </div>

      <div class="fg-preview" id="fgPreview"></div>`;

    const s = openSheet({
      title: editing ? '编辑目标' : '新建目标',
      body,
      width: 560,
      actions: `${editing ? '<button class="text-btn" type="button" data-abandon>放弃这个目标</button>' : ''}
        <button class="text-btn" type="button" data-cancel>取消</button>
        <button class="wood-btn" type="button" data-ok>${editing ? '保存' : '建目标'}</button>`,
    });

    const st = {
      type: g.type, freqMode: g.freqMode, freqN: g.freqN, weekdays: [...(g.weekdays || [])],
      durationMin: g.durationMin, difficulty: g.difficulty, estTotalMin: g.estTotalMin,
    };

    const preview = () => {
      const box = $('#fgPreview', s.el);
      if (st.type === 'stage') {
        const pts = Math.min(Math.round(st.estTotalMin * 0.5 * CFG.difficulty[st.difficulty]), 1200);
        box.innerHTML = `<span>完成后可得</span><b>+${pts}</b><small>小目标由对方验收后才入账</small>`;
        return;
      }
      const draft = { ...g, ...st };
      const pts = calcPoints(draft, st.durationMin, !!draft.windowStart);
      const r = ratioOf(draft, pts);
      let warn = '';
      if (r > 0.85) warn = '<em class="is-high">性价比偏高，对方可能会问一句</em>';
      else if (r < 0.35) warn = '<em class="is-low">累活给低价，要不要核一下时长或难度</em>';
      box.innerHTML = `<span>每次可得</span><b>+${pts}</b><small>${warn || '按当前配置计算，可在「我的」里调系数'}</small>`;
    };

    const sync = () => {
      $('#fgDaily', s.el).hidden = st.type !== 'daily';
      $('#fgStage', s.el).hidden = st.type !== 'stage';
      $$('.fg-tab', s.el).forEach((b) => b.classList.toggle('is-on', b.dataset.type === st.type));
      $('#fgEndLabel', s.el).textContent = st.type === 'stage' ? '截止' : '结束（可留空）';
      $('#fgWeekly', s.el).hidden = st.freqMode !== 'weekly';
      $('#fgWeekdays', s.el).hidden = st.freqMode !== 'weekdays';
      $('#fgN', s.el).textContent = st.freqN;
      $('#fgDur', s.el).textContent = st.durationMin;
      $('#fgEst', s.el).textContent = st.estTotalMin;
      $$('.chip-btn', s.el).forEach((b) => {
        if (b.dataset.freq) b.classList.toggle('is-on', b.dataset.freq === st.freqMode);
        if (b.dataset.dur) b.classList.toggle('is-on', Number(b.dataset.dur) === st.durationMin);
        if (b.dataset.est) b.classList.toggle('is-on', Number(b.dataset.est) === st.estTotalMin);
      });
      $$('.wd-btn', s.el).forEach((b) => b.classList.toggle('is-on', st.weekdays.includes(Number(b.dataset.wd))));
      $('#fgDiff', s.el).value = st.difficulty;
      $('#fgDiff2', s.el).value = st.difficulty;
      const txt = ['', '很简单', '有点难度', '要专门腾时间', '比较硬', '长期专业投入'][st.difficulty];
      $('#fgDiffText', s.el).textContent = txt;
      $('#fgDiffText2', s.el).textContent = txt;
      preview();
    };

    s.el.addEventListener('click', (e) => {
      const t = e.target;
      if (t.closest('[data-type]')) { st.type = t.closest('[data-type]').dataset.type; sync(); return; }
      if (t.closest('[data-freq]')) { st.freqMode = t.closest('[data-freq]').dataset.freq; sync(); return; }
      if (t.closest('[data-wd]')) {
        const d = Number(t.closest('[data-wd]').dataset.wd);
        st.weekdays = st.weekdays.includes(d) ? st.weekdays.filter((x) => x !== d) : [...st.weekdays, d].sort();
        sync(); return;
      }
      if (t.closest('[data-dur]')) { st.durationMin = Number(t.closest('[data-dur]').dataset.dur); sync(); return; }
      if (t.closest('[data-est]')) { st.estTotalMin = Number(t.closest('[data-est]').dataset.est); sync(); return; }
      const fn = t.closest('[data-fn]'); if (fn) { st.freqN = Math.max(1, Math.min(7, st.freqN + Number(fn.dataset.fn))); sync(); return; }
      const durStepBtn = t.closest('[data-dur-step]');
      if (durStepBtn) {
        st.durationMin = Math.max(5, Math.min(240, st.durationMin + Number(durStepBtn.dataset.durStep)));
        sync(); return;
      }
      const es = t.closest('[data-est-step]'); if (es) { st.estTotalMin = Math.max(30, Math.min(6000, st.estTotalMin + Number(es.dataset.estStep))); sync(); return; }
      const em = t.closest('[data-emoji]');
      if (em) { $$('.fg-emoji', s.el).forEach((b) => b.classList.toggle('is-on', b === em)); return; }
    });
    $('#fgDiff', s.el).addEventListener('input', (e) => { st.difficulty = Number(e.target.value); sync(); });
    $('#fgDiff2', s.el).addEventListener('input', (e) => { st.difficulty = Number(e.target.value); sync(); });
    $('#fgWinS', s.el).addEventListener('input', preview);
    $('#fgWinE', s.el).addEventListener('input', preview);

    $('[data-cancel]', s.el).addEventListener('click', () => s.close());
    const ab = $('[data-abandon]', s.el);
    if (ab) ab.addEventListener('click', async () => {
      const yes = await confirmSheet({
        title: '放弃这个目标', danger: true, confirmText: '放弃',
        text: '已得的积分会保留，但连续记录会断，之后不再出现在今日待办里。',
      });
      if (!yes) return;
      goalOf(goalId).status = 'abandoned';
      s.close(); renderAll(); toast('目标已放弃，记录保留');
    });

    $('[data-ok]', s.el).addEventListener('click', async () => {
      const title = $('#fgTitle', s.el).value.trim();
      if (!title) { $('#fgTitle', s.el).focus(); toast('先给目标起个名字'); return; }
      if (st.type === 'weekdays' && !st.weekdays.length) { toast('至少选一天'); return; }
      const emojiEl = $('.fg-emoji.is-on', s.el);
      const criteriaVal = (($('#fgCriteria', s.el) || {}).value || '').trim();
      // 小目标必须写验收标准（后端也校验，这里先在前端拦一下，体验更好）
      if (st.type === 'stage' && !criteriaVal) { const el = $('#fgCriteria', s.el); if (el) el.focus(); toast('小目标要写清验收标准'); return; }
      const payload = {
        type: st.type, title, emoji: emojiEl ? emojiEl.dataset.emoji : '🌱',
        desc: $('#fgDesc', s.el).value.trim(),
        freqMode: st.freqMode, freqN: st.freqN, weekdays: st.weekdays,
        durationMin: st.durationMin, difficulty: st.difficulty,
        windowStart: $('#fgWinS', s.el).value, windowEnd: $('#fgWinE', s.el).value,
        startDate: $('#fgStart', s.el).value || todayKey(),
        endDate: $('#fgEnd', s.el).value,
        estTotalMin: st.estTotalMin,
        criteria: criteriaVal,
      };
      const apiPayload = {
        type: payload.type,
        title: payload.title,
        emoji: payload.emoji,
        description: payload.desc || '',
        duration_min: payload.durationMin,
        difficulty: payload.difficulty,
        freq_mode: payload.freqMode,
        freq_n: payload.freqN,
        weekdays: payload.weekdays,
        window_start: payload.windowStart || '',
        window_end: payload.windowEnd || '',
        ...(payload.customPoints > 0 ? { custom_points: payload.customPoints } : {}),
        est_total_min: payload.estTotalMin,
        accept_criteria: payload.criteria || '',
        start_date: payload.startDate,
        end_date: payload.endDate || '',
      };
      const okBtn = $('[data-ok]', s.el);
      if (okBtn) okBtn.disabled = true;
      try {
        if (editing) await API.updateGoal(editing.id, apiPayload);
        else await API.createGoal(apiPayload);
        s.close();
        await loadAll();
        renderAll();
        toast(editing ? `「${title}」已保存` : `「${title}」已加入${payload.type === 'stage' ? '小目标' : '今日待办'}`);
      } catch (e) {
        // 失败：留着弹层让用户改，只提示错误，不再误报“已加入”
        if (okBtn) okBtn.disabled = false;
        toast(e.message || '保存失败');
      }
    });

    sync();
  }
  /* ═══════════════════════════════════════════════════════
     验收
     ═══════════════════════════════════════════════════════ */
  function openSubmitVerify(goalId) {
    if (!guard('提交审核要先登录。')) return;
    const goal = goalOf(goalId);
    if (!goal) return;
    const s = openSheet({
      title: '提交审核',
      width: 520,
      body: `
        <div class="ck-goal">
          <span class="ck-emoji">${goal.emoji || '🏁'}</span>
          <div><b>${esc(goal.title)}</b><small>完成后 +${stagePoints(goal)} 分</small></div>
        </div>
        <p class="fg-label">自述（必填，对方靠这个判断）</p>
        <textarea id="vfStatement" class="fg-input" rows="3" maxlength="300" placeholder="做到哪一步了，怎么证明"></textarea>
        <p class="fg-label">证据（文字描述）</p>
        <input id="vfEvidence" class="fg-input" type="text" maxlength="120" placeholder="比如：照片 2 张、导出 PDF 一份"/>`,
      actions: `<button class="text-btn" type="button" data-cancel>取消</button>
        <button class="wood-btn" type="button" data-ok>提交给对方</button>`,
    });
    $('[data-cancel]', s.el).addEventListener('click', () => s.close());
    $('[data-ok]', s.el).addEventListener('click', async () => {
      const stmt = $('#vfStatement', s.el).value.trim();
      if (stmt.length < 8) { toast('自述再写具体一点，至少 8 个字'); return; }
      const btn = $('[data-ok]', s.el);
      if (btn) { btn.disabled = true; btn.textContent = '提交中…'; }
      try {
        await API.submitVerify(goalId, {
          self_statement: stmt,
          evidence_text: $('#vfEvidence', s.el).value.trim(),
        });
        s.close();
        await loadAll();
        toast('已提交，等对方确认');
      } catch (e) {
        if (btn) { btn.disabled = false; btn.textContent = '提交给对方'; }
        toast(e.message || '提交失败');
      }
    });
  }

  function openVerifyDecision(vid) {
    const v = (store.verifications || []).find((x) => String(x.id) === String(vid));
    if (!v) { toast('这条验收记录不存在'); return; }
    const goal = goalOf(v.goalId);
    const submitter = userById(v.userId) || { name: '对方' };
    const s = openSheet({
      title: '审核详情',
      width: 520,
      body: `
        <div class="ck-goal">
          <span class="ck-emoji">${goal ? (goal.emoji || '🏁') : '🏁'}</span>
          <div><b>${esc(goal ? goal.title : '目标')}</b><small>${esc(submitter.name)} · 第 ${v.submitCount || 1} 次提交</small></div>
        </div>
        ${v.selfStatement ? `<div class="vf-block"><p class="fg-label">自述</p><p class="vf-text">${esc(v.selfStatement)}</p></div>` : ''}
        ${v.evidence ? `<div class="vf-block"><p class="fg-label">证据</p><p class="vf-text">${esc(v.evidence)}</p></div>` : ''}
        ${goal && goal.criteria ? `<div class="vf-block"><p class="fg-label">完成标准</p><p class="vf-text">${esc(goal.criteria)}</p></div>` : ''}
        ${v.status === 'pending' ? `<label class="fg-field">驳回理由（只在驳回时填）
          <input id="vfReason" type="text" maxlength="80" placeholder="比如：照片看不清完成度"/></label>` : ''}`,
      actions: v.status === 'pending'
        ? `<button class="text-btn" type="button" data-cancel>稍后</button>
           <button class="text-btn" type="button" data-reject>驳回</button>
           <button class="wood-btn" type="button" data-approve>通过，入账</button>`
        : `<button class="text-btn" type="button" data-cancel>关闭</button>`,
    });
    $('[data-cancel]', s.el).addEventListener('click', () => s.close());

    const ap = $('[data-approve]', s.el);
    if (ap) ap.addEventListener('click', async () => {
      if (ap.disabled) return;
      ap.disabled = true; ap.textContent = '处理中…';
      try {
        await API.approveVerification(vid);
        s.close();
        await loadAll();
        toast('已通过');
      } catch (e) {
        ap.disabled = false; ap.textContent = '通过，入账';
        toast(e.message || '操作失败');
      }
    });

    const rj = $('[data-reject]', s.el);
    if (rj) rj.addEventListener('click', async () => {
      const reason = ($('#vfReason', s.el).value || '').trim();
      if (!reason) { toast('驳回要写个理由，1–200 字'); return; }
      if (rj.disabled) return;
      rj.disabled = true; rj.textContent = '处理中…';
      try {
        await API.rejectVerification(vid, reason);
        s.close();
        await loadAll();
        toast('已驳回');
      } catch (e) {
        rj.disabled = false; rj.textContent = '驳回';
        toast(e.message || '操作失败');
      }
    });
  }

  /* ═══════════════════════════════════════════════════════
     愿望单
     ═══════════════════════════════════════════════════════ */
  function wishState(w) {
    const uid = store.currentUser;
    const bal = balanceOf(uid);
    const last = store.redemptions.filter((r) => r.wishId === w.id && r.status !== 'cancelled').sort((a, b) => b.appliedAt - a.appliedAt)[0];
    if (last && w.cooldown && Date.now() - last.appliedAt < w.cooldown * 86400000) {
      const left = Math.ceil((w.cooldown * 86400000 - (Date.now() - last.appliedAt)) / 86400000);
      return { kind: 'cooldown', label: `冷却中 ${left} 天`, ok: false };
    }
    if (bal < w.pointsCost) return { kind: 'short', label: `差 ${fmt(w.pointsCost - bal)} 分`, ok: false };
    return { kind: 'ok', label: '兑换', ok: true };
  }

  function openWishForm(wid) {
    if (!guard('加愿望要先登录。')) return;
    const w = wid ? store.wishes.find((x) => String(x.id) === String(wid)) : null;
    const base = w || { kind: 'goods', title: '', emoji: '🎁', priceCny: 100, pointsCost: 1000, cooldown: 0, status: 'active', desc: '' };
    const s = openSheet({
      title: w ? '编辑愿望' : '新的愿望',
      width: 520,
      body: `
        <div class="fg-tabs">
          <button class="fg-tab${base.kind === 'goods' ? ' is-on' : ''}" type="button" data-kind="goods">商品</button>
          <button class="fg-tab${base.kind === 'event' ? ' is-on' : ''}" type="button" data-kind="event">事件</button>
        </div>
        <label class="fg-field">愿望名字
          <input id="wfTitle" type="text" maxlength="20" value="${esc(base.title)}" placeholder="比如：一台拍立得"/>
        </label>
        <div class="fg-emojis">
          ${['🎁', '♨️', '📷', '🎬', '🍰', '🧋', '🎮', '🏃', '✈️', '🛟'].map((e) => `<button class="fg-emoji${e === base.emoji ? ' is-on' : ''}" type="button" data-emoji="${e}">${e}</button>`).join('')}
        </div>
        <div id="wfGoods">
          <div class="fg-row2">
            <label class="fg-field">参考价（元）
              <input id="wfPrice" type="number" min="1" max="99999" value="${base.priceCny || 100}"/>
            </label>
            <label class="fg-field">积分价
              <input id="wfPoints" type="number" min="10" max="99999" value="${base.pointsCost || 1000}"/>
            </label>
          </div>
          <p class="fg-note">默认按 1 元 = 10 分换算，可以改。</p>
        </div>
        <div id="wfEvent" ${base.kind !== 'event' ? 'hidden' : ''}>
          <div class="fg-row2">
            <label class="fg-field">积分价
              <input id="wfPoints2" type="number" min="10" max="99999" value="${base.pointsCost || 300}"/>
            </label>
            <label class="fg-field">有效天数
              <input id="wfValid" type="number" min="1" max="365" value="${base.validDays || 30}"/>
            </label>
          </div>
          <p class="fg-note">事件类要占用对方的时间，需要对方确认才扣分。</p>
        </div>`,
      actions: `<button class="text-btn" type="button" data-cancel>取消</button>${w ? '<button class="text-btn wish-del-btn" type="button" data-wish-del>删除</button>' : ''}
        <button class="wood-btn" type="button" data-ok>${w ? '保存' : '加进愿望单'}</button>`,
    });
    let kind = base.kind;
    s.el.addEventListener('click', (e) => {
      const k = e.target.closest('[data-kind]');
      if (k) {
        kind = k.dataset.kind;
        $$('.fg-tab', s.el).forEach((b) => b.classList.toggle('is-on', b.dataset.kind === kind));
        $('#wfGoods', s.el).hidden = kind !== 'goods';
        $('#wfEvent', s.el).hidden = kind !== 'event';
      }
      const em = e.target.closest('[data-emoji]');
      if (em) $$('.fg-emoji', s.el).forEach((b) => b.classList.toggle('is-on', b === em));
    });
    $('#wfPrice', s.el).addEventListener('input', (e) => {
      const v = Number(e.target.value);
      if (v > 0) $('#wfPoints', s.el).value = v * 10;
    });
    const delBtn = $('[data-wish-del]', s.el);
    if (delBtn) delBtn.addEventListener('click', async () => {
      const yes = await confirmSheet({
        title: '删除这个愿望',
        text: `确定删除「${esc(w.title)}」吗？兑换记录会保留，它不再出现在愿望单里。`,
        confirmText: '删除', danger: true,
      });
      if (!yes) return;
      try {
        await API.deleteWish(w.id);
        s.close();
        await loadAll();
        renderAll();
        toast('已删除');
      } catch (e) { toast(e.message || '删除失败'); }
    });
    $('[data-cancel]', s.el).addEventListener('click', () => s.close());
    $('[data-ok]', s.el).addEventListener('click', async () => {
      const title = $('#wfTitle', s.el).value.trim();
      if (!title) { toast('先给愿望起个名字'); return; }
      const em = $('.fg-emoji.is-on', s.el);
      const payload = {
        kind, title, emoji: em ? em.dataset.emoji : '🎁',
        pointsCost: Number((kind === 'goods' ? $('#wfPoints', s.el) : $('#wfPoints2', s.el)).value) || 100,
        priceCny: kind === 'goods' ? Number($('#wfPrice', s.el).value) || 0 : 0,
        validDays: kind === 'event' ? Number($('#wfValid', s.el).value) || 30 : 0,
        needConfirm: kind === 'event' && !/豁免/.test(title),
        cooldown: base.cooldown || 0, status: 'active',
        ownerId: store.currentUser,
      };
      const apiPayload = {
        category: payload.kind === 'goods' ? 'goods' : 'event',
        title: payload.title,
        description: payload.desc || '',
        emoji: payload.emoji,
        price_cny: payload.priceCny || 0,
        points_cost: payload.pointsCost,
        cooldown_days: payload.cooldown || 0,
        valid_days: payload.validDays || 0,
        need_confirm: payload.needConfirm ? 1 : 0,
      };
      try {
        if (w) await API.updateWish(w.id, apiPayload);
        else await API.createWish(apiPayload);
        s.close();
        await loadAll();
        toast(w ? '已保存' : `「${title}」已加入愿望单`);
      } catch (e) {
        toast(e.message || '保存失败');
      }
    });
  }
  /* ═══════════════════════════════════════════════════════
     视图渲染（目标 / 愿望单 / 我们 / 我的）
     ═══════════════════════════════════════════════════════ */
  const head = (title, desc, summary) => `<div class="view-head"><h1>${title}</h1>${desc ? `<p>${desc}</p>` : ''}<span class="view-summary">${summary}</span></div>`;
  const monthChecks = (id) => store.checks.filter((c) => c.userId === id && c.status === 'credited' && c.date.slice(0, 7) === todayKey().slice(0, 7)).length;
  const monthPoints = (id) => store.ledger.filter((l) => l.userId === id && l.delta > 0 && l.date.slice(0, 7) === todayKey().slice(0, 7)).reduce((s, l) => s + l.delta, 0);
  const bestStreak = (id) => Math.max(0, ...store.goals.filter((g) => g.ownerId === id).map((g) => streakOf(g.id, id)));

  function goalRow(goal) {
    const uid = store.currentUser;
    const pts = goal.type === 'stage' ? stagePoints(goal) : calcPoints(goal, goal.durationMin, !!goal.windowStart);
    const freq = goal.freqMode === 'daily' ? '每日' : goal.freqMode === 'weekly' ? `每周 ${goal.freqN} 次`
      : (goal.weekdays || []).map((d) => '周' + WEEK[d]).join(' / ');
    const sub = goal.type === 'stage'
      ? `${(goal.estTotalMin / 60).toFixed(0)} 小时 · 截止 ${goal.endDate || '未设'}`
      : `${goal.durationMin} 分钟 · ${freq}${goal.windowStart ? ' · ' + goal.windowStart + '–' + goal.windowEnd : ''}`;
    const badge = goal.status === 'achieved' ? ['chip-ok', '已达成', '']
      : goal.status === 'reviewing' ? ['chip-gold', '待审核', 'chip-gold']
        : goal.status === 'abandoned' ? ['chip-muted', '已放弃', 'chip-muted']
          : goal.status === 'draft' ? ['chip-muted', '草稿', 'chip-muted']
            : ['chip-muted', '进行中', 'chip-muted'];
    const action = goal.status === 'draft'
      ? `<button class="chip-btn" type="button" data-start="${goal.id}">开始</button>`
      : goal.status === 'active'
        ? (goal.type === 'stage'
          ? `<button class="chip-btn" type="button" data-submit="${goal.id}">提交审核</button>`
          : `<button class="chip-btn" type="button" data-check="${goal.id}">打卡</button>`)
        : '';
    return `<div class="goal-mini">
      <span class="ge go-emoji">${goal.emoji || '🌱'}</span>
      <span class="gm"><b>${esc(goal.title)}</b><small>${esc(sub)}</small></span>
      <span class="goal-streak">${goal.type === 'daily' ? `连续 ${streakOf(goal.id, uid)} 天` : ''}</span>
      <span class="chip ${badge[2]}">${badge[1]}</span>
      <span class="goal-pts">+${pts}</span>
      <span class="goal-act">${action}<button class="text-btn" type="button" data-edit="${goal.id}">编辑</button></span>
    </div>`;
  }

  /* ═══════════════════════════════════════════════════════
     目标页：三栏并置（月历 / 今日与小目标 / 大目标路线）
     宽屏优势：看历史、看今天、做规划同屏，不用切 tab
     ═══════════════════════════════════════════════════════ */

  /* 某天的完成情况：用于月历色阶 */
  function dayTone(uid, date) {
    // 只统计「那天就已经存在」的目标，避免后来新建的目标把历史拉成未完成
    const dayEnd = new Date(date.replace(/-/g, '/'));
    dayEnd.setHours(23, 59, 59, 999);
    const due = store.goals.filter((g) => g.ownerId === uid && g.type === 'daily' && g.status === 'active'
      && dueToday(g, date) && (g.createdAt || 0) <= dayEnd.getTime());
    if (!due.length) return { tone: 'none', due: 0, done: 0 };
    const done = due.filter((g) => checkOf(g.id, uid, date)).length;
    const pend = due.filter((g) => !checkOf(g.id, uid, date) && pendingCheckOf(g.id, uid, date)).length;
    if (done === due.length) return { tone: 'full', due: due.length, done };
    if (done > 0 || pend > 0) return { tone: 'part', due: due.length, done, pend };
    return { tone: 'miss', due: due.length, done: 0 };
  }

  /* 月历 */
  function renderCalendar(uid, cursor) {
    const today = todayKey();
    const [y, m] = cursor.split('-').map(Number);
    const first = new Date(y, m - 1, 1);
    const startWd = first.getDay();            // 0=周日
    const daysInMonth = new Date(y, m, 0).getDate();
    const prevDays = new Date(y, m - 1, 0).getDate();

    const cells = [];
    // 前置补位（上个月）
    for (let i = startWd - 1; i >= 0; i--) {
      const d = prevDays - i;
      const pm = m === 1 ? 12 : m - 1;
      const py = m === 1 ? y - 1 : y;
      cells.push({ date: `${py}-${String(pm).padStart(2, '0')}-${String(d).padStart(2, '0')}`, num: d, out: true });
    }
    // 当月
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ date: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, num: d, out: false });
    }
    // 尾部补位
    while (cells.length % 7 !== 0) {
      const d = cells.length - startWd - daysInMonth + 1;
      const nm = m === 12 ? 1 : m + 1;
      const ny = m === 12 ? y + 1 : y;
      cells.push({ date: `${ny}-${String(nm).padStart(2, '0')}-${String(d).padStart(2, '0')}`, num: d, out: true });
    }

    const cellHtml = cells.map((c, i) => {
      const t = c.out ? { tone: 'none' } : dayTone(uid, c.date);
      const isToday = c.date === today;
      const wd = i % 7;
      return `<button class="cal-cell tone-${t.tone}${c.out ? ' is-out' : ''}${isToday ? ' is-today' : ''}${wd === 0 || wd === 6 ? ' is-wknd' : ''}"
        type="button" data-cal-day="${c.date}" ${c.out ? 'tabindex="-1"' : ''}>
        <span class="cal-num">${c.num}</span>
        ${t.tone !== 'none' && !c.out ? `<span class="cal-dot"></span>` : ''}
      </button>`;
    }).join('');

    return `
      <section class="wood-panel goals-col goals-cal">
        <div class="panel-head"><h2><span class="wood-tag">日历</span></h2>
          <button class="text-btn" type="button" data-cal-today>回到今天</button></div>
        <div class="cal-nav">
          <button class="cal-arrow" type="button" data-cal-prev aria-label="上个月">‹</button>
          <b class="cal-month">${y} 年 ${m} 月</b>
          <button class="cal-arrow" type="button" data-cal-next aria-label="下个月">›</button>
        </div>
        <div class="cal-weekdays">${['日', '一', '二', '三', '四', '五', '六'].map((d, i) => `<span class="${i === 0 || i === 6 ? 'is-wknd' : ''}">${d}</span>`).join('')}</div>
        <div class="cal-grid">${cellHtml}</div>
        <div class="cal-legend">
          <span>少</span>
          <i class="tone-miss"></i><i class="tone-part"></i><i class="tone-full"></i>
          <span>多</span>
        </div>
        <p class="cal-note">点某一天，右边会显示那天的日常目标。</p>
      </section>`;
  }

  /* 中间栏：某天的目标 */
  /* 日常目标（跟着选中日期走） */
  function renderDailyPanel(uid, date) {
    const isToday = date === todayKey();
    const due = store.goals.filter((g) => g.ownerId === uid && g.type === 'daily' && g.status === 'active' && dueToday(g, date));
    const rows = due.map((g) => {
      const c = checkOf(g.id, uid, date);
      const pend = pendingCheckOf(g.id, uid, date);
      const pts = calcPoints(g, g.durationMin, false);
      const yesterday = shiftDay(-1);
      let state;
      if (c) state = '<span class="day-state is-ok">已通过</span>';
      else if (pend) state = '<span class="day-state is-pend">等审核</span>';
      else if (isToday) state = `<button class="chip-btn" type="button" data-check="${g.id}">打卡</button>`;
      else if (date === yesterday && makeupLeft() > 0) state = `<button class="chip-btn" type="button" data-makeup="${g.id}:${date}">补卡</button>`;
      else state = '<span class="day-state is-miss">没打卡</span>';
      return `<div class="day-row">
        <span class="day-emoji">${g.emoji || '🌱'}</span>
        <span class="day-main"><b>${esc(g.title)}</b><small>${g.durationMin} 分钟 · +${pts} 分</small></span>
        ${state}
        <button class="row-more" type="button" data-row-menu="${g.id}" aria-label="更多操作" title="更多操作">⋯</button>
      </div>`;
    }).join('');

    const label = isToday ? '今天的日常' : date.slice(5).replace('-', ' 月 ') + ' 日';
    return `
      <section class="wood-panel goals-col goals-daily">
        <div class="panel-head">
          <h2><span class="wood-tag">${label}</span></h2>
          <button class="wood-btn wood-btn-sm" type="button" data-new-goal="daily">
            <span class="btn-ico" data-icon="plus" data-icon-kind="mono" aria-hidden="true"></span>新目标</button>
        </div>
        ${rows || emptyBlock('这天没有要打卡的目标。')}
      </section>`;
  }

  /* 小目标（一次性成果，要审核） */
  function renderStagePanel(uid) {
    const stages = store.goals.filter((g) => g.ownerId === uid && g.type === 'stage' && g.status !== 'abandoned');
    const rows = stages.map((g) => {
      const st = g.status === 'achieved' ? '已达成' : g.status === 'reviewing' ? '待审核' : g.status === 'draft' ? '草稿' : '进行中';
      const cls = g.status === 'achieved' ? 'is-ok' : g.status === 'reviewing' ? 'is-pend' : '';
      const act = g.status === 'draft'
        ? `<button class="chip-btn" type="button" data-start="${g.id}">开始</button>`
        : g.status === 'active'
          ? `<button class="chip-btn" type="button" data-submit="${g.id}">提交审核</button>` : '';
      return `<div class="day-row">
        <span class="day-emoji">${g.emoji || '🏁'}</span>
        <span class="day-main"><b>${esc(g.title)}</b><small>${(g.estTotalMin / 60).toFixed(0)} 小时 · +${stagePoints(g)} 分</small></span>
        <span class="day-state ${cls}">${st}</span>${act}
        <button class="row-more" type="button" data-row-menu="${g.id}" aria-label="更多操作" title="更多操作">⋯</button>
      </div>`;
    }).join('');

    return `
      <section class="wood-panel goals-col goals-stage">
        <div class="panel-head"><h2><span class="wood-tag wood-tag-gold">小目标</span></h2>
          <button class="text-btn" type="button" data-new-goal="stage">+ 新建</button></div>
        <p class="col-hint">一次性的成果，完成后由对方审核。</p>
        ${rows || emptyBlock('还没有小目标。一次性的成果放这里，做完由对方审核。', 'book')}
      </section>`;
  }



  /* 大目标：新建 / 编辑（走 POST / PATCH /api/biggoals） */
  function openBigGoalForm(bid) {
    const editing = bid ? store.biggoals.find((b) => String(b.id) === String(bid)) : null;
    const s = openSheet({
      title: editing ? '编辑大目标' : '新建大目标',
      width: 480,
      body: `
        <label class="fg-field">想做成什么
          <input id="bgTitle" type="text" maxlength="40" placeholder="比如：今年读完 24 本书" value="${esc(editing ? editing.title : '')}"/>
        </label>
        <label class="fg-field">一句话说明（可选）
          <input id="bgNote" type="text" maxlength="80" placeholder="比如：当前在读《人类简史》第 3 章" value="${esc(editing ? editing.note : '')}"/>
        </label>
        <label class="fg-field">挑个图标
          <div class="bg-emoji-row" id="bgEmojiRow">
            ${['🎯', '📚', '🏃', '💰', '🎸', '🌏', '🧠', '🏔️'].map((e, i) => `
              <button class="bg-emoji${(!editing && i === 0) || (editing && editing.emoji === e) ? ' is-on' : ''}"
                type="button" data-bg-emoji="${e}">${e}</button>`).join('')}
          </div>
        </label>
        <p class="fg-note">建好后可以往里加小目标，一步一步走。</p>`,
      actions: `<button class="text-btn" type="button" data-cancel>取消</button>
        <button class="wood-btn" type="button" data-ok>${editing ? '保存' : '建好了'}</button>`,
    });

    let emoji = editing ? editing.emoji : '🎯';
    s.el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-bg-emoji]');
      if (!b) return;
      emoji = b.dataset.bgEmoji;
      $$('.bg-emoji', s.el).forEach((x) => x.classList.toggle('is-on', x === b));
    });

    $('[data-cancel]', s.el).addEventListener('click', () => s.close());
    $('[data-ok]', s.el).addEventListener('click', async () => {
      const title = ($('#bgTitle', s.el).value || '').trim();
      const note = ($('#bgNote', s.el).value || '').trim();
      if (!title) { toast('先写个目标'); return; }
      const btn = $('[data-ok]', s.el);
      if (btn) { btn.disabled = true; btn.textContent = '保存中…'; }
      try {
        if (editing) {
          await API.updateBigGoal(editing.id, { title, description: note, emoji });
        } else {
          await API.createBigGoal({ title, description: note, emoji });
        }
        s.close();
        await loadAll();
        toast(editing ? '已保存' : '大目标建好了');
      } catch (e) {
        if (btn) { btn.disabled = false; btn.textContent = editing ? '保存' : '建好了'; }
        toast(e.message || '保存失败');
      }
    });
  }

  /* 大目标详情：完整路线 + 进度 + 操作 */
  function openBigDetail(bid) {
    const b = store.biggoals.find((x) => String(x.id) === String(bid));
    if (!b) return;
    const pct = b.total ? Math.round((b.done / b.total) * 100) : 0;
    const chainStatus = { planned: '未启动', released: '进行中', done: '已完成' };
    const s = openSheet({
      title: '大目标',
      width: 560,
      body: `
        <div class="bd-head">
          <span class="bd-emoji">${b.emoji || '🎯'}</span>
          <div class="bd-title"><b>${esc(b.title)}</b><small>${esc(b.note || '')}</small></div>
        </div>
        <div class="bd-progress"><span style="width:${pct}%"></span></div>
        <p class="bd-count"><b>${b.done}</b> / ${b.total} 完成 · ${pct}%</p>
        <p class="fg-label">路线（共 ${(b.chain || []).length} 步）</p>
        <div class="bd-chain">
          ${(b.chain || []).map((c, i) => `
            <div class="bd-step is-${c.status}">
              <span class="bd-step-idx">${i + 1}</span>
              <div class="bd-step-main">
                <b>${c.emoji || '📌'} ${esc(c.title)}</b>
                <small>计划 ${c.plannedDate ? c.plannedDate.slice(5).replace('-', '/') : '未排期'} · ${chainStatus[c.status] || ''}</small>
              </div>
            </div>`).join('') || '<p class="task-empty">还没有拆解。加一个小目标，这条路才有方向。</p>'}
        </div>`,
      actions: `<button class="text-btn" type="button" data-cancel>关闭</button>
        <button class="wood-btn" type="button" data-bd-add="${b.id}">+ 加个小目标</button>`,
    });
    $('[data-cancel]', s.el).addEventListener('click', () => s.close());
    $('[data-bd-add]', s.el).addEventListener('click', () => { s.close(); openChainAdd(bid); });
  }

  /* 右栏：大目标路线 */
  function renderBigGoals(uid) {
    if (!store.biggoals.length) {
      return `<section class="wood-panel goals-col goals-big">
        <div class="panel-head"><h2><span class="wood-tag">大目标</span></h2></div>
        <p class="task-empty">还没有大目标。大目标是一件长远的事，拆成几个小目标一步步做。</p>
        <button class="wood-btn wood-btn-sm" type="button" data-new-biggoal>+ 建大目标</button>
      </section>`;
    }
    const chainStatus = { planned: '未启动', released: '进行中', done: '已完成' };
    return store.biggoals.map((b) => {
      const pct = b.total ? Math.round((b.done / b.total) * 100) : 0;
      return `<section class="wood-panel goals-col goals-big">
        <div class="panel-head"><h2><span class="wood-tag">大目标</span></h2>
          <button class="row-more" type="button" data-big-menu="${b.id}" aria-label="更多操作" title="更多操作">⋯</button></div>
        <button class="big-head" type="button" data-big-open="${b.id}">
          <span class="big-emoji">${b.emoji || '🎯'}</span>
          <div class="big-title"><b>${esc(b.title)}</b><small>${esc(b.note || '')}</small></div>
          <span class="big-open-arrow" aria-hidden="true">›</span>
        </button>
        <div class="big-progress"><span style="width:${pct}%"></span></div>
        <p class="big-count"><b>${b.done}</b> / ${b.total} · ${pct}%</p>
        <p class="fg-label">路线</p>
        <div class="big-chain">
          ${(b.chain || []).map((c, i) => `
            <div class="chain-item is-${c.status}">
              <span class="chain-dot"></span>
              <div class="chain-main">
                <b>${c.emoji || '·'} ${esc(c.title)}</b>
                <small>计划 ${c.plannedDate ? c.plannedDate.slice(5).replace('-', '/') : '未排期'} · ${chainStatus[c.status] || ''}</small>
              </div>
              <button class="text-btn chain-del" type="button" data-chain-del="${b.id}:${i}">移出</button>
            </div>`).join('') || '<p class="task-empty">还没有拆解。加一个小目标，大目标才有推进的路径。</p>'}
        </div>
        <div class="big-actions">
          <button class="wood-btn wood-btn-sm" type="button" data-chain-add="${b.id}">+ 加个小目标</button>
          <button class="text-btn" type="button" data-big-shift="${b.id}">整体顺延</button>
          <button class="text-btn" type="button" data-zoowy="${b.id}">让荔子拆</button>
        </div>
      </section>`;
    }).join('');
  }


  /* 翻月 */
  function shiftMonth(delta) {
    const cur = store.calCursor || todayKey().slice(0, 7);
    const [y, m] = cur.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    store.calCursor = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    renderView('goals');
  }

  /* 往大目标路线加一个小目标 */

  /* ── 补卡：仅昨天、每月 2 次、积分 0.8 折，不计时段加成 ── */
  const MAKEUP_MONTH_LIMIT = 2;
  function makeupUsedThisMonth(uid) {
    const ym = todayKey().slice(0, 7);
    return store.checks.filter((c) => c.userId === uid && c.isMakeup && c.date.slice(0, 7) === ym).length;
  }
  function makeupLeft() {
    return Math.max(0, MAKEUP_MONTH_LIMIT - makeupUsedThisMonth(store.currentUser));
  }

  function openMakeup(goalId, date) {
    if (!guard('补卡要先登录。')) return;
    const uid = store.currentUser;
    const goal = goalOf(goalId);
    if (!goal) return;
    if (date !== shiftDay(-1)) { toast('只能补昨天'); return; }
    if (checkOf(goalId, uid, date) || pendingCheckOf(goalId, uid, date)) { toast('这天已经打过卡了'); return; }
    const left = makeupLeft();
    if (left <= 0) { toast('这个月的补卡用完了（每月 2 次）'); return; }

    // 补卡积分：B × D × F × 0.8，不计时段加成
    const base = calcPoints(goal, goal.durationMin, false);
    const pts = Math.max(1, Math.round(base * 0.8));

    const s = openSheet({
      title: '补卡',
      width: 440,
      body: `
        <div class="ck-goal">
          <span class="ck-emoji">${goal.emoji || '🌱'}</span>
          <div><b>${esc(goal.title)}</b><small>补 ${date.slice(5).replace('-', ' 月 ')} 日 · 这个月还能补 ${left} 次</small></div>
        </div>
        <p class="guest-tip">补卡按 0.8 折计分，不加时段加成，连续记录可以接上。</p>
        <div class="ck-preview"><span>这次可得</span><b>+${pts}</b><small>原价 ${base} 分 × 0.8</small></div>`,
      actions: `<button class="text-btn" type="button" data-cancel>算了</button>
        <button class="wood-btn" type="button" data-ok>确认补卡</button>`,
    });
    $('[data-cancel]', s.el).addEventListener('click', () => s.close());
    $('[data-ok]', s.el).addEventListener('click', async () => {
      try {
        await API.checkin(goalId, { duration_min: goal.durationMin, evidence_text: '补卡', is_makeup: true });
        s.close();
        await loadAll();
        toast(`已补 ${date.slice(5)} 的卡`);
      } catch (e) {
        toast(e.message || '补卡失败');
      }
    });
  }

  function openChainAdd(bid) {
    const b = store.biggoals.find((x) => String(x.id) === String(bid));
    if (!b) return;
    const s = openSheet({
      title: '加个小目标',
      width: 460,
      body: `
        <p class="sheet-text">大目标「${esc(b.title)}」拆出的一步。写清楚做完什么样算完成。</p>
        <label class="fg-field">这一步做什么
          <input id="chainTitle" type="text" maxlength="30" placeholder="比如：读完《人类简史》"/>
        </label>
        <label class="fg-field">计划哪天做
          <input id="chainDate" type="date" value="${shiftDay(7)}"/>
        </label>`,
      actions: `<button class="text-btn" type="button" data-cancel>取消</button>
        <button class="wood-btn" type="button" data-ok>加进路线</button>`,
    });
    $('[data-cancel]', s.el).addEventListener('click', () => s.close());
    $('[data-ok]', s.el).addEventListener('click', async () => {
      const title = $('#chainTitle', s.el).value.trim();
      if (!title) { toast('先写这一步做什么'); return; }
      const btn = $('[data-ok]', s.el);
      if (btn) { btn.disabled = true; btn.textContent = '添加中…'; }
      try {
        // 后端要求：先建小目标，再把它挂到大目标上
        const created = await API.createGoal({
          type: 'stage',
          title,
          emoji: '📌',
          description: `大目标「${b.title}」的一步`,
          est_total_min: 120,
          difficulty: 2,
          start_date: todayKey(),
          // 后端硬性要求：小目标必须写验收标准
          accept_criteria: `做完「${title}」，并且自己确认结果符合预期`,
        });
        const gid = created && created.goal && created.goal.id;
        if (gid) {
          await API.addChainGoal(bid, {
            goal_id: gid,
            planned_date: $('#chainDate', s.el).value,
          });
        }
        s.close();
        await loadAll();
        toast(`「${title}」已加进路线`);
      } catch (e) {
        if (btn) { btn.disabled = false; btn.textContent = '加进路线'; }
        toast(e.message || '添加失败');
      }
    });
  }

  /* 整体顺延 */
  function openBigShift(bid) {
    const b = store.biggoals.find((x) => String(x.id) === String(bid));
    if (!b || !b.chain) return;
    const pending = b.chain.filter((c) => c.status === 'planned').length;
    if (!pending) { toast('没有未启动的小目标可以顺延'); return; }
    const s = openSheet({
      title: '整体顺延',
      width: 420,
      body: `<p class="sheet-text">只挪还没启动的 ${pending} 个，已经开始的不会动。</p>
        <div class="fg-chips">
          ${[1, 3, 7, 14].map((n) => `<button class="chip-btn" type="button" data-days="${n}">往后 ${n} 天</button>`).join('')}
        </div>`,
      actions: `<button class="text-btn" type="button" data-cancel>取消</button>`,
    });
    $('[data-cancel]', s.el).addEventListener('click', () => s.close());
    s.el.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-days]');
      if (!btn) return;
      const n = Number(btn.dataset.days);
      btn.disabled = true;
      try {
        await API.shiftBigGoal(bid, { days: n });
        s.close();
        await loadAll();
        toast(`未启动的 ${pending} 个顺延 ${n} 天`);
      } catch (err) {
        btn.disabled = false;
        toast(err.message || '顺延失败');
      }
    });
  }


  /* ═══════════════════════════════════════════════════════
     荔子 常驻助手：右下角悬浮球，所有页面都能点开
     ═══════════════════════════════════════════════════════ */
  let 荔子Busy = false;
  let 荔子RequestId = null;
  let zoowyStatus = '';
  let 荔子HistoryGeneration = 0;
  window.addEventListener('footprint:auth-change', (event) => {
    stopWalletAnimation();
    Object.assign(store, {
      me: null, partnerUser: null, pair: null, stats: null, partnerStats: null, partnerToday: null,
      balance: 0, monthPoints: 0, currentStreak: 0, bestStreak: 0, wishBalance: 0, loaded: false,
      goals: [], partnerGoals: [], biggoals: [], partnerBigGoals: [], checks: [], ledger: [],
      wishes: [], partnerWishes: null, wishTab: 'mine', redemptions: [], verifications: [],
      groups: [], pairRequests: [], chat: [], chatUnread: 0, chatReadAt: 0,
      usage: {}, status: {}, profiles: {}, sharedProfile: null, settings: {},
      diary: [], diaries: [], dailyReports: [], sharedDiaries: [], backups: [],
      // 待办 / 日程相关：Tab2 页内状态回到总览板，日历视图回到本月今天
      goalsPane: null, goalsTab: 'daily', goalsTodoFilter: 'open', goalsMiniFilter: 'all', goalsRange: 'month',
      calCursor: '', selDay: '', weekStart: '',
    });
    // 待办缓存不挂在 store 上（走 _qbData 懒加载），单独清空，保证退出后零残留
    _qbData = null;
    _qbLoading = false;
    while (sheetStack.length) {
      const { el } = sheetStack.pop();
      el.remove();
    }
    // 只有"真正登出/切账号"才清空荔子会话与面板；普通 token 刷新、本页登录成功、
    // 以及别的标签页改了登录态（remote）都不应把用户正在看的对话清掉。
    // 判据：本次事件后是否已变成访客态（loggedIn=false 或 guest）。
    const becameGuest = store.guest || !store.loggedIn;
    if (becameGuest) {
      store.zoowyMsgs = [];
      store.zoowyOpen = false;
      荔子Busy = false;
      荔子RequestId = null;
      zoowyStatus = '';
      荔子HistoryGeneration += 1;
      document.getElementById('荔子Host')?.replaceChildren();
    }
    if (event.detail?.remote) {
      store.loggedIn = false;
      store.currentUser = '';
      store.me = null;
      store.guest = true;
      document.body.classList.remove('is-logged-in');
      renderAll();
    }
  });
  window.addEventListener('footprint:history-cleared', () => {
    store.zoowyMsgs = [];
    荔子HistoryGeneration += 1;
    荔子Busy = false;
    荔子RequestId = null;
    zoowyStatus = '聊天与摘要已清空。';
    mountZoowyDock();
  });

  function renderZoowyReport(report) {
    if (!report) return '';
    return `<details><summary>本轮运行详情</summary><p>${esc(report.state)} · ${Math.round((report.durationMs || 0) / 1000)} 秒 · 模型调用 ${Number(report.modelCalls || 0)} 次</p>
      <p>${report.usageReported ? `已报告用量 ${Number(report.totalTokens || 0)} token` : '模型未提供用量'}</p>
      ${(report.tools || []).map((t) => `<p>${esc(t.name)} · ${esc(t.status)} ${esc(t.reason || '')}</p>`).join('')}
      ${(report.committedChanges || []).map((c) => `<p>已提交：${esc(c.summary || '')}</p>`).join('')}
      ${report.reason ? `<p>${esc(report.reason)}</p>` : ''}</details>`;
  }

  function renderZoowyCards(cards) {
    const all = store.zoowyMsgs.flatMap((m) => m.cards || []);
    const accepted = new Set(all.map((c) => c.offerId).filter((id) => id != null).map(String));
    return cards.map((card) => {
      if (['plan_offer', 'profile_offer', 'goal_offer'].includes(card.type)) {
        const label = card.type === 'profile_offer' ? '同意更新画像' : card.type === 'goal_offer' ? '确认创建' : '同意出草案';
        return `<section class="zc-card"><p>${esc(card.summary || '')}</p>
          ${(card.preview || []).map((p) => `<div><b>${esc(p.label)}</b><p>修改前：${esc(p.before || '无')}</p><p>修改后：${esc(p.after || '无')}</p>${p.reason ? `<p>原因：${esc(p.reason)}</p>` : ''}${p.evidence ? `<p>依据：${esc(p.evidence)}</p>` : ''}</div>`).join('')}
          ${accepted.has(String(card.id)) ? '<p>已同意</p>' : `<button type="button" class="wood-btn wood-btn-sm" data-zoowy-offer="${Number(card.id)}" data-revision="${Number(card.revision)}" ${荔子Busy ? 'disabled' : ''}>${label}</button>`}</section>`;
      }
      if (card.type === 'goal_applied' || card.type === 'profile_applied') return `<section class="zc-card"><p>${esc(card.summary || '变更已保存')}</p></section>`;
      if (card.type !== 'plan_draft' || !card.draft) return '';
      const draft = card.draft;
      const latest = all.filter((c) => c.draft?.id === draft.id).map((c) => c.draft)
        .reduce((a, b) => b.revision > a.revision || (b.revision === a.revision && b.status === 'applied') ? b : a, draft);
      return `<section class="zc-card"><b>${esc(draft.goal)} · v${Number(draft.revision)}</b>
        ${(draft.steps || []).map((s) => `<p>${esc(s.title)}<br>${esc(s.doneWhen || '')}</p>`).join('')}
        ${draft.status === 'ready' && latest === draft ? `<button type="button" class="wood-btn wood-btn-sm" data-zoowy-draft="${Number(draft.id)}" data-revision="${Number(draft.revision)}" ${荔子Busy ? 'disabled' : ''}>应用这版</button>` : `<p>${latest.status === 'applied' ? '已应用到目标' : '已有新版本'}</p>`}</section>`;
    }).join('');
  }

  async function applyZoowyCard(id, revision, draft) {
    if (荔子Busy || isGuest()) return;
    const generation = API.generation;
    const historyGeneration = 荔子HistoryGeneration;
    const source = store.zoowyMsgs.flatMap((m) => m.cards || []).find((c) => String(c.id) === String(id));
    const requestId = crypto.randomUUID();
    荔子Busy = true;
    荔子RequestId = !draft && source?.modelWork ? requestId : null;
    zoowyStatus = '正在处理确认…';
    mountZoowyDock();
    try {
      const path = draft ? `/zoowy/drafts/${encodeURIComponent(id)}/confirm` : `/zoowy/offers/${encodeURIComponent(id)}/accept`;
      const body = draft ? { revision } : { requestId, revision };
      let res;
      try { res = await API.post(path, body); }
      catch (e) {
        // 短确认按提议编号幂等，断线后重发仍是同一次确认。
        if (!e.status && !荔子RequestId && generation === API.generation && historyGeneration === 荔子HistoryGeneration) res = await API.post(path, body);
        else throw e;
      }
      if (generation !== API.generation || historyGeneration !== 荔子HistoryGeneration || isGuest()) return;
      store.zoowyMsgs.push({ role: 'assistant', content: '', cards: [res.card], report: res.report });
      zoowyStatus = '确认结果已保存。';
      await loadAll();
    } catch (e) {
      if (generation === API.generation && historyGeneration === 荔子HistoryGeneration) zoowyStatus = e.status ? e.message : '结果尚未确认，请稍后重新打开聊天查看。';
    } finally {
      if (generation === API.generation && historyGeneration === 荔子HistoryGeneration) { 荔子Busy = false; 荔子RequestId = null; mountZoowyDock(); }
    }
  }

  async function clearZoowy() {
    if (荔子Busy || isGuest()) return;
    if (!await confirmSheet({ title: '清空 AI 聊天', text: '清空聊天与摘要，未确认提议会失效。已确认目标和画像仍保留。', confirmText: '清空聊天', danger: true })) return;
    const generation = API.generation;
    荔子Busy = true;
    荔子HistoryGeneration += 1;
    try {
      await API.del('/zoowy/history');
      if (generation !== API.generation) return;
      API.clearHistoryViews();
    } catch (e) { if (generation === API.generation) zoowyStatus = e.message; }
    finally { if (generation === API.generation) { 荔子Busy = false; mountZoowyDock(); } }
  }

  async function stopZoowy() {
    const requestId = 荔子RequestId;
    if (!requestId || isGuest()) return;
    const generation = API.generation;
    zoowyStatus = '正在停止，请等待确认…';
    mountZoowyDock();
    try {
      let result = await API.post(`/zoowy/turns/${encodeURIComponent(requestId)}/cancel`);
      for (let n = 0; n < 120 && ['running', 'cancelling'].includes(result.state); n++) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        if (generation !== API.generation || requestId !== 荔子RequestId) return;
        result = await API.get(`/zoowy/turns/${encodeURIComponent(requestId)}`);
      }
      if (generation !== API.generation) return;
      zoowyStatus = result.state === 'cancelled' ? '已停止本轮，已提交变更仍保留。' : result.state === 'done' ? '本轮已完成。' : '停止结果尚未确认，请稍后查看。';
    } catch (e) { if (generation === API.generation) zoowyStatus = e.message; }
    if (generation === API.generation) mountZoowyDock();
  }

  function renderZoowyDock() {
    const open = !!store.zoowyOpen && !isGuest();
    const msgs = store.zoowyMsgs || [];
    return `
      <div class="zoowy-dock${open ? ' is-open' : ''}" id="zoowyDock">
        ${open ? `
        <div class="zoowy-panel">
          <div class="zoowy-panel-head">
            <span class="zoowy-dot"></span>
            <b>荔子</b>
            <small>问它什么都行</small>
            <button class="zoowy-close" type="button" data-zoowy-close aria-label="收起">×</button>
          </div>
          <div class="zoowy-msgs" id="zoowyMsgs">
            ${msgs.length ? msgs.map((m) => `
              <div class="zoowy-msg is-${m.role}">
                ${m.role === 'assistant' ? '<span class="zoowy-av"><img src="/web/icons/lichengbei_rounded_60.png" alt="荔子"/></span>' : ''}
                <div class="zoowy-bubble">${esc(m.content)}${renderZoowyCards(m.cards || [])}${renderZoowyReport(m.report)}</div>
              </div>`).join('')
              : `<div class="zoowy-msg is-assistant">
                   <span class="zoowy-av"><img src="/web/icons/lichengbei_rounded_60.png" alt="荔子"/></span>
                   <div class="zoowy-bubble">我是 荔子。可以帮你拆目标、看进度、想下一步做什么。<br/>想聊点什么？</div>
                 </div>`}
          </div>
          <div class="zoowy-input">
            <input id="zoowyDockInput" type="text" maxlength="500" placeholder="说点什么…"/>
            <button class="zoowy-send" type="button" data-zoowy-send aria-label="发送" ${荔子Busy ? 'disabled' : ''}>↵</button>
          </div>
          <div><button class="text-btn" type="button" data-zoowy-stop ${!荔子RequestId ? 'disabled' : ''}>停止本轮</button>
            <button class="text-btn" type="button" data-zoowy-clear ${荔子Busy ? 'disabled' : ''}>清空聊天</button></div>
          <p class="zoowy-tip" id="zoowyTip">${esc(zoowyStatus)}</p>
        </div>` : ''}
        <button class="zoowy-fab" type="button" data-zoowy-toggle aria-label="荔子 助手">
          <span class="zoowy-fab-ico"><img src="/web/icons/lichengbei_rounded_120.png" alt="荔子"/></span>
        </button>
      </div>`;
  }

  /* 把悬浮球挂到 body（所有页面常驻） */
  function mountZoowyDock() {
    let host = document.getElementById('荔子Host');
    if (!host) {
      host = document.createElement('div');
      host.id = '荔子Host';
      document.body.appendChild(host);
    }
    host.innerHTML = renderZoowyDock();
    host.querySelector('[data-zoowy-stop]')?.addEventListener('click', stopZoowy);
    host.querySelector('[data-zoowy-clear]')?.addEventListener('click', clearZoowy);
    host.querySelectorAll('[data-zoowy-offer]').forEach((button) => button.addEventListener('click', () => applyZoowyCard(button.dataset.zoowyOffer, Number(button.dataset.revision), false)));
    host.querySelectorAll('[data-zoowy-draft]').forEach((button) => button.addEventListener('click', () => applyZoowyCard(button.dataset.zoowyDraft, Number(button.dataset.revision), true)));
    const msgsEl = document.getElementById('zoowyMsgs');
    if (msgsEl) msgsEl.scrollTop = msgsEl.scrollHeight;

    // 直接绑定（悬浮球挂在 body，不在 viewMount 里，用不了那边的委托）
    const fab = host.querySelector('[data-zoowy-toggle]');
    if (fab) bindFabDrag(host, fab);
    const closeBtn = host.querySelector('[data-zoowy-close]');
    if (closeBtn) closeBtn.addEventListener('click', () => { store.zoowyOpen = false; mountZoowyDock(); });
    const sendBtn = host.querySelector('[data-zoowy-send]');
    if (sendBtn) sendBtn.addEventListener('click', () => {
      const inp = document.getElementById('zoowyDockInput');
      sendZoowy(inp ? inp.value : '');
    });
    const input = document.getElementById('zoowyDockInput');
    if (input && store.zoowyOpen) {
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); sendZoowy(input.value); }
      });
    }
  }


  /* 悬浮球拖动：拖过 5px 才算拖动，否则当点击；位置存 localStorage */
  const ZOOWY_POS_KEY = 'footprint.web.zoowy.pos';

  function readZoowyPos() {
    try {
      const p = JSON.parse(localStorage.getItem(ZOOWY_POS_KEY));
      if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) return p;
    } catch (e) { /* 忽略 */ }
    return null;
  }

  function applyZoowyPos(host) {
    const p = readZoowyPos();
    if (!p) return;
    // 存的是视口比例，窗口大小变了也还在屏内
    const x = Math.max(8, Math.min(window.innerWidth - 72, p.x * window.innerWidth));
    const y = Math.max(8, Math.min(window.innerHeight - 72, p.y * window.innerHeight));
    host.style.left = `${x}px`;
    host.style.top = `${y}px`;
    host.style.right = 'auto';
    host.style.bottom = 'auto';
  }

  function bindFabDrag(host, fab) {
    applyZoowyPos(host);

    let dragging = false;
    let moved = false;
    let startX = 0, startY = 0;
    let originX = 0, originY = 0;

    const onDown = (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      const rect = host.getBoundingClientRect();
      dragging = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
      originX = rect.left;
      originY = rect.top;
      fab.setPointerCapture && fab.setPointerCapture(e.pointerId);
      host.classList.add('is-dragging');
    };

    const onMove = (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!moved && Math.hypot(dx, dy) > 5) moved = true;
      if (!moved) return;
      const x = Math.max(4, Math.min(window.innerWidth - 68, originX + dx));
      const y = Math.max(4, Math.min(window.innerHeight - 68, originY + dy));
      host.style.left = `${x}px`;
      host.style.top = `${y}px`;
      host.style.right = 'auto';
      host.style.bottom = 'auto';
      // 拖动时把面板收起，避免跟着乱飞
      const panel = host.querySelector('.zoowy-panel');
      if (panel) panel.style.visibility = 'hidden';
    };

    const onUp = (e) => {
      if (!dragging) return;
      dragging = false;
      host.classList.remove('is-dragging');
      const panel = host.querySelector('.zoowy-panel');
      if (panel) panel.style.visibility = '';

      if (moved) {
        // 记住位置（视口比例）
        const rect = host.getBoundingClientRect();
        try {
          localStorage.setItem(ZOOWY_POS_KEY, JSON.stringify({
            x: rect.left / window.innerWidth,
            y: rect.top / window.innerHeight,
          }));
        } catch (err) { /* 忽略 */ }
      } else {
        // 没拖动 → 当作点击
        toggleZoowy();
      }
    };

    fab.addEventListener('pointerdown', onDown);
    fab.addEventListener('pointermove', onMove);
    fab.addEventListener('pointerup', onUp);
    fab.addEventListener('pointercancel', () => {
      dragging = false;
      host.classList.remove('is-dragging');
      const panel = host.querySelector('.zoowy-panel');
      if (panel) panel.style.visibility = '';
    });
    // 防止拖动时选中文字
    fab.addEventListener('dragstart', (e) => e.preventDefault());
  }

  function toggleZoowy() {
    if (!guard('和 荔子 聊天需要先登录。')) return;
    store.zoowyOpen = !store.zoowyOpen;
    mountZoowyDock();
    if (store.zoowyOpen) {
      const input = document.getElementById('zoowyDockInput');
      if (input) input.focus();
      loadZoowyHistory();
    }
  }

  /* 拉历史 */
  async function loadZoowyHistory() {
    const generation = API.generation;
    const historyGeneration = 荔子HistoryGeneration;
    try {
      const res = await API.get('/zoowy/messages?limit=40');
      const list = (res && res.messages) || [];
      if (generation !== API.generation || historyGeneration !== 荔子HistoryGeneration || isGuest()) return;
      store.zoowyMsgs = list;
      mountZoowyDock();
    } catch (e) { /* 没历史就算了 */ }
  }

  /* 发消息 */
  async function sendZoowy(raw) {
    const text = String(raw || '').trim();
    if (!text || 荔子Busy || isGuest()) return;
    const generation = API.generation;
    const historyGeneration = 荔子HistoryGeneration;
    荔子Busy = true;
    zoowyStatus = '荔子 在想…';
    const tip = document.getElementById('zoowyTip');
    const input = document.getElementById('zoowyDockInput');

    store.zoowyMsgs.push({ role: 'user', content: text });
    if (input) input.value = '';
    mountZoowyDock();

    if (tip) { tip.textContent = '荔子 在想…'; tip.classList.remove('is-err'); }

    const requestId = 'r' + Date.now() + Math.random().toString(36).slice(2, 8);
    荔子RequestId = requestId;
    mountZoowyDock();
    try {
      const res = await API.post('/zoowy/chat', { message: text, requestId });
      if (generation !== API.generation || historyGeneration !== 荔子HistoryGeneration || isGuest()) return;
      store.zoowyMsgs.push({ role: 'assistant', content: res.reply || '', cards: res.cards || [], report: res.report });
      zoowyStatus = '';
      if (tip) tip.textContent = '';
      mountZoowyDock();
      if (res && (res.bigGoal || res.draft)) await loadAll();
    } catch (e) {
      if (generation !== API.generation || historyGeneration !== 荔子HistoryGeneration || isGuest()) return;
      if (!e.status) {
        try {
          const status = await API.get(`/zoowy/turns/${encodeURIComponent(requestId)}`);
          if (generation !== API.generation || historyGeneration !== 荔子HistoryGeneration || isGuest()) return;
          if (status.state === 'done' && status.result) {
            store.zoowyMsgs.push({ role: 'assistant', content: status.result.reply || '', cards: status.result.cards || [], report: status.report });
            zoowyStatus = '已取回本轮结果。';
            return;
          }
        } catch (_) { /* 状态仍待确认，保留错误提示 */ }
      }
      const msg = e && e.status === 503
        ? 'AI 还没配置密钥，暂时聊不了。可以先用「让荔子拆」的本地建议。'
        : (e.message || '发送失败');
      if (tip) { tip.textContent = msg; tip.classList.add('is-err'); }
      store.zoowyMsgs.push({ role: 'assistant', content: msg });
      mountZoowyDock();
    } finally {
      if (generation === API.generation && historyGeneration === 荔子HistoryGeneration) {
        荔子Busy = false;
        荔子RequestId = null;
        mountZoowyDock();
      }
    }
  }


  /* ═══════════════════════════════════════════════════════
     周视图：行=目标，列=周一到周日，格子四态
     ═══════════════════════════════════════════════════════ */
  function weekStartOf(dateStr) {
    const d = new Date(String(dateStr).replace(/-/g, '/'));
    const wd = d.getDay() === 0 ? 7 : d.getDay();   // 周日=7
    d.setDate(d.getDate() - (wd - 1));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  function addDays(dateStr, n) {
    const d = new Date(String(dateStr).replace(/-/g, '/'));
    d.setDate(d.getDate() + n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function renderWeekGrid(uid, start) {
    const today = todayKey();
    const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
    const WD = ['一', '二', '三', '四', '五', '六', '日'];

    // 本周应做的日常目标
    const goals = store.goals.filter((g) =>
      g.ownerId === uid && g.type === 'daily' && g.status === 'active'
      && days.some((d) => dueToday(g, d)));

    // 每格状态：done 已打 / miss 漏了 / today 今天 / plan 计划中 / off 不用做
    const cellState = (g, d) => {
      if (!dueToday(g, d)) return 'off';
      if (checkOf(g.id, uid, d)) return 'done';
      if (pendingCheckOf(g.id, uid, d)) return 'pend';
      if (d === today) return 'today';
      if (d > today) return 'plan';
      return 'miss';
    };

    const headCells = days.map((d, i) => {
      const isToday = d === today;
      return `<div class="wk-head${isToday ? ' is-today' : ''}">
        <span class="wk-wd">周${WD[i]}</span>
        <span class="wk-date">${Number(d.slice(8))}</span>
      </div>`;
    }).join('');

    const rows = goals.map((g) => {
      const cells = days.map((d) => {
        const st = cellState(g, d);
        return `<div class="wk-cell is-${st}" title="${d} ${st === 'done' ? '已打卡' : st === 'miss' ? '漏了' : st === 'pend' ? '待审核' : st === 'today' ? '今天' : st === 'plan' ? '计划中' : '不用做'}">${
          st === 'done' ? '<span data-icon="check" data-icon-kind="mono"></span>'
          : st === 'pend' ? '<i class="wk-dot"></i>'
          : ''
        }</div>`;
      }).join('');
      const doneCount = days.filter((d) => cellState(g, d) === 'done').length;
      const dueCount = days.filter((d) => dueToday(g, d)).length;
      return `<div class="wk-row">
        <div class="wk-name">
          <span class="wk-emoji">${g.emoji || '🌱'}</span>
          <span class="wk-title"><b>${esc(g.title)}</b><small>${doneCount}/${dueCount}</small></span>
        </div>
        ${cells}
      </div>`;
    }).join('');

    // 本周统计
    const totalDone = goals.reduce((s, g) => s + days.filter((d) => cellState(g, d) === 'done').length, 0);
    const totalDue = goals.reduce((s, g) => s + days.filter((d) => dueToday(g, d)).length, 0);
    // 本周得分：只算正向获得（打卡/连续奖励/小目标），不算兑换扣分
    const weekPts = store.ledger.filter((l) =>
      String(l.userId) === String(uid)
      && l.date >= start && l.date <= addDays(start, 6)
      && l.delta > 0
      && ['checkin', 'streak_bonus', 'stage_credit'].includes(l.type))
      .reduce((s, l) => s + l.delta, 0);

    return `
      <section class="wood-panel goals-col goals-week">
        <div class="panel-head">
          <h2><span class="wood-tag">这一周</span></h2>
          <div class="wk-nav">
            <button class="cal-arrow" type="button" data-week-prev aria-label="上一周">‹</button>
            <span class="wk-range">${start.slice(5).replace('-', '/')} – ${addDays(start, 6).slice(5).replace('-', '/')}</span>
            <button class="cal-arrow" type="button" data-week-next aria-label="下一周">›</button>
            <button class="text-btn" type="button" data-week-today>本周</button>
          </div>
        </div>

        <div class="wk-stats">
          <div class="wk-stat"><b>${totalDone}<i>/${totalDue}</i></b><span>本周打卡</span></div>
          <div class="wk-stat"><b>${Math.round((totalDone / Math.max(1, totalDue)) * 100)}<i>%</i></b><span>完成率</span></div>
          <div class="wk-stat"><b>${weekPts >= 0 ? '+' : ''}${weekPts}</b><span>本周得分</span></div>
        </div>

        <div class="wk-grid">
          <div class="wk-row wk-row-head">
            <div class="wk-name"><span class="wk-title"><b>目标</b></span></div>
            ${headCells}
          </div>
          ${rows || emptyBlock('这周还没有要做的日常目标。')}
        </div>

        <div class="wk-legend">
          <span><i class="lg is-done"></i>已打</span>
          <span><i class="lg is-miss"></i>漏了</span>
          <span><i class="lg is-today"></i>今天</span>
          <span><i class="lg is-plan"></i>计划中</span>
        </div>
      </section>`;
  }

  /* ═══════════════════════════════════════════════════════════
     Tab2「目标」· 两层架构（与手机端同构，去重后只剩一套入口）
       第一层：像素 RPG 总览板（唯一入口，四区）
       第二层：点区域标题 / 查看全部 → 全屏详情视图（顶部「← 返回总览」）
     旧「日常/小目标/大目标/任务板」四个并列子 Tab 已删除。
     红线：待办打勾不写积分；小目标详情永不出现「通过」按钮。
     ═══════════════════════════════════════════════════════════ */
  let _qbData = null;   // { todos, daily, stage, big, checks }
  let _qbLoading = false;

  async function ensureQuestData(force) {
    if (_qbData && !force) return _qbData;
    if (_qbLoading) return _qbData;
    _qbLoading = true;
    try {
      const r = await API.todos(true);
      _qbData = (_qbData || {});
      _qbData.todos = (r && r.todos) || [];
    } catch (_) {
      _qbData = _qbData || {};
      _qbData.todos = _qbData.todos || [];
    } finally { _qbLoading = false; }
    return _qbData;
  }

  function questSnapshot(uid) {
    const t = _qbData || {};
    return {
      todos: t.todos || [],
      daily: store.goals.filter((g) => g.ownerId === uid && g.type === 'daily' && g.status === 'active'),
      stage: store.goals.filter((g) => g.ownerId === uid && g.type === 'stage'),
      big: store.biggoals || [],
      checks: store.checks || [],
    };
  }

  function renderGoalsView() {
    const uid = store.currentUser;
    if (isGuest()) return renderGuestGoals();
    const pane = store.goalsPane;
    if (pane) return renderGoalsPane(pane, uid);
    return renderGoalsBoard(uid);
  }

  /* ── 第一层：像素 RPG 总览板 ─────────────────────────────── */
  function renderGoalsBoard(uid) {
    const Q = window.SCH_QB;
    const mine = store.goals.filter((g) => g.ownerId === uid && g.status !== 'abandoned');
    const snap = questSnapshot(uid);
    // todos 不在 store：首次进入异步补一块「自由委托」
    if (!_qbData) {
      ensureQuestData().then(() => {
        const col = document.querySelector('.qb-col[data-kind="commission"]');
        if (!col || !window.SCH_QB) return;
        const body = col.querySelector('.qb-col-body');
        const cnt = col.querySelector('.qb-count');
        const list = ((_qbData && _qbData.todos) || []).filter((x) => !x.done);
        if (body) body.innerHTML = list.length ? list.slice(0, 4).map((it, i) => Q.card(Q.normItem(it, 'todo'), i + 1)).join('') : '';
        if (cnt) cnt.textContent = list.length;
        paintIcons(col);
      }).catch(() => {});
    }
    return `${head('冒险公告板', '', `进行中 ${mine.filter((g) => g.status === 'active').length} 个 · 本月完成 ${monthChecks(uid)} 次`)}
      <div class="qb-wrap qb-wrap-board">
        <div class="qb-bunting" aria-hidden="true"></div>
        ${Q.statsBar(Q.summarize(snap))}
        <div class="qb-cols">
          ${Q.zoneColumn('commission', snap.todos.filter((x) => !x.done), { limit: 4 })}
          ${Q.zoneColumn('daily', snap.daily, { limit: 4 })}
          ${Q.zoneColumn('bounty', snap.stage.filter((g) => g.status === 'active' || g.status === 'draft' || g.status === 'reviewing'), { limit: 4 })}
          ${Q.zoneColumn('mainline', snap.big, { limit: 4 })}
        </div>
      </div>`;
  }

  /* ── 第二层：全屏详情视图 ─────────────────────────────────── */
  function renderGoalsPane(pane, uid) {
    const Q = window.SCH_QB;
    const snap = questSnapshot(uid);
    if (!_qbData && pane === 'commission') {
      ensureQuestData().then(() => renderView('goals')).catch(() => {});
    }
    const shell = (opts) => `${head('', '', '')}<div class="qb-wrap">${Q.paneShell(opts)}</div>`;

    if (pane === 'commission') {
      const st = store.goalsTodoFilter || 'open';
      const all = (snap.todos || []).map((x) => Q.normItem(x, 'todo'));
      const open = all.filter((x) => !x.done);
      const done = all.filter((x) => x.done);
      const list = st === 'done' ? done : open;
      const bigName = (id) => { const b = (snap.big || []).find((x) => Number(x.id) === Number(id)); return b ? b.title : ''; };
      const rows = list.length ? list.map((it, i) => {
        const raw = (snap.todos || []).find((x) => Number(x.id) === it.id) || {};
        return `<article class="qb-card qb-row${it.done ? ' is-done' : ''}" data-kind="todo" data-id="${it.id}" data-title="${esc(it.title)}">
          <span class="qb-idx" aria-hidden="true">${i + 1}</span>
          <div class="qc-title"><span class="qc-emoji">${esc(it.emoji)}</span><span class="qc-name">${esc(it.title)}</span></div>
          <div class="qc-meta">${it.estimatedMinutes}′ · ${it.dueDate ? '截止 ' + isoFmtMD(it.dueDate) : '随时'}${it.bigGoalId ? ' · 主线：' + esc(bigName(it.bigGoalId)) : ''}${it.done && raw.doneAt ? ' · 完成于 ' + timeAgo(raw.doneAt) : ''}</div>
          ${it.note ? `<div class="qc-note">${esc(it.note)}</div>` : ''}
          <div class="qc-actions">
            ${it.done ? '<button type="button" class="qc-mini-btn" data-act="undo">放回待办</button>' : '<button type="button" class="qc-mini-btn primary" data-act="done">✓ 完成</button>'}
            <button type="button" class="qc-mini-btn" data-act="edit">编辑</button>
            <button type="button" class="qc-mini-btn" data-act="schedule">排入日程</button>
            <button type="button" class="qc-mini-btn danger" data-act="del">删除</button>
          </div>
        </article>`;
      }).join('') : Q.emptyBox(st === 'done' ? '还没有完成的委托' : '公告板空着', '点右上角「＋ 新委托」贴一张');

      return shell({
        zone: 'commission',
        lead: `${Q.ZONES.commission.hint} · ${Q.ZONES.commission.board}`,
        topActions: '<button type="button" class="qc-mini-btn primary" data-act="new">＋ 新委托</button>',
        body: `
          ${Q.ruleStrip('这些是随时能做的杂事：<b>打勾只标记完成，不计积分</b>，也不进验收。想攒分请用「每日修行」打卡。', 'gold')}
          <div class="qb-toolbar">${Q.segFilter([{ v: 'open', label: '待办', n: open.length }, { v: 'done', label: '已完成', n: done.length }], st, 'todo-filter')}</div>
          <section class="qb-sheet">
            <header class="qb-sheet-head"><span>${monoIcon('doc')}</span><b>${st === 'done' ? '已完成' : '待办'}（${list.length}）</b></header>
            <div class="qb-list">${rows}</div>
          </section>`,
      });
    }

    if (pane === 'daily') {
      const list = snap.daily.map((g) => adaptGoalLocal(g));
      const rows = list.length ? list.map((g, i) => `<article class="qb-card" data-kind="daily" data-id="${g.id}" data-title="${esc(g.title)}" tabindex="0" role="button">
        <span class="qb-idx" aria-hidden="true">${i + 1}</span>
        <span class="qb-pin" aria-hidden="true"></span>
        <div class="qc-title"><span class="qc-emoji">${esc(g.emoji || '🔥')}</span><span class="qc-name">${esc(g.title)}</span>${g.streak >= 3 ? `<i class="qc-tag fire">连 ${g.streak}</i>` : ''}</div>
        <div class="qc-meta">${g.windowStart ? g.windowStart + '–' + g.windowEnd : '全天'} · 难度 ${g.difficulty} · +${g.pointsPer || g.durationMin}</div>
        <div class="qc-actions">
          <button type="button" class="qc-mini-btn primary" data-check="${g.id}">打卡</button>
          <button type="button" class="qc-mini-btn" data-edit="${g.id}">编辑</button>
          <button type="button" class="qc-mini-btn" data-qb-schedule="${g.id}" data-kind="daily">排入日程</button>
        </div>
      </article>`).join('') : Q.emptyBox('还没有日常修行', '点右上角「＋ 新修行」，先定一个每天能做的');

      const rangeSwitch = `
        <div class="range-switch">
          <button class="range-btn${(store.goalsRange || 'month') === 'week' ? ' is-on' : ''}" type="button" data-goals-range="week">周</button>
          <button class="range-btn${(store.goalsRange || 'month') === 'month' ? ' is-on' : ''}" type="button" data-goals-range="month">月</button>
        </div>`;
      const cursor = store.calCursor || todayKey().slice(0, 7);
      const weekStart = store.weekStart || weekStartOf(todayKey());
      const grid = (store.goalsRange || 'month') === 'week' ? renderWeekGrid(uid, weekStart) : renderCalendar(uid, cursor);

      return shell({
        zone: 'daily',
        lead: `${Q.ZONES.daily.hint} · ${Q.ZONES.daily.board}`,
        topActions: '<button type="button" class="qc-mini-btn primary" data-new-goal="daily">＋ 新修行</button>',
        body: `
          ${Q.ruleStrip('日常目标是<b>唯一能自己打卡得分</b>的入口：窗口内 ×1.1、窗外 ×0.8，积分由服务端入账。', 'grn')}
          <section class="qb-sheet">
            <header class="qb-sheet-head"><span>${monoIcon('flame')}</span><b>修炼清单（${list.length}）</b></header>
            <div class="qb-cols qb-cols-2">${rows}</div>
          </section>
          <section class="qb-sheet">
            <header class="qb-sheet-head"><span>${monoIcon('calendar')}</span><b>打卡记录（周 / 月 · 月历）</b></header>
            <div class="qb-sheet-body">${rangeSwitch}${grid}</div>
          </section>`,
      });
    }

    if (pane === 'bounty') {
      const all = snap.stage.map((g) => adaptGoalLocal(g));
      const st = store.goalsMiniFilter || 'all';
      const keep = (g) => st === 'all' ? g.status !== 'abandoned'
        : st === 'active' ? g.status === 'active'
          : st === 'wait' ? g.status === 'reviewing'
            : g.status === 'achieved';
      const list = all.filter(keep);
      const waitN = all.filter((g) => g.status === 'reviewing').length;
      const rows = list.length ? list.map((g, i) => {
        const badge = { draft: '草稿', active: '进行中', reviewing: '待验收', achieved: '已达成', abandoned: '已放弃' }[g.status] || '';
        const cls = { achieved: 'ok', reviewing: 'wait', draft: 'gray' }[g.status] || '';
        let act = '';
        if (g.status === 'active') act = `<button type="button" class="qc-mini-btn primary" data-submit="${g.id}">提交审核</button><button type="button" class="qc-mini-btn" data-edit="${g.id}">编辑</button><button type="button" class="qc-mini-btn danger" data-row-menu="${g.id}">放弃</button>`;
        else if (g.status === 'draft') act = `<button type="button" class="qc-mini-btn primary" data-start="${g.id}">开始</button><button type="button" class="qc-mini-btn" data-edit="${g.id}">编辑</button><button type="button" class="qc-mini-btn danger" data-row-menu="${g.id}">放弃</button>`;
        else if (g.status === 'reviewing') act = '<span class="qc-mini-btn disabled">等对方验收</span>';
        else if (g.status === 'achieved') act = `<span class="qc-mini-btn ok">+${stagePoints(g)} 分已入账</span>`;
        else act = '<span class="qc-mini-btn disabled">已放弃</span>';
        return `<article class="qb-card" data-kind="mini" data-id="${g.id}" data-title="${esc(g.title)}">
          <span class="qb-idx" aria-hidden="true">${i + 1}</span>
          <span class="qb-pin" aria-hidden="true"></span>
          <div class="qc-title"><span class="qc-emoji">${esc(g.emoji || '🎯')}</span><span class="qc-name">${esc(g.title)}</span>${badge ? `<i class="qc-tag ${cls}">${badge}</i>` : ''}</div>
          <div class="qc-meta">${g.endDate ? '截止 ' + isoFmtMD(g.endDate) : '长期'} · 难度 ${g.difficulty || 3} · +${stagePoints(g)} 分</div>
          ${g.criteria ? `<div class="qc-note">${esc(g.criteria)}</div>` : ''}
          <div class="qc-actions">${act}<button type="button" class="qc-mini-btn" data-row-menu="${g.id}">详情</button></div>
        </article>`;
      }).join('') : Q.emptyBox('这里还空着', '点右上角「＋ 挂悬赏」，定一件阶段成果');

      return shell({
        zone: 'bounty',
        lead: `${Q.ZONES.bounty.hint} · ${Q.ZONES.bounty.board}`,
        topActions: '<button type="button" class="qc-mini-btn primary" data-new-goal="stage">＋ 挂悬赏</button>',
        body: `
          ${Q.ruleStrip(`验收结论<b>只能由对方在「我们」页给出</b>，这里永远没有「通过」按钮（红线 2）。${waitN ? ` 现有 <b>${waitN}</b> 件等你搭档验收。` : ''}`, 'org')}
          <div class="qb-toolbar">${Q.segFilter([
    { v: 'all', label: '全部', n: all.filter((g) => g.status !== 'abandoned').length },
    { v: 'active', label: '进行中', n: all.filter((g) => g.status === 'active').length },
    { v: 'wait', label: '待验收', n: waitN },
    { v: 'done', label: '已达成', n: all.filter((g) => g.status === 'achieved').length },
  ], st, 'mini-filter')}</div>
          <section class="qb-sheet">
            <header class="qb-sheet-head"><span>${monoIcon('target')}</span><b>悬赏清单（${list.length}）</b></header>
            <div class="qb-list">${rows}</div>
          </section>`,
      });
    }

    // mainline
    const list = snap.big;
    const cards = list.length ? list.map((b, i) => {
      const pct = b.total ? Math.round((b.done / b.total) * 100) : Math.max(0, Math.min(100, Number(b.progress) || 0));
      return `<article class="qb-card" data-kind="big" data-id="${b.id}" data-title="${esc(b.title)}" tabindex="0" role="button">
        <span class="qb-idx" aria-hidden="true">${i + 1}</span>
        <span class="qb-pin" aria-hidden="true"></span>
        <div class="qc-title"><span class="qc-emoji">${esc(b.emoji || '🏔️')}</span><span class="qc-name">${esc(b.title)}</span></div>
        ${b.note ? `<div class="qc-note">${esc(b.note)}</div>` : ''}
        ${Q.progressbar({ doneCount: b.done, total: b.total, progress: pct }, false)}
        <div class="qc-meta">客观 ${b.done || 0}/${b.total || 0} 个小目标达成 · ${pct}%</div>
        <div class="qc-actions">
          <button type="button" class="qc-mini-btn primary" data-big-open="${b.id}">看路线 / 拆解</button>
          <button type="button" class="qc-mini-btn" data-qb-schedule="${b.id}" data-kind="big">排入日程</button>
          <button type="button" class="qc-mini-btn" data-big-menu="${b.id}">编辑</button>
        </div>
      </article>`;
    }).join('') : Q.emptyBox('还没有大目标', '大目标是长远方向，不能被打卡，只能靠路线上的小目标推进');

    return shell({
      zone: 'mainline',
      lead: `${Q.ZONES.mainline.hint} · ${Q.ZONES.mainline.board}`,
      topActions: '<button type="button" class="qc-mini-btn primary" data-new-biggoal>＋ 立主线</button>',
      body: `
        ${Q.ruleStrip('主线本身不计分，积分来自挂在路线上的小目标。<b>整体顺延 / 加链 / 移出</b>都在「看路线」里。', 'gum')}
        <section class="qb-sheet">
          <header class="qb-sheet-head"><span>${monoIcon('flag')}</span><b>主线任务（${list.length}）</b></header>
          <div class="qb-cols qb-cols-1">${cards}</div>
        </section>`,
    });
  }

  // 桌面 store.goals 已是 camelCase，这里补几个详情层要用的派生字段
  function adaptGoalLocal(g) {
    return {
      ...g,
      criteria: g.criteria || '',
      streak: Number(g.streak) || 0,
      pointsPer: Number(g.pointsPer) || 0,
    };
  }
  // 兼容 ISO 时间串 / YYYY-MM-DD（旧 const fmtMD 只吃 YYYY-MM-DD，这里统一走 isoFmtMD）
  function isoFmtMD(d) { return d ? `${Number(String(d).slice(5, 7))}/${Number(String(d).slice(8, 10))}` : ''; }

  /* 详情层：待办完整字段编辑（A7） */
  function openTodoForm(raw) {
    const editing = !!raw;
    const t = raw || { title: '', note: '', dateTag: 'anytime', dueDate: null, estimatedMinutes: 30, bigGoalId: null };
    const bigs = store.biggoals || [];
    const s = openSheet({
      title: editing ? '编辑委托' : '贴一张自由委托',
      width: 420,
      body: `
        <label class="fg-field">要做的事
          <input id="tdTitle" type="text" maxlength="60" value="${esc(t.title || '')}" placeholder="比如：把周报写完"/>
        </label>
        <p class="fg-label">时间安排</p>
        <div class="fg-chips" id="tdTag">
          <button class="chip-btn${(t.dateTag || 'anytime') === 'anytime' ? ' is-on' : ''}" type="button" data-tag="anytime">随时</button>
          <button class="chip-btn${t.dateTag === 'today' ? ' is-on' : ''}" type="button" data-tag="today">今天</button>
          <button class="chip-btn${t.dateTag === 'date' ? ' is-on' : ''}" type="button" data-tag="date">指定日期</button>
        </div>
        <label class="fg-field" id="tdDueWrap" ${t.dateTag === 'date' ? '' : 'hidden'}>截止日期
          <input id="tdDue" type="date" value="${t.dueDate || ''}"/>
        </label>
        <label class="fg-field">预计时长（分钟）
          <input id="tdDur" type="number" min="1" max="1440" value="${t.estimatedMinutes || 30}"/>
        </label>
        <label class="fg-field">关联主线（可选）
          <select id="tdBig" class="qb-select">
            <option value="">不关联</option>
            ${bigs.map((b) => `<option value="${b.id}" ${Number(t.bigGoalId) === Number(b.id) ? 'selected' : ''}>${esc(b.emoji || '🏔️')} ${esc(b.title)}</option>`).join('')}
          </select>
        </label>
        <label class="fg-field">备注（可选）
          <textarea id="tdNote" rows="2" maxlength="1000">${esc(t.note || '')}</textarea>
        </label>`,
      actions: `<button class="text-btn" type="button" data-cancel>取消</button>
        <button class="wood-btn" type="button" data-ok>${editing ? '保存' : '贴上去'}</button>`,
    });
    const tagRow = $('#tdTag', s.el);
    tagRow.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tag]');
      if (!b) return;
      $$('[data-tag]', tagRow).forEach((x) => x.classList.toggle('is-on', x === b));
      $('#tdDueWrap', s.el).hidden = b.dataset.tag !== 'date';
    });
    $('[data-cancel]', s.el).addEventListener('click', () => s.close());
    $('[data-ok]', s.el).addEventListener('click', async () => {
      const title = ($('#tdTitle', s.el).value || '').trim();
      if (!title) { toast('先写清要做的事'); return; }
      const tag = ($('#tdTag .is-on', s.el) || {}).dataset ? $('#tdTag .is-on', s.el).dataset.tag : 'anytime';
      const due = ($('#tdDue', s.el).value || '').trim();
      if (tag === 'date' && !due) { toast('选了指定日期就填个日期'); return; }
      const payload = {
        title,
        note: ($('#tdNote', s.el).value || '').trim(),
        estimated_minutes: Number($('#tdDur', s.el).value) || 30,
        big_goal_id: $('#tdBig', s.el).value ? Number($('#tdBig', s.el).value) : null,
      };
      if (tag === 'date') { payload.date_tag = 'date'; payload.due_date = due; } else payload.date_tag = tag;
      try {
        if (editing) await API.updateTodo(raw.id, payload);
        else await API.createTodo(payload);
        s.close();
        await ensureQuestData(true);
        toast(editing ? '已保存' : '已贴上公告板');
        renderAll();
      } catch (e) { toast(e.message || '保存失败'); }
    });
  }

  /* 总览板 + 详情层共用的排入日程（与手机同一套规则） */
  async function questScheduleFrom(kind, id, title) {
    const E = window.SCH_ENGINE; if (!E) return;
    let start = E.snapMin(E.nowMin());
    let dur = 30;
    if (kind === 'todo') {
      const t = ((_qbData && _qbData.todos) || []).find((x) => Number(x.id) === Number(id));
      if (t && t.estimatedMinutes) dur = Math.max(15, t.estimatedMinutes);
    } else if (kind === 'daily') {
      const g = store.goals.find((x) => Number(x.id) === Number(id));
      if (g) { if (g.windowStart) start = E.hhmmToMin(g.windowStart); if (g.durationMin) dur = g.durationMin; }
    }
    const srcMap = { todo: 'todo', daily: 'daily', mini: 'mini', big: 'custom' };
    try {
      await API.createBlock({ block_date: E.todayStr(), start_min: start, duration_min: dur, source_type: srcMap[kind] || 'custom', source_id: id, title });
      if (window.FP_MOTION) FP_MOTION.burst({ x: window.innerWidth / 2, y: window.innerHeight / 2 }, { count: 8 });
      toast(`已排入今天 ${E.minToHHMM(start)}`);
    } catch (e) { toast(e.message || '排入失败'); }
  }

  async function questToggleTodo(id, done) {
    try {
      await API.updateTodo(Number(id), { done: !!done });
      await ensureQuestData(true);
      toast(done ? '已完成 ✓' : '已放回待办');
      renderAll();
    } catch (e) { toast(e.message || '操作失败'); }
  }

  async function questDeleteTodo(id) {
    try {
      await API.removeTodo(Number(id));
      await ensureQuestData(true);
      toast('已删除');
      renderAll();
    } catch (e) { toast(e.message || '删除失败'); }
  }


  function renderWishView() {
    const uid = store.currentUser;
    const pid = partnerId();
    const tab = pid ? (store.wishTab === 'partner' ? 'partner' : 'mine') : 'mine';
    const bal = balanceOf(uid);
    const label = { applied: '待对方确认', confirmed: '已扣分', done: '已完成', cancelled: '已取消', expired: '已过期' };

    // ── 双 tab：我的 / ta 的 ──────────────────────────────
    const tabsHtml = `<div class="wish-tabs" role="tablist">
      <button class="wish-tab${tab === 'mine' ? ' is-on' : ''}" type="button" role="tab" data-wish-tab="mine">我的</button>
      <button class="wish-tab${tab === 'partner' ? ' is-on' : ''}${pid ? '' : ' is-disabled'}" type="button" role="tab"
        data-wish-tab="partner" ${pid ? `aria-selected="${tab === 'partner'}"` : 'disabled aria-disabled="true" title="未配对"'}
        >ta 的</button>
    </div>`;

    /* ── 我的视角 ─────────────────────────────────────── */
    if (tab === 'mine') {
      const items = store.wishes.filter((w) => w.ownerId === uid && w.status === 'active');
      const reds = store.redemptions.filter((r) => r.userId === uid).sort((a, b) => b.appliedAt - a.appliedAt);
      const doneCnt = reds.filter((r) => r.status === 'done').length;
      const wishBanner = `
        <div class="wish-banner">
          <div class="wb-top">
            <span class="wb-label">可用积分</span>
            <span class="wb-yuan">≈ ¥${(bal / 10).toFixed(1)}</span>
          </div>
          <b class="wb-num">${fmt(bal)}</b>
          <div class="wb-bottom">
            <span class="wb-chip">1 元 = 10 分</span>
            <span class="wb-chip wb-chip-light">已兑换 ${doneCnt} 件</span>
            <span class="wb-spacer"></span>
          </div>
        </div>`;

      return `${head('愿望单', '', `正在攒 ${items.length} 个 · 已兑换 ${doneCnt} 件`)}
        ${tabsHtml}
        ${wishBanner}
        <section class="wood-panel sub-panel">
          <div class="panel-head"><h2><span class="wood-tag wood-tag-berry">正在攒</span></h2>
            <button class="wood-btn wood-btn-sm" type="button" data-new-wish><span class="btn-ico" data-icon="plus" data-icon-kind="mono"></span>新愿望</button></div>
          ${items.length ? items.map((w) => {
            const st = wishState(w);
            const pct = Math.min(100, Math.round((bal / w.pointsCost) * 100));
            return `<div class="wish-card is-editable" data-edit-wish="${w.id}" role="button" tabindex="0"
              aria-label="编辑愿望：${esc(w.title)}" title="点空白处编辑">
              <span class="wish-emoji go-emoji">${w.emoji}</span>
              <div class="wc-body"><b>${esc(w.title)}</b>
                <small>${w.kind === 'goods' ? `¥${w.priceCny} · ` : '事件 · '}需要 ${fmt(w.pointsCost)} 分${w.kind === 'goods' ? '' : (w.needConfirm ? ' · 需对方确认' : ' · 自己就能用')}</small></div>
              <div class="wc-bar"><i style="width:${pct}%"></i></div>
              <button class="hold-btn" type="button"
                data-redeem="${w.id}" ${st.ok ? '' : 'disabled'}
                aria-label="${esc(w.title)}：${st.ok ? '按住一秒兑换' : st.label}">
                <span class="hold-fill" aria-hidden="true"></span>
                <span class="hold-label">${st.ok ? '按住兑换' : esc(st.label)}</span>
              </button>
            </div>`; }).join('') : emptyBlock('愿望单还是空的。加一个想换的东西，攒够分就能兑。', 'gift')}
        </section>
        <section class="wood-panel sub-panel">
          <div class="panel-head"><h2><span class="wood-tag">兑换记录</span></h2></div>
          ${reds.length ? reds.map((r) => `<div class="red-row">
            <span class="red-title">${esc(r.title)}</span>
            <span class="red-points">-${fmt(r.points)}</span>
            <span class="chip chip-muted">${label[r.status] || r.status}</span>
            <span class="goal-act">
              ${r.status === 'confirmed' ? '<button class="text-btn" type="button" data-red-done="' + r.id + '">已收到</button><button class="text-btn" type="button" data-red-cancel="' + r.id + '">撤回</button>' : ''}
            </span></div>`).join('') : emptyBlock('还没有兑换记录。')}
        </section>`;
    }

    /* ── ta 的视角（只读）────────────────────────────── */
    const pw = store.partnerWishes;   // null = 还没加载
    const pName = (pid && userById(pid) && userById(pid).name) || 'ta';
    const loaded = Array.isArray(pw);
    const all = loaded ? pw : [];
    const activeCnt = all.filter((w) => w.status === 'active').length;

    return `${head('愿望单', '', loaded ? `${pName}正在攒 ${activeCnt} 个` : '正在加载…')}
      ${tabsHtml}
      <section class="wood-panel sub-panel">
        <div class="panel-head"><h2><span class="wood-tag wood-tag-berry">ta 的愿望单</span></h2>
          <span class="wish-ro-hint">只读</span></div>
        ${!loaded
          ? emptyBlock('正在加载 ta 的愿望单…')
          : (all.length ? all.map((w) => {
              const done = w.status !== 'active';
              return `<div class="wish-card is-readonly">
                <span class="wish-emoji go-emoji">${w.emoji}</span>
                <div class="wc-body"><b>${esc(w.title)}</b>
                  <small>${w.kind === 'goods' ? `¥${w.priceCny} · ` : '事件 · '}需要 ${fmt(w.pointsCost)} 分${w.kind === 'goods' ? '' : (w.needConfirm ? ' · 需对方确认' : ' · 自己就能用')}</small></div>
                <span class="wish-ro-state ${done ? 'is-done' : ''}">${done ? '已兑换' : '攒着'}</span>
              </div>`;
            }).join('')
            : emptyBlock(pName + '还没加愿望。', 'gift'))}
      </section>`;
  }


  /* ═══════════════════════════════════════════════════════
     匹配大厅：未配对时是主界面，配对后收成一个入口
     ═══════════════════════════════════════════════════════ */
  function renderHallPage() {
    const uid = store.currentUser;
    const h = store.hall;
    const mine = store.accounts.find((a) => a.id === uid);
    const incoming = h.invites.filter((i) => i.to === uid && i.status === 'pending');
    const outgoing = h.invites.filter((i) => i.from === uid && i.status === 'pending');

    const myCard = `
      <section class="wood-panel sub-panel hall-mine">
        <div class="panel-head"><h2><span class="wood-tag wood-tag-gold">我的介绍</span></h2>
          <button class="text-btn" type="button" data-hall-edit>${h.myNote ? '改一下' : '写一段'}</button></div>
        ${h.myNote
          ? `<p class="hall-note">${esc(h.myNote)}</p>`
          : '<p class="hall-empty">还没写自我介绍。写清楚作息和目标，更容易找到合适的搭子。</p>'}
        <p class="fg-note">大厅里的人能看到这段介绍和你的目标摘要。</p>
      </section>`;

    const inviteCards = (incoming.length || outgoing.length) ? `
      <section class="wood-panel sub-panel">
        <div class="panel-head"><h2><span class="wood-tag wood-tag-berry">配对邀请</span></h2>
          <p>${incoming.length + outgoing.length} 条</p></div>
        ${incoming.map((i) => {
          const who = store.accounts.find((a) => a.id === i.from) || store.hall.listings.find((l) => l.id === i.from);
          return `<div class="hall-card is-incoming">
            <span class="hall-avatar">${who && who.avatar ? who.avatar : '🙂'}</span>
            <div class="hall-info"><b>${esc(who ? who.name : '有人')}</b><small>想和你配对</small></div>
            <button class="chip-btn" type="button" data-hall-accept="${i.id}">接受</button>
            <button class="text-btn" type="button" data-hall-decline="${i.id}">拒绝</button>
          </div>`;
        }).join('')}
        ${outgoing.map((i) => {
          const who = store.accounts.find((a) => a.id === i.to) || store.hall.listings.find((l) => l.id === i.to);
          return `<div class="hall-card is-outgoing">
            <span class="hall-avatar">${who && who.avatar ? who.avatar : '🙂'}</span>
            <div class="hall-info"><b>${esc(who ? who.name : '对方')}</b><small>已发出邀请，等对方回应</small></div>
            <button class="text-btn" type="button" data-hall-cancel="${i.id}">撤回</button>
          </div>`;
        }).join('')}
      </section>` : '';

    const listHtml = store.hall.listings.map((l) => {
      const invited = store.hall.invites.some((i) => i.from === uid && i.to === l.id && i.status === 'pending');
      return `<div class="hall-card">
        <span class="hall-avatar">${l.avatar}</span>
        <div class="hall-info">
          <b>${esc(l.name)}</b>
          <p class="hall-note">${esc(l.note)}</p>
          <small class="hall-goal">🎯 ${esc(l.goal)}</small>
        </div>
        ${invited
          ? '<span class="chip chip-muted">已邀请</span>'
          : `<button class="chip-btn" type="button" data-hall-invite="${l.id}">邀请</button>`}
      </div>`;
    }).join('');

    return `${head('找一个搭子', '', `大厅里还有 ${store.hall.listings.length} 个人`)}
      ${myCard}
      ${inviteCards}
      <section class="wood-panel sub-panel">
        <div class="panel-head"><h2><span class="wood-tag">大厅</span></h2><p>先看看别人的介绍</p></div>
        ${listHtml || emptyBlock('大厅里现在没人。过会儿再来看看。')}
      </section>
      <section class="wood-panel sub-panel">
        <div class="panel-head"><h2><span class="wood-tag">已经有搭子了？</span></h2></div>
        <p class="fg-note">对方给你邀请码的话，输进去就能直接配对，不用经过大厅。</p>
        <div class="ng-actions" style="margin-top:12px">
          <button class="wood-btn wood-btn-sm" type="button" data-open-join>用邀请码加入</button>
        </div>
      </section>`;
  }

  /* 配对后：大厅收成一个小入口 */
  function renderHallEntry() {
    const pending = store.hall.invites.filter((i) => (i.to === store.currentUser || i.from === store.currentUser) && i.status === 'pending').length;
    return `<section class="wood-panel sub-panel hall-entry">
      <div class="hall-entry-row">
        <span class="hall-entry-ico" data-icon="us"></span>
        <div class="hall-entry-copy"><b>匹配大厅</b><small>已经配对，想看看别人的进度可以去逛</small></div>
        ${pending ? `<span class="chip chip-gold">${pending} 条邀请</span>` : ''}
        <button class="text-btn" type="button" data-hall-open>进去看看 →</button>
      </div>
    </section>`;
  }

  function openHallEdit() {
    const s = openSheet({
      title: '我的介绍', width: 480,
      body: `<textarea id="hallNote" class="fg-input" rows="4" maxlength="200" placeholder="比如：早起型，想找个人一起坚持每天跑步">${esc(store.hall.myNote)}</textarea>
        <p class="fg-note">写清楚作息、目标和强度，比写「求搭子」有用得多。</p>`,
      actions: `<button class="text-btn" type="button" data-cancel>取消</button>
        <button class="wood-btn" type="button" data-ok>保存</button>`,
    });
    $('[data-cancel]', s.el).addEventListener('click', () => s.close());
    $('[data-ok]', s.el).addEventListener('click', () => {
      store.hall.myNote = $('#hallNote', s.el).value.trim();
      s.close(); renderView('us'); toast('介绍已更新');
    });
  }

  /* 大厅里的「进去看看」：单独开一个浮层，不占主界面 */
  function openHallModal() {
    const uid = store.currentUser;
    const invited = (id) => store.hall.invites.some((i) => i.from === uid && i.to === id && i.status === 'pending');
    const body = `
      <p class="sheet-text">这里的人也在找搭子。你已经配对过了，再邀请会替换掉现在的搭档，谨慎操作。</p>
      ${store.hall.listings.map((l) => `<div class="hall-card">
        <span class="hall-avatar">${l.avatar}</span>
        <div class="hall-info"><b>${esc(l.name)}</b>
          <p class="hall-note">${esc(l.note)}</p>
          <small class="hall-goal">🎯 ${esc(l.goal)}</small></div>
        ${invited(l.id) ? '<span class="chip chip-muted">已邀请</span>'
          : `<button class="chip-btn" type="button" data-hall-invite="${l.id}">邀请</button>`}
      </div>`).join('')}`;
    const s = openSheet({ title: '匹配大厅', width: 560, body, actions: `<button class="wood-btn" type="button" data-cancel>关闭</button>` });
    $('[data-cancel]', s.el).addEventListener('click', () => s.close());
  }


  /* ═══════════════════════════════════════════════════════
     手机使用时长：今日对比 + App 排行 + 7 天折线
     ═══════════════════════════════════════════════════════ */
  const fmtDur = (sec) => {
    const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
    return h ? `${h} 小时 ${m} 分` : `${m} 分钟`;
  };

  function renderUsageSection(uid, pid) {
    const u = store.usage;
    // 没有上报数据时给一份全 0 的空数据，保证框始终在
    const empty = { today: { total: 0, apps: [] }, week: [0, 0, 0, 0, 0, 0, 0] };
    const me = u[uid] || empty;
    const ta = (pid && u[pid]) || empty;
    const hasData = !!(u[uid] || (pid && u[pid]));
    const partnerName = pid ? userById(pid).name : '对方';

    // 7 天折线
    const days = me.week.map((_, i) => i);
    const maxSec = Math.max(3600, ...me.week, ...ta.week);
    const W = 560, H = 120, PAD = 8;
    const x = (i) => PAD + (i * (W - PAD * 2)) / (days.length - 1);
    const y = (v) => H - PAD - (v / maxSec) * (H - PAD * 2);
    const path = (arr) => arr.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
    const labels = days.map((i) => {
      const d = new Date(); d.setDate(d.getDate() - (6 - i));
      return i % 2 === 0 ? `<text x="${x(i)}" y="${H - 1}" text-anchor="middle" class="wc-label">${d.getMonth() + 1}/${d.getDate()}</text>` : '';
    }).join('');

    const apps = (data) => data.today.apps.map((a) => {
      const pct = Math.round((a.sec / data.today.total) * 100);
      return `<div class="app-row">
        <span class="app-name">${esc(a.name)}</span>
        <div class="app-bar"><span style="width:${pct}%"></span></div>
        <span class="app-time">${fmtDur(a.sec)}</span>
      </div>`;
    }).join('');

    return `<section class="wood-panel sub-panel">
      <div class="panel-head"><h2><span class="wood-tag">手机使用时长</span></h2>
        <p>手机端每天自动上报</p></div>
      ${hasData ? '' : '<p class="usage-empty-hint">手机端还没上报数据。下面是空的，等对方装上手机版就会自动填进来。</p>'}
      <div class="usage-today">
        <div class="usage-cell me"><span>我今天</span><b>${fmtDur(me.today.total)}</b></div>
        <div class="usage-cell ta"><span>${esc(partnerName)}今天</span><b>${fmtDur(ta.today.total)}</b></div>
      </div>
      <p class="fg-label">这七天</p>
      <svg class="usage-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="近七天使用时长折线">
        <path d="${path(me.week)}" class="wc-line me"/>
        <path d="${path(ta.week)}" class="wc-line ta"/>
        ${days.map((i) => `<circle cx="${x(i)}" cy="${y(me.week[i])}" r="2.5" class="wc-dot me"/>`).join('')}
        ${days.map((i) => `<circle cx="${x(i)}" cy="${y(ta.week[i])}" r="2.5" class="wc-dot ta"/>`).join('')}
        ${labels}
      </svg>
      <div class="chart-legend" style="margin-top:6px">
        <span><i style="background:var(--leaf)"></i>我</span>
        <span><i style="background:var(--sky)"></i>${esc(partnerName)}</span>
      </div>
      <p class="fg-label" style="margin-top:14px">我今天的时间花在哪</p>
      ${me.today.apps.length ? apps(me) : emptyBlock('还没有记录。手机上装了荔程碑，每天会自动上报。', 'cup')}
    </section>`;
  }


  /* ═══════════════════════════════════════════════════════
     荔子：对话式拆目标。演示版用规则生成提议，不接模型
     ═══════════════════════════════════════════════════════ */
  const ZOOWY_TEMPLATES = {
    book: { title: '把读书目标拆成小目标', steps: ['读完一本你一直想读的书', '写一段读后感', '再挑下一本'] },
    run: { title: '把运动目标拆成小目标', steps: ['先连续三天各跑 2 公里', '加到 3 公里，跑一周', '跑一次 5 公里'] },
    word: { title: '把背单词拆成小目标', steps: ['每天背 20 个，坚持 7 天', '背完一轮，做一次自测', '把错词单独过一遍'] },
    default: { title: '把这个目标拆开', steps: ['先做最小的一步（一次就能完成）', '再往前推一步', '最后收尾'] },
  };

  function 荔子Pick(text) {
    if (/读|书/.test(text)) return ZOOWY_TEMPLATES.book;
    if (/跑|运动|健身/.test(text)) return ZOOWY_TEMPLATES.run;
    if (/单词|英语|词汇/.test(text)) return ZOOWY_TEMPLATES.word;
    return ZOOWY_TEMPLATES.default;
  }

  function openZoowy(bigId) {
    const b = bigId ? store.biggoals.find((x) => String(x.id) === String(bigId)) : null;
    const s = openSheet({
      title: '和 荔子 聊聊',
      width: 560,
      body: `
        <div class="zoowy-line">
          <span class="zoowy-avatar">🤖</span>
          <div class="zoowy-bubble">
            ${b ? `你想把「${esc(b.title)}」拆成几步？我帮你理理。` : '告诉我你今年想做的一件大事，我帮你拆成能做的几步。'}
          </div>
        </div>
        <div class="zoowy-input-row">
          <input id="zoowyText" class="fg-input" type="text" maxlength="60" placeholder="${b ? '比如：按季度拆' : '比如：今年读完 24 本书'}"/>
          <button class="wood-btn wood-btn-sm" type="button" data-zoowy-send>发</button>
        </div>
        <div id="zoowyReply"></div>`,
      actions: `<button class="text-btn" type="button" data-cancel>先不聊了</button>`,
    });
    $('[data-cancel]', s.el).addEventListener('click', () => s.close());

    const send = () => {
      const text = ($('#zoowyText', s.el).value || '').trim();
      if (!text) { toast('先说说你想做什么'); return; }
      const tpl = 荔子Pick(text);
      const reply = $('#zoowyReply', s.el);
      reply.innerHTML = `
        <div class="zoowy-line">
          <span class="zoowy-avatar">🤖</span>
          <div class="zoowy-bubble">
            我建议这样拆：<br/>
            ${tpl.steps.map((x, i) => `${i + 1}. ${esc(x)}`).join('<br/>')}
            <div class="zoowy-actions">
              <button class="chip-btn" type="button" data-zoowy-accept>就这样，加进我的目标</button>
              <button class="text-btn" type="button" data-zoowy-again>换个说法</button>
            </div>
          </div>
        </div>`;
      reply.querySelector('[data-zoowy-again]').addEventListener('click', () => {
        reply.innerHTML = '';
        $('#zoowyText', s.el).focus();
      });
      reply.querySelector('[data-zoowy-accept]').addEventListener('click', async () => {
        try {
          for (let i = 0; i < tpl.steps.length; i++) {
            await API.createGoal({
              type: 'stage',
              title: tpl.steps[i],
              emoji: '🏁',
              description: `由 荔子 拆分 · 第 ${i + 1} 步`,
              est_total_min: 120,
              difficulty: 2,
              start_date: todayKey(),
              end_date: shiftDay(30 + i * 15),
              accept_criteria: `做完「${tpl.steps[i]}」`,
            });
          }
          s.close();
          await loadAll();
          toast(`已加入 ${tpl.steps.length} 个小目标`);
        } catch (e) {
          toast(e.message || '加入失败');
        }
      });
    };
    $('[data-zoowy-send]', s.el).addEventListener('click', send);
    $('#zoowyText', s.el).addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
  }


  /* ═══════════════════════════════════════════════════════
     微信式状态：四个分组，选一个 + 一句话
     ═══════════════════════════════════════════════════════ */

  /* ═══════════════════════════════════════════════════════
     小聊天框：只能发预设短句，点一下就发出
     ═══════════════════════════════════════════════════════ */
  // 常用语：只是快捷方式，也可以自己打字
  const CHAT_PHRASES = [
    '今天打卡了吗', '打了，还多做了点', '晚上一起补？', '加油，还差一个', '我先睡了',
  ];

  function unreadChatCount(uid) {
    // 优先用后端算好的未读数
    if (typeof store.chatUnread === 'number' && store.chatUnread > 0) return store.chatUnread;
    const pid = partnerId();
    if (!pid) return 0;
    return store.chat.filter((m) => String(m.from) === String(pid) && !m.read).length;
  }

  function openChat() {
    if (!guard('聊天要先登录。')) return;
    const uid = store.currentUser;
    const pid = partnerId();
    if (!pid) { toast('还没有搭档，配对了才能聊'); return; }

    const renderMsgs = () => store.chat.slice(-20).map((m) => {
      const mine = String(m.from) === String(uid);
      return `<div class="chat-row${mine ? ' is-mine' : ''}">
        <div class="chat-bubble">${esc(m.text)}</div>
        <span class="chat-time">${new Date(m.at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span>
      </div>`;
    }).join('');

    const s = openSheet({
      title: `和 ${esc(userById(pid).name)} 说两句`,
      width: 420,
      body: `
        <div class="chat-list" id="chatList">${renderMsgs()}</div>
        <div class="chat-phrases">
          ${CHAT_PHRASES.map((p) => `<button class="chat-phrase" type="button" data-phrase="${esc(p)}">${esc(p)}</button>`).join('')}
        </div>
        <div class="chat-input-row">
          <input id="chatInput" class="fg-input" type="text" maxlength="200" placeholder="说点什么…"/>
          <button class="wood-btn wood-btn-sm" type="button" data-chat-send>发送</button>
        </div>`,
      actions: `<button class="text-btn" type="button" data-cancel>关闭</button>`,
    });
    $('[data-cancel]', s.el).addEventListener('click', () => s.close());

    // 打开即标记已读
    store.chatReadAt = Date.now();

    const listEl = $('#chatList', s.el);
    listEl.scrollTop = listEl.scrollHeight;
    const openedGeneration = API.generation;
    const isCurrent = () => openedGeneration === API.generation && !isGuest() && s.el.isConnected
      && String(partnerId()) === String(pid);
    API.chat().then(async (res) => {
      if (!isCurrent() || String(res?.partner?.id) !== String(pid)) return;
      mergeChatMessages(res.messages.map(chatMessage));
      listEl.innerHTML = renderMsgs();
      listEl.scrollTop = listEl.scrollHeight;
      const last = store.chat.at(-1);
      if (last) await API.chatRead(last.id);
    }).catch((e) => { if (isCurrent()) toast(e.message || '聊天记录加载失败'); });

    const input = $('#chatInput', s.el);
    const sendButton = $('[data-chat-send]', s.el);
    let sending = false;
    const pushMsg = async (phrase) => {
      if (sending) return;
      const draft = input.value;
      const t = (phrase ?? draft).trim();
      if (!t) { toast('说点什么再发'); return; }
      const generation = API.generation;
      sending = true;
      sendButton.disabled = true;
      try {
        const res = await API.sendChat(t);
        if (generation !== API.generation || isGuest()) return;
        const message = chatMessage(res.message);
        mergeChatMessages([message]);
        if (phrase === undefined && input.value === draft) input.value = '';
        listEl.innerHTML = renderMsgs();
        listEl.scrollTop = listEl.scrollHeight;
      } catch (e) {
        if (generation === API.generation) toast(e.message || '发送失败');
      } finally {
        sending = false;
        sendButton.disabled = false;
      }
    };

    s.el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-phrase]');
      if (b) { pushMsg(b.dataset.phrase); return; }
      if (e.target.closest('[data-chat-send]')) {
        pushMsg();
      }
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        pushMsg();
      }
    });
  }

  function chatMessage(m) {
    return {
      id: m.id,
      from: m.senderId ?? m.sender_id ?? m.from,
      text: m.content || m.text || '',
      at: new Date(m.createdAt ?? m.created_at ?? Date.now()).getTime(),
      read: Boolean(m.readAt || m.read_at),
    };
  }

  function mergeChatMessages(messages) {
    const byId = new Map([...store.chat, ...messages].map((m) => [m.id, m]));
    store.chat = [...byId.values()].sort((a, b) => a.id - b.id).slice(-40);
  }

  const STATUS_GROUPS = [
    { key: 'mood', name: '心情想法', items: [
      ['美滋滋', '😊'], ['裂开', '😵'], ['求安慰', '🥺'], ['等天晴', '🌤️'], ['疲惫', '😮‍💨'],
      ['发呆', '🫥'], ['冲', '💪'], ['emo', '😢'], ['胡思乱想', '💭'], ['元气满满', '✨'],
    ] },
    { key: 'work', name: '工作学习', items: [
      ['搬砖', '🧱'], ['沉迷学习', '📚'], ['忙', '🏃'], ['摸鱼', '🐟'], ['出差', '✈️'],
      ['飞奔回家', '🏠'], ['勿扰模式', '🌙'],
    ] },
    { key: 'activity', name: '活动', items: [
      ['浪', '🌊'], ['打卡', '✅'], ['运动', '🏃‍♀️'], ['喝咖啡', '☕'], ['喝奶茶', '🧋'],
      ['干饭', '🍚'], ['拯救世界', '🦸'],
    ] },
    { key: 'rest', name: '休息', items: [
      ['闭关', '🚪'], ['宅', '🛋️'], ['睡觉', '😴'], ['吸猫', '🐱'], ['遛狗', '🐶'],
      ['玩游戏', '🎮'], ['听歌', '🎧'], ['未知', '❓'],
    ] },
  ];

  function timeAgo(at) {
    const d = Math.floor((Date.now() - at) / 60000);
    if (d < 1) return '刚刚';
    if (d < 60) return `${d} 分钟前`;
    const h = Math.floor(d / 60);
    if (h < 24) return `${h} 小时前`;
    return `${Math.floor(h / 24)} 天前`;
  }

  /* 我的状态卡（「我的」页） */
  function renderMyStatusCard(uid) {
    const s = store.status[uid];
    return `<section class="wood-panel sub-panel">
      <div class="panel-head"><h2><span class="wood-tag wood-tag-gold">我的状态</span></h2>
        ${s ? '<button class="text-btn" type="button" data-status-clear>清除</button>' : ''}</div>
      ${s ? `<button class="st-chip" type="button" data-status-open>
          <span class="st-emoji">${esc(s.emoji)}</span>
          <span class="st-txt"><b>${esc(s.label)}</b><small>${esc(s.text || '点一下换个状态')}</small></span>
          <span class="st-time">${timeAgo(s.at)}</span>
        </button>`
      : `<button class="st-chip is-empty" type="button" data-status-open>
          <span class="st-emoji">💭</span>
          <span class="st-txt"><b>还没设状态</b><small>点一下，选个现在的心情</small></span>
        </button>`}
    </section>`;
  }

  /* 对方状态卡（「我们」页） */
  function renderPartnerStatusCard(pid) {
    const s = store.status[pid];
    return `<section class="wood-panel sub-panel">
      <div class="panel-head"><h2><span class="wood-tag">${esc(userById(pid).name)}的状态</span></h2></div>
      ${s ? `<button class="st-chip" type="button" data-status-view="${pid}">
          <span class="st-emoji">${esc(s.emoji)}</span>
          <span class="st-txt"><b>${esc(s.label)}</b><small>${esc(s.text || '没有留言')} · ${timeAgo(s.at)}</small></span>
        </button>`
      : emptyBlock('ta 还没设状态。', 'moon')}
    </section>`;
  }

  function openStatusPicker() {
    const uid = store.currentUser;
    const cur = store.status[uid];
    let sel = cur ? { emoji: cur.emoji, label: cur.label, group: cur.group } : null;
    const s = openSheet({
      title: '设个状态',
      width: 560,
      body: `
        <p class="sheet-text">选一个现在的状态，再写一句话。对方在「我们」页能看到。</p>
        ${STATUS_GROUPS.map((g) => `
          <p class="fg-label">${g.name}</p>
          <div class="st-grid">
            ${g.items.map(([label, emoji]) => `<button class="st-item${sel && sel.label === label ? ' is-on' : ''}"
              type="button" data-st="${g.key}|${label}|${emoji}">${emoji} ${label}</button>`).join('')}
          </div>`).join('')}
        <label class="fg-field" style="margin-top:14px">一句话（可选）
          <input id="stText" type="text" maxlength="40" placeholder="最多 40 字，比如：今晚把报告写完了" value="${esc(cur ? cur.text || '' : '')}"/>
        </label>`,
      actions: `<button class="text-btn" type="button" data-cancel>取消</button>
        <button class="wood-btn" type="button" data-ok>就这样</button>`,
    });
    s.el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-st]');
      if (!b) return;
      const [group, label, emoji] = b.dataset.st.split('|');
      sel = { group, label, emoji };
      $$('.st-item', s.el).forEach((x) => x.classList.toggle('is-on', x === b));
    });
    $('[data-cancel]', s.el).addEventListener('click', () => s.close());
    $('[data-ok]', s.el).addEventListener('click', async () => {
      if (!sel) { toast('先选一个状态'); return; }
      const text = $('#stText', s.el).value.trim();
      try {
        await API.setStatus({ emoji: sel.emoji, label: sel.label, group: sel.group, text });
        s.close();
        await loadAll();
        toast('状态已更新');
      } catch (e) {
        toast(e.message || '设置失败');
      }
    });
  }

  function renderUsView() {
    const uid = store.currentUser;
    const pid = partnerId();
    const pU = pid ? userById(pid) : null;
    if (!pU) return renderHallPage();

    const rows = (id) => ({
      bal: balanceOf(id), month: monthPoints(id), streak: bestStreak(id), rate: completionRate(id),
      mins: store.checks.filter((c) => c.userId === id && c.status === 'credited' && c.date.slice(0, 7) === todayKey().slice(0, 7))
        .reduce((s, c) => s + c.minutes, 0),
    });
    const a = rows(uid), b = rows(pid);
    const pend = store.verifications.filter((v) => v.userId === pid);
    const pendingChecks = store.checks.filter((c) => c.userId === pid && c.status === 'pending');
    const pendingVerifies = pend.filter((v) => v.status === 'pending');

    const reviewItems = [
      ...pendingChecks.map((c) => {
        const g = goalOf(c.goalId);
        return `<div class="goal-mini">
          <span class="ge go-emoji">${g ? (g.emoji || '🌱') : '🌱'}</span>
          <span class="gm"><b>${esc(g ? g.title : '打卡')}</b>
            <small>${esc(userById(c.userId).name)} · 日常打卡 · ${c.date.slice(5)} · ${c.minutes} 分钟 · +${c.points} 分</small></span>
          <span class="chip chip-type">日常</span>
          <span class="chip chip-gold">${reviewLeftText(c)}</span>
          <span class="goal-act"><button class="chip-btn review-btn" type="button" data-review="${c.id}">去审核</button></span>
        </div>`;
      }),
      ...pendingVerifies.map((v) => {
        const g = goalOf(v.goalId);
        return `<div class="goal-mini">
          <span class="ge go-emoji">${g ? g.emoji : '🏁'}</span>
          <span class="gm"><b>${esc(g ? g.title : '目标')}</b>
            <small>${esc(userById(v.userId).name)} · 小目标第 ${v.submitCount} 次提交 · 完成 +${g ? stagePoints(g) : 0} 分</small></span>
          <span class="chip chip-type">小目标</span>
          <span class="goal-act"><button class="chip-btn review-btn" type="button" data-verify="${v.id}">去审核</button></span>
        </div>`;
      }),
    ];
    const reviewTotal = reviewItems.length;
    const unread = unreadChatCount(uid);

    // 抽屉：默认「今天要处理」展开，其余收起
    const openSet = store.usDrawers || { review: true, compare: false, plan: false, shared: false };
    const drawer = (key, ico, title, sub, badge, body) => `
      <section class="us-drawer${openSet[key] ? ' is-open' : ''}">
        <button class="us-drawer-head" type="button" data-us-drawer="${key}">
          <span class="usd-ico">${ico}</span>
          <span class="usd-main"><b>${title}</b><small>${sub}</small></span>
          ${badge ? `<span class="usd-badge">${badge}</span>` : ''}
          <span class="usd-arrow" aria-hidden="true"></span>
        </button>
        <div class="us-drawer-body">${body}</div>
      </section>`;

    // ① 今天要处理
    const reviewBody = reviewItems.length
      ? reviewItems.join('')
      : '<p class="task-empty">☕ 今天没有等你审核的事，歇会儿。</p>';

    // ② 数据对比
    const compareBody = `
      <div class="duo-cards">
        <div class="duo-card"><div class="dc-head"><span data-icon="avatar" data-icon-kind="badge"></span> ${userById(uid).name}</div>
          <dl><dt>可用积分</dt><dd>${fmt(a.bal)}</dd><dt>本月得分</dt><dd>+${fmt(a.month)}</dd><dt>当前连续</dt><dd>${a.streak} 天</dd><dt>完成率</dt><dd>${a.rate}%</dd><dt>时间投入</dt><dd>${a.mins} 分钟</dd></dl></div>
        <div class="duo-card"><div class="dc-head"><span data-icon="avatar" data-icon-kind="badge"></span> ${pU.name}</div>
          <dl><dt>可用积分</dt><dd>${fmt(b.bal)}</dd><dt>本月得分</dt><dd>+${fmt(b.month)}</dd><dt>当前连续</dt><dd>${b.streak} 天</dd><dt>完成率</dt><dd>${b.rate}%</dd><dt>时间投入</dt><dd>${b.mins} 分钟</dd></dl></div>
      </div>
      ${renderUsageSection(uid, pid)}`;

    // ③ ta 的计划：优先用 /api/partner 拉回来的
    const partnerGoals = (store.partnerGoals && store.partnerGoals.length)
      ? store.partnerGoals
      : store.goals.filter((g) => String(g.ownerId) === String(pid) && g.status !== 'abandoned');
    const planBody = `
      ${renderPartnerStatusCard(pid)}
      <div class="plan-list">
        ${partnerGoals.length ? partnerGoals.map((g) => `
          <div class="plan-row">
            <span class="plan-emoji">${g.emoji || '🌱'}</span>
            <span class="plan-main"><b>${esc(g.title)}</b><small>${g.type === 'stage' ? '小目标' : '日常'} · ${g.status === 'achieved' ? '已达成' : g.status === 'reviewing' ? '待审核' : '进行中'}</small></span>
          </div>`).join('') : emptyBlock('ta 还没建目标。', 'sprout')}
      </div>`;

    // ④ 共同记录
    const recentChecks = store.checks.filter((c) => c.userId === pid).slice(-5).reverse();
    const sharedBody = `
      <ul class="timeline-list">
        ${recentChecks.map((c) => {
          const g = goalOf(c.goalId);
          return `<li><span class="tl-date">${c.date.slice(5)}</span><span class="tl-dot is-partner"></span>
            <span><b>${esc(g ? g.title : '')}</b> ${c.minutes} 分钟 · +${c.points} 分${c.note ? ' · ' + esc(c.note) : ''}</span></li>`;
        }).join('') || '<li class="task-empty-wrap">' + emptyBlock('ta 还没有打卡记录。', 'cup') + '</li>'}
      </ul>
      ${renderHallEntry()}`;

    // 聊天入口放到最上面，做成绿色主操作条（不用棕色）
    const chatBar = `
      <div class="us-chat-bar">
        <span class="ucb-ico" data-icon="us" aria-hidden="true"></span>
        <div class="ucb-copy"><b>和 ${esc(pU.name)} 说两句</b><small>可以打字，也有常用语</small></div>
        ${unread ? `<span class="ucb-unread">${unread} 条未读</span>` : ''}
        <button class="ucb-btn" type="button" data-chat-open>打开 →</button>
      </div>`;

    return `${head('我们', `第 ${Math.max(1, Math.round((Date.now() - new Date(pairOf(uid).since.replace(/-/g, '/')).getTime()) / 86400000) + 1)} 天`, `一起打卡 ${Math.min(a.streak, b.streak)} 天`)}
      ${chatBar}
      <div class="us-drawers">
        ${drawer('review', '📌', '今天要处理', `待审核 · ta 今天的打卡${unread ? ' · 未读消息' : ''}`, reviewTotal ? `${reviewTotal} 件` : '', reviewBody)}
        ${drawer('compare', '📊', '数据对比', '并排看看 · 手机时长 · 7 天趋势', '3 个板块', compareBody)}
        ${drawer('plan', '📖', 'ta 的计划', '大目标 · 日常目标 · 当前状态', `${partnerGoals.length} 个`, planBody)}
        ${drawer('shared', '🎁', '共同记录', '最近的打卡 · 兑换 · 大厅', '', sharedBody)}
      </div>`;
  }


  /* ── 「我的」页：日报 / 画像 / 账号 ─────────────────── */
  function openReportEdit() {
    const uid = store.currentUser;
    const r = store.dailyReports.filter((x) => x.userId === uid).sort((a, b) => b.date.localeCompare(a.date))[0];
    if (!r) { toast('还没有小结可以改'); return; }
    const s = openSheet({
      title: '修改小结', width: 480,
      body: `<textarea id="repText" class="fg-input" rows="5" maxlength="300">${esc(r.edited || r.text)}</textarea>`,
      actions: `<button class="text-btn" type="button" data-cancel>取消</button>
        <button class="wood-btn" type="button" data-ok>保存</button>`,
    });
    $('[data-cancel]', s.el).addEventListener('click', () => s.close());
    $('[data-ok]', s.el).addEventListener('click', () => {
      r.edited = $('#repText', s.el).value.trim();
      s.close(); renderView('data'); toast('已保存');
    });
  }

  function openProfileEdit(key) {
    const uid = store.currentUser;
    store.profiles[uid] = store.profiles[uid] || { blocks: {}, history: [] };
    const p = store.profiles[uid];
    p.blocks = p.blocks || {};
    const label = { basic: '基本情况', resume: '经历', skills: '技能', goal: '目标', important: '对方需要知道的' }[key] || key;
    const s = openSheet({
      title: `填写${label}`, width: 480,
      body: `<textarea id="profText" class="fg-input" rows="4" maxlength="300" placeholder="写给对方看的">${esc(p.blocks[key] || '')}</textarea>
        <p class="fg-note">这部分对方能看见，改动会记进变更历史。</p>`,
      actions: `<button class="text-btn" type="button" data-cancel>取消</button>
        <button class="wood-btn" type="button" data-ok>保存</button>`,
    });
    $('[data-cancel]', s.el).addEventListener('click', () => s.close());
    $('[data-ok]', s.el).addEventListener('click', async () => {
      const v = $('#profText', s.el).value.trim();
      const btn = $('[data-ok]', s.el);
      if (btn) { btn.disabled = true; btn.textContent = '保存中…'; }
      try {
        // 后端块名：basic / resume / skills / goal / important
        const apiKey = { basic: 'basic', resume: 'resume', skills: 'skills', goal: 'goal_progress', important: 'important' }[key] || key;
        await API.saveProfileBlock(apiKey, v);
        const before = p.blocks[key] || '';
        p.blocks[key] = v;
        p.history = p.history || [];
        if (v !== before) p.history.unshift({ at: Date.now(), summary: `${before ? '修改' : '新增'}「${label}」`, seen: false });
        s.close(); renderView('data'); toast('已保存');
      } catch (e) {
        if (btn) { btn.disabled = false; btn.textContent = '保存'; }
        toast(e.message || '保存失败');
      }
    });
  }

  function openAccountEdit() {
    const uid = store.currentUser;
    const acc = userById(uid);
    if (!acc) return;
    const s = openSheet({
      title: '账号设置', width: 460,
      body: `
        <label class="fg-field">用户名
          <input id="acName" type="text" maxlength="20" value="${esc(acc.name)}"/>
        </label>
        <label class="fg-field">新密码（不改就留空）
          <input id="acPwd" type="password" maxlength="32" placeholder="至少 6 位"/>
        </label>
        <label class="fg-field">确认新密码
          <input id="acPwd2" type="password" maxlength="32" placeholder="再输一次"/>
        </label>`,
      actions: `<button class="text-btn" type="button" data-cancel>取消</button>
        <button class="wood-btn" type="button" data-ok>保存</button>`,
    });
    $('[data-cancel]', s.el).addEventListener('click', () => s.close());
    $('[data-ok]', s.el).addEventListener('click', async () => {
      const name = $('#acName', s.el).value.trim();
      const pwd = $('#acPwd', s.el).value;
      const pwd2 = $('#acPwd2', s.el).value;
      if (!name) { toast('用户名不能为空'); return; }
      if (pwd) {
        if (pwd.length < 6) { toast('密码至少 6 位'); return; }
        if (pwd !== pwd2) { toast('两次密码不一样'); return; }
      }
      try {
        if (name !== acc.name) await API.updateMe({ username: name });
        if (pwd) await API.changePassword('', pwd);
        s.close();
        await loadAll();
        toast('已保存');
      } catch (e) {
        toast(e.message || '保存失败');
      }
    });
  }

  function renderMeView() {
    if (isGuest()) return renderGuestMe();

    const uid = store.currentUser;
    const u = userById(uid);
    const bal = balanceOf(uid);
    const led = store.ledger.filter((l) => l.userId === uid).slice(-8).reverse();
    const typeName = { checkin: '打卡', streak_bonus: '连续奖励', stage_credit: '小目标', checkin_revoke: '撤销', redeem_charge: '兑换', redeem_refund: '退回', opening: '本月累计' };
    const pair = pairOf(uid);
    const incomingReqs = store.pairRequests.filter((q) => q.to === uid);
    const report = store.dailyReports.filter((r) => r.userId === uid).sort((a, b) => b.date.localeCompare(a.date))[0];
    const profile = store.profiles[uid];
    const settings = store.settings[uid] || { aiReport: false, dailyDigest: false };
    const unreadChanges = profile && profile.history ? profile.history.filter((h) => !h.seen).length : 0;
    const diary = store.diary.filter((d) => d.date >= shiftDay(-1));

    const tab = store.meTab || 'account';
    const tabs = `
      <div class="me-subtabs">
        <button class="me-subtab${tab === 'account' ? ' is-on' : ''}" type="button" data-me-tab="account">账号</button>
        <button class="me-subtab${tab === 'record' ? ' is-on' : ''}" type="button" data-me-tab="record">记录</button>
        <button class="me-subtab${tab === 'setting' ? ' is-on' : ''}" type="button" data-me-tab="setting">设置</button>
      </div>`;

    /* 数据总览：六宫格（学手机端 stat-grid） */
    const myChecks = store.checks.filter((c) => String(c.userId) === String(uid));
    const totalMins = myChecks.filter((c) => c.status === 'credited').reduce((s, c) => s + c.minutes, 0);
    const rejectedCnt = myChecks.filter((c) => c.status === 'rejected').length;
    // 本月完成率：已过天数 × 每天应做目标数 作为分母，更贴近真实
    const monthKey = todayKey().slice(0, 7);
    const dayOfMonth = new Date().getDate();
    const activeDaily = store.goals.filter((g) => String(g.ownerId) === String(uid) && g.type === 'daily' && g.status === 'active');
    let monthDue = 0;
    for (let d = 1; d <= dayOfMonth; d++) {
      const date = `${monthKey}-${String(d).padStart(2, '0')}`;
      monthDue += activeDaily.filter((g) => dueToday(g, date)).length;
    }
    const monthDone = myChecks.filter((c) => c.status === 'credited' && c.date.slice(0, 7) === monthKey).length;
    const monthRate = monthDue ? Math.round((monthDone / monthDue) * 100) : 0;
    const statsGrid = `
      <div class="me-stats">
        <div class="stat-cell">
          <span class="sc-label">本月得分</span>
          <b class="sc-val">+${fmt(monthPoints(uid))}</b>
        </div>
        <div class="stat-cell">
          <span class="sc-label">当前余额</span>
          <b class="sc-val">${fmt(bal)}</b>
        </div>
        <div class="stat-cell">
          <span class="sc-label">最长连续</span>
          <b class="sc-val">${bestStreak(uid)}<i>天</i></b>
        </div>
        <div class="stat-cell">
          <span class="sc-label">本月完成率</span>
          <b class="sc-val">${Math.min(100, monthRate)}<i>%</i></b>
        </div>
        <div class="stat-cell">
          <span class="sc-label">总投入时长</span>
          <b class="sc-val">${(totalMins / 60).toFixed(1)}<i>小时</i></b>
        </div>
        <div class="stat-cell">
          <span class="sc-label">被驳回次数</span>
          <b class="sc-val${rejectedCnt > 0 ? ' is-warn' : ''}">${rejectedCnt}</b>
        </div>
      </div>`;

    const pane = tab === 'account' ? `<section class="wood-panel sub-panel">
          <div class="panel-head"><h2><span class="wood-tag">账号</span></h2></div>
          ${incomingReqs.length ? incomingReqs.map((q) => `
            <div class="me-row req-row">
              <span class="me-avatar" data-icon="avatar" data-icon-kind="badge"></span>
              <div class="me-who"><b>${esc(userById(q.from).name)}</b><small>想和你配对</small></div>
              <button class="chip-btn" type="button" data-req-accept="${q.id}">同意</button>
              <button class="text-btn" type="button" data-req-reject="${q.id}">拒绝</button>
            </div>`).join('') : ''}
          <div class="me-row"><span class="me-avatar" data-icon="avatar" data-icon-kind="badge"></span>
            <div class="me-who"><b>${esc(u.name)}</b><small>当前登录账号</small></div>
            <button class="text-btn" type="button" data-switch>切换账号</button>
            <button class="text-btn" type="button" data-logout>退出登录</button></div>
          <div class="me-row"><span class="me-label">搭档</span><b>${partnerId() ? userById(partnerId()).name : '未配对'}</b>
            ${partnerId() ? `<button class="text-btn" type="button" data-unpair>解除配对</button>` : `<button class="text-btn" type="button" data-pair>用邀请码配对</button>`}</div>
          <div class="me-row invite-row">
            <span class="me-label">我的邀请码</span>
            <button class="invite-toggle" type="button" data-reveal-invite>
              <span class="invite-hint">点击查看</span>
            </button>
          </div>
          <div class="invite-box" id="inviteBox" hidden>
            <div class="invite-code-row">
              <b id="inviteCode">${inviteOf(uid)}</b>
              <button class="chip-btn" type="button" data-copy-invite>复制</button>
            </div>
            <p class="fg-note">这个码是你的，不会变。让对方在「我的」里输入，再点同意就配对了。</p>
          </div>
          <div class="me-row"><span class="me-label">校园积分</span><b>学校发放 · 兑礼品</b>
            <button class="text-btn" type="button" data-campus>查看 →</button></div>
          <div class="me-row"><span class="me-label">学院活动</span><b>参加 · 打卡赢积分</b>
            <button class="text-btn" type="button" data-activities>查看 →</button></div>
        </section>
<section class="wood-panel sub-panel">
        <div class="panel-head"><h2><span class="wood-tag">我的画像</span></h2>
          ${unreadChanges ? `<p>${unreadChanges} 条变更未读</p>` : '<p>对方可见</p>'}</div>
        ${['basic:基本情况', 'resume:经历', 'skills:技能', 'goal:目标', 'important:对方需要知道的'].map((pair) => {
          const [k, label] = pair.split(':');
          const v = profile && profile.blocks ? profile.blocks[k] || '' : '';
          return `<div class="prof-row"><span class="prof-label">${label}</span>
            <span class="prof-val">${v ? esc(v) : '<i class="prof-empty">还没填</i>'}</span>
            <button class="text-btn" type="button" data-prof="${k}">${v ? '改' : '填'}</button></div>`;
        }).join('')}
        ${(profile && profile.history && profile.history.length) ? `
          <p class="fg-label" style="margin-top:14px">最近变更</p>
          ${profile.history.slice(0, 3).map((h) => `<div class="hist-row">${h.seen ? '' : '<i class="hist-dot"></i>'}${esc(h.summary)}<small>${new Date(h.at).toLocaleDateString('zh-CN')}</small></div>`).join('')}` : ''}
      </section>`
      : tab === 'record' ? `<section class="wood-panel sub-panel">
        <div class="panel-head"><h2><span class="wood-tag">积分流水</span></h2><p>当前 ${fmt(bal)} 分</p></div>
        <table class="ledger">
          <thead><tr><th>日期</th><th>类型</th><th>说明</th><th class="num">变动</th><th class="num">结余</th></tr></thead>
          <tbody>${led.map((l) => `<tr><td>${l.date.slice(5)}</td><td>${typeName[l.type] || l.type}</td>
            <td>${esc(l.note || '')}</td><td class="num ${l.delta > 0 ? 'is-plus' : 'is-minus'}">${l.delta > 0 ? '+' : ''}${l.delta}</td>
            <td class="num">${fmt(l.balanceAfter)}</td></tr>`).join('')}</tbody>
        </table>
      </section>
<section class="wood-panel sub-panel">
        <div class="panel-head"><h2><span class="wood-tag wood-tag-gold">昨日小结</span></h2>
          <p>${report ? (report.shared ? '已分享给对方' : '仅自己可见') : '还没生成'}</p></div>
        ${report ? `<p class="report-text">${esc(report.edited || report.text)}</p>
          <div class="ng-actions" style="margin-top:12px">
            <button class="text-btn" type="button" data-report-edit>修改</button>
            <button class="text-btn" type="button" data-report-share>${report.shared ? '取消分享' : '分享给对方'}</button>
          </div>`
        : emptyBlock('每天 23:30 自动生成，也可以点下面手动生成。', 'book')}
        <div class="ng-actions" style="margin-top:10px">
          <button class="wood-btn wood-btn-sm" type="button" data-report-gen>生成今天的小结</button>
        </div>
      </section>
<section class="wood-panel sub-panel">
        <div class="panel-head"><h2><span class="wood-tag">昨天的话</span></h2><p>${diary.length} 条</p></div>
        ${diary.length ? diary.map((d) => `<div class="diary-row"><b>${userById(d.from).name}</b><p>${esc(d.text)}</p></div>`).join('') : '<p class="task-empty">昨天没留下什么。</p>'}
        <label class="fg-field" style="margin-top:12px">留一句给明天
          <input id="diaryInput" type="text" maxlength="80" placeholder="明天想怎么过"/>
        </label>
        <div class="ng-actions" style="margin-top:10px"><button class="wood-btn wood-btn-sm" type="button" data-diary>记下来</button></div>
      </section>`
      : `<section class="wood-panel sub-panel">
          <div class="panel-head"><h2><span class="wood-tag wood-tag-gold">积分系数</span></h2></div>
          <div class="cfg-row"><span>每分钟基础分</span><input type="number" step="0.1" min="0.1" max="2" value="${CFG.unit}" data-cfg="unit"/></div>
          <div class="cfg-row"><span>单次封顶</span><input type="number" step="10" min="10" max="300" value="${CFG.cap}" data-cfg="cap"/></div>
          <p class="fg-note">两人共用一套系数，改完立即生效。</p>
        </section>
<section class="wood-panel sub-panel">
        <div class="panel-head"><h2><span class="wood-tag">设置</span></h2></div>
        <div class="cfg-row"><span>每天生成小结</span><button class="chip-btn${settings.aiReport ? ' is-on' : ''}" type="button" data-set="aiReport">${settings.aiReport ? '开' : '关'}</button></div>
        <div class="cfg-row"><span>打完了汇报给对方</span><button class="chip-btn${settings.dailyDigest ? ' is-on' : ''}" type="button" data-set="dailyDigest">${settings.dailyDigest ? '开' : '关'}</button></div>
        <div class="cfg-row"><span>改用户名 / 改密码</span><button class="text-btn" type="button" data-account>去改</button></div>
      </section>
<section class="wood-panel sub-panel">
        <div class="panel-head"><h2><span class="wood-tag">我的数据</span></h2></div>
        <p class="fg-note">导出本人的业务记录与 AI 数据，附件为元数据。个人导出不能用于全库恢复。</p>
        <div class="ng-actions" style="margin-top:12px">
          <a class="text-btn" href="/api/export">导出本人数据</a>
          ${Number(store.me?.is_admin) ? '<button class="wood-btn wood-btn-sm" type="button" data-backup>管理员备份</button><a class="text-btn" href="/api/admin/export">全库导出</a>' : ''}
        </div>
        ${Number(store.me?.is_admin) && store.backups.length ? `<p class="fg-label" style="margin-top:12px">最近备份</p>
          ${store.backups.slice(-3).reverse().map((b) => `<div class="hist-row"><a href="/api/backups/${encodeURIComponent(b.name)}">${esc(b.name)}</a><small>${(b.size / 1024).toFixed(1)} KB</small></div>`).join('')}` : ''}
      </section>`;

    return `${head('我的', '', `本月完成 ${monthChecks(uid)} 次 · 连续 ${bestStreak(uid)} 天`)}
      ${Journey.entry()}
      ${statsGrid}
      ${tabs}
      <div class="me-pane">${pane}</div>`;
  }

  /* 访客版「我的」：账号与配对的入口都在这一页 */
  function renderGuestMe() {
    return `${head('我的', '', '还没登录')}
      <section class="guest-guide guest-guide-page">
        <div class="guest-guide-main">
          <span class="guest-guide-ico" aria-hidden="true"><img src="/web/icons/lichengbei_rounded_120.png" alt="" width="30" height="30"/></span>
          <div class="guest-guide-copy">
            <b>先逛逛，觉得有用再注册</b>
            <p>这里是两个人一起打卡、攒积分、换愿望的地方。现在看到的是空的样子，注册后就能开始记。</p>
          </div>
        </div>
        <div class="guest-guide-actions">
          <button class="wood-btn" type="button" data-open-register>
            <span class="btn-ico" data-icon="plus" data-icon-kind="mono" aria-hidden="true"></span>建个账号
          </button>
          <button class="text-btn" type="button" data-open-login>已有账号，登录 →</button>
        </div>
      </section>

      ${Journey.entry()}
      <div class="me-grid">
        <section class="wood-panel sub-panel">
          <div class="panel-head"><h2><span class="wood-tag">已经有搭档了？</span></h2></div>
          <p class="fg-note">对方已经建好账号的话，用 ta 的邀请码就能配对。</p>
          <div class="ng-actions" style="margin-top:12px">
            <button class="wood-btn wood-btn-sm" type="button" data-open-join>用邀请码加入</button>
          </div>
        </section>
        <section class="wood-panel sub-panel">
          <div class="panel-head"><h2><span class="wood-tag">还没有搭档？</span></h2></div>
          <p class="fg-note">两个人都先注册，然后一个人把邀请码发给另一个人，对方输入后你点同意，就配对了。</p>
          <div class="ng-actions" style="margin-top:12px">
            <button class="wood-btn wood-btn-sm" type="button" data-open-register>先建账号</button>
          </div>
        </section>
      </div>`;
  }


  /* ═══════════════════════════════════════════════════════
     浇水田垄加载动画（移植自小组项目 watering-progress-bar）
     用法：waterLoaderHtml() 拿 HTML，mountWaterLoader(el) 启动
     ═══════════════════════════════════════════════════════ */
  function waterLoaderHtml(text) {
    const cells = Array.from({ length: 12 }, () => `
      <span class="wl-cell">
        <span class="wl-plant"><i class="st"></i><i class="lf l"></i><i class="lf r"></i><i class="fr"></i></span>
        <span class="wl-drop"></span><span class="wl-soil"></span>
      </span>`).join('');
    return `<div class="water-loader">
      <div class="wl-head">
        <div class="wl-text">${esc(text || '加载中')}<span class="wl-dots"><i>.</i><i>.</i><i>.</i></span></div>
        <div class="wl-pct" data-wl-pct>00%</div>
      </div>
      <div class="wl-bar" data-wl-bar role="progressbar" aria-label="加载进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">${cells}</div>
    </div>`;
  }

  const clamp01 = (v, a, b) => Math.min(b, Math.max(a, v));

  /* 把一个进度值映射到 12 格田垄上 */
  function paintWaterLoader(root, t) {
    const pctEl = root.querySelector('[data-wl-pct]');
    const barEl = root.querySelector('[data-wl-bar]');
    const cells = root.querySelectorAll('.wl-cell');
    if (!cells.length) return;
    const pct = Math.floor(t * 100);
    if (pctEl) pctEl.textContent = (pct < 10 ? '0' : '') + pct + '%';
    if (barEl) barEl.setAttribute('aria-valuenow', String(pct));
    cells.forEach((el, i) => {
      const g = clamp01(t * 12 - i, 0, 1);
      el.style.setProperty('--g', g.toFixed(3));
      el.classList.toggle('sprouted', g > 0.04);
      el.classList.toggle('active', g > 0.04 && g <= 0.6);
      el.classList.toggle('done', g > 0.6);
      el.classList.toggle('mature', g > 0.84);
    });
  }

  /* 启动循环：progress 为 0~1 时循环演示；返回停止函数 */
  function mountWaterLoader(root, durationMs = 1600) {
    if (!root) return () => {};
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { paintWaterLoader(root, 0.6); return () => {}; }
    const t0 = Date.now();
    let raf = 0;
    const loop = () => {
      paintWaterLoader(root, ((Date.now() - t0) % durationMs) / durationMs);
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }

  /* ═══════════════════════════════════════════════════════
     小组（多人小组）：我的小组 / 建组 / 搜索 / 共同目标
     ═══════════════════════════════════════════════════════ */
  const GROUP_METRIC_LABEL = { count: '累计次数', duration: '累计时长', checkin_days: '打卡天数' };

  function renderGroupsView() {
    if (isGuest()) return renderGuestGroups();
    const groups = store.groups || [];
    const listHtml = groups.length
      ? groups.map((g) => `
          <div class="goal-mini group-row">
            <span class="ge go-emoji">${esc(g.emoji || '🏕️')}</span>
            <span class="gm"><b>${esc(g.name)}</b>
              <small>${g.memberCount} 人 · ${g.myRole === 'owner' ? '组长' : '成员'}${g.isPublic ? ' · 公开组' : ' · 私密组'}</small></span>
            <span class="goal-act"><button class="chip-btn" type="button" data-group-open="${g.id}">进入 →</button></span>
          </div>`).join('')
      : emptyBlock('还没加入任何小组。建一个，或搜一个公开组申请加入。', 'flag');
    return `${head('小组', '和一群人朝同一个目标打卡', `${groups.length} 个小组`)}
      <section class="wood-panel sub-panel">
        <div class="panel-head"><h2><span class="wood-tag wood-tag-gold">我的小组</span></h2>
          <button class="text-btn" type="button" data-group-create>＋ 建小组</button></div>
        ${listHtml}
      </section>
      <section class="wood-panel sub-panel">
        <div class="panel-head"><h2><span class="wood-tag">搜索公开小组</span></h2></div>
        <div class="ng-actions">
          <input id="groupSearchInput" class="fg-input" type="text" placeholder="输入小组名…" maxlength="40" autocomplete="off" />
          <button class="wood-btn wood-btn-sm" type="button" data-group-search>搜索</button>
        </div>
        <div id="groupSearchResults"></div>
      </section>`;
  }

  function renderGuestGroups() {
    return `${head('小组', '登录后加入或创建小组', '')}
      <section class="wood-panel sub-panel">${emptyBlock('登录后就能和一群人朝同一个目标打卡。', 'flag')}</section>`;
  }

  function openGroupCreate() {
    const s = openSheet({
      title: '建小组', width: 480,
      body: `<label class="fg-label">组名（1–40 字）</label>
        <input id="gName" class="fg-input" maxlength="40" placeholder="比如：考研冲刺组" />
        <label class="fg-label">图标 emoji</label>
        <input id="gEmoji" class="fg-input" maxlength="8" value="🏕️" />
        <label class="fg-label">一句话介绍（选填）</label>
        <textarea id="gDesc" class="fg-input" rows="2" maxlength="500"></textarea>
        <label class="fg-check"><input type="checkbox" id="gPublic" checked /> 公开（可被搜索申请）</label>`,
      actions: `<button class="text-btn" type="button" data-cancel>取消</button>
        <button class="wood-btn" type="button" data-ok>创建</button>`,
    });
    $('[data-cancel]', s.el).addEventListener('click', () => s.close());
    $('[data-ok]', s.el).addEventListener('click', async () => {
      const name = $('#gName', s.el).value.trim();
      const emoji = $('#gEmoji', s.el).value.trim() || '🏕️';
      const description = $('#gDesc', s.el).value.trim();
      const isPublic = $('#gPublic', s.el).checked;
      if (!name) { toast('组名不能为空'); return; }
      try {
        await API.post('/groups', { name, emoji, description, isPublic });
        s.close(); toast('小组已创建');
        await loadAll(); renderView('groups');
      } catch (e) { toast(e.message || '创建失败'); }
    });
  }

  async function groupSearchGo() {
    const box = $('#groupSearchResults');
    const input = $('#groupSearchInput');
    if (!box || !input) return;
    const q = input.value.trim();
    if (!q) { box.innerHTML = ''; return; }
    box.innerHTML = '<p class="sheet-text">搜索中…</p>';
    let res;
    try { res = await API.get(`/groups/search?q=${encodeURIComponent(q)}`); }
    catch (e) { box.innerHTML = `<p class="sheet-text">${esc(e.message || '搜索失败')}</p>`; return; }
    const list = (res && res.groups) || [];
    box.innerHTML = list.length
      ? list.map((g) => `
          <div class="goal-mini group-row">
            <span class="ge go-emoji">${esc(g.emoji || '🏕️')}</span>
            <span class="gm"><b>${esc(g.name)}</b><small>${g.memberCount} 人</small></span>
            <span class="goal-act"><button class="chip-btn" type="button" data-group-apply="${g.id}">申请加入</button></span>
          </div>`).join('')
      : emptyBlock('没有找到匹配的小组。', 'flag');
    $$('[data-group-apply]', box).forEach((btn) => {
      btn.addEventListener('click', () => groupApply(Number(btn.dataset.groupApply)));
    });
  }

  async function groupApply(groupId) {
    const s = openSheet({
      title: '申请加入', width: 420,
      body: `<label class="fg-label">附言（选填，最多 200 字）</label>
        <textarea id="gMsg" class="fg-input" rows="2" maxlength="200" placeholder="简单介绍一下自己"></textarea>`,
      actions: `<button class="text-btn" type="button" data-cancel>取消</button>
        <button class="wood-btn" type="button" data-ok>提交申请</button>`,
    });
    $('[data-cancel]', s.el).addEventListener('click', () => s.close());
    $('[data-ok]', s.el).addEventListener('click', async () => {
      try {
        await API.post(`/groups/${groupId}/apply`, { message: $('#gMsg', s.el).value.trim() });
        s.close(); toast('申请已提交，等组长通过');
      } catch (e) { toast(e.message || '申请失败'); }
    });
  }

  function openGroupDetail(groupId) {
    const s = openSheet({
      title: '小组', width: 640,
      body: '<p class="sheet-text">加载中…</p>',
      actions: '<button class="wood-btn" type="button" data-gd-close>关闭</button>',
    });
    $('[data-gd-close]', s.el).addEventListener('click', () => s.close());
    const mountGroupDetail = async () => {
      let d;
      try { d = await API.get(`/groups/${groupId}`); }
      catch (e) { s.body().innerHTML = `<p class="sheet-text">${esc(e.message || '加载失败')}</p>`; return; }
      s.body().innerHTML = groupDetailHtml(d);
      paintIcons(s.el);
      bindGroupDetail(s, d);
    };
    mountGroupDetail();
  }

  function groupDetailHtml(d) {
    const isOwner = d.myRole === 'owner';
    const members = (d.members || []).map((m) => `
      <div class="hall-card">
        <span class="hall-avatar">${esc(m.avatar || '🙂')}</span>
        <div class="hall-info"><b>${esc(m.username)}${m.role === 'owner' ? ' 👑' : ''}</b>
          <small>${m.status === 'active' ? `贡献 ${fmt(m.contribution)}` : '已退出'}</small></div>
      </div>`).join('');
    const apps = (isOwner && d.applications && d.applications.length) ? `
      <div class="panel-head" style="margin-top:14px"><h2><span class="wood-tag wood-tag-berry">待处理申请（${d.applications.length}）</span></h2></div>
      ${d.applications.map((a) => `
        <div class="hall-card">
          <span class="hall-avatar">${esc(a.avatar || '🙂')}</span>
          <div class="hall-info"><b>${esc(a.username)}</b><small>${esc(a.message || '没有附言')}</small></div>
          <button class="chip-btn" type="button" data-gd-approve="${a.id}">通过</button>
          <button class="text-btn" type="button" data-gd-reject="${a.id}">拒绝</button>
        </div>`).join('')}` : '';
    const goals = (d.goals || []).map((g) => groupGoalRowHtml(g)).join('') || emptyBlock('还没有共同目标，建一个吧。', 'flag');
    return `
      <div class="group-detail-head">
        <span class="group-detail-emoji">${esc(d.emoji || '🏕️')}</span>
        <div><b>${esc(d.name)}${d.isOfficial ? ' 🏛️' : ''}</b>
          <small>${d.memberCount} 人 · ${isOwner ? '我是组长' : '我是成员'}${d.isPublic ? ' · 公开组' : ' · 私密组'}${d.isOfficial ? ' · 官方' : ''}${d.orgType ? ' · ' + ({ class: '班级', club: '社团', college: '学院' }[d.orgType] || d.orgType) : ''}</small></div>
      </div>
      ${d.description ? `<p class="fg-note">${esc(d.description)}</p>` : ''}
      <div class="ng-actions" style="margin-top:8px">
        <button class="chip-btn" type="button" data-gd-group-board>🏆 总贡献榜</button>
      </div>
      ${isOwner ? `
      <div class="panel-head" style="margin-top:10px"><h2><span class="wood-tag wood-tag-gold">邀请码</span></h2></div>
      <div class="ng-actions">
        <button class="chip-btn" type="button" data-gd-invite>生成 / 查看邀请码</button>
        <span id="gd-invite-code" class="chip" style="display:none"></span>
      </div>` : ''}
      <div class="panel-head" style="margin-top:10px"><h2><span class="wood-tag">成员</span></h2></div>
      ${members}
      ${apps}
      <div class="panel-head" style="margin-top:14px"><h2><span class="wood-tag">共同目标</span></h2>
        <button class="text-btn" type="button" data-gd-create-goal>＋ 建目标</button></div>
      ${goals}
      <div class="ng-actions" style="margin-top:14px">
        ${isOwner
          ? `<button class="wood-btn" type="button" data-gd-edit>编辑小组</button>
             <button class="wood-btn wood-btn-danger" type="button" data-gd-dissolve>解散小组</button>`
          : `<button class="wood-btn wood-btn-danger" type="button" data-gd-leave>退出小组</button>`}
      </div>`;
  }

  function groupGoalRowHtml(g) {
    const pct = Math.min(100, Math.round((g.ratio || 0) * 100));
    const label = GROUP_METRIC_LABEL[g.metricType] || g.metricType;
    return `<div class="goal-mini group-goal">
      <span class="ge go-emoji">${esc(g.emoji || '🎯')}</span>
      <span class="gm"><b>${esc(g.title)}</b>
        <small>${label} · ${fmt(g.progress)} / ${fmt(g.targetValue)} ${esc(g.unit)} · ${pct}%</small>
        <span class="rate-bar"><span class="rate-fill me" style="width:${pct}%"></span></span></span>
      <span class="goal-act">
        <button class="text-btn" type="button" data-gd-board="${g.id}">榜</button>
        <button class="chip-btn" type="button" data-gd-contribute="${g.id}">打卡</button>
      </span>
    </div>`;
  }

  function bindGroupDetail(s, d) {
    const groupId = d.id;
    const refresh = async () => { await loadAll(); openGroupDetail(groupId); s.close(); };

    $$('[data-gd-contribute]', s.el).forEach((btn) => {
      btn.addEventListener('click', () => {
        const g = d.goals.find((x) => String(x.id) === String(btn.dataset.gdContribute));
        if (g) groupContributeSheet(groupId, g, refresh);
      });
    });
    $$('[data-gd-board]', s.el).forEach((btn) => {
      btn.addEventListener('click', () => {
        const g = d.goals.find((x) => String(x.id) === String(btn.dataset.gdBoard));
        if (g) groupLeaderboardSheet(groupId, g);
      });
    });
    $$('[data-gd-approve]', s.el).forEach((btn) => {
      btn.addEventListener('click', async () => {
        try { await API.post(`/groups/applications/${btn.dataset.gdApprove}/approve`); toast('已通过'); await loadAll(); openGroupDetail(groupId); s.close(); }
        catch (e) { toast(e.message || '操作失败'); }
      });
    });
    $$('[data-gd-reject]', s.el).forEach((btn) => {
      btn.addEventListener('click', async () => {
        try { await API.post(`/groups/applications/${btn.dataset.gdReject}/reject`); toast('已拒绝'); await loadAll(); openGroupDetail(groupId); s.close(); }
        catch (e) { toast(e.message || '操作失败'); }
      });
    });
    const createGoal = $('[data-gd-create-goal]', s.el);
    if (createGoal) createGoal.addEventListener('click', () => groupCreateGoalSheet(groupId, refresh));
    const groupBoard = $('[data-gd-group-board]', s.el);
    if (groupBoard) groupBoard.addEventListener('click', () => groupGroupLeaderboardSheet(groupId));
    const inviteBtn = $('[data-gd-invite]', s.el);
    if (inviteBtn) inviteBtn.addEventListener('click', () => groupInviteSheet(groupId));
    const editBtn = $('[data-gd-edit]', s.el);
    if (editBtn) editBtn.addEventListener('click', () => groupEditSheet(groupId, d, refresh));
    const dissolve = $('[data-gd-dissolve]', s.el);
    if (dissolve) dissolve.addEventListener('click', async () => {
      if (!(await confirmSheet({ title: '解散小组', text: '解散后小组不可恢复，历史贡献会保留，确定吗？', confirmText: '解散', danger: true }))) return;
      try { await API.post(`/groups/${groupId}/dissolve`); s.close(); await loadAll(); renderView('groups'); toast('已解散小组'); }
      catch (e) { toast(e.message || '操作失败'); }
    });
    const leave = $('[data-gd-leave]', s.el);
    if (leave) leave.addEventListener('click', async () => {
      if (!(await confirmSheet({ title: '退出小组', text: '退出后不再参与这个小组的打卡，确定吗？', confirmText: '退出', danger: true }))) return;
      try { await API.post(`/groups/${groupId}/leave`); s.close(); await loadAll(); renderView('groups'); toast('已退出小组'); }
      catch (e) { toast(e.message || '操作失败'); }
    });
  }

  function groupContributeSheet(groupId, g, onDone) {
    const isDay = g.metricType === 'checkin_days';
    const s = openSheet({
      title: '打卡贡献', width: 420,
      body: isDay
        ? `<p class="sheet-text">给「${esc(g.title)}」打卡今天（+1 天）</p>`
        : `<label class="fg-label">本次贡献量（${esc(g.unit)}）</label>
          <input id="gAmount" class="fg-input" type="number" inputmode="decimal" value="1" />
          <p class="fg-note">${g.metricType === 'duration' ? '时长按分钟数填写，例如 30.5' : '打卡次数，可大于 1'}</p>`,
      actions: `<button class="text-btn" type="button" data-cancel>取消</button>
        <button class="wood-btn" type="button" data-ok>提交</button>`,
    });
    $('[data-cancel]', s.el).addEventListener('click', () => s.close());
    $('[data-ok]', s.el).addEventListener('click', async () => {
      const payload = {};
      if (!isDay) payload.amount = Number($('#gAmount', s.el).value);
      try {
        await API.post(`/groups/${groupId}/goals/${g.id}/contribute`, payload);
        s.close(); toast('贡献已记录'); if (onDone) onDone();
      } catch (e) { toast(e.message || '提交失败'); }
    });
  }

  function groupLeaderboardSheet(groupId, g) {
    API.get(`/groups/${groupId}/goals/${g.id}/leaderboard`)
      .then((data) => {
        const list = (data.leaderboard || []).map((r, i) => `
          <div class="hall-card">
            <span class="hall-avatar">${esc(r.avatar || '🙂')}</span>
            <div class="hall-info"><b>${i + 1}. ${esc(r.username)}</b></div>
            <span class="chip">${fmt(r.total)} ${esc(g.unit)}</span>
          </div>`).join('');
        openSheet({ title: '贡献榜', width: 420, body: list || emptyBlock('还没有人贡献。', 'flag'), actions: '<button class="wood-btn" type="button" data-cancel>关闭</button>' });
        const top = sheetStack[sheetStack.length - 1];
        $('[data-cancel]', top.el).addEventListener('click', () => top.close());
      })
      .catch((e) => toast(e.message || '加载失败'));
  }

  function fmtGroupMinutes(min) {
    const n = Math.round(Number(min) || 0);
    if (n >= 60) {
      const h = Math.floor(n / 60);
      const m = n % 60;
      return m ? `${h} 小时 ${m} 分` : `${h} 小时`;
    }
    return `${n} 分钟`;
  }

  function groupGroupLeaderboardSheet(groupId) {
    API.get(`/groups/${groupId}/leaderboard`)
      .then((data) => {
        const list = (data.leaderboard || []).map((r, i) => `
          <div class="hall-card">
            <span class="hall-avatar">${esc(r.avatar || '🙂')}</span>
            <div class="hall-info"><b>${i + 1}. ${esc(r.username)}</b></div>
            <span class="chip">${fmtGroupMinutes(r.total)}</span>
          </div>`).join('');
        openSheet({ title: '总贡献榜', width: 420, body: list || emptyBlock('还没有人贡献。', 'flag'), actions: '<button class="wood-btn" type="button" data-cancel>关闭</button>' });
        const top = sheetStack[sheetStack.length - 1];
        $('[data-cancel]', top.el).addEventListener('click', () => top.close());
      })
      .catch((e) => toast(e.message || '加载失败'));
  }

  function groupInviteSheet(groupId) {
    API.post(`/groups/${groupId}/invite`)
      .then((data) => {
        openSheet({
          title: '小组邀请码', width: 420,
          body: `<p class="sheet-text">把这个码发给要加入的人，24 小时有效、可多人使用。</p>
            <div class="invite-code" style="font-size:24px;letter-spacing:3px;font-weight:bold;text-align:center">${esc(data.code)}</div>
            <p class="fg-note">有效期至 ${esc(data.expiresAt || '')}</p>`,
          actions: '<button class="wood-btn" type="button" data-cancel>关闭</button>',
        });
        const top = sheetStack[sheetStack.length - 1];
        $('[data-cancel]', top.el).addEventListener('click', () => top.close());
      })
      .catch((e) => toast(e.message || '生成失败'));
  }

  function groupEditSheet(groupId, d, onDone) {
    const s = openSheet({
      title: '编辑小组', width: 480,
      body: `<label class="fg-label">组名（1–40 字）</label>
        <input id="egName" class="fg-input" maxlength="40" value="${esc(d.name)}" />
        <label class="fg-label">图标 emoji</label>
        <input id="egEmoji" class="fg-input" maxlength="8" value="${esc(d.emoji || '🏕️')}" />
        <label class="fg-label">一句话介绍（选填）</label>
        <textarea id="egDesc" class="fg-input" rows="2" maxlength="500">${esc(d.description || '')}</textarea>
        <label class="fg-check"><input type="checkbox" id="egPublic" ${d.isPublic ? 'checked' : ''} /> 公开（可被搜索申请）</label>`,
      actions: `<button class="text-btn" type="button" data-cancel>取消</button>
        <button class="wood-btn" type="button" data-ok>保存</button>`,
    });
    $('[data-cancel]', s.el).addEventListener('click', () => s.close());
    $('[data-ok]', s.el).addEventListener('click', async () => {
      const name = $('#egName', s.el).value.trim();
      const emoji = $('#egEmoji', s.el).value.trim() || '🏕️';
      const description = $('#egDesc', s.el).value.trim();
      const isPublic = $('#egPublic', s.el).checked;
      if (!name) { toast('组名不能为空'); return; }
      try {
        await API.patch(`/groups/${groupId}`, { name, emoji, description, isPublic });
        s.close(); toast('已保存'); if (onDone) onDone();
      } catch (e) { toast(e.message || '保存失败'); }
    });
  }

  function groupCreateGoalSheet(groupId, onDone) {
    const s = openSheet({
      title: '建共同目标', width: 480,
      body: `<label class="fg-label">目标标题（1–40 字）</label>
        <input id="gTitle" class="fg-input" maxlength="40" placeholder="比如：一起跑步 30 公里" />
        <label class="fg-label">计量方式</label>
        <select id="gMetric" class="fg-input">
          <option value="count">累计次数</option>
          <option value="duration">累计时长（分钟）</option>
          <option value="checkin_days">打卡天数</option>
        </select>
        <label class="fg-label">单位（展示用）</label>
        <input id="gUnit" class="fg-input" placeholder="次 / 分钟 / 天 / 公里…" />
        <label class="fg-label">目标值</label>
        <input id="gTarget" class="fg-input" type="number" inputmode="decimal" placeholder="比如 30" />
        <label class="fg-label">描述（选填）</label>
        <textarea id="gGoalDesc" class="fg-input" rows="2" maxlength="500"></textarea>`,
      actions: `<button class="text-btn" type="button" data-cancel>取消</button>
        <button class="wood-btn" type="button" data-ok>创建</button>`,
    });
    $('[data-cancel]', s.el).addEventListener('click', () => s.close());
    $('[data-ok]', s.el).addEventListener('click', async () => {
      const title = $('#gTitle', s.el).value.trim();
      const metricType = $('#gMetric', s.el).value;
      let unit = $('#gUnit', s.el).value.trim();
      const targetValue = Number($('#gTarget', s.el).value);
      const description = $('#gGoalDesc', s.el).value.trim();
      if (!title) { toast('标题不能为空'); return; }
      if (!unit) unit = metricType === 'duration' ? '分钟' : metricType === 'checkin_days' ? '天' : '次';
      try {
        await API.post(`/groups/${groupId}/goals`, { title, metricType, unit, targetValue, description });
        s.close(); toast('目标已创建'); if (onDone) onDone();
      } catch (e) { toast(e.message || '创建失败'); }
    });
  }

  function openCampusSheet() {
    const s = openSheet({
      title: '校园积分', width: 560,
      body: '<p class="sheet-text">加载中…</p>',
      actions: '<button class="wood-btn" type="button" data-cancel>关闭</button>',
    });
    $('[data-cancel]', s.el).addEventListener('click', () => s.close());
    Promise.all([API.get('/campus/me'), API.get('/campus/gifts')])
      .then(([me, gifts]) => {
        const balance = me.balance;
        const giftList = (gifts.gifts || []).map((g) => {
          const enough = balance >= g.pointsCost;
          const stockText = g.stock === null ? '不限量' : `剩 ${g.stock} 件`;
          return `<div class="hall-card">
            <span class="hall-avatar">${esc(g.emoji || '🎁')}</span>
            <div class="hall-info"><b>${esc(g.title)}</b><small>${fmt(g.pointsCost)} 积分 · ${stockText}</small></div>
            <button class="chip-btn" type="button" data-camp-redeem="${g.id}" ${enough ? '' : 'disabled'}>${enough ? '兑换' : '积分不足'}</button>
          </div>`;
        }).join('') || emptyBlock('暂时没有可兑换的礼品。', 'flag');
        const redList = (me.redemptions || []).map((r) => {
          const statusText = r.status === 'applied' ? '待学校确认' : r.status === 'done' ? '已发放' : '已取消';
          return `<div class="hall-card"><span class="hall-avatar">${esc(r.giftEmoji || '🎁')}</span>
            <div class="hall-info"><b>${esc(r.giftTitle || '（已下架）')}</b><small>-${fmt(r.pointsCharged)} 积分 · ${statusText}</small></div></div>`;
        }).join('') || emptyBlock('还没有兑换记录。', 'flag');
        s.body().innerHTML = `
          <div class="campus-balance">我的校园积分 <b>${fmt(balance)}</b></div>
          <div class="panel-head"><h2><span class="wood-tag">校内礼品</span></h2></div>
          ${giftList}
          <div class="panel-head" style="margin-top:12px"><h2><span class="wood-tag">兑换记录</span></h2></div>
          ${redList}`;
        $$('[data-camp-redeem]', s.el).forEach((btn) => btn.addEventListener('click', () => redeemCampusGift(s, Number(btn.dataset.campRedeem))));
      })
      .catch((e) => { s.body().innerHTML = `<p class="sheet-text">${esc(e.message || '加载失败')}</p>`; });
  }

  function redeemCampusGift(s, giftId) {
    API.post(`/campus/gifts/${giftId}/redeem`)
      .then(() => { toast('兑换成功，等学校确认发放'); s.close(); openCampusSheet(); })
      .catch((e) => toast(e.message || '兑换失败'));
  }

  /* ── 学院活动（学生侧）：浏览 / 参加 / 打卡 / 审核状态 ── */
  function actDateText(a) {
    if (a.startDate && a.endDate) return `${a.startDate} ~ ${a.endDate}`;
    if (a.startDate) return `${a.startDate} 起`;
    return '长期进行';
  }
  function actStatusBadge(a) {
    if (!a.joined) return '';
    let txt = '', color = '';
    if (!a.myCheckin) txt = '已参加 · 待打卡';
    else if (a.myCheckin.status === 'pending') txt = '审核中';
    else if (a.myCheckin.status === 'approved') { txt = `已通过 +${fmt(a.pointsReward)} 积分`; color = 'background:#e4f2de;color:#3f7c37'; }
    else if (a.myCheckin.status === 'rejected') { txt = '已驳回 · 可重交'; color = 'background:#fbe3e0;color:#c0392b'; }
    return `<span class="wb-chip wb-chip-light" style="${color}">${txt}</span>`;
  }
  function actCard(a) {
    const needCheckin = a.joined && !a.myCheckin;
    const rejected = a.myCheckin && a.myCheckin.status === 'rejected';
    const btn = !a.joined
      ? `<button class="chip-btn" type="button" data-act-join="${a.id}">参加活动</button>`
      : (needCheckin || rejected)
        ? `<button class="chip-btn" type="button" data-act-checkin="${a.id}">${rejected ? '重新打卡' : '去打卡'}</button>`
        : '';
    const reason = rejected && a.myCheckin.reason ? `<p class="fg-note" style="color:#c0392b">驳回理由：${esc(a.myCheckin.reason)}</p>` : '';
    return `<div class="hall-card">
      <span class="hall-avatar">${esc(a.emoji || '📚')}</span>
      <div class="hall-info"><b>${esc(a.title)}</b><small>${esc(actDateText(a))} · ${fmt(a.pointsReward)} 积分 · ${a.memberCount} 人参加</small></div>
      ${actStatusBadge(a)}
      ${a.description ? `<p class="fg-note">${esc(a.description)}</p>` : ''}
      ${reason}
      ${btn ? `<div style="margin-top:6px">${btn}</div>` : ''}
    </div>`;
  }
  function openActivitiesSheet() {
    const s = openSheet({
      title: '学院活动', width: 560,
      body: '<p class="sheet-text">加载中…</p>',
      actions: '<button class="wood-btn" type="button" data-cancel>关闭</button>',
    });
    $('[data-cancel]', s.el).addEventListener('click', () => s.close());
    API.get('/activities').then((d) => {
      const list = d.activities || [];
      s.body().innerHTML = list.length ? list.map(actCard).join('') : emptyBlock('暂时没有进行中的活动。', 'flag');
      $$('[data-act-join]', s.el).forEach((btn) => btn.addEventListener('click', () => joinActivity(s, Number(btn.dataset.actJoin))));
      $$('[data-act-checkin]', s.el).forEach((btn) => btn.addEventListener('click', () => openActivityCheckin(Number(btn.dataset.actCheckin))));
    }).catch((e) => { s.body().innerHTML = `<p class="sheet-text">${esc(e.message || '加载失败')}</p>`; });
  }
  function joinActivity(s, id) {
    API.post(`/activities/${id}/join`)
      .then(() => { toast('已参加，去打卡赢积分吧'); s.close(); openActivitiesSheet(); })
      .catch((e) => toast(e.message || '参加失败'));
  }
  function openActivityCheckin(activityId) {
    const s = openSheet({
      title: '活动打卡', width: 480,
      body: `<label class="ck-field">打卡证据（文字）
        <textarea id="actNote" rows="3" maxlength="500" placeholder="说说你做了什么"></textarea></label>`,
      actions: `<button class="text-btn" type="button" data-cancel>取消</button>
        <button class="wood-btn" type="button" data-ok><span class="btn-ico" data-icon="check" data-icon-kind="mono"></span>提交打卡</button>`,
    });
    $('[data-cancel]', s.el).addEventListener('click', () => s.close());
    $('[data-ok]', s.el).addEventListener('click', () => {
      const text = $('#actNote', s.el).value.trim();
      if (!text) { toast('证据不能为空'); return; }
      API.post(`/activities/${activityId}/checkin`, { evidenceText: text })
        .then(() => { toast('打卡已提交，等学校审核'); s.close(); openActivitiesSheet(); })
        .catch((e) => toast(e.message || '打卡失败'));
    });
  }

  /* 「荔行」合并栏目：搭档 / 愿望单 / 小组 子页签，三个视图原样嵌入（只合并入口，不改页面内部逻辑） */
  function renderLixingView() {
    const sub = ['partner', 'wish', 'groups'].includes(store.usSub) ? store.usSub : 'partner';
    const subs = [
      { key: 'partner', label: '搭档' },
      { key: 'wish', label: '愿望单' },
      { key: 'groups', label: '小组' },
    ];
    const body = sub === 'wish' ? renderWishView() : sub === 'groups' ? renderGroupsView() : renderUsView();
    return `<div class="wish-tabs" role="tablist">
        ${subs.map((s) => `<button class="wish-tab${sub === s.key ? ' is-on' : ''}" type="button" role="tab"
          aria-selected="${sub === s.key}" data-us-sub="${s.key}">${s.label}</button>`).join('')}
      </div>
      ${body}`;
  }

  function renderView(name) {
    // 旧栏目并入「荔行」：内部 renderView('wish'/'groups') 调用点不改，统一落到 us 对应子页签
    if (name === 'wish' || name === 'groups') { store.usSub = name; name = 'us'; }
    const map = { goals: renderGoalsView, us: renderLixingView, data: renderMeView };
    if (!map[name]) return;
    mount.innerHTML = `<section class="view is-active">${map[name]()}</section>`;
    paintIcons(mount);
  }
  /* ═══════════════════════════════════════════════════════
     事件与启动
     ═══════════════════════════════════════════════════════ */
  const titles = { today: '首页', goals: '目标', wish: '愿望单', groups: '小组', us: '荔行', data: '我的' };
  const tabs = $$('.tab');
  const tabsEl = $('#tabs');
  const ink = $('#tabInk');
  const mount = $('#viewMount');

  /* 滑块用 transform 位移。几何每次实时读取活动 tab 的真实盒子：
     tab 上角标数字（如「首页」待办数）出现/消失或位数变化时宽度会变，
     一次性缓存会过期导致滑块框对不齐，所以活动 tab 不再用缓存。 */
  const tabMetrics = new Map();
  function measureTabs() {
    tabMetrics.clear();
    tabs.forEach((b) => tabMetrics.set(b, { left: b.offsetLeft, width: b.offsetWidth }));
  }
  function positionInk(tab, animate = true) {
    if (!tab) return;
    // tabs 是按钮数组，容器用 #tabs 元素自身
    const bar = ink.parentElement || tabsEl;
    const tRect = bar.getBoundingClientRect();
    const aRect = tab.getBoundingClientRect();
    // 绝对定位以 padding box 为基准，扣掉容器上/左边框，避免移动端 border-top 造成偏移
    const m = {
      top: aRect.top - tRect.top - bar.clientTop,
      left: aRect.left - tRect.left - bar.clientLeft,
      width: aRect.width,
      height: aRect.height,
    };
    if (!animate) ink.classList.add('no-anim');
    ink.style.width = `${m.width}px`;
    ink.style.height = `${m.height}px`;
    ink.style.transform = `translate(${m.left}px, ${m.top}px)`;
    if (!animate) { void ink.offsetWidth; ink.classList.remove('no-anim'); }
  }
  const activeTab = () => $('.tab.is-active');
  // 实时跟随：活动 tab 宽度/高度变化（角标数字增删、字体加载、窗口缩放、断点切换）时同步滑块框
  function syncActiveInk(animate = true) { const on = activeTab(); if (on) positionInk(on, animate); }
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => syncActiveInk(true));
    tabs.forEach((b) => ro.observe(b));
  }
  if (typeof MutationObserver !== 'undefined') {
    const mo = new MutationObserver(() => syncActiveInk(true));
    tabs.forEach((b) => mo.observe(b, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] }));
  }

  function switchView(name) {
    // 旧栏目入口统一映射到「荔行」+ 对应子页签（data-goto 等旧调用点不改）
    if (name === 'wish' || name === 'groups') { store.usSub = name; name = 'us'; }
    if (!titles[name]) return;

    // tab 高亮立刻响应，滑块动画不等人
    document.body.dataset.view = name;
    tabs.forEach((b) => {
      const on = b.dataset.view === name;
      b.classList.toggle('is-active', on);
      if (on) { b.setAttribute('aria-current', 'page'); positionInk(b); }
      else b.removeAttribute('aria-current');
    });

    if (window.scrollY > 0) window.scrollTo(0, 0);

    // 直接渲染内容，只靠内容自身的错开进场表达「换了一页」
    if (name === 'today') mount.innerHTML = '';
    else renderView(name);
    growBars(document.querySelector('.main'));
  }

  /* 今日清单：点打卡 */
  $('#myTasks').addEventListener('click', (e) => {
    const stamp = e.target.closest('.done-stamp');
    const row = e.target.closest('.task-row');
    if (stamp && row) {
      const c = checkOf(row.dataset.goal, store.currentUser, todayKey());
      if (c) openSheet({
        title: '这次打卡',
        width: 420,
        body: `<div class="ck-goal"><span class="ck-emoji">${goalOf(c.goalId).emoji || '🌱'}</span>
          <div><b>${esc(goalOf(c.goalId).title)}</b><small>${c.minutes} 分钟 · +${c.points} 分 · ${new Date(c.at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</small></div></div>
          <p class="sheet-text">24 小时内可以自己撤销；超过就只能请对方驳回。</p>`,
        actions: `<button class="text-btn" type="button" data-cancel>关闭</button><button class="wood-btn wood-btn-danger" type="button" data-revoke>撤销这次打卡</button>`,
      });
      const s = sheetStack[sheetStack.length - 1];
      $('[data-cancel]', s.el).addEventListener('click', () => s.close());
      $('[data-revoke]', s.el).addEventListener('click', () => { s.close(); revokeCheck(c.id); });
      return;
    }
    if (e.target.closest('.wait-tag')) { toast('这件事要对方自己打卡'); return; }
    const reviewBtn = e.target.closest('[data-review]');
    if (reviewBtn) { openCheckReview(reviewBtn.dataset.review); return; }
    if (e.target.closest('.pending-tag')) { toast('已提交，等对方审核；想改可以点这里撤回'); return; }
    const btn = e.target.closest('.check-btn');
    if (btn) openCheckin(btn.dataset.check);
  });

  $('#partnerTasks').addEventListener('click', (e) => {
    const reviewBtn = e.target.closest('[data-review]');
    if (reviewBtn) { openCheckReview(reviewBtn.dataset.review); return; }
    const btn = e.target.closest('.check-btn');
    if (btn) { toast('不能替对方打卡'); return; }
    if (e.target.closest('.done-stamp')) toast('这次已经通过了');
    if (e.target.closest('.pending-tag')) toast('等对方自己撤回或改');
  });

  /* 长按秒打卡 */
  let pressTimer = null;
  $('#myTasks').addEventListener('pointerdown', (e) => {
    const btn = e.target.closest('.check-btn');
    if (!btn) return;
    pressTimer = setTimeout(() => {
      pressTimer = null;
      btn.classList.add('is-holding');
      openCheckin(btn.dataset.check, true);
    }, 550);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) =>
    $('#myTasks').addEventListener(ev, () => {
      if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
      $$('.check-btn.is-holding').forEach((b) => b.classList.remove('is-holding'));
    }));

  /* 视图内事件委托 */
  /* 愿望卡片支持键盘：聚焦后按回车/空格也打开编辑 */
  mount.addEventListener('keydown', (e) => {
    // 总览板 / 详情层的卡片：Enter / Space 等同点击主操作
    const kbCard = e.target.closest && e.target.closest('.qb-card');
    if (kbCard && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      const kind = kbCard.dataset.kind;
      const id = Number(kbCard.dataset.id);
      if (kind === 'big') openBigDetail(id);
      else if (kind === 'daily') openGoalForm(id);
      else if (kind === 'mini') { store.goalsPane = 'bounty'; renderView('goals'); }
      else if (kind === 'todo') openTodoForm(((_qbData && _qbData.todos) || []).find((x) => Number(x.id) === id));
      return;
    }
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const card = e.target.closest && e.target.closest('[data-edit-wish]');
    if (!card || e.target.closest('[data-redeem]')) return;
    e.preventDefault();
    openWishForm(card.dataset.editWish);
  });
  mount.addEventListener('click', (e) => {
    const t = e.target;
    const drawerBtn = t.closest('[data-us-drawer]');
    if (drawerBtn) {
      const key = drawerBtn.dataset.usDrawer;
      store.usDrawers = store.usDrawers || { review: true, compare: false, plan: false, shared: false };
      store.usDrawers[key] = !store.usDrawers[key];
      renderView('us');
      return;
    }
    const rangeBtn = t.closest('[data-goals-range]');
    if (rangeBtn) {
      store.goalsRange = rangeBtn.dataset.goalsRange;
      if (store.goalsRange === 'week' && !store.weekStart) store.weekStart = weekStartOf(todayKey());
      renderView('goals'); return;
    }
    if (t.closest('[data-week-prev]')) {
      store.weekStart = addDays(store.weekStart || weekStartOf(todayKey()), -7);
      renderView('goals'); return;
    }
    if (t.closest('[data-week-next]')) {
      store.weekStart = addDays(store.weekStart || weekStartOf(todayKey()), 7);
      renderView('goals'); return;
    }
    if (t.closest('[data-week-today]')) {
      store.weekStart = weekStartOf(todayKey());
      renderView('goals'); return;
    }
    if (t.closest('[data-journey]')) {
      if (guard('登录后查看你的成就历程。')) Journey.open(() => API.get('/me/journey'));
      return;
    }
    const meTabBtn = t.closest('[data-me-tab]');
    if (meTabBtn) { store.meTab = meTabBtn.dataset.meTab; renderView('data'); return; }
    /* ── Tab2 两层架构：总览板 → 全屏详情 ── */
    if (t.closest('[data-goals-back]')) { store.goalsPane = null; renderView('goals'); return; }
    const zoneHead = t.closest('.qb-col-head');
    if (zoneHead) {
      const col = zoneHead.closest('.qb-col');
      if (col && col.dataset.kind) { store.goalsPane = col.dataset.kind; renderView('goals'); return; }
    }
    const zoneMore = t.closest('.qb-more');
    if (zoneMore) { store.goalsPane = zoneMore.dataset.zone; renderView('goals'); return; }
    const zoneCreate = t.closest('[data-zone][data-create]');
    if (zoneCreate) {
      const z = zoneCreate.dataset.zone;
      if (z === 'commission') { openTodoForm(null); return; }
      if (z === 'daily') { openGoalForm(null, 'daily'); return; }
      if (z === 'bounty') { openGoalForm(null, 'stage'); return; }
      const s = openSheet({ title: '新建大目标', width: 320, body: '<p class="fg-note">先写清想做成什么，建好后再往里拆小目标。</p>', actions: '<button class="text-btn" type="button" data-cancel>取消</button><button class="wood-btn" type="button" data-go>去建</button>' });
      $('[data-cancel]', s.el).addEventListener('click', () => s.close());
      $('[data-go]', s.el).addEventListener('click', () => { s.close(); openBigGoalForm(null); });
      return;
    }
    const todoFilterBtn = t.closest('[data-todo-filter]');
    if (todoFilterBtn) { store.goalsTodoFilter = todoFilterBtn.dataset.todoFilter; renderView('goals'); return; }
    const miniFilterBtn = t.closest('[data-mini-filter]');
    if (miniFilterBtn) { store.goalsMiniFilter = miniFilterBtn.dataset.miniFilter; renderView('goals'); return; }
    const paneSchBtn = t.closest('[data-qb-schedule]');
    if (paneSchBtn) {
      const card = paneSchBtn.closest('.qb-card');
      questScheduleFrom(paneSchBtn.dataset.kind || (card && card.dataset.kind), Number(paneSchBtn.dataset.qbSchedule), card ? card.dataset.title : '');
      return;
    }
    if (t.closest('[data-act="new-todo"]')) { openTodoForm(null); return; }
    // 自由委托详情行的操作
    const todoRow = t.closest('.qb-row');
    if (todoRow) {
      const tb = t.closest('[data-act]');
      const id = Number(todoRow.dataset.id);
      if (tb) {
        const a = tb.dataset.act;
        const raw = ((_qbData && _qbData.todos) || []).find((x) => Number(x.id) === id);
        if (a === 'done') { questToggleTodo(id, true); return; }
        if (a === 'undo') { questToggleTodo(id, false); return; }
        if (a === 'edit') { openTodoForm(raw); return; }
        if (a === 'schedule') { questScheduleFrom('todo', id, todoRow.dataset.title); return; }
        if (a === 'del') { questDeleteTodo(id); return; }
      }
      if (t === todoRow || t.closest('.qc-title, .qc-meta, .qc-note')) {
        openTodoForm(((_qbData && _qbData.todos) || []).find((x) => Number(x.id) === id));
        return;
      }
    }
    // 总览板 / 详情层的卡片级按钮
    const miniBtn = t.closest('.qc-mini-btn[data-act]');
    if (miniBtn && miniBtn.closest('.qb-card')) {
      const card = miniBtn.closest('.qb-card');
      const id = Number(card.dataset.id);
      const kind = card.dataset.kind;
      const a = miniBtn.dataset.act;
      if (a === 'done') { questToggleTodo(id, true); return; }
      if (a === 'schedule') { questScheduleFrom(kind, id, card.dataset.title); return; }
      if (a === 'checkin') { openCheckin(id); return; }
      if (a === 'submit') { openSubmitVerify(id); return; }
      if (a === 'start') {
        API.startGoal(id).then(async () => { await loadAll(); renderAll(); toast('已开始，加油 🌱'); })
          .catch((e) => toast(e.message || '开始失败'));
        return;
      }
      if (a === 'open' || a === 'detail') {
        if (kind === 'big') { openBigDetail(id); return; }
        if (kind === 'mini') { store.goalsPane = 'bounty'; renderView('goals'); return; }
        if (kind === 'daily') { openGoalForm(id); return; }
        store.goalsPane = 'commission'; renderView('goals'); return;
      }
    }
    const qbCardEl = t.closest('.qb-card');
    if (qbCardEl) {
      const kind = qbCardEl.dataset.kind;
      const id = Number(qbCardEl.dataset.id);
      if (kind === 'big') { openBigDetail(id); return; }
      if (kind === 'daily') { openGoalForm(id); return; }
      if (kind === 'mini') { openRowMenu(qbCardEl, [{ label: '编辑', onClick: () => openGoalForm(id) }, { label: '详情', onClick: () => { store.goalsPane = 'bounty'; renderView('goals'); } }]); return; }
      store.goalsPane = 'commission'; renderView('goals'); return;
    }
    const usSubBtn = t.closest('[data-us-sub]');
    if (usSubBtn) { store.usSub = usSubBtn.dataset.usSub; renderView('us'); return; }

    const usTabBtn = t.closest('[data-us-tab]');
    if (usTabBtn) { store.usTab = usTabBtn.dataset.usTab; renderView('us'); return; }
    if (t.closest('[data-chat-open]')) { openChat(); return; }

    // ── 状态 ──
    if (t.closest('[data-status-open]')) { openStatusPicker(); return; }
    if (t.closest('[data-status-clear]')) {
      API.clearStatus().then(() => loadAll()).then(() => toast('状态已清除'))
        .catch((e) => toast(e.message || '清除失败'));
      return;
    }
    if (t.closest('[data-status-view]')) {
      const pid = t.closest('[data-status-view]').dataset.statusView;
      const st = store.status[pid];
      if (st) {
        openSheet({
          title: `${userById(pid).name}的状态`, width: 420,
          body: `<div class="st-view"><span class="st-emoji big">${esc(st.emoji)}</span>
            <div><b>${esc(st.label)}</b><p>${esc(st.text || '没有留言')}</p>
            <small>${timeAgo(st.at)}</small></div></div>`,
          actions: `<button class="text-btn" type="button" data-cancel>关闭</button>
            <button class="wood-btn" type="button" data-ok>我也设一个</button>`,
        });
        const so = sheetStack[sheetStack.length - 1];
        $('[data-cancel]', so.el).addEventListener('click', () => so.close());
        $('[data-ok]', so.el).addEventListener('click', () => { so.close(); openStatusPicker(); });
      }
      return;
    }

    // ── 匹配大厅 ──
    if (t.closest('[data-hall-edit]')) { openHallEdit(); return; }
    if (t.closest('[data-hall-open]')) { openHallModal(); return; }
    const hi = t.closest('[data-hall-invite]');
    if (hi) {
      const lid = hi.dataset.hallInvite;
      if (!store.currentUser) { needAccount('邀请要先登录'); return; }
      store.hall.invites.push({ id: nid('H'), from: store.currentUser, to: lid, status: 'pending' });
      renderView('us');
      toast('已发出邀请，等对方回应');
      return;
    }
    const ha = t.closest('[data-hall-accept]');
    if (ha) {
      API.acceptHallInvite(ha.dataset.hallAccept)
        .then(() => loadAll())
        .then(() => toast('已接受邀请'))
        .catch((e) => toast(e.message || '操作失败'));
      return;
    }
    const hd = t.closest('[data-hall-decline]');
    if (hd) {
      API.declineHallInvite(hd.dataset.hallDecline)
        .then(() => loadAll())
        .then(() => toast('已拒绝邀请'))
        .catch((e) => toast(e.message || '操作失败'));
      return;
    }
    const hc = t.closest('[data-hall-cancel]');
    if (hc) {
      store.hall.invites = store.hall.invites.filter((x) => x.id !== hc.dataset.hallCancel);
      renderView('us'); toast('已撤回邀请'); return;
    }

    // ── 小组 ──
    const go = t.closest('[data-group-open]');
    if (go) { openGroupDetail(go.dataset.groupOpen); return; }
    if (t.closest('[data-group-create]')) { openGroupCreate(); return; }
    if (t.closest('[data-group-search]')) { groupSearchGo(); return; }

    // ── 日历 ──
    const prevBtn = t.closest('[data-cal-prev]');
    if (prevBtn) { shiftMonth(-1); return; }
    const nextBtn = t.closest('[data-cal-next]');
    if (nextBtn) { shiftMonth(1); return; }
    if (t.closest('[data-cal-today]')) {
      store.calCursor = todayKey().slice(0, 7);
      store.selDay = todayKey();
      renderView('goals'); return;
    }
    const dayBtn = t.closest('[data-cal-day]');
    if (dayBtn) {
      store.selDay = dayBtn.dataset.calDay;
      store.calCursor = store.selDay.slice(0, 7);
      renderView('goals'); return;
    }

    // ── 大目标 ──
    if (t.closest('[data-chain-add]')) { openChainAdd(t.closest('[data-chain-add]').dataset.chainAdd); return; }
    const delBtn = t.closest('[data-chain-del]');
    if (delBtn) {
      const [bid, idx] = delBtn.dataset.chainDel.split(':');
      const b = store.biggoals.find((x) => String(x.id) === String(bid));
      if (b) { b.chain.splice(Number(idx), 1); renderView('goals'); toast('已移出路线'); }
      return;
    }
    const bigOpen = t.closest('[data-big-open]');
    if (bigOpen) { openBigDetail(bigOpen.dataset.bigOpen); return; }
    const zoowyBtn = t.closest('[data-zoowy]');
    if (zoowyBtn) { openZoowy(zoowyBtn.dataset.zoowy); return; }
    const shiftBtn = t.closest('[data-big-shift]');
    if (shiftBtn) { openBigShift(shiftBtn.dataset.bigShift); return; }
    if (t.closest('[data-new-biggoal]')) { openBigGoalForm(null); return; }

    /* 小目标/日常的「⋯」菜单：编辑 / 删除（软删除=放弃） */
    const rowMenuBtn = t.closest('[data-row-menu]');
    if (rowMenuBtn) {
      const gid = rowMenuBtn.dataset.rowMenu;
      const goal = goalOf(gid);
      openRowMenu(rowMenuBtn, [
        { label: '编辑', onClick: () => openGoalForm(gid) },
        { label: '删除', danger: true, onClick: () => deleteGoal(goal) },
      ]);
      return;
    }
    /* 大目标的「⋯」菜单：编辑 / 删除 */
    const bigMenuBtn = t.closest('[data-big-menu]');
    if (bigMenuBtn) {
      const bid = bigMenuBtn.dataset.bigMenu;
      openRowMenu(bigMenuBtn, [
        { label: '编辑', onClick: () => openBigGoalForm(bid) },
        { label: '删除', danger: true, onClick: () => deleteBigGoal(bid) },
      ]);
      return;
    }

    if (t.closest('[data-edit-biggoal]')) { openBigGoalForm(t.closest('[data-edit-biggoal]').dataset.editBiggoal); return; }

    const mkBtn = t.closest('[data-makeup]');
    if (mkBtn) {
      const [gid, date] = mkBtn.dataset.makeup.split(':');
      openMakeup(gid, date); return;
    }
    if (t.closest('[data-new-goal]')) { openGoalForm(null, t.closest('[data-new-goal]').dataset.newGoal); return; }
    if (t.closest('[data-edit]')) { openGoalForm(t.closest('[data-edit]').dataset.edit); return; }
    if (t.closest('[data-check]')) { openCheckin(t.closest('[data-check]').dataset.check); return; }
    const startBtn = t.closest('[data-start]');
    if (startBtn) {
      const gid = startBtn.dataset.start;
      if (!guard('开始要做的事要先登录。')) return;
      startBtn.disabled = true;
      API.startGoal(gid).then(async () => {
        await loadAll();
        renderAll();
        toast('已开始，加油 🌱');
      }).catch((e) => { startBtn.disabled = false; toast(e.message || '开始失败'); });
      return;
    }
    if (t.closest('[data-submit]')) { openSubmitVerify(t.closest('[data-submit]').dataset.submit); return; }
    if (t.closest('[data-verify]')) { openVerifyDecision(t.closest('[data-verify]').dataset.verify); return; }
    const reviewBtn = t.closest('[data-review]');
    if (reviewBtn) { openCheckReview(reviewBtn.dataset.review); return; }
    if (t.closest('[data-new-wish]')) { openWishForm(null); return; }
    /* 愿望单子 tab：我的 / ta 的（首次切到 ta 的时懒加载对方数据） */
    const wishTabBtn = t.closest('[data-wish-tab]');
    if (wishTabBtn) {
      const which = wishTabBtn.dataset.wishTab;
      if (which === 'partner' && !partnerId()) { toast('还没配对，看不到 ta 的愿望单'); return; }
      store.wishTab = which;
      if (which === 'partner' && !Array.isArray(store.partnerWishes)) {
        store.partnerWishes = null;
        renderView('wish');
        API.partnerWishes(partnerId())
          .then((res) => {
            store.partnerWishes = ((res && res.items) || []).map(AD.adaptWish);
            if (store.wishTab === 'partner') renderView('wish');
          })
          .catch((e) => {
            store.partnerWishes = [];
            if (store.wishTab === 'partner') renderView('wish');
            toast(e.message || '加载失败');
          });
        return;
      }
      renderView('wish');
      return;
    }
    if (t.closest('[data-redeem]')) return; // 兑换走长按，见 bindHoldToRedeem
    /* 点愿望卡片空白处 → 打开编辑（兑换按钮已在上方拦截） */
    const wishCard = t.closest('[data-edit-wish]');
    if (wishCard) { openWishForm(wishCard.dataset.editWish); return; }
    const rc = t.closest('[data-red-cancel]');
    if (rc) {
      const r = store.redemptions.find((x) => x.id === rc.dataset.redCancel);
      if (!r) return;
      if (Date.now() - r.appliedAt > 2 * 3600000) { toast('超过 2 小时，不能撤回了'); return; }
      r.status = 'cancelled';
      ledgerAdd(r.userId, r.points, 'redeem_refund', `撤回兑换 · ${r.title}`, r.wishId);
      renderAll(); toast('已撤回，积分退回'); return;
    }
    const rd = t.closest('[data-red-done]');
    if (rd) {
      const r = store.redemptions.find((x) => x.id === rd.dataset.redDone);
      if (r) { r.status = 'done'; renderAll(); toast('已标记为收到'); }
      return;
    }
    if (t.closest('[data-reveal-invite]')) {
      const box = $('#inviteBox');
      const btn = t.closest('[data-reveal-invite]');
      if (box && btn) {
        box.hidden = !box.hidden;
        btn.querySelector('.invite-hint').textContent = box.hidden ? '点击查看' : '收起';
      }
      return;
    }
    if (t.closest('[data-copy-invite]')) {
      const code = inviteOf(store.currentUser);
      const done = () => toast(`已复制：${code}`);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(done).catch(() => {
          toast(`邀请码是 ${code}，手动复制一下`);
        });
      } else {
        toast(`邀请码是 ${code}`);
      }
      return;
    }

    const sw = t.closest('[data-switch]');
    if (sw) { switchAccount(); return; }
    if (t.closest('[data-logout]')) { logout(); return; }
    if (t.closest('[data-campus]')) { openCampusSheet(); return; }
    if (t.closest('[data-activities]')) { openActivitiesSheet(); return; }
    const acc = t.closest('[data-req-accept]');
    if (acc) {
      API.pairApprove(acc.dataset.reqAccept)
        .then(() => loadAll())
        .then(() => toast('配对成功'))
        .catch((e) => toast(e.message || '同意失败'));
      return;
    }
    const rej = t.closest('[data-req-reject]');
    if (rej) {
      API.pairReject(rej.dataset.reqReject)
        .then(() => loadAll())
        .then(() => toast('已拒绝'))
        .catch((e) => toast(e.message || '拒绝失败'));
      return;
    }
    const up = t.closest('[data-unpair]');
    if (up) {
      API.pairUnbind()
        .then(() => loadAll())
        .then(() => toast('已解除配对'))
        .catch((e) => toast(e.message || '解除失败'));
      return;
    }    const pr = t.closest('[data-pair]');
    if (pr) {
      const s = openSheet({
        title: '配对', width: 420,
        body: `<p class="sheet-text">输入对方的邀请码，对方同意后就绑定了。</p>
          <input id="pairCode" class="fg-input" type="text" placeholder="FOOT-XXXX"/>`,
        actions: `<button class="text-btn" type="button" data-cancel>取消</button><button class="wood-btn" type="button" data-ok>配对</button>`,
      });
      $('[data-cancel]', s.el).addEventListener('click', () => s.close());
      $('[data-ok]', s.el).addEventListener('click', () => {
        const code = $('#pairCode', s.el).value.trim().toUpperCase();
        const target = store.accounts.find((a) => a.invite === code);
        if (!target) { toast('没找到这个邀请码，确认一下是不是输错了'); return; }
        if (target.id === store.currentUser) { toast('这是你自己的邀请码'); return; }
        // 先发申请，由对方确认，不直接绑定
        if (store.pairRequests.some((q) => q.from === store.currentUser && q.to === target.id)) {
          toast('已经发过申请了，等对方确认'); return;
        }
        store.pairRequests.push({ id: nid('Q'), from: store.currentUser, to: target.id, at: Date.now() });
        s.close(); renderAll();
        toast(`已向 ${target.name} 发送申请，等对方确认`);
      });
      return;
    }
    // ── 日报 ──
    if (t.closest('[data-report-gen]')) { genDailyReport(); return; }
    if (t.closest('[data-report-share]')) {
      const uid = store.currentUser;
      const r = store.dailyReports.filter((x) => x.userId === uid).sort((a, b) => b.date.localeCompare(a.date))[0];
      if (r) { r.shared = !r.shared; renderView('data'); toast(r.shared ? '已分享给对方' : '已取消分享'); }
      return;
    }
    if (t.closest('[data-report-edit]')) { openReportEdit(); return; }

    // ── 画像 ──
    const profBtn = t.closest('[data-prof]');
    if (profBtn) { openProfileEdit(profBtn.dataset.prof); return; }

    // ── 设置 ──
    const setBtn = t.closest('[data-set]');
    if (setBtn) {
      const uid = store.currentUser;
      store.settings[uid] = store.settings[uid] || { aiReport: false, dailyDigest: false };
      const k = setBtn.dataset.set;
      store.settings[uid][k] = !store.settings[uid][k];
      renderView('data'); return;
    }
    if (t.closest('[data-account]')) { openAccountEdit(); return; }

    // ── 备份 ──
    if (t.closest('[data-backup]')) {
      API.createBackup().then(() => API.backups()).then((response) => {
        store.backups = response.backups || [];
        renderView('data'); toast('备份已完成');
      }).catch((e) => toast(e.message || '备份失败'));
      return;
    }
    if (t.closest('[data-export]')) {
      location.assign('/api/export');
      return;
    }

    if (t.closest('[data-diary]')) {
      const v = ($('#diaryInput') || {}).value ? $('#diaryInput').value.trim() : '';
      if (!v) { toast('写点什么再记下来'); return; }
      const today = todayKey();
      API.patch(`/diaries/${today}`, { content: v })
        .then(() => loadAll())
        .then(() => { const inp = $('#diaryInput'); if (inp) inp.value = ''; toast('记下来了'); })
        .catch((e) => toast(e.message || '记录失败'));
      return;
    }
  });

  mount.addEventListener('input', (e) => {
    const cfg = e.target.closest('[data-cfg]');
    if (!cfg) return;
    const v = Number(cfg.value);
    if (!Number.isFinite(v) || v <= 0) return;
    CFG[cfg.dataset.cfg] = v;
  });

  $('#verifyGo').addEventListener('click', () => switchView('us'));

  /* 访客引导卡 */
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-open-register]')) { openAuth('register'); return; }
    if (e.target.closest('[data-open-join]')) { openJoinByCode(); return; }
    if (e.target.closest('[data-open-login]')) { openAuth('login'); return; }
  });

  /* 用邀请码加入：申请 → 对方同意 */
  function openJoinByCode() {
    const s = openSheet({
      title: '用邀请码加入',
      width: 440,
      body: `<p class="sheet-text">让对方把「我的」页里的邀请码发给你，输入后我们会通知对方确认。</p>
        <label class="fg-field">邀请码
          <input id="joinCode" type="text" maxlength="12" placeholder="FOOT-XXXX" style="text-transform:uppercase"/>
        </label>`,
      actions: `<button class="text-btn" type="button" data-cancel>取消</button>
        <button class="wood-btn" type="button" data-ok>发送申请</button>`,
    });
    $('[data-cancel]', s.el).addEventListener('click', () => s.close());
    $('[data-ok]', s.el).addEventListener('click', () => {
      const code = ($('#joinCode', s.el).value || '').trim().toUpperCase();
      if (!/^FOOT-[A-Z0-9]{4}$/.test(code)) { toast('邀请码格式是 FOOT-XXXX'); return; }
      const target = store.accounts.find((a) => a.invite === code);
      if (!target) { toast('没找到这个邀请码，确认一下是不是输错了'); return; }
      if (target.id === store.currentUser) { toast('这是你自己的邀请码'); return; }
      // 已存在或已有申请时拦截
      if (pairOf(store.currentUser)) { toast('你已经配对过了，先解除才能重新配对'); return; }
      if (store.pairRequests.some((q) => q.from === store.currentUser && q.to === target.id)) {
        toast('已经发过申请了，等对方确认'); return;
      }
      store.pairRequests.push({ id: nid('Q'), from: store.currentUser, to: target.id, at: Date.now() });
      s.close();
      renderAll();
      const r = openSheet({
        title: '已发送申请',
        width: 420,
        body: `<p class="sheet-text">已经告诉${esc(target.name)}了。对方在「我的」里点同意，你们就配对成功。</p>
          <p class="guest-tip">演示：切换到 ${esc(target.name)} 的账号，就能在「我的」看到这条申请。</p>`,
        actions: `<button class="wood-btn" type="button" data-ok>知道了</button>`,
      });
      $('[data-ok]', r.el).addEventListener('click', () => r.close());
    });
  }
  $('#bellBtn').addEventListener('click', () => {
    const list = notices();
    const s = openSheet({
      title: '提醒', width: 440,
      body: `<ul class="notice-list">${list.map((n) => `<li class="notice-${n.tone}"><i></i>${esc(n.text)}</li>`).join('')}</ul>`,
      actions: `<button class="wood-btn" type="button" data-ok>知道了</button>`,
    });
    $('[data-ok]', s.el).addEventListener('click', () => s.close());
  });
  tabs.forEach((b) => b.addEventListener('click', () => switchView(b.dataset.view)));
  document.addEventListener('click', (e) => {
    const go = e.target.closest('[data-goto]');
    if (go) switchView(go.dataset.goto);
  });
  window.addEventListener('resize', () => { measureTabs(); positionInk(activeTab(), false); });

  function switchAccount() {
    // 演示用：直接切到对方视角，不要求重新输密码
    store.currentUser = store.currentUser === 'u1' ? 'u2' : 'u1';
    renderAll();
    toast(`已切换到 ${me().name} 的视角`);
  }

  /* ═══════════════════════════════════════════════════════
     长按兑换：按住 1 秒填满即成功，松手立即归零不触发
     ═══════════════════════════════════════════════════════ */
  const HOLD_MS = 1000;
  let holdTimer = null;
  let holdEl = null;

  function cancelHold() {
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
    if (holdEl) { holdEl.classList.remove('is-holding'); holdEl = null; }
  }

  function startHold(btn) {
    if (!btn || btn.disabled || btn.classList.contains('is-done')) return;
    cancelHold();
    holdEl = btn;
    // 先强制一次样式计算，保证填充条从 0 开始过渡
    void btn.offsetWidth;
    btn.classList.add('is-holding');
    holdTimer = setTimeout(() => {
      const id = btn.dataset.redeem;
      btn.classList.remove('is-holding');
      btn.classList.add('is-done');
      btn.querySelector('.hold-label').textContent = '兑换成功';
      holdEl = null; holdTimer = null;
      doRedeem(id);
      setTimeout(() => {
        btn.classList.remove('is-done');
        const w = store.wishes.find((x) => String(x.id) === String(id));
        if (w) {
          const st = wishState(w);
          btn.querySelector('.hold-label').textContent = st.ok ? '按住兑换' : st.label;
          btn.disabled = !st.ok;
        }
      }, 900);
    }, HOLD_MS);
  }

  // 委托：按下开始，抬起/离开/取消都回零
  document.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest('[data-redeem]');
    if (btn) { e.preventDefault(); startHold(btn); }
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) =>
    document.addEventListener(ev, () => { if (holdEl) cancelHold(); }));
  // 键盘：按住空格/回车同样生效
  document.addEventListener('keydown', (e) => {
    const btn = e.target.closest && e.target.closest('[data-redeem]');
    if (btn && (e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); startHold(btn); }
  });
  document.addEventListener('keyup', (e) => {
    if (holdEl && (e.key === ' ' || e.key === 'Enter')) cancelHold();
  });

  /* 兑换执行（原弹层逻辑抽出来，供长按调用） */
  /* 兑换：调接口（后端 /api/wish/:id/redeem） */
  async function doRedeem(wid) {
    const w = store.wishes.find((x) => String(x.id) === String(wid));
    if (!w) { toast('没找到这个愿望'); return; }
    const st = wishState(w);
    if (!st.ok) { toast(st.label); renderAll(); return; }

    try {
      const res = await API.redeem(wid);
      await loadAll();
      const needConfirm = (res && res.status === 'applied') || (w.kind === 'event' && w.needConfirm);
      toast(needConfirm ? '已提交申请，等对方确认' : `兑换成功，-${fmt(w.pointsCost)} 分`);
    } catch (e) {
      toast(e.message || '兑换失败');
      await loadAll();
    }
  }

  /* ═══════════════════════════════════════════════════════
     进度条首次生长：进入视图时从 0 长到目标宽度
     ═══════════════════════════════════════════════════════ */
  function growBars(root) {
    const bars = (root || document).querySelectorAll('.rate-fill, .ruler span, .wish-bar span, .wish-card .wc-bar i');
    bars.forEach((bar, i) => {
      const target = bar.style.width || getComputedStyle(bar).width;
      if (!bar.style.width) return;
      bar.classList.add('bar-grow');
      setTimeout(() => {
        bar.classList.remove('bar-grow');
        bar.style.width = target;
      }, 40 + i * 60);
    });
  }


  /* ═══════════════════════════════════════════════════════
     登录 / 注册
     ═══════════════════════════════════════════════════════ */
  function renderAuth(mode) {
    const isLogin = mode !== 'register';
    const canClose = !store.loggedIn;   // 访客可以关掉浮层继续逛
    const html = `
      <div class="auth-wrap">
        <div class="auth-card wood-panel">
          <div class="auth-brand">
            <span class="brand-mark auth-mark" aria-hidden="true"><img src="/web/icons/lichengbei_rounded_120.png" alt="" width="34" height="34"/></span>
            <div class="auth-brand-text">
              <b>荔程碑</b>
              <small>两个人一起坚持的地方</small>
            </div>
          </div>

          <div class="auth-tabs">
            <button class="auth-tab${isLogin ? ' is-on' : ''}" type="button" data-mode="login">登录</button>
            <button class="auth-tab${isLogin ? '' : ' is-on'}" type="button" data-mode="register">注册</button>
          </div>

          <form class="auth-form" id="authForm" novalidate>
            <label class="auth-field">昵称
              <input id="authName" type="text" autocomplete="username"
                maxlength="20" placeholder="比如：栗子" value="${isLogin ? '' : ''}"/>
            </label>

            <label class="auth-field">密码
              <input id="authPwd" type="password" autocomplete="${isLogin ? 'current-password' : 'new-password'}"
                maxlength="32" placeholder="${isLogin ? '输入密码' : '至少 6 位'}"/>
            </label>

            ${isLogin ? '' : `
            <label class="auth-field">再输一次
              <input id="authPwd2" type="password" autocomplete="new-password" maxlength="32" placeholder="确认密码"/>
            </label>
            <div class="auth-avatars">
              <span class="auth-avatars-label">选个头像</span>
              <div class="auth-avatar-row" id="authAvatars">
                ${['🐱', '🐻', '🐰', '🦊', '🐼', '🐨'].map((e, i) => `<button class="auth-avatar${i === 0 ? ' is-on' : ''}" type="button" data-avatar="${e}">${e}</button>`).join('')}
              </div>
            </div>`}

            <p class="auth-err" id="authErr" hidden></p>

            <button class="wood-btn auth-submit" type="submit">
              <span class="btn-ico" data-icon="${isLogin ? 'check' : 'plus'}" data-icon-kind="mono" aria-hidden="true"></span>
              ${isLogin ? '登录' : '创建账号'}
            </button>
          </form>

          ${isLogin ? `
          <div class="auth-demo">
            <span>演示账号，点一下直接进</span>
            <div class="auth-demo-row">
              <button class="auth-demo-btn" type="button" data-demo="lizi"><span data-icon="avatar" data-icon-kind="badge"></span>栗子</button>
              <button class="auth-demo-btn" type="button" data-demo="abai"><span data-icon="avatar" data-icon-kind="badge"></span>阿白</button>
            </div>
            <p class="auth-demo-note">两个人的数据是通的，换个账号就能看到对方的待办和验收。</p>
          </div>` : `
          <p class="auth-note">注册后会给你一个邀请码，让对方输入就能配对。</p>`}
        </div>
      </div>`;

    const layer = $('#authLayer');
    layer.innerHTML = html;
    layer.hidden = false;
    layer.classList.add('is-open');
    paintIcons(layer);

    // 访客可以点遮罩或按 ESC 关掉，继续浏览
    layer.onclick = (e) => { if (e.target === layer && canClose) closeAuth(); };

    let avatar = '🐱';

    layer.addEventListener('click', async (e) => {
      const tab = e.target.closest('[data-mode]');
      if (tab) { renderAuth(tab.dataset.mode); return; }
      const av = e.target.closest('[data-avatar]');
      if (av) {
        avatar = av.dataset.avatar;
        layer.querySelectorAll('.auth-avatar').forEach((b) => b.classList.toggle('is-on', b === av));
        return;
      }
      const demo = e.target.closest('[data-demo]');
      if (demo) {
        if (demo.disabled) return;
        const label = demo.innerHTML;
        demo.disabled = true;
        demo.textContent = '进入中…';
        try {
          const res = await API.demoLogin(demo.dataset.demo);
          const u = (res && res.user) || {};
          if (!u.id) throw new Error('演示账号尚未初始化');
          store.me = { id: u.id, username: u.username, avatar: u.avatar || '🐾' };
          await loginAs(u.id, false);
        } catch (ex) {
          demo.disabled = false;
          demo.innerHTML = label;
          paintIcons(layer);
          const errEl = $('#authErr', layer);
          if (errEl) {
            errEl.hidden = false;
            errEl.textContent = ex.message || '演示账号进入失败';
          }
        }
        return;
      }
    });

    const form = $('#authForm', layer);
    const err = $('#authErr', layer);
    const showErr = (msg, field) => {
      err.hidden = false; err.textContent = msg;
      if (field) { const el = $(field, layer); if (el) el.focus(); }
    };

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.hidden = true;
      const name = $('#authName', layer).value.trim();
      const pwd = $('#authPwd', layer).value;

      if (!name) return showErr('先填昵称', '#authName');
      if (!pwd) return showErr('密码不能为空', '#authPwd');

      const btn = $('.auth-submit', layer);
      const btnText = btn ? btn.textContent : '';
      if (btn) { btn.disabled = true; btn.textContent = '请稍候…'; }
      const restore = () => { if (btn) { btn.disabled = false; btn.textContent = btnText; } };

      try {
        if (isLogin) {
          const res = await API.login(name, pwd);
          const u = (res && res.user) || {};
          store.me = { id: u.id, username: u.username || name, avatar: u.avatar || '🐾' };
          restore();
          await loginAs(u.id, false);
          return;
        }

        // 注册
        const pwd2 = $('#authPwd2', layer).value;
        if (pwd.length < 6) { restore(); return showErr('密码至少 6 位', '#authPwd'); }
        if (pwd !== pwd2) { restore(); return showErr('两次输入的密码不一样', '#authPwd2'); }

        const res = await API.register(name, pwd, avatar);
        const u = (res && res.user) || {};
        store.me = { id: u.id, username: u.username || name, avatar: u.avatar || '🐾' };
        restore();
        await loginAs(u.id, true);
      } catch (ex) {
        restore();
        showErr(ex.message || '操作失败，检查后端是否运行', '#authPwd');
      }
    });

    setTimeout(() => { const f = $('#authName', layer); if (f) f.focus(); }, 80);
  }

  function openAuth(mode) { renderAuth(mode || 'login'); }

  function closeAuth() {
    const layer = $('#authLayer');
    layer.hidden = true;
    layer.innerHTML = '';
    layer.classList.remove('is-open');
    layer.onclick = null;
  }

  /* 登录成功后进入主界面 */
  async function loginAs(uid, isNew) {
    store.currentUser = uid;
    store.loggedIn = true;
    store.guest = false;
    closeAuth();
    document.body.classList.add('is-logged-in');
    paintIcons();
    renderAll();          // 先渲染骨架
    measureTabs();
    positionInk(activeTab(), false);
    await loadAll();      // 再从接口拉真实数据
    const name = (store.me && store.me.username) || '你';
    if (isNew) toast(`欢迎，${name}。去「我的」可以看到你的邀请码`);
    else toast(`欢迎回来，${name}`);
  }

  /* 退出登录 */
  async function logout() {
    const request = API.logout();
    store.loggedIn = false;
    store.currentUser = '';
    store.guest = true;
    store.me = null;
    closeSheet();
    document.body.classList.remove('is-logged-in');
    renderAll();
    try { await request; }
    catch (e) {
      if (e.payload?.code !== 'session_changed') toast('本页数据已清除，但服务器退出未确认。请恢复网络后重试退出。');
      return;
    }
    toast('已退出，现在是访客模式');
  }

  /* ── 启动 ───────────────────────────────────────────── */
  let splashPlayed = false;   // 必须在 showBootSplash() 调用之前声明
  paintIcons();

  /* 启动流程：
     1. 先探测后端是否有会话（/api/me）
     2. 有会话 → 直接进入并拉数据
     3. 没会话 → 以访客身份进入，不拦登录墙
     4. 后端完全不可用 → 退回内置演示数据，界面仍然能用  */
  async function boot() {
    let backendUp = false;
    let me = null;

    try {
      const r = await API.me();
      backendUp = true;
      me = (r && r.user) || null;
    } catch (e) {
      // 401 说明后端在跑，只是没登录；其他错误说明后端不可用
      backendUp = (e && e.status === 401);
    }

    store.backendUp = backendUp;

    if (me) {
      // 已登录：进入主界面
      store.me = { id: me.id, username: me.username, avatar: me.avatar };
      store.currentUser = me.id;
      store.loggedIn = true;
      store.guest = false;
      document.body.classList.add('is-logged-in');
      renderAll();
      measureTabs(); positionInk(activeTab(), false);
      await loadAll();
      return;
    }

    // 未登录：访客态
    document.body.classList.add('is-guest');
    if (!backendUp) seed();   // 后端不可用时用演示数据兜底
    renderAll();
  }

  boot();
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => { measureTabs(); positionInk(activeTab(), false); });
  }

  /* 首次进入：浇水开场。播一遍后再露出菜单，只在本会话首次播放 */
  showBootSplash();

  document.body.classList.add('is-first-run');
  setTimeout(() => { document.body.classList.remove('is-first-run'); measureTabs(); positionInk(activeTab(), false); }, 700);


  /* ═══════════════════════════════════════════════════════
     首次进入的浇水开场：整屏覆盖 → 田垄长满 → 淡出进首页
     ═══════════════════════════════════════════════════════ */
  function showBootSplash() {
    if (splashPlayed) return;
    splashPlayed = true;

    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const layer = document.createElement('div');
    layer.className = 'boot-splash';
    layer.innerHTML = `
      <div class="boot-inner">
        <div class="boot-brand">
          <span class="boot-mark" aria-hidden="true"><img src="/web/icons/lichengbei_rounded_180.png" alt="" width="44" height="44"/></span>
          <span class="boot-word">荔程碑</span>
          <span class="boot-sub">两个人一起坚持的地方</span>
        </div>
        ${waterLoaderHtml('准备中')}
      </div>`;
    document.body.appendChild(layer);
    paintIcons(layer);

    const loader = layer.querySelector('.water-loader');
    const bar = layer.querySelector('[data-wl-bar]');

    if (reduce) {
      // 减少动效：直接铺满，短暂停留后淡出
      paintWaterLoader(loader, 1);
      setTimeout(() => layer.classList.add('is-out'), 300);
      setTimeout(() => layer.remove(), 600);
      return;
    }

    // 正常：2200ms 走满一整轮，然后淡出
    const DUR = 2200;
    const t0 = Date.now();
    let raf = 0;
    const tick = () => {
      const t = Math.min(1, (Date.now() - t0) / DUR);
      paintWaterLoader(loader, t);
      if (t < 1) { raf = requestAnimationFrame(tick); }
      else {
        cancelAnimationFrame(raf);
        setTimeout(() => {
          layer.classList.add('is-out');
          setTimeout(() => layer.remove(), 520);
        }, 260);
      }
    };
    raf = requestAnimationFrame(tick);

    // 允许点击跳过
    layer.addEventListener('click', () => {
      cancelAnimationFrame(raf);
      if (!layer.classList.contains('is-out')) {
        paintWaterLoader(loader, 1);
        layer.classList.add('is-out');
        setTimeout(() => layer.remove(), 520);
      }
    });
  }

  /* 演示用调试接口：把待审核打卡的时间往前推，用来验证 24 小时自动通过 */
  window.__fp = {
    ageePending(hours) {
      const n = store.checks.filter((c) => c.status === 'pending').length;
      store.checks.filter((c) => c.status === 'pending').forEach((c) => {
        c.at -= hours * 3600 * 1000;
      });
      return n;
    },
    sweep() { return sweepAutoApprove(false); },
    openChat() { openChat(); },
    getStore() { return store; },
    stats() {
      return {
        pending: store.checks.filter((c) => c.status === 'pending').length,
        credited: store.checks.filter((c) => c.status === 'credited').length,
        auto: store.checks.filter((c) => c.autoApproved).length,
      };
    },
  };
})();
