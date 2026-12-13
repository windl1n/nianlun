import { stamp, yearN, monday, plus, daysIn, parseDay as dt } from './calendar'
import { decodeFile } from './backup'
import { random } from '../charts/forest'
// Deterministic fictional records for the disposable sandbox. No access to personal data.
export function examples(today) {
  const baseActivities = [
    {
      id: 'p',
      name: '练琴',
      cat: '音乐',
      icon: 'piano',
      color: 'pine',
      eff: true,
      step: 0,
      unit: '',
      last: 20,
      pin: true,
    },
    {
      id: 'b',
      name: '百年孤独',
      cat: '阅读',
      icon: 'book-open',
      color: 'ochre',
      eff: false,
      step: 0,
      unit: '页',
      total: 360,
      last: 30,
      pin: true,
    },
    {
      id: 't',
      name: '灵能百分百',
      cat: '动画',
      icon: 'tv-minimal-play',
      color: 'lilac',
      eff: false,
      step: 20,
      unit: '集',
      total: 12,
      last: 20,
      pin: true,
    },
    {
      id: 'w',
      name: '写随笔',
      cat: '写作',
      icon: 'feather',
      color: 'blue',
      eff: true,
      step: 0,
      unit: '',
      last: 30,
      pin: true,
    },
    {
      id: 'g',
      name: '独立游戏',
      cat: '游戏',
      icon: 'gamepad-2',
      color: 'rose',
      eff: false,
      step: 0,
      unit: '',
      last: 40,
      pin: true,
    },
  ].map((a) => ({ ...a, status: 'active', round: 1 }))
  const sampleHistory = [
    {
      id: 'gtr',
      name: '指弹吉他入门',
      cat: '音乐',
      icon: 'guitar',
      color: 'pine',
      eff: false,
      step: 0,
      unit: '课',
      total: 12,
      last: 30,
      pin: false,
      status: 'pause',
      round: 1,
    },
    {
      id: 'trav',
      name: '小王子',
      cat: '阅读',
      icon: 'book-open',
      color: 'ochre',
      eff: false,
      step: 0,
      unit: '页',
      total: 96,
      last: 30,
      pin: false,
      status: 'done',
      round: 1,
    },
  ]
  const fresh = () => ({
    ver: 1,
    anchor: today,
    demo: true,
    historyExamples: true,
    seedDepth: 6,
    step: 10,
    acts: [...baseActivities, ...sampleHistory],
    prefs: { groups: false, closed: [] },
    entries: [],
    suppress: [],
    combos: [{ id: 'fun', name: '娱乐', cats: ['动画', '游戏'], ids: [] }],
    corrections: [],
  })
  function seed(anchor) {
    const rand = random(101),
      rec = [],
      start = monday(anchor),
      back = yearN(anchor) - 2
    /** @param {number|null} [pos] */
    const put = (date, a, min, note = '', pos = null, eff = 1) => {
      let n = rec.length
      rec.push({ id: 's' + n, date, a, min, note, pos, eff, round: 1, ord: n })
    }
    let x = stamp(back, 1)
    while (x < start) {
      let sat = dt(x).getDay() === 0 || dt(x).getDay() === 6
      if (rand() > 0.2) {
        if (rand() > 0.29)
          put(
            x,
            'p',
            [10, 20, 30, 40, 50, 60][Math.floor(rand() * 6)],
            '',
            null,
            [0.7, 0.8, 0.9, 1, 1, 1.2][Math.floor(rand() * 6)],
          )
        if (rand() > 0.44) put(x, 'w', 10 * Math.ceil(rand() * 7), '', null, rand() > 0.6 ? 0.8 : 1)
        if (rand() > (sat ? 0.32 : 0.76)) put(x, 'g', 10 * Math.ceil(rand() * 10))
      }
      x = plus(x, 1)
    }
    put(plus(start, -7), 'b', 30, '第一章', 18)
    put(plus(start, -6), 't', 20, 'S1E1', 1)
    put(plus(start, -5), 'b', 40, '', 36)
    put(plus(start, -4), 't', 20, 'S1E2', 2)
    put(plus(start, -3), 't', 20, 'S1E3', 3)
    put(plus(start, -2), 'b', 20, '', 51)
    put(plus(start, -1), 't', 20, 'S1E4', 4)
    const week = [
      [
        ['p', 30, '琶音与音阶', null, 0.9],
        ['b', 20, '', 62],
        ['w', 40, '窗边的光'],
      ],
      [
        ['b', 30, '', 74],
        ['t', 20, 'S1E5', 5],
        ['g', 60, '探索新地图'],
      ],
      [
        ['p', 40, '练习左手', null, 1.1],
        ['w', 30, '修改开头'],
        ['t', 20, 'S1E6', 6],
      ],
      [
        ['p', 20, '音阶'],
        ['b', 40, '', 91],
        ['g', 30, '支线任务'],
      ],
      [
        ['b', 20, '', 100],
        ['t', 20, 'S1E7', 7],
        ['w', 50, '冬日散记', null, 0.8],
      ],
      [
        ['g', 90, '新的章节'],
        ['w', 20, '整理灵感'],
        ['p', 60, '慢练第二段', null, 1.2],
      ],
      [
        ['t', 20, 'S1E8', 8],
        ['b', 30, '读完第四章', 126],
        ['p', 20, '练习左手和弦', null, 0.9],
      ],
    ]
    week.forEach((arr, i) => {
      const day = plus(start, i)
      if (day <= anchor)
        arr.forEach((r) =>
          put(
            day,
            r[0],
            r[1],
            String(r[2] ?? ''),
            r[3] == null ? null : Number(r[3]),
            Number(r[4] ?? 1),
          ),
        )
    })
    // Append older demo years without renumbering the previously editable records.
    if (db.seedDepth === 6) {
      const old = random(225),
        seasons = [
          [0.08, 0.13, 0.36, 0.41, 0.56, 0.25, 0.19, 0.12, 0.19, 0.51, 0.62, 0.74],
          [0.74, 0.52, 0.32, 0.24, 0.52, 0.67, 0.92, 0.87, 0.77, 0.38, 0.41, 0.32],
          [0.27, 0.36, 0.76, 0.85, 0.94, 0.67, 0.39, 0.66, 0.79, 0.89, 0.97, 0.67],
        ]
      for (let y = back - 3; y < back; y++)
        for (let m = 1; m <= 12; m++) {
          const rate = seasons[y - back + 3][m - 1]
          for (let d = 1; d <= daysIn(y, m); d++) {
            const dd = stamp(y, m, d)
            if (old() < rate * 0.84)
              put(
                dd,
                'p',
                10 * Math.ceil(old() * 7),
                '',
                null,
                [0.6, 0.8, 0.9, 1, 1.2][Math.floor(old() * 5)],
              )
            if (old() < rate * 0.77)
              put(
                dd,
                'w',
                10 * Math.ceil(old() * 9),
                '',
                null,
                [0.4, 0.6, 0.8, 1][Math.floor(old() * 4)],
              )
            if (old() < rate * 0.46) put(dd, 'g', 10 * Math.ceil(old() * 10))
          }
        }
    }
    // Only the new demo includes historical examples of each activity state.
    if (
      db.historyExamples &&
      db.acts.some((a) => a.id === 'gtr') &&
      db.acts.some((a) => a.id === 'trav')
    ) {
      for (let k = 1; k <= 6; k++)
        put(stamp(yearN(anchor) - 1, 4, k * 3), 'gtr', k % 2 === 0 ? 30 : 40, '', k)
      for (let k = 1; k <= 4; k++)
        put(stamp(yearN(anchor) - 1, 8, 8 + k), 'trav', k === 4 ? 20 : 30, '', k * 24)
    }
    return rec
  }

  const db = fresh()
  const entries = seed(today)
  return decodeFile(
    JSON.stringify({
      application: 'nianlun',
      format: 1,
      created: today,
      data: { ...db, demo: false, entries },
    }),
  ).rows
}
