// 积分预览公式（仅客户端展示用；入账以服务端为准，见 agent.md 红线）。
// 与服务端 points.js 的默认系数保持一致：基础分 B = min(时长 × 0.5, 60)
// 难度 D：1→1.0 / 2→1.2 / 3→1.5 / 4→1.8 / 5→2.2
// 频率 F：每日 1.0 / 周3-4次 1.2 / 周1-2次 1.5 / 指定星期 1.0
const DIFF = { 1: 1.0, 2: 1.2, 3: 1.5, 4: 1.8, 5: 2.2 };

function freqFactor(mode, n) {
  if (mode === 'weekly_n') return n <= 2 ? 1.5 : 1.2;
  return 1.0;
}

function previewPoints({ durationMin, difficulty, freqMode, freqN, inWindow }) {
  const b = Math.min((durationMin || 0) * 0.5, 60);
  const d = DIFF[difficulty] || 1.5;
  const f = freqFactor(freqMode, freqN);
  const t = inWindow === true ? 1.1 : inWindow === false ? 0.8 : 1.0;
  return Math.round(b * d * f * t);
}

module.exports = { previewPoints, freqFactor };
