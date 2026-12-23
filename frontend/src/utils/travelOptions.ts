import type { TransportMode } from '@/types/protocol';

/** 表单/偏好记忆共用的旅行选项常量（避免多处定义不一致） */

export const HOT_CITIES = ['泉州', '杭州', '成都', '西安', '厦门', '北京', '苏州', '重庆'];

export const ACCOMMODATION_OPTIONS = ['经济型酒店', '舒适型酒店', '特色古城民宿', '高档度假酒店'];

export const PREFERENCE_TAGS = [
  '历史文化',
  '地道美食',
  '自然风光',
  '轻松不特种兵',
  '室内博物馆',
  '街巷烟火气',
  '摄影出片',
  '亲子友好',
];

export const TRANSPORT_OPTIONS: { value: TransportMode; label: string }[] = [
  { value: 'driving', label: '打车 / 自驾（公路实线）' },
  { value: 'subway', label: '地铁优先（无地铁自动转公交）' },
  { value: 'bus', label: '纯公交出行（不乘地铁）' },
  { value: 'walking', label: '步行漫游 Citywalk（虚线步道）' },
  { value: 'transit', label: '公共交通综合（地铁+公交）' },
];
