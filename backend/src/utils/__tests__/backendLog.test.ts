import { describe, expect, it } from 'vitest';
import {
  buildBackendLogEntry,
  type BackendLogEntry,
} from '../httpServer.ts';
import {
  buildResolvedDestinationContextMeta,
  type DestinationContext,
} from '../../services/amapClient.ts';

describe('backend 日志保留字段与 resolved_destination_context 回归', () => {
  it('buildBackendLogEntry 保证 ts/level/event 不被 meta 同名键覆盖，并保留其它字段与脱敏', () => {
    const fixedTs = '2026-12-26T00:00:00.000Z';
    const entry = buildBackendLogEntry(
      'WARN',
      'api_request_error',
      {
        ts: '1999-01-01T00:00:00.000Z',
        level: '市',
        event: '伪造事件',
        requestId: 'req-1',
        nested: { level: '省', keep: true },
        authorization: 'Bearer secret-token',
        api_key: 'secret-key',
        count: 2,
      },
      fixedTs
    );

    expect(entry.ts).toBe(fixedTs);
    expect(entry.level).toBe('WARN');
    expect(entry.event).toBe('api_request_error');
    expect(entry.requestId).toBe('req-1');
    expect(entry.count).toBe(2);
    expect(entry.nested).toEqual({ level: '省', keep: true });
    expect(entry.authorization).toBe('[REDACTED]');
    expect(entry.api_key).toBe('[REDACTED]');
  });

  it('buildBackendLogEntry 在无 meta 时仅输出 ts/level/event 且默认 ts 为合法 ISO 时间', () => {
    const entry = buildBackendLogEntry('INFO', 'plain_event');
    expect(Object.keys(entry)).toEqual(['ts', 'level', 'event']);
    expect(entry.level).toBe('INFO');
    expect(entry.event).toBe('plain_event');
    expect(Number.isNaN(Date.parse(entry.ts))).toBe(false);
  });

  it('resolved_destination_context 以 INFO 记录且 destination_level 保留行政区划值，其它字段不丢失', () => {
    const levels = ['市', '省', '区县', '乡镇'];
    for (const level of levels) {
      const ctx: DestinationContext = {
        rawInput: '南京',
        resolvedInput: '南京市',
        spotName: '南京',
        adcode: '320100',
        cityName: '南京市',
        districtName: '玄武区',
        level,
        isTownOrSpot: false,
        usedContextDisambiguation: true,
      };
      const meta = buildResolvedDestinationContextMeta('南京', ctx);
      expect(meta).not.toHaveProperty('level');
      expect(meta.destination_level).toBe(level);

      const entry: BackendLogEntry = buildBackendLogEntry(
        'INFO',
        'resolved_destination_context',
        meta
      );
      expect(entry.ts).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      expect(entry.level).toBe('INFO');
      expect(entry.event).toBe('resolved_destination_context');
      expect(entry.destination_level).toBe(level);
      expect(entry.input).toBe('南京');
      expect(entry.resolvedInput).toBe('南京市');
      expect(entry.adcode).toBe('320100');
      expect(entry.cityName).toBe('南京市');
      expect(entry.districtName).toBe('玄武区');
      expect(entry.isTownOrSpot).toBe(false);
      expect(entry.usedContextDisambiguation).toBe(true);
    }
  });
});
