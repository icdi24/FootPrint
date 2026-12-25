const rangeSize=6,fmt=day=>day.replaceAll('-','.');const minutesText=n=>n<60?n+'分钟':Math.floor(n/60)+'时'+(n%60?n%60+'分':'');
  function itinerary(data, span) {
    const begin = span ? new Date(Date.parse(data.today) - (span - 1) * 86400000).toISOString().slice(0, 10)
      : data.days[0]?.day || data.today;
    const days = data.days.filter(d => d.day >= begin);
    const range = `${fmt(begin)} - ${fmt(data.today)}`;
    if (!days.length) return { days, range };
    const maxMinutes = Math.max(...days.map(d => d.minutes));
    let checks = 0, active = 0, minutes = 0, points = 0;
    const seen = new Set();
    const records = days.map(d => {
      const before = checks;
      checks += d.checks;
      active += Number(d.checks > 0);
      points += d.points;
      minutes += d.minutes;
      const totals = [['打卡天数', active], ['打卡次数', checks], ['投入时长', minutesText(minutes)], ['获得积分', points]];
      const crossed = [1000, 500, 200, 100, 50, 30, 10].find(n => before < n && checks >= n);
      const candidates = [
        [d.stages, 'bullseye', `通过 ${d.stages} 个小目标验收`, 100],
        [d.wishes, 'giftbox', `兑现 ${d.wishes} 个愿望`, 95],
        [d.minutes && d.minutes === maxMinutes, 'hourglass', `单日投入 ${minutesText(d.minutes)}`, 90],
        [crossed, 'chest', `本期打卡满 ${crossed} 次`, 85],
        [d.bonuses, 'score', `解锁 ${d.bonuses} 次连续奖励`, 80],
        [d.checks && active === 1, 'sun', '本期首次打卡', 75],
        [d.todos, 'scroll', `完成 ${d.todos} 项待办`, 70],
        [d.checks, 'flame', `单日打卡 ${d.checks} 次`, 50],
        [true, 'score', `获得 ${d.points} 积分`, 30],
      ];
      const [, emblem, headline, priority] = candidates.find(a => a[0]);
      const rank = seen.has(emblem) ? priority - 55 : priority;
      seen.add(emblem);
      const detail = [
        d.checks && emblem !== 'flame' && `打卡 ${d.checks} 次`,
        d.minutes && emblem !== 'hourglass' && minutesText(d.minutes),
        d.points && `+${d.points} 积分`, d.stages && emblem !== 'bullseye' && `验收 ${d.stages} 项`,
        d.bonuses && emblem !== 'score' && `奖励 ${d.bonuses} 次`,
        d.wishes && emblem !== 'giftbox' && `圆梦 ${d.wishes} 次`,
        d.todos && emblem !== 'scroll' && `待办 ${d.todos} 项`,
      ].filter(Boolean).join(' · ') || (d.wishes ? '攒下的心愿成真了' : d.stages ? '小目标已达成' : '待办已完成');
      return { ...d, headline, detail, rank, emblem, totals };
    });
    const picked = records.slice(1, -1).sort((a, b) => b.rank - a.rank).slice(0, rangeSize - 2);
    const highlights = records.filter((d, i) => !i || i === records.length - 1 || picked.includes(d));
    return { days: records, range, highlights, stats: records.at(-1).totals };
  }


module.exports=itinerary;
