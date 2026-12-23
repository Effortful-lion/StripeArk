import { describe, expect, it } from 'vitest';
import {
  classifyTrainType,
  extractTrainOptionsFromAmapTransits,
  parseAmapRailClock,
} from '../../services/trainSearch.ts';
import { computeAuthoritativeBudget } from '../tspOptimizer.ts';
import { makeTestPlan } from './fixture.ts';

describe('跨城高铁/火车解析与席别票价预算一致性测试', () => {
  it('parseAmapRailClock 支持 4 位紧凑数字、带冒号时刻及 >24:00 跨天折算', () => {
    expect(parseAmapRailClock('0805')).toEqual({ hhmm: '08:05', dayOffset: 0 });
    expect(parseAmapRailClock('14:30')).toEqual({ hhmm: '14:30', dayOffset: 0 });
    expect(parseAmapRailClock('2635')).toEqual({ hhmm: '02:35', dayOffset: 1 });
    expect(parseAmapRailClock('25:10')).toEqual({ hhmm: '01:10', dayOffset: 1 });
    expect(parseAmapRailClock('')).toEqual({ hhmm: '--:--', dayOffset: 0 });
  });

  it('classifyTrainType 按高德铁路 type 编码与车次首字母准确归类车型', () => {
    expect(classifyTrainType('2011', 'G87')).toBe('高铁');
    expect(classifyTrainType('2012', 'D5095')).toBe('动车');
    expect(classifyTrainType('2013', 'C7001')).toBe('城际');
    expect(classifyTrainType('2014', 'Z19')).toBe('直达特快');
    expect(classifyTrainType('2015', 'T231')).toBe('特快');
    expect(classifyTrainType('2016', 'K81')).toBe('快速');
    expect(classifyTrainType('2010', '6063')).toBe('普速');
  });

  it('extractTrainOptionsFromAmapTransits 正确提取多席别票价、跨天卧铺、经停站、同线备选与落地地铁接驳', () => {
    const mockTransits = [
      {
        cost: '520.5',
        segments: [
          {
            railway: {
              id: 'B0FF_G87',
              time: '15900',
              distance: '1216000',
              name: 'G87(北京西--西安北)',
              trip: 'G87',
              type: '2011',
              departure_stop: {
                name: '北京西',
                location: '116.322056,39.894910',
                time: '1400',
                start: '1',
              },
              arrival_stop: {
                name: '西安北站',
                location: '108.938700,34.376500',
                time: '1825',
                end: '0',
              },
              via_stop: [
                { name: '石家庄', time: '1507', wait: '2' },
                { name: '郑州东', time: '1628', wait: '3' },
              ],
              alters: [{ name: 'G89(北京西--成都东)' }, { name: 'G655' }],
              spaces: [
                { code: '21', cost: '1627.5' },
                { code: '13', cost: '515.5' },
                { code: '12', cost: '824.5' },
                { code: '31', cost: '2999' }, // 非铁路飞机舱位应过滤
              ],
            },
          },
          {
            bus: {
              buslines: [
                {
                  name: '地铁2号线(草滩--常宁宫)',
                  arrival_stop: { name: '钟楼' },
                },
              ],
            },
          },
        ],
      },
      {
        cost: '254.5',
        segments: [
          {
            railway: {
              time: '41700',
              distance: '1200000',
              name: 'Z19(北京西--西安)',
              trip: 'Z19',
              type: '2014',
              departure_stop: {
                name: '北京西',
                location: '116.322056,39.894910',
                time: '20:40',
                start: '1',
              },
              arrival_stop: {
                name: '西安',
                location: '108.962500,34.277500',
                time: '32:15',
                end: '1',
              },
              via_stop: { name: '洛阳', time: '2730', wait: '4' }, // 单对象兼容
              spaces: { code: '16', cost: '263.5' }, // 单对象兼容
            },
          },
        ],
      },
    ];

    const options = extractTrainOptionsFromAmapTransits(mockTransits);
    expect(options).toHaveLength(2);

    const g87 = options[0];
    expect(g87.trip).toBe('G87');
    expect(g87.train_type).toBe('高铁');
    expect(g87.departure_station).toBe('北京西站');
    expect(g87.arrival_station).toBe('西安北站');
    expect(g87.departure_time).toBe('14:00');
    expect(g87.arrival_time).toBe('18:25');
    expect(g87.day_offset).toBe(0);
    expect(g87.is_start_station).toBe(true);
    expect(g87.is_end_station).toBe(false);
    expect(g87.lowest_cost).toBe(515.5);
    expect(g87.spaces).toEqual([
      { code: '13', label: '二等座', cost: 515.5 },
      { code: '12', label: '一等座', cost: 824.5 },
      { code: '21', label: '商务座', cost: 1627.5 },
    ]);
    expect(g87.via_stops).toEqual([
      { name: '石家庄站', arrival_time: '15:07', wait_minutes: 2 },
      { name: '郑州东站', arrival_time: '16:28', wait_minutes: 3 },
    ]);
    expect(g87.alter_trains).toEqual(['G89', 'G655']);
    expect(g87.arrival_transit_tip).toBe('出西安北站换乘 地铁2号线（至钟楼）');

    const z19 = options[1];
    expect(z19.trip).toBe('Z19');
    expect(z19.train_type).toBe('直达特快');
    expect(z19.departure_time).toBe('20:40');
    expect(z19.arrival_time).toBe('08:15');
    expect(z19.day_offset).toBe(1);
    expect(z19.is_end_station).toBe(true);
    expect(z19.spaces).toEqual([{ code: '16', label: '硬卧下铺', cost: 263.5 }]);
    expect(z19.via_stops).toEqual([
      { name: '洛阳站', arrival_time: '03:30', wait_minutes: 4 },
    ]);
  });

  it('computeAuthoritativeBudget 在绑定跨城火车票后将 total_intercity 准确计入总预算', () => {
    const plan = makeTestPlan();
    const base = computeAuthoritativeBudget(plan.days);
    const withTrains = computeAuthoritativeBudget(plan.days, 1031);

    expect(base.total_intercity).toBeUndefined();
    expect(withTrains.total_intercity).toBe(1031);
    expect(withTrains.total).toBe(base.total + 1031);
  });
});
