import { shapes, tones, type Category, type Theme } from '../domain/model'
export const themeLabels: Record<Theme, string> = { mist: '晴岚', clay: '暖陶', forest: '松林' }
export const shapeLabels = [
  '钢琴',
  '书本',
  '动画',
  '写作',
  '游戏',
  '吉他',
  '运动',
  '休闲',
  '语言',
  '植物',
  '健身',
  '绘画',
  '耳机',
  '摄影',
  '电脑',
  '音乐',
] as const
export const toneLabels = ['松绿', '杏黄', '淡紫', '湖蓝', '珊瑚', '草绿'] as const
export const appearance = (item: Pick<Category, 'icon' | 'color'>) =>
  shapeLabels[shapes.indexOf(item.icon)] + '图标 · ' + toneLabels[tones.indexOf(item.color)]
