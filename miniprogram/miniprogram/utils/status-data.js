const STATUS_GROUPS = [
  { key: 'mood', name: '心情想法', items: [
    ['美滋滋', '😊'], ['裂开', '😵'], ['求安慰', '🥺'], ['等天晴', '🌤️'], ['疲惫', '😮‍💨'],
    ['发呆', '🫥'], ['冲', '💪'], ['emo', '😢'], ['胡思乱想', '💭'], ['元气满满', '✨'], ['bot', '🤖'],
  ] },
  { key: 'work', name: '工作学习', items: [
    ['搬砖', '🧱'], ['沉迷学习', '📚'], ['忙', '🏃'], ['摸鱼', '🐟'], ['出差', '✈️'],
    ['飞奔回家', '🏠'], ['勿扰模式', '🌙'],
  ] },
  { key: 'activity', name: '活动', items: [
    ['浪', '🌊'], ['打卡', '✅'], ['运动', '🏃‍♀️'], ['喝咖啡', '☕'], ['喝奶茶', '🧋'],
    ['干饭', '🍚'], ['带娃', '🧸'], ['拯救世界', '🦸'], ['自拍', '🤳'],
  ] },
  { key: 'rest', name: '休息', items: [
    ['闭关', '🚪'], ['宅', '🛋️'], ['睡觉', '😴'], ['吸猫', '🐱'], ['遛狗', '🐶'],
    ['玩游戏', '🎮'], ['听歌', '🎧'], ['未知', '❓'],
  ] },
];

function timeAgo(at) {
  if (!at) return '';
  const t = Date.parse(at);
  if (!Number.isFinite(t)) return '';
  const m = Math.floor(Math.max(0, Date.now() - t) / 60000);
  if (m < 1) return '刚刚';
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时前`;
  const d = new Date(t);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

module.exports = { STATUS_GROUPS, timeAgo };
